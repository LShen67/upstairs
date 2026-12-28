// What the numbers mean: is it quiet, is there noise, or can the bedroom not be heard at all? No phone and no screen here.

export const LATE = 4000;                  // no sign of life for this long: say so
export const LOST = 10000;                 // for this long: sound the alarm
const STEP = 250;                          // the bedroom tells its loudness this often
const OVER = 12;                           // dB above the usual sound of the room
const FAINT = -55;                         // dB: anything below this is silence, whatever the room is like
const NOTHING = -99;                       // dB: not a silent room, but no microphone
const BUCKET = 30000;                      // one bar of the picture of the last half hour
export const BARS = 60;

/**
 * Loudness of a piece of sound in dB: 0 is as loud as the microphone can take, -100 is nothing.
 * Only what moves is sound: a dead microphone may give the same small number for ever instead of zero.
 */
export function loudness(samples) {
  let middle = 0;
  for (const s of samples) middle += s;
  middle /= samples.length;
  let sum = 0;
  for (const s of samples) sum += (s - middle) ** 2;
  return Math.max(-100, 10 * Math.log10(sum / samples.length + 1e-10));
}

/** Listens to the loudness and learns what the room usually sounds like (a fan, rain), so that only more than that counts. */
export class Ear {
  constructor() {
    this.floor = null;
    this.first = [];                       // the first two seconds: what does this room sound like?
    this.recent = [];                      // [time, how long over the usual, how long far over it] of the last half minute
    this.last = 0;                         // when it last heard a level
    this.noisy = false;
    this.since = null;                     // when it became quiet or noisy
    this.lastOver = -1e9;
    this.bars = [];                        // [bucket, 0 to 1]
  }

  hear(level, now) {
    this.since ??= now;
    if (level === null || level <= NOTHING) return 0;                            // no microphone: nothing to learn from that
    if (this.floor === null) {
      this.first.push(level);
      if (this.first.length < 8) return 0.1;
      this.floor = Math.min(-30, this.first.sort((a, b) => a - b)[4]);
    }
    // A page in the background tells its loudness only once a second. Then each one stands for a whole second.
    const step = Math.min(1000, Math.max(STEP, now - this.last));
    this.last = now;
    const above = level - this.floor;
    // Down quickly, up slowly: a fan that starts is usual after a few minutes, half a minute of crying is not.
    if (above < 0) this.floor += above * 0.2;
    else this.floor += Math.min(above, (above < 6 ? 0.3 : 0.05) * (step / 1000));
    const over = level > Math.max(this.floor + OVER, FAINT);
    if (over) this.lastOver = now;
    this.recent.push([now, over ? step : 0, over && above > 20 ? step : 0]);
    while (this.recent[0][0] <= now - 30000) this.recent.shift();
    const loud = (ms, which) => this.recent.reduce((sum, r) => sum + (r[0] > now - ms ? r[which] : 0), 0);
    // A second and a half out of four: not just a bump. Or short loud cries, again and again: four seconds out of thirty.
    // And never fewer than three looks: once a second, two of them may be one bump.
    const looks = this.recent.filter((r) => r[1] && r[0] > now - 4000).length;
    const much = over && ((looks >= 3 && loud(4000, 1) >= 1500) || (above > 20 && loud(30000, 2) >= 4000));
    if (!this.noisy && much) { this.noisy = true; this.since = now; }
    if (this.noisy && now - this.lastOver > 5000) { this.noisy = false; this.since = this.lastOver; this.recent = []; }
    // How far the bar goes. The usual sound of the room moves it a little as well: then one sees that it is alive.
    const alive = Math.max(0.03, Math.min(0.16, (above + 8) / 50));
    const size = Math.max(alive, Math.min(1, (level - Math.max(this.floor, FAINT - OVER)) / 40));
    const bucket = Math.floor(now / BUCKET);
    const last = this.bars[this.bars.length - 1];
    if (last && last[0] === bucket) last[1] = Math.max(last[1], size);
    else this.bars.push([bucket, size]);
    if (this.bars.length > BARS + 2) this.bars.shift();
    return size;
  }

  /** Nothing was heard for a while. Whether it was quiet then nobody knows, so the count starts again. */
  gap(now) {
    this.noisy = false;
    this.recent = [];
    this.since = now;
  }

  /** The last half hour, oldest first: 0 to 1, or null where the bedroom was not heard. */
  picture(now) {
    const at = new Map(this.bars);
    const end = Math.floor(now / BUCKET);
    return Array.from({ length: BARS }, (_, i) => at.get(end - BARS + 1 + i) ?? null);
  }
}

/**
 * Can the bedroom be heard? Everything has to be true at once: signs of life arrive, sound arrives, the microphone is on,
 * and this phone is playing it.
 * -> { ok, late, lost, why }   why: 'silent' | 'mic' | 'player'
 */
export function check({ now, beat, sound, mic, playing, ok }) {
  // ok: the last sign that all was well
  let why = null;
  if (now - beat > LATE) why = 'silent';
  else if (!mic) why = 'mic';              // before the sound: a microphone that is gone sends none
  else if (now - sound > LATE) why = 'silent';
  else if (!playing) why = 'player';
  const well = why ? ok : Math.min(now, beat, sound);
  return { ok: well, late: !!why, lost: !!why && now - well >= LOST, why };
}

/** "14 minutes", "1 hour 5 minutes" */
export function howLong(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'less than a minute';
  const h = Math.floor(m / 60);
  const part = (n, word) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');
  return [part(h, 'hour'), part(m % 60, 'minute')].filter(Boolean).join(' ');
}

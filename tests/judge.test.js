import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BARS, check, Ear, howLong, loudness } from '../js/judge.js';
import { close, isKey, keysOf, newKey, open } from '../js/meet.js';

const T = 1_800_000_000_000;
/** Plays a night to an ear: [seconds, level in dB] one after the other, with a little life in it. */
function night(ear, parts, at = T) {
  let now = at;
  let n = 7;
  const out = [];
  for (const [seconds, level] of parts) {
    for (let i = 0; i < seconds * 4; i += 1) {
      n = (n * 16807) % 2147483647;
      ear.hear((typeof level === 'function' ? level(i / 4) : level) + ((n / 2147483647) - 0.5) * 4, now);
      out.push(ear.noisy);
      now += 250;
    }
  }
  return { out, now };
}
const firstNoise = (out) => out.indexOf(true) / 4;

test('loudness is in dB', () => {
  assert.equal(Math.round(loudness([1, -1, 1, -1])), 0);
  assert.equal(Math.round(loudness([0.1, -0.1])), -20);
  assert.equal(Math.round(loudness([0, 0])), -100);
  assert.equal(Math.round(loudness(new Float32Array(8192).fill(0.00011))), -100, 'a frozen microphone is a dead one');
  assert.equal(Math.round(loudness([0.3, 0.1])), -20, 'what it is shifted by does not count');
});

test('a quiet room stays quiet all night, in rooms of every kind', () => {
  for (const level of [-85, -65, -50, -38]) assert.equal(night(new Ear(), [[3600, level]]).out.includes(true), false, `${level} dB`);
});

test('crying is noticed within three seconds, in a silent room and next to a fan', () => {
  for (const room of [-80, -60, -45]) {
    const { out } = night(new Ear(), [[120, room], [20, (t) => (t % 2 < 1.4 ? -20 : room)]]);
    const after = firstNoise(out) - 120;
    assert.ok(after > 0 && after <= 3, `${room} dB: ${after} s`);
  }
});

test('a whimper counts too, a bump or a cough does not', () => {
  assert.ok(night(new Ear(), [[120, -65], [10, (t) => (t % 3 < 1.8 ? -48 : -65)]]).out.includes(true));
  assert.equal(night(new Ear(), [[120, -65], [0.5, -15], [30, -65], [0.75, -20], [30, -65]]).out.includes(true), false);
});

test('ten minutes of crying is noise until the end, then it is quiet again', () => {
  const ear = new Ear();
  const { out, now } = night(ear, [[120, -65], [600, (t) => (t % 3 < 1.8 ? -22 : -60)], [30, -65]]);
  assert.equal(out.slice(123 * 4, 719 * 4).every(Boolean), true);
  assert.equal(out.at(-1), false);
  assert.ok(Math.abs(now - ear.since - 30000) < 3000, 'quiet since the crying stopped, not since it was noticed');
});

test('a fan that is switched on is not noise for ever', () => {
  const { out } = night(new Ear(), [[120, -65], [900, -45]]);
  assert.equal(out.at(-1), false);
});

test('starting in the middle of crying is noise as well', () => {
  assert.ok(night(new Ear(), [[20, (t) => (t % 2 < 1.4 ? -15 : -60)]]).out.includes(true));
});

test('the picture shows the last half hour, with a gap where nothing was heard', () => {
  const ear = new Ear();
  const a = night(ear, [[300, -65], [60, -20], [300, -65]]);
  const b = night(ear, [[120, -65]], a.now + 180000);
  const p = ear.picture(b.now - 1);
  assert.equal(p.length, BARS);
  assert.ok(Math.max(...p.map((x) => x ?? 0)) > 0.8);
  assert.ok(p.slice(-9, -4).includes(null), 'the gap');
  assert.ok(p.at(-1) < 0.3);
});

test('all is well only when everything is: life, sound, microphone and player', () => {
  const well = { now: T, beat: T - 300, sound: T - 900, mic: true, playing: true, ok: T - 1000 };
  assert.deepEqual(check(well), { ok: T - 900, late: false, lost: false, why: null });
  assert.equal(check({ ...well, beat: T - 5000 }).why, 'silent');
  assert.equal(check({ ...well, sound: T - 5000 }).why, 'silent', 'signs of life without sound are not enough');
  assert.equal(check({ ...well, mic: false }).why, 'mic');
  assert.equal(check({ ...well, playing: false }).why, 'player');
  assert.equal(check({ ...well, mic: false, ok: T - 9000 }).lost, false);
  assert.equal(check({ ...well, mic: false, ok: T - 10000 }).lost, true);
});

test('a lost phone raises the alarm ten seconds after the last sign, not earlier and not later', () => {
  let ok = T;
  let at = null;
  for (let now = T; now < T + 30000 && at === null; now += 500) {
    const c = check({ now, beat: T, sound: T, mic: true, playing: true, ok });
    ok = c.ok;
    if (c.lost) at = now - T;
  }
  assert.ok(at >= 10000 && at <= 10500, `${at} ms`);
});

test('time in words', () => {
  assert.deepEqual([20e3, 60e3, 14 * 60e3, 3600e3, 3900e3, 7260e3].map(howLong), ['less than a minute', '1 minute', '14 minutes', '1 hour', '1 hour 5 minutes', '2 hours 1 minute']);
});

test('only the same link opens the notes, and they cannot be changed on the way', async () => {
  const [a, b] = [newKey(), newKey()];
  assert.ok(isKey(a) && a !== b && !isKey('short'));
  const [ka, ka2, kb] = [await keysOf(a), await keysOf(a), await keysOf(b)];
  assert.equal(ka.place, ka2.place);
  assert.notEqual(ka.place, kb.place);
  assert.equal(ka.place.includes(a), false);
  const text = await close(ka.lock, { is: 'offer', sdp: 'v=0' });
  assert.deepEqual(await open(ka2.lock, text), { is: 'offer', sdp: 'v=0' });
  assert.equal(await open(kb.lock, text), null);
  assert.equal(await open(ka.lock, `${text.slice(0, 30)}${text[30] === 'A' ? 'B' : 'A'}${text.slice(31)}`), null);
  assert.equal(await open(ka.lock, 'not a note'), null);
});

test('next to a fan it is quiet from the start, also when the first readings are not complete yet', () => {
  for (const first of [[-100], [-100, -72], [-70]]) {
    const ear = new Ear();
    first.forEach((l, i) => ear.hear(l, T + i * 250));
    assert.equal(night(ear, [[120, -45]], T + first.length * 250).out.includes(true), false, `${first}`);
  }
});

test('after a call has taken the microphone away, the fan is still not noise', () => {
  const ear = new Ear();
  const a = night(ear, [[300, -45]]);
  for (let i = 0; i < 240; i += 1) ear.hear(-100, a.now + i * 250);
  assert.equal(night(ear, [[120, -45]], a.now + 60000).out.includes(true), false);
});

test('quiet is counted only from when the room could be heard again', () => {
  const ear = new Ear();
  const a = night(ear, [[600, -65]]);
  const back = a.now + 300000;
  ear.gap(back);
  night(ear, [[60, -65]], back);
  assert.equal(ear.since, back);
  assert.equal(ear.noisy, false);
});

test('a bedroom page in the background tells its loudness once a second, and crying still counts', () => {
  const ear = new Ear();
  let now = 1e6;
  for (let i = 0; i < 20; i += 1) ear.hear(-60 + (i % 3), now += 1000);
  let after = 0;
  for (let i = 1; i <= 8 && !ear.noisy; i += 1) { ear.hear(-20, now += 1000); after = i; }
  assert.ok(ear.noisy && after <= 3, `after ${after} s`);
});

test('short loud cries again and again are noise, one of them is not', () => {
  const run = (cries) => {
    const ear = new Ear();
    let now = 1e6;
    for (let i = 0; i < 40; i += 1) ear.hear(-60 + (i % 3), now += 250);
    for (let n = 0; n < cries; n += 1) for (let i = 0; i < 20; i += 1) { ear.hear(i < 4 ? -20 : -60 + (i % 3), now += 250); if (ear.noisy) return n + 1; }
    return 0;
  };
  assert.equal(run(1), 0);
  assert.ok(run(8) >= 3 && run(8) <= 6, String(run(8)));
});

test('a microphone that is off is said to be off, also when no sound comes any more', () => {
  assert.equal(check({ now: 1e6, beat: 1e6 - 200, sound: 1e6 - 9000, mic: false, playing: true, ok: 1e6 - 9000 }).why, 'mic');
  assert.equal(check({ now: 1e6, beat: 1e6 - 9000, sound: 1e6 - 9000, mic: false, playing: true, ok: 1e6 - 9000 }).why, 'silent');
});

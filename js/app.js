// Upstairs: a baby monitor from two phones. One stays in the bedroom, the other plays what it hears.

import { isKey, meet, newKey, RELAYS } from './meet.js';
import { Bedroom, Listener } from './link.js';
import { check, Ear, howLong, LOST, loudness } from './judge.js';
import { alarm, chime, nothing } from './sounds.js';
import { askForNetwork, kindOf, mustAsk, sameNetwork, stepsFor } from './way.js';
import { encodeQR } from './vendor/qr.js';

const $ = (id) => document.getElementById(id);
const say = (id, words) => { if ($(id).textContent !== words) $(id).textContent = words; };
const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const meter = (id, size) => { $(id).style.transform = `translateX(${Math.round((size - 1) * 100)}%)`; };

// ---- the pair: the key is in the link, after the #, which is never sent to the server ----
const memory = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* the link itself is enough */ } },
  drop: (k) => { try { localStorage.removeItem(k); } catch { /* nothing to drop */ } },
};
const asked = new URLSearchParams(location.hash.slice(1));
const key = [asked.get('k'), memory.get('upstairs-key')].find(isKey) || newKey();
memory.set('upstairs-key', key);
const damaged = asked.get('k') && !isKey(asked.get('k'));
if (!damaged) history.replaceState(null, '', `#k=${key}`);      // a damaged link stays, so that a page loaded anew says it again
const linkFor = (room) => `${location.origin}${location.pathname}#k=${key}&room=${room}`;

const suggested = asked.get('room') || memory.get('upstairs-room');
if (suggested === 'bedroom') $('be-bedroom').classList.add('last');
if (suggested === 'listener') $('be-listener').classList.add('last');
if (asked.get('room')) say('ask', 'Tap the outlined room to start');
// A phone that is short of memory may load the page anew, and then it no longer listens. That has to be said.
const cut = Number(memory.get('upstairs-on'));
if (damaged) say('ask', 'This link is not complete. Scan the code again');
else if (cut && Date.now() - cut < 12 * 3600000) say('ask', `It stopped at ${clock(cut)}. Tap the outlined room to go on`);
memory.drop('upstairs-on');
// A second scan while the page is open changes only the part after the #.
addEventListener('hashchange', () => location.reload());

function invite(id, room) {
  const box = $(id);
  if (box.childElementCount) return;
  box.append($('code').content.cloneNode(true));
  const link = linkFor(room);
  box.querySelector('.qr').innerHTML = encodeQR(link, 'svg', { border: 2 });
  box.querySelector('.send').addEventListener('click', async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Upstairs', url: link });
      else { await navigator.clipboard.writeText(link); box.querySelector('.send').textContent = 'Link copied'; }
    } catch { /* thought better of it */ }
  });
}

// ---- the phones find each other, but nothing gets through ----
const HERE = kindOf(navigator.userAgent, navigator.maxTouchPoints);
/** Shows what to do, or nothing. other: what the other phone is. again: try once more */
function help(id, on, { other, mine, theirs, again } = {}) {
  const box = $(id);
  box.hidden = !on;
  if (!on) { box.replaceChildren(); return; }
  if (!box.childElementCount) {
    box.append($('blocked').content.cloneNode(true));
    const button = box.querySelector('.let');
    button.hidden = HERE !== 'android';
    button.addEventListener('click', () => {
      box.querySelector('.after').hidden = false;
      askForNetwork().then(again);
    });
  }
  const put = (css, title, words) => {
    const p = box.querySelector(css);
    p.hidden = !words;
    if (words && p.dataset.said !== words) { p.dataset.said = words; p.innerHTML = '<b></b><span></span>'; p.firstChild.textContent = title; p.lastChild.textContent = words; }
  };
  put('.here', HERE === 'android' ? 'If it asks nothing, on this phone:' : 'On this phone:', stepsFor(HERE));
  put('.there', 'On the other phone:', stepsFor(other));
  const at = (net) => (net ? `${net}.x` : 'not told');
  put('.nets', '', `This phone: ${at(mine)}. The other: ${at(theirs)}.`);
}
const blockedWords = (mine, theirs) => (sameNetwork(mine, theirs) === false
  ? 'The phones are on two different networks. Put both on the same Wi-Fi, and switch off a VPN.'
  : `${sameNetwork(mine, theirs) ? 'Both phones are on the same Wi-Fi, but one' : 'The phones found each other, but one'} of them does not let its browser reach other devices at home.`);

// ---- the screen stays on: a page stops when the phone goes to sleep ----
let lock = null;
let mayStay = true;
async function stayOn() {
  if (document.hidden || lock) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    mayStay = true;
    lock.addEventListener('release', () => { lock = null; });
  } catch { mayStay = false; }
}
/** Now and then: a phone may let go of the screen by itself, for example to save its battery. */
let triedAt = 0;
function stillOn() {
  const now = Date.now();
  if (now - triedAt < 10000) return;
  triedAt = now;
  memory.set('upstairs-on', now);
  if (!lock) stayOn();
}
const SLEEPS = 'This phone may switch its screen off, and then it stops. In its settings, let the screen stay on (iPhone: Display & Brightness, Auto-Lock, Never).';

let touched = Date.now();
function shade(may, word, more, size) {
  const on = may && Date.now() - touched > 30000;
  $('shade').hidden = !on;
  if (!on) return;
  say('shade-word', word);
  say('shade-more', more);
  meter('shade-meter', size);
}
// The tap that lights up the screen must do nothing else: the dark stays until the finger is gone, and "Stop" waits a moment.
let lit = 0;
addEventListener('pointerdown', () => { if ($('shade').hidden) touched = Date.now(); });
$('shade').addEventListener('click', () => { touched = lit = Date.now(); $('shade').hidden = true; });

function show(page) {
  document.body.dataset.page = page;
  touched = Date.now();
  scrollTo(0, 0);
  stayOn();
  document.addEventListener('visibilitychange', stayOn);
  addEventListener('click', stayOn);       // when it was refused, the next tap asks again
}
function state(name, colour) {
  if (document.body.dataset.state === name) return;
  document.body.dataset.state = name;
  document.querySelector('meta[name=theme-color]').content = colour;
}
for (const b of document.querySelectorAll('.stop')) b.addEventListener('click', () => { if (Date.now() - lit > 800) { memory.drop('upstairs-on'); location.reload(); } });

// ---- the phone in the bedroom ----
async function beBedroom() {
  // The room as it is, without the filters that are made for calls: they take crying for noise. Some phones give nothing at
  // all that way; for them there is the second way.
  const ways = [false, true].map((filter) => ({ audio: { echoCancellation: filter, noiseSuppression: false, autoGainControl: true } }));
  let way = 0;
  stayOn();                                // at once: an iPhone allows it only right after a tap, and the question about the microphone takes time
  const context = new AudioContext();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(ways[way]);
  } catch (err) {
    context.close();
    $('problem').hidden = false;
    say('problem', err.name === 'NotAllowedError' ? 'The microphone is not allowed for this page. Tap the sign to the left of the address, allow the microphone, and try again.'
      : 'This phone gives no sound from its microphone. Close other apps that use it, and try again.');
    return;
  }
  memory.set('upstairs-room', 'bedroom');
  show('bedroom');

  const listen = context.createAnalyser();
  listen.fftSize = 8192;
  const samples = new Float32Array(listen.fftSize);
  let source = null;
  let track = null;
  let settled = 0;                         // when there is enough sound for a first look
  function use(from) {
    if (source) source.disconnect();
    track = from.getAudioTracks()[0];
    source = context.createMediaStreamSource(from);
    source.connect(listen);
    settled = Date.now() + 600;
  }
  use(stream);

  const room = new Bedroom(track, () => {});
  const line = await meet(key, (note) => room.heard(note), () => {}, globalThis.RELAYS || RELAYS);
  room.start(line);
  // Once a relay is there, tell a phone that is waiting already.
  if (await mustAsk()) askForNetwork();
  const greet = setInterval(() => { if (line.up()) { room.start(line); clearInterval(greet); } }, 300);

  let battery = null;
  navigator.getBattery?.().then((b) => { battery = b; }).catch(() => {});

  const ear = new Ear();
  let heardAt = Date.now();
  let renewed = 0;
  let asking = false;
  let row = 0;                             // how many looks in a row there was sound
  let fails = 0;                           // how often it had to be asked for again lately
  let had = false;
  setInterval(async () => {
    const now = Date.now();
    if (context.state !== 'running') context.resume().catch(() => {});
    listen.getFloatTimeDomainData(samples);
    const level = now < settled ? null : loudness(samples);
    // A microphone that is taken by a call gives perfect silence. A room never does.
    // It has to last a second: when a dead one is asked for again, it may crackle for a moment. And one that fails again and
    // again has to give sound for eight seconds (less than LOST) before it is trusted, or it would flicker and the alarm would never come.
    row = track.readyState === 'live' && !track.muted && context.state === 'running' && level !== null && level > -99 ? row + 1 : 0;
    if (row >= (fails > 1 ? 32 : 4)) heardAt = now;
    if (row >= 240) fails = 0;             // a minute without a gap: all is forgiven
    const mic = now - heardAt < 5000;
    // During a call an iPhone only pauses the microphone and gives it back by itself: then waiting is better. Elsewhere it is
    // asked for again, at first every five seconds, later every thirty: during a long call that would be too much.
    const paused = track.readyState === 'live' && track.muted;
    if (!mic && !row && !asking && !document.hidden && now - (paused ? Math.max(renewed, heardAt) : renewed) > (paused ? 30000 : Math.min(30000, 5000 * 2 ** Math.max(0, fails - 2)))) {
      renewed = now;
      asking = true;
      way = 1 - way;
      fails += 1;
      track.stop();                        // let go of it first, or the browser gives the same silent one again
      navigator.mediaDevices.getUserMedia(ways[way]).then((again) => { use(again); room.use(track); }).catch(() => {}).finally(() => { asking = false; });
    }
    room.tell({ level: level === null ? null : Math.round(level * 10) / 10, mic, deaf: now - heardAt, hidden: document.hidden, battery: battery && { at: battery.level, charging: battery.charging } });

    stillOn();
    const n = room.listeners();
    if (n) { had = true; room.stuck = null; $('b-invite').replaceChildren(); }
    const stuck = !n && room.stuck;
    help('b-help', stuck, { other: stuck && stuck.kind, mine: room.mine, theirs: stuck && stuck.theirs, again() {} });
    if (!n && !had) invite('b-invite', 'listener');
    const size = ear.hear(level, now);
    meter('b-meter', size);
    const word = !mic ? 'No sound' : n ? 'Listening' : stuck ? 'Blocked' : had ? 'Nobody there' : 'Ready';
    const more = !mic ? 'The microphone gives nothing. Is there a call, or is the microphone switched off in the settings of the phone?' : !n && !line.up() ? 'No internet. The phones need it to find each other.'
      : stuck ? blockedWords(room.mine, stuck.theirs) : n ? `The other phone hears this room.${mayStay ? '' : ` ${SLEEPS}`}` : had ? 'The other phone is gone. It can come back by itself.' : 'Now the other phone:';
    say('b-word', word);
    say('b-more', more);
    shade(!stuck, word, n && mic ? 'Tap for more' : more, size);
  }, 250);
}

// ---- the phone that comes along ----
async function beListener() {
  // Only a tap may start a sound. These three are started now, so that they may sound later.
  const [live, bell, ding] = [new Audio(), new Audio(), new Audio()];
  const sounds = { alarm: alarm(), chime: chime() };                              // made now, so that they are there when needed
  if (navigator.audioSession) navigator.audioSession.type = 'playback';           // iPhone: also when the switch is on silent
  for (const a of [live, bell, ding]) { a.setAttribute('playsinline', ''); a.src = nothing(); a.loop = true; a.play().catch(() => {}); }
  document.body.append(live);
  memory.set('upstairs-room', 'listener');
  show('listener');
  invite('l-invite', 'bedroom');

  const ear = new Ear();
  const begun = Date.now();
  let beat = 0;
  let sound = 0;
  let last = { mic: true };
  let ok = 0;
  let ever = false;
  let playing = false;
  let size = 0;
  let hushed = false;
  let ringing = false;
  let away = 0;                            // since when nothing was heard
  let slept = 0;                           // the phone itself was asleep: since when
  let note = '';
  let noteUntil = 0;
  let tip = 0;                             // until then the note is only the advice from the start
  let ticked = Date.now();
  let lastNoise = 0;
  let heard = -1;                          // how much sound the player has taken, and when it last took some (its currentTime is only a clock)
  let movedAt = Date.now();
  let anew = 0;                            // when it was last started anew
  let moves = 0;                           // how often it was seen to move: a browser where it never does is not taken at its word
  let holes = [];                          // the last minute, twice a second: was there a hole in the sound?
  let broken = false;                      // too many of them
  let gone = false;                        // nothing at all is heard
  let swapped = 0;                         // when another bedroom phone took over
  const remember = (words, minutes = 15) => { tip = 0; note = words; noteUntil = Date.now() + minutes * 60000; };

  function play() {
    if (!live.srcObject) return;
    const now = Date.now();
    if ((live.error || (!live.paused && moves > 5 && now - movedAt > 3000)) && now - anew > 4000) { anew = now; live.srcObject = new MediaStream(live.srcObject.getTracks()); }     // it hangs: start it anew, and give it time
    live.play().then(() => { playing = true; $('again').hidden = true; }).catch(() => { playing = false; $('again').hidden = false; });
  }
  live.addEventListener('pause', () => { if (live.srcObject) { playing = false; setTimeout(play, 300); } });
  // This tap has to allow all of them, or the alarm would stay silent when it is needed.
  $('again').addEventListener('click', () => { for (const a of [bell, ding]) if (a.paused) a.play().catch(() => {}); play(); });

  const link = new Listener({
    sound(stream) {
      live.removeAttribute('src');
      live.loop = false;
      live.srcObject = stream;
      movedAt = Date.now();
      play();
    },
    state(what) {
      const now = Date.now();
      beat = now;
      last = what;
      const was = ear.noisy;
      size = ear.hear(what.level, now);
      if (ear.noisy && !was) {
        if (now - lastNoise > 60000) { ding.src = sounds.chime; ding.loop = false; ding.play().catch(() => {}); }
        navigator.vibrate?.([300, 150, 300]);
      }
      if (ear.noisy) lastNoise = now;
    },
    trouble() {},
    other() {                              // it may be the wrong room: that must not go by in the dark
      swapped = touched = Date.now();
      if (!ringing) { ding.src = sounds.chime; ding.loop = false; ding.play().catch(() => {}); }
      navigator.vibrate?.([300, 150, 300]);
    },
  });
  const line = await meet(key, (n) => link.heard(n), () => link.repeat(), globalThis.RELAYS || RELAYS);
  link.start(line);
  if (await mustAsk()) askForNetwork().then(() => { if (!beat) link.ask(); });

  // The one sound that must not fail. Twice a second it is looked at whether it really moves on; if it does not for two
  // seconds, the other player takes over, and so on.
  let ringer = bell;
  let at = -1;
  let still = 0;
  const sing = (player) => { player.src = sounds.alarm; player.loop = true; player.play().catch(() => {}); };
  function ring(on) {
    if (on !== ringing) {
      ringing = on;
      at = -1;
      still = 0;
      for (const a of [bell, ding]) a.pause();
      if (on) sing(ringer);
    }
    if (!on) return;
    still = ringer.paused || ringer.currentTime === at ? still + 1 : 0;
    at = ringer.currentTime;
    if (still >= 4) {
      ringer.pause();
      ringer = ringer === bell ? ding : bell;
      still = 0;
      sing(ringer);
    } else if (ringer.paused) ringer.play().catch(() => {});
  }
  $('hush').addEventListener('click', () => { hushed = true; });

  let turns = 0;
  setInterval(async () => {
    const now = Date.now();
    if (now - ticked > 6000 && ever) slept ||= ticked;
    ticked = now;
    stillOn();
    turns += 1;
    if (turns % 2 === 0 && await link.arrived()) sound = Date.now();

    if (!ever) {
      if (beat && sound && playing) { ever = true; ok = now; $('l-invite').replaceChildren(); help('l-help', false); remember('Turn up the volume, and keep this page on the screen: while you use another app there may be no sound and no alarm. If you hear a whistle, the two phones are too close together.', 3); tip = noteUntil; } else {
        const long = now - begun > 15000;
        const blocked = now - beat < 2000 && !playing;                           // the bedroom is there, but this phone wants another tap
        const stuck = !blocked && link.failed > 1;
        help('l-help', stuck, { other: link.kind, mine: link.mine, theirs: link.theirs, again() { if (!beat) link.ask(); } });
        say('l-word', blocked ? 'Found it' : stuck ? 'Blocked' : 'Looking for it');
        say('l-more', blocked ? 'One more tap, and you hear the bedroom.' : !line.up() && now - begun > 4000 ? 'No internet. The phones need it to find each other.'
          : stuck ? blockedWords(link.mine, link.theirs)
            : long ? 'Is this page open on the bedroom phone too, and did you tap the bedroom there?' : 'Open this page on the bedroom phone as well.');
        if (blocked || stuck) $('l-invite').replaceChildren();
        else link.again();
        return;
      }
    }

    if (link.played !== heard) { heard = link.played; movedAt = now; moves += 1; }
    const hangs = moves > 5 && now - movedAt > 3000;
    const c = check({ now, beat, sound, mic: last.mic, playing: playing && !live.paused && !live.error && !hangs, ok });
    if (c.why === 'mic' && last.deaf) { c.ok = Math.min(c.ok, beat - last.deaf); c.lost = now - c.ok >= LOST; }
    if (c.lost && !gone) hushed = false;   // hushed because the sound broke off, and now it is really gone: that is another alarm
    gone = c.lost;
    // Many short holes are as bad as a long one, but none of them alone would sound the alarm.
    holes = c.lost ? [] : [...holes, now - Math.min(beat, sound) > 2500].slice(-120);
    broken = !c.lost && holes.filter(Boolean).length > (broken ? 30 : 50);
    if (broken) c.lost = true;
    if (c.late && !away) away = c.ok;
    if (!c.late && (away || slept)) {
      const from = slept || away;
      if (now - from > LOST) ear.gap(now);
      if (slept) remember(`This phone was asleep from ${clock(slept)} to ${clock(now)} and played nothing. Keep this page open.`);
      else if (now - from > LOST) remember(clock(from) === clock(now) ? `Nothing was heard for ${Math.round((now - from) / 1000)} seconds at ${clock(now)}.` : `Nothing was heard from ${clock(from)} to ${clock(now)}.`);
      away = 0;
      slept = 0;
    }
    if (!c.late && !c.lost) hushed = false;
    ok = c.ok;
    if (c.why === 'silent') link.again();
    if (c.why === 'player') play();

    if (c.lost) {
      state('lost', '#c21f2c');
      say('l-word', 'Can’t hear it');
      say('l-more', broken ? 'The sound keeps breaking off: much of the last minute was not heard. The Wi-Fi may be too weak.' : c.why === 'mic' ? 'The microphone of the bedroom phone is off. Perhaps it has a call.'
        : c.why === 'player' ? 'This phone has stopped playing the sound.'
          : `Nothing from the bedroom phone since ${clock(ok)}. ${line.up() ? 'Go and look.' : 'This phone has no internet either.'}`);
      ring(!hushed);
      if (!hushed && turns % 4 === 0) navigator.vibrate?.([400, 200, 400]);
    } else {
      ring(false);
      state(ear.noisy ? 'noise' : 'quiet', ear.noisy ? '#ffb52e' : '#101536');
      say('l-word', ear.noisy ? 'Noise' : 'Quiet');
      say('l-more', c.late ? (c.why === 'silent' ? 'One moment, reconnecting' : 'One moment') : `For ${howLong(now - ear.since)}`);
    }
    $('hush').hidden = !(c.lost && !hushed);
    meter('l-meter', c.late ? 0 : size);

    const weak = last.battery && !last.battery.charging && last.battery.at <= 0.25;
    const words = [
      weak && `The bedroom phone is at ${Math.round(last.battery.at * 100)}%. Plug it in.`,
      last.hidden && !c.late && 'The page on the bedroom phone is not on its screen, and may stop. Open it there.',
      swapped && `The bedroom phone was started again at ${clock(swapped)}, or another phone took its place. Was it not you? Go and look.`,
      !c.lost && now < noteUntil && note,
      !mayStay && SLEEPS,
    ].filter(Boolean);
    $('l-note').hidden = !words.length;
    say('l-note', words.join('\n'));

    if (turns % 4 === 1) {
      $('trace').hidden = false;
      $('bars').innerHTML = ear.picture(now).map((v, i) => (v === null ? '' : `<rect x="${i * 10 + 1}" width="8" y="${(97 - v * 97).toFixed(1)}" height="${(3 + v * 97).toFixed(1)}"/>`)).join('');
    }
    // The dark screen tells everything that is wrong as well, only not the advice from the start.
    shade(!c.late && !c.lost && !ear.noisy, 'Quiet', words.filter((w) => w !== note || now > tip).join(' ') || `For ${howLong(now - ear.since)}`, size);
  }, 500);
}

function begin(what) {
  let busy = false;
  return async () => {
    if (busy) return;
    busy = true;
    $('problem').hidden = true;
    try { await what(); } catch {
      document.body.dataset.page = 'start';
      $('problem').hidden = false;
      say('problem', 'This browser cannot do it. Try Safari on an iPhone, or Chrome on another phone, with its latest update.');
    }
    busy = false;
  };
}
$('be-bedroom').addEventListener('click', begin(beBedroom));
$('be-listener').addEventListener('click', begin(beListener));

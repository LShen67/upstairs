// An evening with two phones, in a real browser: pairing, quiet, crying, and everything that can go wrong.
// Needs Playwright with Chromium, and "npm install". Run: node tests/evening.cjs [scene ...]     SHOTS=<folder> keeps pictures
'use strict';
const { chromium } = require('playwright');
const { WebSocketServer } = require('ws');
const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let failed = 0;
const check = (scene, name, ok, more) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${scene}: ${name}${more === undefined || more === '' ? '' : `   [${more}]`}`);
};
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** A small relay: passes every note on to all who asked for its place. on(false) pulls the plug. */
function relay(server) {
  const at = new Map();
  const wss = new WebSocketServer({ noServer: true });
  let on = true;
  let deaf = new WeakSet();
  const seen = [];
  server.on('upgrade', (q, socket, head) => {
    if (!on) { socket.destroy(); return; }
    wss.handleUpgrade(q, socket, head, (ws) => {
      ws.on('message', (m) => {
        if (deaf.has(ws)) return;
        const [what, a, b] = JSON.parse(m);
        if (what === 'REQ') { at.set(ws, [a, b['#x'][0]]); ws.send(JSON.stringify(['EOSE', a])); }
        if (what === 'EVENT') { seen.push(a); for (const [other, [sub, place]] of at) if (place === a.tags[0][1]) other.send(JSON.stringify(['EVENT', sub, a])); }
      });
      ws.on('close', () => at.delete(ws));
    });
  });
  /** The connections there are now go dead without a word, as after a change of Wi-Fi. New ones work. */
  const dead = () => { for (const ws of wss.clients) { deaf.add(ws); at.delete(ws); } };
  return { seen, dead, on(yes) { on = yes; if (!yes) for (const ws of wss.clients) ws.terminate(); } };
}

async function world() {
  const server = http.createServer((q, r) => {
    const file = path.join(ROOT, path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    // The relay of the test has no certificate; the page itself only ever talks to relays that have one.
    r.end(file.endsWith('index.html') ? fs.readFileSync(file, 'utf8').replace(' wss:;', ' wss: ws:;') : fs.readFileSync(file));
  });
  const post = relay(server);
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return { post, port: server.address().port, base: `http://127.0.0.1:${server.address().port}/`, end: () => server.close() };
}

/** Twenty seconds of a bedroom as a sound file: ten of quiet, eight of crying, two of quiet. The browser takes it for its microphone. */
function recording() {
  const rate = 48000; const n = rate * 20;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const at = i / rate;
    const cry = at >= 10 && at < 18 && (at % 1.6) < 1.1 ? 0.35 * Math.sin(2 * Math.PI * 450 * at) : 0;
    out.writeInt16LE(Math.round(((Math.random() * 2 - 1) * 0.004 + cry) * 32767), 44 + i * 2);
  }
  const file = path.join(require('os').tmpdir(), `bedroom-${process.pid}.wav`);
  fs.writeFileSync(file, out);
  return file;
}

if (require.main !== module) module.exports = { world, wait };
else (async () => {
  const wav = recording();
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=user-gesture-required'] });

  /** A phone. room: its microphone hears a made-up room; window.cry(true) starts the crying, window.dead(true) takes the microphone away. */
  async function phone(w, scene, { room = false, allow = true, look = {} } = {}) {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, locale: 'en-GB', timezoneId: 'Europe/London', permissions: allow ? ['microphone', 'screen-wake-lock'] : ['screen-wake-lock'], ...look });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.wrong = [];
    page.on('pageerror', (e) => page.wrong.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket/.test(m.text())) page.wrong.push(m.text()); });
    await page.addInitScript(([port, made, may]) => {
      globalThis.RELAYS = [`ws://127.0.0.1:${port}/a`, `ws://127.0.0.1:${port}/b`];
      window.pcs = [];
      window.RTCPeerConnection = class extends RTCPeerConnection { constructor(c) { super(c); window.pcs.push(this); } };
      window.audios = [];
      window.Audio = class extends Audio { constructor(...a) { super(...a); window.audios.push(this); } };
      window.buzz = [];
      navigator.vibrate = (p) => { window.buzz.push(p); return true; };
      if (!may) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };
      if (made) {
        let c = null; let voice; let hiss; let gone = false;
        navigator.mediaDevices.getUserMedia = async () => {
          c = new AudioContext(); await c.resume();
          const out = c.createMediaStreamDestination();
          const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
          noise.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() * 2 - 1; });
          const n = c.createBufferSource(); n.buffer = noise; n.loop = true; hiss = c.createGain(); hiss.gain.value = gone ? 0 : 0.002; if (gone === 'crackle') { hiss.gain.setValueAtTime(0.002, c.currentTime); hiss.gain.setValueAtTime(0, c.currentTime + 1.1); } if (gone === 'sputter') { hiss.gain.setValueAtTime(0.002, c.currentTime); hiss.gain.setValueAtTime(0, c.currentTime + 4); } n.connect(hiss).connect(out); n.start(); if (gone === 'frozen') { const k = c.createConstantSource(); k.offset.value = 0.00011; k.connect(out); k.start(); }
          const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 450; voice = c.createGain(); voice.gain.value = 0; o.connect(voice).connect(out); o.start();
          return out.stream;
        };
        window.cry = (yes) => {
          voice.gain.cancelScheduledValues(0);
          voice.gain.setValueAtTime(0, c.currentTime);
          if (yes) for (let t = 0; t < 60; t += 1.6) { voice.gain.setValueAtTime(0.3, c.currentTime + t); voice.gain.setValueAtTime(0, c.currentTime + t + 1.1); }
        };
        window.dead = (yes) => { gone = yes; hiss.gain.value = yes ? 0 : 0.002; };
      }
    }, [w.port, room, allow]);
    page.words = (id) => page.evaluate((i) => document.getElementById(i).innerText.replace(/\s+/g, ' ').trim(), id);
    page.is = async (id, pattern, ms = 8000) => {
      const t = Date.now();
      while (Date.now() - t < ms) { if (pattern.test(await page.words(id))) return Date.now() - t || 1; await wait(100); }
      return 0;
    };
    page.energy = () => page.evaluate(async () => { let e = 0; for (const p of window.pcs) (await p.getStats()).forEach((s) => { if (s.type === 'inbound-rtp') e = s.totalAudioEnergy; }); return e; });
    page.ringing = async (ms = 0) => {
      const now = () => page.evaluate(() => window.audios.slice(1).some((a) => !a.paused && a.duration > 1.5 && a.currentTime > 0));
      for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (await now()) return true;
      return now();
    };
    page.shot = async (name) => { if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); } };
    page.scene = scene;
    return page;
  }
  /** Both phones, connected. */
  async function pair(w, scene, look) {
    const up = await phone(w, scene, { room: true });
    await up.goto(w.base);
    await up.click('#be-bedroom');
    await up.is('b-word', /Ready/);
    const down = await phone(w, scene, { look });
    await down.goto(up.url().replace(/$/, '&room=listener'));
    await down.click('#be-listener');
    return { up, down, took: await down.is('l-word', /Quiet/, 12000) };
  }

  const scenes = {
    async stranger(w, s) {
      const { up, down } = await pair(w, s);
      const third = await phone(w, s, { room: true });
      await third.goto(up.url());
      await third.click('#be-bedroom');
      await third.is('b-word', /Ready|Listening/);
      await wait(6000);
      check(s, 'another phone that taps "In the bedroom" does not take over', /Listening/.test(await up.words('b-word')) && !/Listening/.test(await third.words('b-word')), `${await up.words('b-word')} / ${await third.words('b-word')}`);
      await up.evaluate(() => window.cry(true));
      check(s, 'and the right room is still heard', !!(await down.is('l-word', /Noise/, 8000)));
      await up.close();
      check(s, 'when the bedroom phone is gone the other one is heard, and that is said', !!(await down.is('l-note', /another phone took its place/, 25000)), await down.words('l-note'));
      return [down, third];
    },
    async breaking(w, s) {                    // takes a minute and a half
      const { up, down } = await pair(w, s);
      await wait(3000);
      // Eight and a half seconds of nothing, two and a half of sound, again and again: no hole alone is long enough for the alarm.
      await up.evaluate(() => {                 // on every connection: a new one must not bring the sound back in the middle of a hole
        const real = window.pcs.at(-1).getSenders()[0].track, start = performance.now();
        setInterval(() => { const hole = (performance.now() - start) % 11000 < 8500; for (const p of window.pcs) for (const s of p.getSenders()) if (p.signalingState !== 'closed' && !!s.track === hole) s.replaceTrack(hole ? null : real).catch(() => {}); }, 100);
      });
      check(s, 'sound that keeps breaking off rings in the end', !!(await down.is('l-more', /keeps breaking off/, 80000)) && await down.ringing(3000), await down.words('l-more'));
      await down.click('#hush');
      await wait(1200);
      check(s, 'and can be hushed', !(await down.ringing(4000)));
      await up.close();
      const t = Date.now();
      check(s, 'then the bedroom phone dies: the alarm sounds all the same', await down.ringing(20000), `after ${Math.round((Date.now() - t) / 1000)} s`);
      return [down];
    },
    async replaced(w, s) {
      const { up, down } = await pair(w, s);
      await up.evaluate(() => { window.dead(true); });
      check(s, 'a dead microphone raises the alarm', !!(await down.is('l-more', /microphone of the bedroom phone/, 20000)));
      const fresh = await phone(w, s, { room: true });
      await fresh.goto(up.url());
      await fresh.click('#be-bedroom');
      check(s, 'another phone in its place is heard at once', !!(await down.is('l-word', /Quiet/, 12000)), await down.words('l-note'));
      return [up, down, fresh];
    },
    async hangs(w, s) {
      const { down } = await pair(w, s);
      await wait(6500);
      await wait(3000);
      // A player that takes no more sound. Its currentTime is only a clock and goes on (WebKit and Chromium), so the page has to look at what was played.
      await down.evaluate(() => { const get = RTCPeerConnection.prototype.getStats; window.held = true; RTCPeerConnection.prototype.getStats = async function () { return new Map([...await get.call(this)].map(([k, v]) => [k, v.type === 'inbound-rtp' && window.held ? { ...v, totalSamplesDuration: 7 } : v])); }; });
      check(s, 'a player that stands still is not called quiet for long', !!(await down.is('l-word', /hear it/, 16000)) && /stopped playing/.test(await down.words('l-more')), await down.words('l-more'));
      check(s, 'and the alarm sounds', await down.ringing(3000));
      await down.evaluate(() => { window.held = false; });
      check(s, 'it is quiet again once it plays', !!(await down.is('l-word', /Quiet/, 9000)));
      const other = await phone(w, s);
      await other.addInitScript(() => { const get = RTCPeerConnection.prototype.getStats; RTCPeerConnection.prototype.getStats = async function () { return new Map([...await get.call(this)].map(([k, v]) => { const { totalSamplesDuration, ...rest } = v; return [k, rest]; })); }; });
      await other.goto(down.url());
      await other.click('#be-listener');
      check(s, 'in a browser that does not tell how much was played, there is no false alarm', !!(await other.is('l-word', /Quiet/, 12000)) && !(await other.is('l-word', /hear it/, 15000)));
      return [down, other];
    },
    async pairing(w, s) {
      const up = await phone(w, s, { room: true });
      await up.goto(w.base);
      await up.shot('1-start');
      await up.click('#be-bedroom');
      check(s, 'the bedroom phone is ready and shows a code', !!(await up.is('b-word', /Ready/)) && await up.isVisible('#b-invite .qr svg'));
      await up.shot('2-bedroom-code');
      const link = await up.evaluate(async () => {
        const { decodeQR } = await import('/node_modules/qr/decode.js');
        const img = new Image(); img.src = `data:image/svg+xml,${encodeURIComponent(document.querySelector('.qr svg').outerHTML.replace('<svg', '<svg width="400" height="400"'))}`; await img.decode();
        const c = document.createElement('canvas'); c.width = c.height = 480; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 480); x.drawImage(img, 40, 40, 400, 400);
        return decodeQR(x.getImageData(0, 0, 480, 480));
      });
      check(s, 'the code is the link for the other room', link === `${up.url()}&room=listener`, link.replace(/k=.*?&/, 'k=…&'));
      const down = await phone(w, s);
      await down.goto(link);
      check(s, 'the other phone is told what to tap', /outlined/.test(await down.words('ask')) && await down.locator('#be-listener.last').count() === 1);
      await down.shot('3-scanned');
      const t = Date.now();
      await down.click('#be-listener');
      check(s, 'one tap and it is quiet', !!(await down.is('l-word', /Quiet/, 12000)), `${Date.now() - t} ms`);
      check(s, 'the bedroom phone says that it is heard, and the code is gone', !!(await up.is('b-word', /^Listening$/)) && !(await up.isVisible('#b-invite .qr')));
      const e = await down.energy();
      await wait(2000);
      check(s, 'real sound arrives and is played', (await down.energy()) > e && await down.evaluate(() => !window.audios[0].paused && !!window.audios[0].srcObject));
      await down.shot('4-quiet');
      await up.shot('5-bedroom');
      const before = await down.energy();
      const c = Date.now();
      await up.evaluate(() => window.cry(true));
      check(s, 'crying turns the screen into a lamp', !!(await down.is('l-word', /Noise/, 6000)), `after ${Date.now() - c} ms`);
      await wait(3000);
      check(s, 'and is heard', (await down.energy()) > before * 5, `${before.toExponential(1)} -> ${(await down.energy()).toExponential(1)}`);
      check(s, 'the phone buzzes', (await down.evaluate(() => window.buzz.length)) > 0);
      await down.shot('6-noise');
      await up.evaluate(() => window.cry(false));
      check(s, 'and it is quiet again afterwards', !!(await down.is('l-word', /Quiet/, 9000)));
      check(s, 'nothing readable went through the relay', w.post.seen.length > 2 && !w.post.seen.some((n) => /v=0|sdp|hello|offer/.test(JSON.stringify(n))) && !w.post.seen.some((n) => JSON.stringify(n).includes(link.match(/k=([^&]+)/)[1])));
      return [up, down];
    },

    async lost(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      const link = up.url();
      const t = Date.now();
      await up.close();
      check(s, 'soon it says that something is wrong', !!(await down.is('l-more', /reconnecting/, 6500)), `${Date.now() - t} ms`);
      check(s, 'then comes the alarm', !!(await down.is('l-word', /Can.t hear it/, 9000)) && await down.ringing(1000), `after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      await down.shot('7-lost');
      await down.click('#hush');
      await wait(900);
      check(s, 'the alarm can be stopped, but the screen stays red', !(await down.ringing()) && /Can.t/.test(await down.words('l-word')));
      const again = await phone(w, s, { room: true });
      await again.goto(link);
      await again.click('#be-bedroom');
      const b = Date.now();
      check(s, 'when the bedroom phone is back, so is the sound, by itself', !!(await down.is('l-word', /Quiet/, 12000)), `${Date.now() - b} ms`);
      check(s, 'and it says what was missed', /Nothing was heard (from \d\d:\d\d to|for \d+ seconds at) \d\d:\d\d/.test(await down.words('l-note')), await down.words('l-note'));
      await again.close();
      check(s, 'the alarm is armed again', !!(await down.is('l-word', /Can.t hear it/, 16000)) && await down.ringing(1000));
      return [down];
    },

    async microphone(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await up.evaluate(() => window.dead(true));
      const t = Date.now();
      check(s, 'a microphone that a call took away raises the alarm too', !!(await down.is('l-more', /microphone of the bedroom phone/, 22000)) && await down.ringing(1000), `after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      await up.evaluate(() => window.dead(false));
      check(s, 'and it goes on when the microphone is back', !!(await down.is('l-word', /Quiet/, 20000)) && !(await down.ringing()));
      return [up, down];
    },

    async crackle(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await up.evaluate(() => window.dead('crackle'));                             // dead, but every time it is asked for again it crackles for a moment
      const t = Date.now();
      check(s, 'a dead microphone that only crackles raises the alarm as well', !!(await down.is('l-more', /microphone of the bedroom phone/, 24000)) && await down.ringing(1000), `after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      return [up, down];
    },

    async sputter(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await up.evaluate(() => window.dead('sputter'));                             // each time it is asked for again: four seconds of sound, then nothing
      const t = Date.now();
      check(s, 'a microphone that keeps failing raises the alarm', !!(await down.is('l-more', /microphone of the bedroom phone/, 38000)) && await down.ringing(1000), `after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      await up.evaluate(() => window.dead(false));
      check(s, 'and when it works again, it is trusted after a while', !!(await down.is('l-word', /Quiet/, 25000)));
      return [up, down];
    },

    async frozen(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await up.evaluate(() => window.dead('frozen'));                              // the same tiny number for ever, as a simulated Android phone gives it
      const t = Date.now();
      check(s, 'a microphone that is frozen raises the alarm as well', !!(await down.is('l-more', /microphone of the bedroom phone/, 24000)) && await down.ringing(1000), `after ${((Date.now() - t) / 1000).toFixed(1)} s`);
      return [up, down];
    },

    async mute(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await down.evaluate(() => { const bell = window.audios[1]; bell.pause(); bell.play = () => new Promise(() => {}); });       // a player that hangs
      await up.close();
      await down.is('l-word', /Can.t hear it/, 16000);
      const t = Date.now();
      check(s, 'when the player of the alarm hangs, another one sounds it', await down.ringing(5000), `${Date.now() - t} ms later`);
      await down.click('#hush');
      await wait(900);
      check(s, 'and it can be stopped as well', !(await down.ringing()));
      return [down];
    },

    async relays(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      w.post.on(false);
      await wait(14000);
      check(s, 'once connected, the relays are not needed', /Quiet/.test(await down.words('l-word')) && !(await down.ringing()));
      w.post.on(true);
      await wait(9000);
      await down.reload();
      check(s, 'a page that was loaded anew says that it stopped', /It stopped at \d\d:\d\d/.test(await down.words('ask')), await down.words('ask'));
      await down.shot('12-stopped');
      await down.click('#be-listener');
      check(s, 'a listening phone that starts again connects again', !!(await down.is('l-word', /Quiet/, 20000)));
      const two = await phone(w, s);
      await two.goto(down.url());
      await two.click('#be-listener');
      check(s, 'a second phone can listen as well', !!(await two.is('l-word', /Quiet/, 12000)) && /Quiet/.test(await down.words('l-word')));
      return [up, down, two];
    },

    async strangers(w, s) {
      const up = await phone(w, s, { room: true });
      await up.goto(w.base);
      await up.click('#be-bedroom');
      const other = await phone(w, s);
      await other.goto(w.base);
      await other.click('#be-listener');
      await wait(9000);
      check(s, 'a phone without the link hears nothing', /Looking/.test(await other.words('l-word')) && !(await other.evaluate(() => window.pcs.length)));
      check(s, 'there is no alarm before it ever worked', !(await other.ringing()));
      await other.shot('8-looking');
      const no = await phone(w, s, { allow: false });
      await no.goto(w.base);
      await no.click('#be-bedroom');
      check(s, 'without permission for the microphone it says what to do', /allow the microphone/i.test(await no.words('problem')) && await no.isVisible('#start'));
      return [up, other, no];
    },

    async night(w, s) {
      const { up, down, took } = await pair(w, s, { viewport: { width: 320, height: 568 } });
      check(s, 'connected on a small phone', took);
      await down.shot('9-small');
      await wait(31500);
      check(s, 'after half a minute both screens go dark', await down.isVisible('#shade') && await up.isVisible('#shade'));
      await down.shot('10-dark');
      check(s, 'but stay on', await down.evaluate(async () => { try { const l = await navigator.wakeLock.request('screen'); return !l.released; } catch (e) { return e.message; } }) === true);
      await up.evaluate(() => window.cry(true));
      check(s, 'noise lights it up again', !!(await down.is('l-word', /Noise/, 6000)) && !(await down.isVisible('#shade')));
      await up.evaluate(() => window.cry(false));
      check(s, 'a tap lights up the bedroom phone', await up.locator('#shade').tap().then(() => up.isHidden('#shade')));
      return [up, down];
    },

    async blocked(w, s) {
      const up = await phone(w, s, { room: true });
      await up.goto(w.base);
      await up.click('#be-bedroom');
      const down = await phone(w, s);
      await down.goto(`${up.url()}&room=listener`);
      await down.evaluate(() => {          // like an iPhone: each player has to be started by a tap once, or it never plays
        const play = HTMLMediaElement.prototype.play; const may = new WeakSet(); let tap = false;
        addEventListener('pointerdown', () => { tap = true; setTimeout(() => { tap = false; }, 300); }, true);
        HTMLMediaElement.prototype.play = function () { if (tap) may.add(this); return may.has(this) ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError')); };
        document.getElementById('be-listener').click();
      });
      check(s, 'when the browser wants another tap, it says so', !!(await down.is('l-word', /Found it/, 12000)) && await down.isVisible('#again'), await down.words('l-more'));
      await down.shot('11-blocked');
      await down.click('#again');
      check(s, 'and then it plays', !!(await down.is('l-word', /Quiet/, 5000)) && await down.isHidden('#again'));
      await up.close();
      check(s, 'and the alarm may sound as well', !!(await down.is('l-word', /Can.t hear it/, 16000)) && await down.ringing(1000));
      return [down];
    },

    async dark(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await wait(31000);
      check(s, 'dark', await down.isVisible('#shade'));
      const stop = await down.locator('#listener .stop').boundingBox();
      const finger = await down.context().newCDPSession(down);
      const press = async (ms) => {        // a finger right above "Stop"
        await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: stop.x + 100, y: stop.y + 20 }] });
        await wait(ms);
        await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await down.evaluate(() => { window.here = true; });
      await press(620);
      await press(40);                     // and an impatient second one
      await wait(500);
      const here = () => down.evaluate(() => window.here === true && document.body.dataset.page === 'listener').catch(() => false);
      check(s, 'a tap in the dark never stops the monitor', await here() && /Quiet/.test(await down.words('l-word')));
      check(s, 'it only lights up the screen', await down.isHidden('#shade'));
      await wait(700);
      await press(40);
      await wait(700);
      check(s, 'after that, "Stop" stops', !(await here()) && await down.isVisible('#start') && /Where will/.test(await down.words('ask')), await down.words('ask'));
      return [up, down];
    },

    async asleep(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      await down.evaluate(() => { for (const t = Date.now(); Date.now() - t < 7500;); });      // the whole page stands still
      check(s, 'after a sleep it says so, and why', !!(await down.is('l-note', /asleep from/, 6000)) && /Quiet/.test(await down.words('l-word')), await down.words('l-note'));
      return [up, down];
    },

    async deaf(w, s) {
      const { up, down, took } = await pair(w, s);
      check(s, 'connected', took);
      const link = up.url();
      w.post.dead();                       // both phones believe that they still have the internet
      await up.close();
      await down.is('l-word', /Can.t hear it/, 16000);
      const again = await phone(w, s, { room: true });
      await again.goto(link);
      await again.click('#be-bedroom');
      check(s, 'a phone whose internet died without a word finds the bedroom again', !!(await down.is('l-word', /Quiet/, 24000)));
      return [again, down];
    },

    async stubborn(w, s) {
      // This pretend microphone beeps once a second, but gives nothing without echo cancelling: as some phones may do.
      const own = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
      const make = async () => {
        const p = await (await own.newContext({ viewport: { width: 390, height: 780 }, permissions: ['microphone', 'screen-wake-lock'] })).newPage();
        await p.addInitScript((port) => { globalThis.RELAYS = [`ws://127.0.0.1:${port}/a`]; }, w.port);
        return p;
      };
      const words = (p, id) => p.evaluate((i) => document.getElementById(i).innerText, id);
      const up = await make();
      await up.goto(w.base);
      await up.click('#be-bedroom');
      const down = await make();
      await down.goto(`${up.url()}&room=listener`);
      await down.click('#be-listener');
      await wait(9000);
      const said = new Set();
      for (const t = Date.now(); Date.now() - t < 20000; await wait(250)) { said.add(await words(down, 'l-word')); said.add(await words(up, 'b-word')); }
      check(s, 'a microphone that gives nothing one way is tried the other way, before there is an alarm', !said.has('No sound') && !said.has('Can’t hear it') && said.has('Listening'), [...said].join(', '));
      await own.close();
      return [];
    },

    async walled(w, s) {
      // A Pixel with Android 17 listens to an iPhone with Chrome. They find each other, but nothing gets through until Chrome may reach devices at home.
      const wall = (p) => p.addInitScript(() => {
        const set = RTCPeerConnection.prototype.setRemoteDescription;
        RTCPeerConnection.prototype.setRemoteDescription = function (d) { return set.call(this, window.gate ? d : { type: d.type, sdp: d.sdp.replace(/a=candidate:.*\r\n/g, '') }); };
        window.wanted = [];
        const get = window.fetch;
        window.fetch = (u, o) => { if (!String(u).startsWith('http://192.168.')) return get(u, o); window.wanted.push(o); return new Promise((done, no) => { setTimeout(() => no(new TypeError('nobody there')), 800); }); };
        navigator.permissions.query = async ({ name }) => { if (!/local-network/.test(name)) throw new TypeError(name); return { state: 'prompt' }; };
      });
      const up = await phone(w, s, { room: true, look: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1' } });
      await wall(up);
      await up.goto(w.base);
      await up.click('#be-bedroom');
      const down = await phone(w, s, { look: { userAgent: 'Mozilla/5.0 (Linux; Android 17; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' } });
      await wall(down);
      await down.goto(`${up.url()}&room=listener`);
      await down.click('#be-listener');
      await wait(1500);
      const asked = () => down.evaluate(() => window.wanted.filter((o) => o.targetAddressSpace === 'local').length);
      check(s, 'on Android 17 it asks for the way to devices at home at once', (await asked()) === 1, await asked());
      check(s, 'a phone that keeps silent is called by its name, not the Wi-Fi', !!(await down.is('l-word', /Blocked/, 45000)) && /same Wi-Fi|found each other/.test(await down.words('l-more')) && !/different/.test(await down.words('l-more')), await down.words('l-more'));
      const help = await down.words('l-help');
      check(s, 'with a button, and what to do on both phones', /Let this phone connect/.test(help) && /Nearby devices/.test(help) && /Local Network: switch this browser on/.test(help), help);
      await down.shot('13-blocked');
      check(s, 'the bedroom phone says it too', !!(await up.is('b-word', /Blocked/, 9000)) && /Local Network/.test(await up.words('b-help')) && !(await up.isVisible('#b-help .let')), await up.words('b-help'));
      await up.shot('14-blocked-bedroom');
      await up.evaluate(() => { window.gate = true; });
      await down.evaluate(() => { window.gate = true; });
      await down.click('#l-help .let');
      check(s, 'the button asks again, and then it connects', (await asked()) === 2 && !!(await down.is('l-word', /Quiet/, 30000)) && await down.isHidden('#l-help') && !!(await up.is('b-word', /^Listening$/)) && await up.isHidden('#b-help'));
      return [up, down];
    },

    async offline(w, s) {
      w.post.on(false);
      const down = await phone(w, s);
      await down.goto(w.base);
      await down.click('#be-listener');
      check(s, 'without internet it says so', !!(await down.is('l-more', /No internet/, 9000)));
      const up = await phone(w, s);                         // a microphone of the browser, not one made in the page
      await up.goto(down.url());
      await up.click('#be-bedroom');
      await wait(1500);
      w.post.on(true);
      check(s, 'and connects when the internet is there, with a real microphone', !!(await down.is('l-word', /Quiet|Noise/, 25000)), await down.words('l-word'));
      const said = new Set();
      let rang = false;
      for (const t = Date.now(); Date.now() - t < 32000; await wait(300)) { said.add(await down.words('l-word')); rang = rang || await down.ringing(); }
      check(s, 'a real microphone gives quiet, noise and quiet again, and no false alarm', said.has('Quiet') && said.has('Noise') && said.size === 2 && !rang, [...said].join(', '));
      return [up, down];
    },
  };

  const chosen = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(scenes);
  await Promise.all(chosen.map(async (s) => {
    const w = await world();
    let pages = [];
    try { pages = await scenes[s](w, s); } catch (err) { check(s, `came to a stop: ${err.message.split('\n')[0]}`, false); }
    for (const p of pages) {
      check(s, 'fits, and no errors', !p.wrong.length && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p.wrong.join(' | '));
    }
    w.end();
  }));
  await browser.close();
  fs.unlinkSync(wav);
  console.log(failed ? `${failed} FAILED` : 'All passed');
  process.exit(failed ? 1 : 0);
})();

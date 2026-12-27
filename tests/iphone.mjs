// Safari on a simulated iPhone listens to a bedroom that is played by Chromium on the same Mac.
// Needs a Mac with Xcode, a booted iPhone (IPHONE=<its id>) and Playwright. See .github/workflows/iphone.yml
import { execFile, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { world, wait } = require('./evening.cjs');
const { chromium } = require('playwright');
let failed = 0;
const check = (name, ok, more) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more === undefined || more === '' ? '' : `   [${more}]`}`);
};
/** Something for the simulated iPhone. Never waits in a way that stops the web server in this same program. */
const phone = (...args) => new Promise((done) => { execFile('xcrun', ['simctl', ...args], { timeout: 60000 }, (err) => done(!err)); });
const shot = (name) => { mkdirSync('shots', { recursive: true }); return phone('io', process.env.IPHONE, 'screenshot', `shots/${name}.png`); };

const PORT = 4567;
const driver = spawn('safaridriver', ['-p', String(PORT)], { stdio: 'inherit' });
async function ask(method, path, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(path === '/session' ? 90000 : 30000) });
  const { value } = await r.json();
  if (value && value.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

const w = await world();
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let session = null;
try {
  await wait(1500);
  // The very first start of Safari takes longer than the driver waits, so it is started before, and asked more than once.
  await phone('spawn', process.env.IPHONE, 'defaults', 'write', 'com.apple.mobilesafari', 'com.apple.TipKit.HideAllTips', '-bool', 'YES');
  await phone('launch', process.env.IPHONE, 'com.apple.mobilesafari', '-com.apple.TipKit.HideAllTips', '1');
  await wait(20000);
  await shot('0-safari');
  const wanted = { capabilities: { alwaysMatch: { browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': process.env.IPHONE } } };
  let made = null;
  for (let i = 1; !made; i += 1) {
    try { made = await ask('POST', '/session', wanted); } catch (err) { console.log(`try ${i}: ${err.message.slice(0, 200)}`); if (i === 4) throw err; await wait(5000); }
  }
  session = `/session/${made.sessionId}`;
  console.log('Safari', made.capabilities.browserVersion, made.capabilities['safari:deviceName'] || '', made.capabilities['safari:platformVersion'] || '');
  const run = async (script) => {
    const said = await ask('POST', `${session}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (async () => { ${script} })().then(done, (e) => done('ERROR ' + e.message));`, args: [] });
    if (typeof said === 'string' && said.startsWith('ERROR')) throw new Error(`in the page: ${said}`);
    return said;
  };
  const words = (id) => run('return document.getElementById(arguments_0).innerText.replace(/\\s+/g, " ").trim();'.replace('arguments_0', JSON.stringify(id)));
  const until = async (id, pattern, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (pattern.test(await words(id))) return Date.now() - t || 1; await wait(200); } return 0; };
  const click = async (css) => { const e = await ask('POST', `${session}/element`, { using: 'css selector', value: css }); await ask('POST', `${session}/element/${Object.values(e)[0]}/click`, {}); };

  // the bedroom: Chromium with a room I can fill with crying
  const context = await browser.newContext({ permissions: ['microphone'] });
  const up = await context.newPage();
  await up.addInitScript((port) => {
    globalThis.RELAYS = [`ws://localhost:${port}/a`];
    let c; let voice;
    navigator.mediaDevices.getUserMedia = async () => {
      c = new AudioContext(); await c.resume();
      const out = c.createMediaStreamDestination();
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); b.getChannelData(0).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * 0.002; });
      const n = c.createBufferSource(); n.buffer = b; n.loop = true; n.connect(out); n.start();
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 450; voice = c.createGain(); voice.gain.value = 0; o.connect(voice).connect(out); o.start();
      return out.stream;
    };
    window.cry = (yes) => { voice.gain.cancelScheduledValues(0); voice.gain.setValueAtTime(0, c.currentTime); if (yes) for (let t = 0; t < 60; t += 1.6) { voice.gain.setValueAtTime(0.3, c.currentTime + t); voice.gain.setValueAtTime(0, c.currentTime + t + 1.1); } };
  }, w.port);
  await up.goto(`http://localhost:${w.port}/`);
  await up.click('#be-bedroom');
  await up.waitForSelector('#b-invite .qr svg');

  // The page reads the address of the relay only when a room is tapped, so there is time to give it the one of the test.
  await ask('POST', `${session}/url`, { url: `${up.url()}&room=listener` });
  await wait(1500);
  check('the page opens in Safari on the iPhone', /outlined/.test(await words('ask')), await words('ask'));
  await shot('1-start');
  await run(`globalThis.RELAYS = ['ws://localhost:${w.port}/a']; window.seen = [];
    addEventListener('error', (e) => seen.push('error: ' + e.message)); addEventListener('unhandledrejection', (e) => seen.push('error: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
    addEventListener('click', (e) => seen.push('tap on ' + (e.target.closest('[id]') || e.target).id), true);
    const R = RTCPeerConnection; window.pcs = []; window.steps = []; const t0 = performance.now(); const step = (w) => steps.push(Math.round(performance.now() - t0) + ' ' + w); window.RTCPeerConnection = function (c) { const p = new R(c); window.pcs.push(p); step('new'); for (const k of ['connectionState', 'iceGatheringState', 'signalingState']) p.addEventListener(k.toLowerCase() + 'change', () => step(p[k])); p.addEventListener('icecandidate', (e) => { if (e.candidate) step('address ' + e.candidate.candidate.split(' ').slice(2, 5).join(' ').replace(/[0-9a-f-]{30,}/, 'x')); }); return p; };
    const A = Audio; window.audios = []; window.Audio = function () { const a = new A(); window.audios.push(a); return a; }; return 1;`);
  // Safari's own tips lie on top at first. One tap beside them closes them; then the corner of the room that they do not cover.
  const tap = async (css, dx, dy) => {
    const e = await ask('POST', `${session}/element`, { using: 'css selector', value: css });
    await ask('POST', `${session}/actions`, { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, origin: e, x: dx, y: dy }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }] });
  };
  const started = async () => (await run('return document.body.dataset.page;')) === 'listener';
  // First without a finger: the page has to work whatever the pretend finger does.
  await run('document.getElementById("be-listener").click(); return 1;');
  check('the page starts and answers', await started());
  const found = await until('l-word', /Quiet|Found it/, 45000);
  check('it finds the bedroom phone and connects', found, `${await words('l-word')} / ${await words('l-more')} after ${found} ms`);
  console.log('seen in the connection:', JSON.stringify(await run('return steps;')), 'bedroom:', await up.evaluate(() => document.getElementById('b-word').textContent));
  await shot('1b-found');
  if (/Found it/.test(await words('l-word'))) {
    // Safari plays only after a touch or a key. The Enter key of a keyboard is the surest one here.
    console.log('seen in the page: Safari wants a tap before it plays, as it should');
    const e = await ask('POST', `${session}/element`, { using: 'css selector', value: '#again' });
    await ask('POST', `${session}/element/${Object.values(e)[0]}/value`, { text: '\uE007' }).catch((err) => console.log('tap:', err.message.slice(0, 160)));
    await wait(1500);
    console.log('seen in the page:', JSON.stringify(await run('return seen;')));
  }
  check('it hears the bedroom', await until('l-word', /Quiet/, 20000), `${await words('l-word')} / ${await words('l-more')}`);
  const energy = () => run('let e = 0, n = 0; for (const p of window.pcs) (await p.getStats()).forEach((s) => { if (s.type === "inbound-rtp") { e = s.totalAudioEnergy || 0; n = s.packetsReceived; } }); return [e, n];');
  const a = await energy();
  await wait(3000);
  const b = await energy();
  check('sound arrives all the time', b[1] - a[1] > 80, `${b[1] - a[1]} packets in about 3 seconds`);
  check('and Safari plays it', await run('return !window.audios[0].paused && !window.audios[0].muted && window.audios[0].currentTime > 1;'), String(await run('return window.audios[0].currentTime;')));
  check('the screen may stay on', !/switch its screen off/.test(await words('l-note')), await words('l-note'));
  check('the silent switch is overruled', (await run('return navigator.audioSession ? navigator.audioSession.type : "none";')) === 'playback');
  await shot('2-quiet');
  await up.evaluate(() => window.cry(true));
  check('crying is noise', await until('l-word', /Noise/, 8000));
  await wait(2500);
  const c = await energy();
  check('and it is loud', c[0] > b[0] * 3, `${b[0]} -> ${c[0]}`);
  await shot('3-noise');
  await up.evaluate(() => window.cry(false));
  check('quiet again', await until('l-word', /Quiet/, 10000));
  // On a slow Mac every question to the page takes seconds, so the page itself takes the time.
  await run('const J = JSON.parse; JSON.parse = (x) => { const v = J(x); if (v && "mic" in v) window.lastSign = performance.now(); return v; }; new MutationObserver(() => { if (document.body.dataset.state === "lost") window.lostAt ??= performance.now(); }).observe(document.body, { attributes: true }); return 1;');
  const link = up.url();
  const t = Date.now();
  await up.goto('about:blank');
  check('the bedroom phone is gone: alarm', await until('l-word', /Can.t hear it/, 40000), `seen after ${((Date.now() - t) / 1000).toFixed(1)} s`);
  const lag = await run('return (window.lostAt - window.lastSign) / 1000;');
  check('ten seconds after the last sign of life', lag > 8.5 && lag < 12.5, `${lag.toFixed(1)} s on the clock of the page`);
  check('and the iPhone sounds it', await run('return !window.audios[1].paused && window.audios[1].duration > 1.5;'));
  await shot('4-lost');
  await up.goto(link);
  await up.click('#be-bedroom');
  check('it comes back by itself', await until('l-word', /Quiet/, 20000));
  check('and the alarm stops', await run('return window.audios[1].paused;'));
  check('the page fits', await run('return document.documentElement.scrollWidth <= innerWidth;'));
  await wait(26000);
  await wait(6000);
  check('after half a minute it goes dark and goes on', await run('return !document.getElementById("shade").hidden && !window.audios[0].paused;'));
  await shot('5-dark');

  // Somebody opens another app on the phone that listens. What can still be heard is up to the iPhone; what is said afterwards is not.
  await run('window.beats = []; setInterval(() => beats.push(Date.now()), 500); window.before = window.audios[0].currentTime; return 1;');
  const left = Date.now();
  await phone('launch', process.env.IPHONE, 'com.apple.Preferences');
  await wait(4000);
  await shot('6-other-app');
  await wait(26000);
  await phone('launch', process.env.IPHONE, 'com.apple.mobilesafari');
  await wait(4000);
  const [longest, played] = await run('let m = 0; for (let i = 1; i < beats.length; i += 1) m = Math.max(m, beats[i] - beats[i - 1]); return [m, window.audios[0].currentTime - before];');
  console.log(`seen in the page: while another app was open for 30 seconds, the longest pause of the page was ${Math.round(longest / 1000)} s; it played ${Math.round(played)} of ${Math.round((Date.now() - left) / 1000)} s`);
  check('after another app was open: either it went on, or it says that it did not', longest < 6000 || /asleep|Nothing was heard/.test(await words('l-note')) || /Can.t hear/.test(await words('l-word')), `${await words('l-word')} / ${await words('l-note')}`);
  check('and it listens again', await until('l-word', /Quiet/, 20000));
  await shot('7-back');
} catch (err) {
  check(`it came to a stop: ${err.message.split('\n')[0]}`, false);
  await shot('9-stopped');
  // What is Safari waiting for? The busiest lines of the page's own program.
  await new Promise((done) => {
    execFile('sh', ['-c', 'for p in $(pgrep -f "Simul.*WebKit.WebContent" | tail -3); do echo "== $p"; sudo sample $p 1 -mayDie 2>/dev/null | grep -A45 "Call graph" | grep -oE "[A-Za-z_:~]{6,}[^(]*\\(in [A-Za-z]+\\)" | grep -iE "audio|media|wait|semaphore|mach_msg|xpc|WebRTC|JavaScript" | head -14; done'], { timeout: 40000 }, (e, out) => { console.log(String(out).split('\n').map((l) => `seen in ${l}`).join('\n')); done(); });
  });
}
if (session) await ask('DELETE', session).catch(() => {});
driver.kill();
await browser.close();
w.end();
console.log(failed ? `${failed} FAILED` : 'All passed');
process.exit(failed ? 1 : 0);

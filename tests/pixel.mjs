// Chrome on a simulated Android phone is the phone in the bedroom, with a real microphone, the real question about it and
// a screen that wants to go dark. Chromium on the same computer listens. See .github/workflows/pixel.yml
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { world, wait } = require('./evening.cjs');
const { chromium } = require('playwright');
const ADB = `${process.env.ANDROID_HOME}/platform-tools/adb`;
const run = (cmd, args, more = {}) => new Promise((done) => { execFile(cmd, args, { timeout: 30000, maxBuffer: 5e7, ...more }, (err, out) => done(out)); });
const sh = async (line) => String(await run(ADB, ['shell', line])).trim();
let failed = 0;
const check = (name, ok, more) => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more === undefined || more === '' ? '' : `   [${more}]`}`); };
const shot = async (name) => { mkdirSync('shots', { recursive: true }); writeFileSync(`shots/${name}.png`, await run(ADB, ['exec-out', 'screencap', '-p'], { encoding: 'buffer' })); };
async function tapWords(words, ms = 12000) {
  for (const t = Date.now(); Date.now() - t < ms; await wait(700)) {
    await sh('uiautomator dump /data/local/tmp/ui.xml');
    const node = [...(await sh('cat /data/local/tmp/ui.xml')).matchAll(/<node [^>]*>/g)].map((m) => m[0]).find((n) => new RegExp(`(text|content-desc)="(${words})"`, 'i').test(n));
    if (node) {
      const [, a, b, c, d] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);
      await sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`);
      return node.match(/(?:text|content-desc)="([^"]+)"/)[1];
    }
  }
  return null;
}
/** What the microphone of the simulated phone hears: a tenth of a second at a time, straight into the phone. */
let crying = false;
function microphone() {
  const grpc = require('@grpc/grpc-js');
  const proto = require('@grpc/proto-loader').loadSync(`${process.env.ANDROID_HOME}/emulator/lib/emulator_controller.proto`, { includeDirs: [`${process.env.ANDROID_HOME}/emulator/lib`] });
  const { EmulatorController } = grpc.loadPackageDefinition(proto).android.emulation.control;
  const phone = new EmulatorController('127.0.0.1:8554', grpc.credentials.createInsecure());
  phone.setMicrophoneState({ realAudioEnabled: true }, (err) => console.log('seen in the microphone feed: switched on', err ? err.message : ''));   // without this the phone hears nothing
  const call = phone.injectAudio((err) => { if (err && err.code !== 1) console.log('seen in the microphone feed:', err.message); });
  call.on('error', () => {});
  const rate = 44100;
  let i = 0;
  let due = Date.now();
  return setInterval(() => {
    for (; due <= Date.now(); due += 100) {
      const b = Buffer.alloc(rate / 10 * 2);
      for (let k = 0; k < rate / 10; k += 1, i += 1) {
        const at = i / rate;
        const cry = crying && (at % 1.6) < 1.1 ? 0.35 * Math.sin(2 * Math.PI * 450 * at) : 0;
        b.writeInt16LE(Math.round(((Math.random() * 2 - 1) * 0.004 + cry) * 32767), k * 2);
      }
      call.write({ format: { samplingRate: rate, channels: 'Mono', format: 'AUD_FMT_S16', mode: 'MODE_REAL_TIME' }, timestamp: String(Date.now() * 1000), audio: b });
    }
  }, 50);
}

const w = await world();
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
try {
  await run(ADB, ['reverse', `tcp:${w.port}`, `tcp:${w.port}`]);
  await sh('am start -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d about:blank');
  let chrome = null;
  for (let i = 1; !chrome; i += 1) {       // the first start of Chrome on a new phone takes its time
    await wait(5000);
    await run(ADB, ['forward', 'tcp:9222', 'localabstract:chrome_devtools_remote']);
    try { chrome = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 15000 }); } catch (err) { if (i === 12) throw err; if (i % 4 === 0) await sh('am start -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d about:blank'); }
  }
  await tapWords('No thanks', 6000);       // Chrome's own question about notifications
  console.log('Chrome', chrome.version());
  const up = chrome.contexts()[0].pages()[0] || await chrome.contexts()[0].newPage();
  up.on('pageerror', (e) => check(`an error in the page: ${e.message}`, false));
  const words = (p, id) => p.evaluate((i) => document.getElementById(i).innerText.replace(/\s+/g, ' ').trim(), id);
  const until = async (p, id, pattern, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (pattern.test(await words(p, id))) return Date.now() - t || 1; await wait(200); } return 0; };
  const feed = microphone();
  feed.unref();
  await up.goto(`http://localhost:${w.port}/`);
  // Everything the bedroom phone tells, with the time: [seconds, level, microphone].
  await up.evaluate((port) => {
    globalThis.RELAYS = [`ws://localhost:${port}/a`];
    window.told = [];
    const J = JSON.stringify;
    JSON.stringify = (v, ...more) => { if (v && typeof v === 'object' && 'mic' in v) window.told.push([Math.round(performance.now() / 100) / 10, v.level, v.mic]); return J(v, ...more); };
  }, w.port);
  /** The levels since the last time, in words. */
  let from = 0;
  const levels = async (when) => {
    const all = await up.evaluate((i) => window.told.slice(i), from);
    from += all.length;
    const l = all.map((x) => x[1]).filter((x) => x !== null).sort((a, b) => a - b);
    console.log(`seen in the microphone, ${when}: ${all.length} signs, lowest ${l[0]}, middle ${l[l.length >> 1]}, highest ${l.at(-1)} dB, without microphone ${all.filter((x) => !x[2]).length}`);
    return l;
  };
  await shot('1-start');
  await up.click('#be-bedroom');
  const allowed = [];
  for (let i = 0; i < 3 && await up.evaluate(() => document.body.dataset.page) !== 'bedroom'; i += 1) { allowed.push(await tapWords('Allow while visiting the site|While using the app|Allow|Allow this time', 8000)); await wait(1500); }
  check('it asks for the microphone and starts', await until(up, 'b-word', /Ready|No sound/, 10000), allowed.join(', '));
  await shot('2-bedroom');
  await wait(20000);
  const before = await levels('before');
  // The simulated phone of today passes on no sound. Then the only right thing is the alarm; with sound, everything else.
  const hears = before.filter((l) => l > -99).length > before.length / 2;
  check('the bedroom phone says how it is', hears ? /Ready/.test(await words(up, 'b-word')) : /No sound/.test(await words(up, 'b-word')), `${hears ? 'with' : 'without'} sound: ${await words(up, 'b-word')}`);

  const down = await (await browser.newContext({ viewport: { width: 390, height: 780 }, permissions: ['microphone'] })).newPage();
  await down.addInitScript((port) => { globalThis.RELAYS = [`ws://127.0.0.1:${port}/a`]; }, w.port);
  await down.goto(`${up.url().replace('localhost', '127.0.0.1')}&room=listener`);
  await down.click('#be-listener');
  check('the other phone hears it', await until(down, 'l-word', /Quiet/, 25000), `${await words(down, 'l-word')} / ${await words(down, 'l-more')}`);
  check('the screen may stay on', !/switch its screen off/.test(await words(up, 'b-more')), await words(up, 'b-more'));
  if (hears) {
    await wait(15000);
    await levels('quiet room');
    check('a quiet room stays quiet', /Quiet/.test(await words(down, 'l-word')), await words(down, 'l-word'));
    crying = true;
    const heard1 = await until(down, 'l-word', /Noise/, 15000);
    const loud = await levels('crying');
    // Whether the made-up crying gets into the simulated phone is not up to the app. When it does, it has to be noise.
    if (loud.at(-1) > -35) check('crying is noise', heard1, await words(down, 'l-word'));
    else console.log('seen in the microphone: the crying does not get into this simulated phone');
    crying = false;
    check('and quiet afterwards', await until(down, 'l-word', /Quiet/, 20000), await words(down, 'l-word'));
  } else {
    const t = Date.now();
    check('a microphone that gives nothing raises the alarm', await until(down, 'l-more', /microphone of the bedroom phone/, 30000), `after ${Math.round((Date.now() - t) / 1000)} s`);
    let stayed = true;
    for (const s = Date.now(); Date.now() - s < 25000; await wait(500)) stayed = stayed && /Can.t hear it/.test(await words(down, 'l-word'));
    check('and the alarm stays, however often the microphone is asked for again', stayed);
    await levels('during the alarm');
  }

  await sh('settings put system screen_off_timeout 15000');
  await wait(35000);
  const awake = await sh('dumpsys power | grep -m1 mWakefulness=');
  check('the screen stays on although the phone wants to sleep after 15 seconds', /Awake/.test(awake), awake);
  check('and it is dark', await up.evaluate(() => !document.getElementById('shade').hidden));
  await shot('3-dark');

  // somebody presses the button on the side
  await sh('input keyevent SLEEP');
  await wait(25000);
  const asleep = await words(down, 'l-word');
  crying = true;
  await wait(9000);
  const heard = await words(down, 'l-word');
  check('with the screen off it either still hears crying, or it raises the alarm', /Noise/.test(heard) || /Can.t hear it/.test(heard), `off: ${asleep}, crying: ${heard}, note: ${await words(down, 'l-note')}`);
  crying = false;
  await sh('settings put system screen_off_timeout 600000; input keyevent WAKEUP; wm dismiss-keyguard; sleep 1; input swipe 540 1900 540 500 200; sleep 1; am start -n com.android.chrome/com.google.android.apps.chrome.Main');
  // With sound: quiet. Without: connected again, and the alarm is about the microphone, no longer about the phone.
  check('and when it is on again, it is connected again', await until(down, hears ? 'l-word' : 'l-more', hears ? /Quiet/ : /microphone of the bedroom phone/, 40000), await words(down, 'l-more'));
  await levels('after the screen was off');
  await shot('4-again');
} catch (err) {
  check(`it came to a stop: ${err.message.split('\n')[0]}`, false);
  await shot('9-stopped');
  const log = (await sh('logcat -d -v time -b main,system,crash | grep -iE "chrome|audioserver|lowmemorykiller|lmkd" | grep -iE "died|killing|fatal|crash|signal|abort|has died|kill " | tail -14')).split('\n');
  for (const l of log) console.log('seen in the phone:', l.slice(0, 220));
  console.log('seen in the phone: memory', (await sh('cat /proc/meminfo | head -3')).replace(/\s+/g, ' '), '| Chrome', await sh('pidof com.android.chrome'));
}
await browser.close();
w.end();
console.log(failed ? `${failed} FAILED` : 'All passed');
process.exit(failed ? 1 : 0);

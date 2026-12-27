// The live page in the Chrome of a simulated Android 17 phone, which may reach devices at home only with a permission.
// The bedroom is played by Chromium on this computer, which is "at home" for the simulated phone. See .github/workflows/android17.yml
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PAGE = process.env.PAGE;
const ADB = `${process.env.ANDROID_HOME}/platform-tools/adb`;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const run = (cmd, args, more = {}) => new Promise((done) => { execFile(cmd, args, { timeout: 30000, maxBuffer: 5e7, ...more }, (err, out) => done(out)); });
const sh = async (line) => String(await run(ADB, ['shell', line])).trim();
let failed = 0;
const check = (name, ok, more) => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${more === undefined || more === '' ? '' : `   [${more}]`}`); };
const shot = async (name) => { mkdirSync('shots', { recursive: true }); writeFileSync(`shots/${name}.png`, await run(ADB, ['exec-out', 'screencap', '-p'], { encoding: 'buffer' })); };
const screen = async () => {
  await sh('uiautomator dump /data/local/tmp/ui.xml');
  return [...(await sh('cat /data/local/tmp/ui.xml')).matchAll(/<node [^>]*>/g)].map((m) => m[0]);
};
const wordsOf = (nodes) => nodes.map((n) => (n.match(/ text="([^"]+)"/) || [])[1]).filter(Boolean);
async function tapWords(words, ms = 9000) {
  for (const t = Date.now(); Date.now() - t < ms; await wait(600)) {
    const node = (await screen()).find((n) => new RegExp(`(text|content-desc)="(${words})"`, 'i').test(n));
    if (node) {
      const [, a, b, c, d] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);
      await sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`);
      return node.match(/(?:text|content-desc)="([^"]+)"/)[1];
    }
  }
  return null;
}
const allowed = async () => (await sh('dumpsys package com.android.chrome | grep -E "ACCESS_LOCAL_NETWORK: granted"')).replace(/\s+/g, ' ').slice(0, 90) || 'not listed';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  console.log('seen in the phone:', (await sh('getprop ro.build.version.release; dumpsys package com.android.chrome | grep -E "versionName|targetSdk" | sort -u')).replace(/\s+/g, ' '), '| permission:', await allowed());
  // the bedroom
  const up = await (await browser.newContext({ permissions: ['microphone'] })).newPage();
  await up.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = new AudioContext(); await c.resume();
      const out = c.createMediaStreamDestination();
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); b.getChannelData(0).forEach((_, i, d) => { d[i] = (Math.random() * 2 - 1) * 0.004; });
      const n = c.createBufferSource(); n.buffer = b; n.loop = true; n.connect(out); n.start(); return out.stream;
    };
  });
  await up.goto(PAGE);
  await up.click('#be-bedroom');
  await up.waitForSelector('#b-invite .qr svg');

  await sh(`am start -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d about:blank`);
  let chrome = null;
  for (let i = 1; !chrome; i += 1) {
    await wait(5000);
    await run(ADB, ['forward', 'tcp:9222', 'localabstract:chrome_devtools_remote']);
    try { chrome = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 15000 }); } catch (err) { if (i === 12) throw err; }
  }
  await tapWords('No thanks', 6000);
  const down = chrome.contexts()[0].pages()[0] || await chrome.contexts()[0].newPage();
  const words = (id) => down.evaluate((i) => document.getElementById(i).innerText.replace(/\s+/g, ' ').trim(), id);
  const until = async (id, pattern, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (pattern.test(await words(id))) return Date.now() - t || 1; await wait(300); } return 0; };
  await down.goto(`${up.url()}&room=listener`);
  console.log('seen in Chrome:', chrome.version(), JSON.stringify(await down.evaluate(async () => {
    const o = {}; for (const n of ['local-network', 'local-network-access']) { try { o[n] = (await navigator.permissions.query({ name: n })).state; } catch { o[n] = 'unknown'; } }
    o.android = (await navigator.userAgentData.getHighEntropyValues(['platformVersion'])).platformVersion; return o;
  })));
  await down.click('#be-listener');
  await wait(5000);
  const first = wordsOf(await screen());
  await shot('1-asked');
  console.log('seen on the screen after the tap:', JSON.stringify(first).slice(0, 500));
  check('Chrome asks about devices at home at once', first.some((x) => /local network|devices/i.test(x)));
  await sh('input keyevent BACK');         // not now: what happens without it?
  const without = await until('l-word', /Blocked|Quiet|Found/, 60000);
  await shot('2-without');
  console.log('seen without the permission:', await words('l-word'), '/', await words('l-more'), `after ${Math.round(without / 1000)} s | permission:`, await allowed(), '|', (await words('l-help')).slice(-70));
  if (/Blocked/.test(await words('l-word'))) {
    await down.click('#l-help .let');
    const taps = [];
    for (let i = 0; i < 3; i += 1) { await wait(1500); await shot(`3-question-${i + 1}`); console.log('seen on the screen:', JSON.stringify(wordsOf(await screen())).slice(0, 420)); const t = await tapWords('Allow|Allow while visiting the site|While using the app|Continue', 6000); if (!t) break; taps.push(t); }
    console.log('seen: tapped', taps.join(', '), '| permission:', await allowed());
    const ok = await until('l-word', /Quiet|Noise|Found/, 60000);
    check('after the button and "Allow" it connects', ok, `${await words('l-word')} / ${await words('l-more')} after ${Math.round(ok / 1000)} s`);
    await shot('4-connected');
  }
  // the way through the settings
  if (!/Quiet|Noise|Found/.test(await words('l-word'))) {
    console.log('seen: granting it as the settings do:', await sh('pm grant com.android.chrome android.permission.ACCESS_LOCAL_NETWORK'), await allowed());
    const ok = await until('l-word', /Quiet|Noise|Found/, 60000);
    check('with the permission from the settings it connects', ok, `${await words('l-word')} after ${Math.round(ok / 1000)} s`);
    await shot('5-settings');
  }
} catch (err) { check(`it came to a stop: ${err.message.split('\n')[0]}`, false); await shot('9-stopped'); }
await browser.close();
console.log(failed ? `${failed} FAILED` : 'All passed');
process.exit(failed ? 1 : 0);

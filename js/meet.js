// How the two phones find each other. A few open relays on the internet pass small notes between them, and only while
// they connect. The notes are locked with the key that is in the link, so a relay can neither read nor change them.
// The sound itself never goes this way: it goes straight from phone to phone.

import { schnorr } from './vendor/secp256k1.js';

// Open Nostr relays: made for web apps, no account. More than one, so that one being down does not matter.
export const RELAYS = ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://offchain.pub', 'wss://relay.snort.social'];
const IDLE = 45000;                        // a relay that says nothing for this long is asked whether it is still there
const ANSWER = 10000;                      // and has this long to say so
const KIND = 25144;                        // 20000 to 29999: relays pass these on and do not keep them

const utf8 = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const to64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const from64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** A new key for a pair of phones: 128 random bits, as it stands in the link. */
export function newKey() {
  return to64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const isKey = (text) => /^[A-Za-z0-9_-]{22}$/.test(text || '');

/** The key of the link gives a place to meet (known to the relays) and a lock (known only to the phones). */
export async function keysOf(key) {
  const place = hex(await sha256(utf8.encode(`place ${key}`)));
  const lock = await crypto.subtle.importKey('raw', await sha256(utf8.encode(`lock ${key}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { place, lock };
}
export async function close(lock, note) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock, utf8.encode(JSON.stringify(note))));
  return to64(new Uint8Array([...iv, ...body]));
}
/** -> the note, or null when it was not made with this key. */
export async function open(lock, text) {
  try {
    const all = from64(text);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, lock, all.slice(12))));
  } catch { return null; }
}

/** Stays connected to the relays. note(what) sends; heard(note) is called for every note of the other phone, once. */
export async function meet(key, heard, changed = () => {}, relays = RELAYS) {
  const { place, lock } = await keysOf(key);
  const secret = crypto.getRandomValues(new Uint8Array(32));                    // only signs the notes, as relays want; new every time
  const me = hex(schnorr.getPublicKey(secret));
  const seen = new Set();
  // heard: when it last said something. asked: when it was asked for an answer that has not come yet, or 0.
  const lines = relays.map((url) => ({ url, ws: null, up: false, wait: 1000, timer: 0, since: 0, heard: 0, asked: 0 }));
  let over = false;

  async function receive(event) {
    if (!event || event.pubkey === me || seen.has(event.id)) return;
    seen.add(event.id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    const note = await open(lock, event.content);
    if (note && !over) heard(note);
  }

  /** Says what we wait for. A relay answers this at once, so it also shows whether the connection still works. */
  function ask(line) {
    line.asked = Date.now();
    line.ws.send(JSON.stringify(['REQ', 'us', { kinds: [KIND], '#x': [place], since: Math.floor(Date.now() / 1000) - 600 }]));
  }
  /** After a change of Wi-Fi a connection can be dead without a word. Then it is given up and made anew. */
  function giveUp(line) {
    const { ws } = line;
    line.ws = null;
    line.up = false;
    ws.onclose = null;
    ws.close();
    changed(up());
    connect(line);
  }
  function look(idle) {
    const now = Date.now();
    for (const l of lines) {
      if (l.up && l.asked && now - l.asked > ANSWER) giveUp(l);
      else if (l.up && !l.asked && now - l.heard > idle) ask(l);
      if (l.up && now - l.since > 60000) l.wait = 1000;
    }
  }
  const pulse = setInterval(() => look(IDLE), 2000);

  function connect(line) {
    if (over) return;
    clearTimeout(line.timer);
    const ws = new WebSocket(line.url);
    line.ws = ws;
    const slow = setTimeout(() => ws.close(), 10000);
    ws.onopen = () => {
      clearTimeout(slow);
      line.up = true;
      line.since = Date.now();
      ask(line);
      changed(up());
    };
    ws.onmessage = (m) => {
      let said;
      line.heard = Date.now();
      line.asked = 0;
      try { said = JSON.parse(m.data); } catch { return; }
      if (said[0] === 'EVENT') receive(said[2]);
      else if (said[0] === 'CLOSED') ws.close();   // it no longer passes notes on: try again later
    };
    ws.onclose = () => {
      clearTimeout(slow);
      if (line.ws !== ws) return;
      line.up = false;
      line.ws = null;
      changed(up());
      if (over) return;
      line.timer = setTimeout(() => connect(line), line.wait);
      line.wait = Math.min(line.wait * 2, 60000);
    };
  }
  const up = () => lines.filter((l) => l.up).length;

  /** Something is wrong, or the phone woke up: see now which relays still answer, and connect to the others. */
  const nudge = () => {
    for (const l of lines) if (!l.ws) { l.wait = 1000; connect(l); }
    look(4000);
  };
  const awake = () => { if (!document.hidden) nudge(); };
  addEventListener('online', nudge);
  document.addEventListener('visibilitychange', awake);
  lines.forEach(connect);

  return {
    up,
    nudge,
    async note(what) {
      const event = { pubkey: me, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [['x', place]], content: await close(lock, what) };
      const id = await sha256(utf8.encode(JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content])));
      event.id = hex(id);
      event.sig = hex(await schnorr.signAsync(id, secret));
      const text = JSON.stringify(['EVENT', event]);
      for (const l of lines) if (l.up) l.ws.send(text);
    },
    end() {
      over = true;
      clearInterval(pulse);
      removeEventListener('online', nudge);
      document.removeEventListener('visibilitychange', awake);
      for (const l of lines) { clearTimeout(l.timer); if (l.ws) l.ws.close(); }
    },
  };
}

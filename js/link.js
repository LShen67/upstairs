// The connection between the phones. The bedroom sends its sound and, four times a second, a sign of life.
// The sound is encrypted and goes straight from phone to phone, over your own Wi-Fi.

import { kindOf, networkOf } from './way.js';

// First without any help from outside. When that fails, both phones also ask a public server for their address as the
// internet sees it (STUN: it learns nothing else, and no sound goes there). Some routers let them meet that way.
const CONFIG = (wide) => ({ iceServers: wide ? [{ urls: 'stun:stun.cloudflare.com:3478' }] : [] });
const PATIENCE = 12000;                    // a connection that takes longer than this is not going to work

const name = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The description of this end, complete with its addresses, so that one note each way is enough. */
async function described(pc) {
  if (pc.iceGatheringState !== 'complete') {
    await new Promise((done) => {
      const look = () => { if (pc.iceGatheringState === 'complete') done(); };
      pc.addEventListener('icegatheringstatechange', look);
      setTimeout(done, 2500);
    });
  }
  return pc.localDescription.sdp;
}

/** The phone in the bedroom. track: its microphone. */
export class Bedroom {
  constructor(track, changed) {
    this.me = name();
    this.track = track;
    this.changed = changed;
    this.peers = new Map();                // phone -> { pc, state, born, turn }
    this.stuck = null;                     // the other phone finds this one but nothing gets through: { kind, theirs }
    this.mine = null;                      // the home network of this phone
  }

  start(line) {
    this.line = line;
    line.note({ is: 'here', from: this.me });
  }

  async heard(note) {
    if (note.is === 'hello') await this.offer(note);
    else if (note.is === 'answer' && note.to === this.me) {
      const peer = this.peers.get(note.from);
      if (peer && peer.turn === note.turn && peer.pc.signalingState === 'have-local-offer') {
        await peer.pc.setRemoteDescription({ type: 'answer', sdp: note.sdp }).catch(() => {});
      }
    }
  }

  async offer({ from, turn, failed = 0, kind = null, net = null }) {
    if (this.peers.get(from)?.turn === turn) return;
    this.stuck = failed > 1 ? { kind, theirs: net } : null;
    this.drop(from);
    if (this.peers.size >= 4) this.drop(this.peers.keys().next().value);
    const pc = new RTCPeerConnection(CONFIG(failed > 0));
    const peer = { pc, turn, born: Date.now(), state: pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }) };
    this.peers.set(from, peer);
    peer.sender = pc.addTransceiver(this.track, { direction: 'sendonly' }).sender;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(from, pc);
      this.changed();
    };
    await pc.setLocalDescription(await pc.createOffer());
    const sdp = await described(pc);
    this.mine = networkOf(sdp) || this.mine;
    if (this.peers.get(from) === peer) this.line.note({ is: 'offer', from: this.me, to: from, turn, sdp, kind: kindOf(navigator.userAgent, navigator.maxTouchPoints) });
  }

  /** The microphone was lost and is back: the same connections go on with the new one. */
  use(track) {
    this.track = track;
    for (const p of this.peers.values()) p.sender.replaceTrack(track).catch(() => {});
  }

  tell(state) {
    const text = JSON.stringify(state);
    for (const [who, p] of this.peers) {
      if (p.state.readyState === 'open') { try { p.state.send(text); } catch { /* it is closing: the others still have to be told */ } } else if (Date.now() - p.born > PATIENCE + 5000) this.drop(who);
    }
  }

  listeners() { return [...this.peers.values()].filter((p) => p.state.readyState === 'open').length; }

  drop(who, pc) {
    const p = this.peers.get(who);
    if (!p || (pc && p.pc !== pc)) return;
    this.peers.delete(who);
    p.pc.onconnectionstatechange = null;
    p.pc.close();
  }

  end() { for (const who of [...this.peers.keys()]) this.drop(who); }
}

/** The phone that listens. on: { sound(stream), state(what), trouble() } */
export class Listener {
  constructor(on) {
    this.me = name();
    this.on = on;
    this.pc = null;
    this.met = false;                      // the bedroom phone has answered at all
    this.failed = 0;                       // how often the phones met but could not connect
    this.asked = -1e9;
    this.packets = 0;
    this.works = false;                    // this connection has worked, so it may recover by itself
    this.told = 0;                         // when the last sign of life came
    this.well = true;                      // and whether that phone had sound from its microphone
    this.spare = false;                    // another phone said "I am the bedroom" and was not listened to
    this.played = 0;                       // seconds of sound that the player has taken
    this.gone = 0;                         // since when the bedroom has been missing
    this.mine = null;                      // the home networks of both phones, as far as the browsers tell
    this.theirs = null;
    this.kind = null;                      // what the bedroom phone is
  }

  start(line) { this.line = line; this.ask(); }

  /** Asks the bedroom for a connection. Called again and again while there is none. */
  ask() {
    this.turn = name();
    this.asked = Date.now();
    this.repeat();
  }

  /** The same question once more, for a relay that has only just come up. The bedroom answers it once. */
  repeat() {
    if (this.line && this.turn) this.line.note({ is: 'hello', from: this.me, turn: this.turn, failed: this.failed, net: this.mine, kind: kindOf(navigator.userAgent, navigator.maxTouchPoints) });
  }

  async heard(note) {
    // While the bedroom is heard, another phone that says "I am the bedroom" does not get in between. It is remembered.
    if (note.is === 'here' && note.from !== this.bedroom) { if (Date.now() - this.told > 2000 || !this.well) this.ask(); else this.spare = true; }
    else if (note.is === 'offer' && note.to === this.me && note.turn === this.turn) {
      // Two phones may both be "the bedroom". After a short gap the one that was heard before goes first, unless its microphone is dead.
      if (this.bedroom && (note.from === this.bedroom) !== this.well && Date.now() - this.told < 60000) await new Promise((done) => { setTimeout(done, 1500); });
      if (note.turn === this.turn) await this.answer(note);
    }
  }

  async answer(note) {
    this.turn = null;                      // one connection for one question
    this.met = true;
    this.kind = note.kind || null;
    this.theirs = networkOf(note.sdp);
    this.close();
    const pc = new RTCPeerConnection(CONFIG(this.failed > 0));
    this.pc = pc;
    this.born = Date.now();
    this.packets = 0;
    this.works = false;
    pc.ontrack = (e) => { if (this.pc === pc) this.on.sound(e.streams[0] || new MediaStream([e.track])); };
    pc.ondatachannel = (e) => {
      e.channel.onmessage = (m) => {
        if (this.pc !== pc) return;
        if (this.bedroom && this.bedroom !== note.from) this.on.other();
        this.bedroom = note.from;
        this.told = Date.now();
        this.failed = 0;
        this.works = true;
        this.gone = 0;
        const state = JSON.parse(m.data);
        this.well = state.mic !== false;
        if (!this.well && this.spare) { this.spare = false; this.ask(); }
        this.on.state(state);
      };
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc || pc.connectionState !== 'failed') return;
      this.failed += 1;
      this.close();
      this.on.trouble();
    };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: note.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      const sdp = await described(pc);
      this.mine = networkOf(sdp) || this.mine;
      if (this.pc === pc) this.line.note({ is: 'answer', from: this.me, to: note.from, turn: note.turn, sdp });
    } catch { if (this.pc === pc) this.close(); }
  }

  /** While nothing is heard: ask again, but give a connection that is on its way the time it needs. */
  again() {
    const now = Date.now();
    this.gone ||= now;
    if (this.pc && !this.works && now - this.born > PATIENCE) { this.failed += 1; this.close(); }
    const coming = this.pc && !this.works;
    // Often at first. Later the bedroom phone itself calls when it is back, so there is no need to go on like that all night.
    if (!coming && now - this.asked > (now - this.gone < 120000 ? 5000 : 20000)) { this.line.nudge(); this.ask(); }
  }

  /** -> true when sound has arrived since the last time. */
  async arrived() {
    if (!this.pc) return false;
    let n = 0;
    let played = 0;
    const all = await this.pc.getStats().catch(() => null);
    if (!all) return false;
    all.forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'audio') { n += s.packetsReceived || 0; played += s.totalSamplesDuration || 0; } });
    this.played = played;
    const more = n > this.packets;
    this.packets = n;
    return more;
  }

  close() {
    if (!this.pc) return;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
    this.pc = null;
  }

  end() { this.close(); }
}

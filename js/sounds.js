// The few sounds the app makes itself, made on the spot: no files to load when something is wrong.

const RATE = 11025;
/** notes: [frequency or 0, seconds, loudness 0 to 1] one after the other. -> an address an audio element can play */
function wav(notes) {
  const samples = notes.flatMap(([f, seconds, loud]) => {
    const n = Math.round(seconds * RATE);
    return Array.from({ length: n }, (_, i) => {
      const edge = Math.min(1, i / 120, (n - i) / 400);
      return f ? Math.sign(Math.sin((2 * Math.PI * f * i) / RATE)) * 0.35 * loud * edge + Math.sin((2 * Math.PI * f * i) / RATE) * 0.6 * loud * edge : 0;
    });
  });
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => { for (let i = 0; i < s.length; i += 1) out.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); out.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, 'data'); out.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return URL.createObjectURL(new Blob([out], { type: 'audio/wav' }));
}
export const nothing = () => wav([[0, 1, 0]]);
export const alarm = () => wav([[880, 0.22, 1], [0, 0.08, 0], [660, 0.22, 1], [0, 0.08, 0], [880, 0.22, 1], [0, 0.9, 0]]);
export const chime = () => wav([[523, 0.25, 0.35], [784, 0.45, 0.35]]);

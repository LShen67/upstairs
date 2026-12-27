// When two phones find each other but no sound gets through. On the same Wi-Fi that is mostly a phone that does not let its
// browser talk to other devices at home: Android 17 and iPhones have a permission for that, and without it they are silent.

/** What this phone is, in a word: 'android', 'iphone' (Safari) or 'iphone-other' (another browser on an iPhone or iPad). */
export function kindOf(agent, touch = 0) {
  if (/Android/.test(agent)) return 'android';
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return /CriOS|FxiOS|EdgiOS|OPT|DuckDuckGo|GSA/.test(agent) ? 'iphone-other' : 'iphone';
  return 'computer';
}

/** The home network in a connection note: '192.168.1' or null when the browser keeps the address to itself. */
export function networkOf(sdp) {
  const found = [...String(sdp).matchAll(/^a=candidate:\S+ \d+ udp \d+ (\S+) \d+ typ host/gim)].map((m) => m[1]);
  const home = found.find((a) => /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d/.test(a) && a.split('.').length === 4);
  return home ? home.split('.').slice(0, 3).join('.') : null;
}

/** What to say about it. mine, theirs: networks or null. */
export function sameNetwork(mine, theirs) {
  if (!mine || !theirs) return null;
  return mine === theirs;
}

const SOMEWHERE = 'http://192.168.255.254:8080/';       // nobody lives here; to want to go there is enough for the question
/** Chrome on Android asks, first for this page and then for itself, whether it may reach devices at home. */
export async function askForNetwork() {
  try { await fetch(SOMEWHERE, { mode: 'no-cors', targetAddressSpace: 'local', signal: AbortSignal.timeout(20000) }); } catch { /* the question was the point */ }
}
/** -> 'granted' | 'denied' | 'prompt' | null when this browser does not know the question */
export async function networkAllowed() {
  for (const name of ['local-network', 'local-network-access']) {
    try { return (await navigator.permissions.query({ name })).state; } catch { /* not this name */ }
  }
  return null;
}
/** Android 17 is the first that is silent without the permission. */
export async function mustAsk() {
  if (kindOf(navigator.userAgent) !== 'android') return false;
  try {
    const { platformVersion } = await navigator.userAgentData.getHighEntropyValues(['platformVersion']);
    return Number.parseInt(platformVersion, 10) >= 17 && await networkAllowed() === 'prompt';
  } catch { return false; }
}

/** What to do on a phone of this kind. -> steps in plain words */
export function stepsFor(kind) {
  if (kind === 'android') return 'Settings, Apps, Chrome, Permissions, Nearby devices: Allow.';
  if (kind === 'iphone-other') return 'Settings, Privacy & Security, Local Network: switch this browser on.';
  if (kind === 'iphone') return 'Settings, Privacy & Security, Local Network: if Safari is in the list, switch it on.';
  return null;
}

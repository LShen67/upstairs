# Upstairs

A baby monitor from two phones, an iPhone and an Android phone or any other pair. One stays in the bedroom, the other plays what it hears. A web page: nothing to install, no account.

## Using it

1. Open the page on the phone for the bedroom and tap **In the bedroom**. Allow the microphone.
2. Point the camera of the other phone at the code, open the link, and tap **With me**.
3. Take that phone with you. Keep the page open on both, and plug in the one in the bedroom.

The link holds the key of your pair, so a bookmark of it is all you need the next evening.

- **Blue:** quiet. **Yellow:** noise for more than a moment. **Red and an alarm:** the bedroom can no longer be heard. That comes about ten seconds after the last sign of life, whatever the reason: a flat battery, no Wi-Fi, a call, a closed page.
- Do not use other apps on the phone that listens: the page may be stopped then, and give no sound and no alarm.
- After half a minute the screens go nearly black. They stay on, because [an iPhone stops a page when it is locked](https://developer.apple.com/forums/thread/774239).

## "Blocked"

The phones find each other, but no sound gets through. On the same Wi-Fi it is mostly a phone that does not let its browser reach other devices at home. The page shows a button for it on Android, and these are the places in the settings:

- **Android 17 or later:** Settings, Apps, Chrome, Permissions, **Nearby devices**: Allow. [Without it Android drops everything to and from devices at home](https://developer.android.com/privacy-and-security/local-network-permission).
- **iPhone with another browser than Safari:** Settings, Privacy & Security, **Local Network**: switch the browser on.
- A guest network or a VPN keeps phones apart as well.

It is a help for parents who are in the house, not a medical or safety device. Keep the phone and its cable [at least a metre from the bed](https://www.cpsc.gov/s3fs-public/TopTipsSaferSpacesforBabyENNSN161.pdf).

## Where the sound goes

Straight from phone to phone over your own Wi-Fi, encrypted (WebRTC). It is not recorded and not kept. Both phones have to be on the same Wi-Fi, not on a guest network that keeps phones apart.

To find each other, the phones pass a few small notes through open relays on the internet (`js/meet.js`). The notes are locked with the key in the link (AES-GCM); the relays see that two phones meet, their internet address and nothing else. When the direct way fails, the phones also ask a public server of Cloudflare how their address looks from the internet (STUN); no sound goes there. Once connected, the relays are no longer needed.

## Parts

| File | What it does |
|---|---|
| `js/judge.js` | Quiet, noise or lost: what the numbers mean |
| `js/meet.js` | How the phones find each other |
| `js/way.js` | What stands in the way when the phones find each other but no sound gets through |
| `js/link.js` | The connection: sound, and a sign of life four times a second |
| `js/app.js` | The two screens |

`node --test` tests the judgement. `npm install` and `node tests/evening.cjs` play a whole evening in a browser with two phones (needs Playwright). The workflow "Try it on an iPhone" listens with Safari on a simulated iPhone.

Made with [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1) (MIT), [qr](https://github.com/paulmillr/qr) (MIT or Apache 2.0) and the typeface Atkinson Hyperlegible Next (SIL Open Font License).

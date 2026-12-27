import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, networkOf, sameNetwork, stepsFor } from '../js/way.js';

test('what kind of phone it is', () => {
  const pixel = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1';
  const chrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1';
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15';
  assert.deepEqual([kindOf(pixel, 5), kindOf(safari, 5), kindOf(chrome, 5), kindOf(ipad, 5), kindOf(ipad, 0)], ['android', 'iphone', 'iphone-other', 'iphone', 'computer']);
  assert.match(stepsFor('android'), /Nearby devices/);
  assert.match(stepsFor('iphone-other'), /Local Network/);
  assert.equal(stepsFor('computer'), null);
});

test('the home network is read from the addresses, and nothing is made up', () => {
  const line = (address, type = 'host') => `v=0\r\na=candidate:1 1 udp 2113937151 ${address} 50000 typ ${type}\r\n`;
  assert.equal(networkOf(line('192.168.1.23')), '192.168.1');
  assert.equal(networkOf(line('10.0.4.7')), '10.0.4');
  assert.equal(networkOf(line('172.20.3.9')), '172.20.3');
  assert.equal(networkOf(line('172.40.3.9')), null, 'not a home address');
  assert.equal(networkOf(line('0f3c9a52-7c1e-4b1d-9d57-1f2a3b4c5d6e.local')), null, 'hidden by the browser');
  assert.equal(networkOf(line('2a00:23c5::1') + line('192.168.86.4')), '192.168.86');
  assert.equal(networkOf(line('81.2.69.142', 'srflx')), null);
  assert.equal(networkOf(undefined), null);
  assert.deepEqual([sameNetwork('192.168.1', '192.168.1'), sameNetwork('192.168.1', '192.168.0'), sameNetwork(null, '192.168.1')], [true, false, null]);
});

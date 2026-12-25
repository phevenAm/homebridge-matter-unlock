'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PressCounter } = require('../lib/engine/pressCounter');
const { pairingOptions } = require('../lib/engine/pairing');
const { parseThreadRoute } = require('../lib/engine/network');
const { numberSameNames } = require('../lib/engine/api');
const { Settings } = require('../lib/engine/settings');
const { RemoteAccessory } = require('../lib/home/remoteAccessory');
const { tempFolder } = require('./helpers');

const ongoing = (n) => ['multiPressOngoing', { currentNumberOfPressesCounted: n }];
const complete = (n) => ['multiPressComplete', { totalNumberOfPressesCounted: n }];
const initial = ['initialPress', { newPosition: 1 }];

function count(events, gapMs = 50) {
  let now = 0;
  const counter = new PressCounter(() => (now += gapMs));
  return events.map((event) => counter.add(...event));
}

test('wheel: a normal turn counts each click once', () => {
  assert.deepEqual(count([initial, initial, ongoing(2), ongoing(5), complete(6)]), [1, 0, 1, 3, 1]);
});
test('wheel: only the final message arrives', () => {
  assert.deepEqual(count([complete(7)]), [7]);
});
test('wheel: the final message goes missing', () => {
  assert.deepEqual(count([initial, ongoing(6), ongoing(2), complete(3)]), [1, 5, 2, 1]);
});
test('wheel: a long pause starts a new count', () => {
  assert.deepEqual(count([initial, initial], 5000), [1, 1]);
});
test('wheel: a cancelled turn (total 0) does not add or carry over', () => {
  assert.deepEqual(count([initial, ongoing(4), complete(0), initial]), [1, 3, 0, 1]);
});

test('codes can be typed with dashes or spaces, or be a QR code', () => {
  assert.deepEqual(pairingOptions(' 1234-567 8901 '), { pairingCode: '12345678901' });
  assert.deepEqual(pairingOptions('mt:abc'), { pairingCode: 'MT:ABC' });
  assert.throws(() => pairingOptions(''), /right length/);
});

test('spots a route to a Thread network', () => {
  const z = '0'.repeat(32);
  const line = (dest, len, hop) => `${dest} ${len} ${z} 00 ${hop} 00000400 00000001 00000000 00450003 eth0`;
  const thread = 'fd112233445566770000000000000000';
  assert.equal(parseThreadRoute(line(thread, '40', 'fe80000000000000abcdef0123456789')), true);
  assert.equal(parseThreadRoute(line(thread, '40', z)), false); // our own network
  assert.equal(parseThreadRoute(line(z, '00', 'fe80000000000000abcdef0123456789')), false); // the internet
});

test('two of the same bulb get different names', () => {
  assert.deepEqual(numberSameNames([{ name: 'A' }, { name: 'A' }, { name: 'B' }]).map((d) => d.name), ['A', 'A 2', 'B']);
});

test('settings survive a restart, and a damaged file is set aside', () => {
  const file = path.join(tempFolder('settings'), 'settings.json');
  new Settings(file).updateDevice('1', { name: 'Lamp' });
  assert.equal(new Settings(file).device('1').name, 'Lamp');
  fs.writeFileSync(file, '{oops');
  assert.equal(new Settings(file).device('1').name, undefined);
  assert.equal(fs.existsSync(`${file}.broken`), true);
});

test('Apple Home gets one button for each channel, or three with turning shown', () => {
  const controls = [{ id: 'channel1', name: 'Channel 1', up: 1, down: 2, push: 3 }];
  const names = (showTurnsInHome) => RemoteAccessory.buttonsFor({ controls, showTurnsInHome }).map((b) => b.name);
  assert.deepEqual(names(false), ['Channel 1']);
  assert.deepEqual(names(true), ['Channel 1', 'Channel 1 up', 'Channel 1 down']);
});

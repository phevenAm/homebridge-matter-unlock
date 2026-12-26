'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { delay, tempFolder, start, stop, waitFor, fakeDevice, ask } = require('./helpers');

const storage = tempFolder('others');
let engine;
let bridge;
let remote;
const ids = {};

const devices = async () => (await ask(storage, 'state')).devices;

before(async () => {
  engine = start(path.join(__dirname, '..', 'lib', 'engine', 'index.js'), [storage], 1);
  bridge = await fakeDevice('bridge', { folder: tempFolder('bridge'), port: 5560, passcode: 20202031, discriminator: 512, host: 5 });
  remote = await fakeDevice('twoButton', { folder: tempFolder('two'), port: 5561, passcode: 20202033, discriminator: 2048, host: 6 });
  await waitFor(() => engine.messages.some((m) => m.type === 'ready'), 'the engine');
  for (const [name, device] of Object.entries({ bridge, remote })) {
    await ask(storage, 'pair', { code: device.code });
    const { pairing } = await waitFor(async () => {
      const state = await ask(storage, 'state');
      return state.pairing.status !== 'working' && state;
    }, 'pairing', 100_000);
    assert.equal(pairing.status, 'done', pairing.message);
    ids[name] = pairing.deviceId;
  }
  await waitFor(async () => (await devices()).every((d) => d.connected), 'both to connect');
});
after(() => Promise.all([engine, bridge?.child, remote?.child].filter(Boolean).map(stop)));

test('lights behind a bridge keep their own names', async () => {
  const { lights } = (await devices()).find((d) => d.id === ids.bridge);
  assert.deepEqual(lights.map((l) => [l.name, l.endpoint, l.kind]), [['Kitchen', 2, 'light'], ['Hallway', 3, 'light']]);
});

test('a two-button remote can dim one bridged light by holding, and stops when you let go', async () => {
  const { controls } = (await devices()).find((d) => d.id === ids.remote);
  assert.deepEqual(controls.map((c) => [c.name, c.canHold, c.canDouble]), [['Button 1', true, true], ['Button 2', true, true]]);
  await ask(storage, 'updateControl', {
    deviceId: ids.remote, controlId: 'button1', changes: { hold: 'brighter', press: 'on', lights: [{ deviceId: ids.bridge, endpoint: 2 }] },
  });
  await remote.press(1, { holdMs: 1700 });
  await delay(1000);
  const [kitchen, hallway] = await bridge.light();
  assert.ok(kitchen > 130 && kitchen < 200, `kitchen was ${kitchen}`);
  assert.equal(hallway, 100);
  await delay(1500);
  assert.equal((await bridge.light())[0], kitchen);
});

test('holding dims without any setup beyond choosing a light: button 1 up, button 2 down', async () => {
  const { controls } = (await devices()).find((d) => d.id === ids.remote);
  assert.equal(controls[1].setup.hold, 'dimmer');
  await ask(storage, 'updateControl', {
    deviceId: ids.remote, controlId: 'button2', changes: { lights: [{ deviceId: ids.bridge, endpoint: 3 }] },
  });
  await remote.press(2, { holdMs: 1300 });
  await delay(1000);
  const [, hallway] = await bridge.light();
  assert.ok(hallway < 90 && hallway > 20, `hallway was ${hallway}`);
});

test('double press does its own thing, separate from a single press', async () => {
  await ask(storage, 'updateControl', { deviceId: ids.remote, controlId: 'button2', changes: { press: 'none', double: 'full' } });
  const before = (await bridge.light())[1];
  await remote.press(2);
  await delay(1500);
  assert.equal((await bridge.light())[1], before);
  await remote.press(2, { times: 2 });
  await delay(1800);
  assert.equal((await bridge.light())[1], 254);
});

test('double press and hold are still known after a restart', async () => {
  await stop(engine);
  engine = start(path.join(__dirname, '..', 'lib', 'engine', 'index.js'), [storage], 1);
  await waitFor(() => engine.messages.some((m) => m.type === 'ready'), 'the engine');
  const early = await waitFor(async () => (await devices()).find((d) => d.id === ids.remote), 'the remote');
  assert.deepEqual(early.controls.map((c) => [c.canHold, c.canDouble]), [[true, true], [true, true]], 'before it reconnects');
  await waitFor(async () => (await devices()).every((d) => d.connected), 'both to reconnect', 60_000);
  const later = (await devices()).find((d) => d.id === ids.remote);
  assert.deepEqual(later.controls.map((c) => [c.canHold, c.canDouble]), [[true, true], [true, true]], 'after it reconnects');
});

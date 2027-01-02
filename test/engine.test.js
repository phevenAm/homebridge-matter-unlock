'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { delay, tempFolder, start, stop, waitFor, fakeDevice, ask } = require('./helpers');

const ENGINE = path.join(__dirname, '..', 'lib', 'engine', 'index.js');
const storage = tempFolder('engine');
const bulbSpec = { folder: tempFolder('bulb'), port: 5550, passcode: 20202021, discriminator: 256, host: 2 };
const wheelSpec = { folder: tempFolder('wheel'), port: 5551, passcode: 20202023, discriminator: 1792, host: 3 };

let engine;
let bulb;
let wheel;
let bulbId;
let wheelId;

const show = (m) => m.type === 'log' && process.env.TEST_LOG && console.error('LOG', m.text);
const state = () => ask(storage, 'state');
const device = async (id) => (await state()).devices.find((d) => d.id === id);
const buttons = () => engine.messages.filter((m) => m.type === 'button').map((m) => `${m.button}:${m.press}`);

async function startEngine() {
  engine = start(ENGINE, [storage], 1);
  engine.on('message', show);
  await waitFor(() => engine.messages.some((m) => m.type === 'ready') || engine.exitCode !== null, 'the engine');
  assert.equal(engine.exitCode, null, engine.output);
}

async function add(code) {
  await ask(storage, 'pair', { code });
  const { pairing } = await waitFor(async () => {
    const current = await state();
    return current.pairing.status !== 'working' && current;
  }, 'pairing', 100_000);
  assert.equal(pairing.status, 'done', pairing.message);
  return pairing.deviceId;
}

before(async () => {
  [bulb, wheel] = await Promise.all([fakeDevice('bulb', bulbSpec), fakeDevice('wheel', wheelSpec), startEngine()]);
});
after(async () => {
  await Promise.all([engine, bulb?.child, wheel?.child].filter(Boolean).map(stop));
});

test('a wrong-length code is refused straight away', async () => {
  await assert.rejects(ask(storage, 'pair', { code: '123' }), /right length/);
});

test('adds the bulb and the wheel with their codes', async () => {
  bulbId = await add(bulb.code);
  wheelId = await add(`${wheel.code.slice(0, 4)}-${wheel.code.slice(4, 7)}-${wheel.code.slice(7)}`);
  const [light] = (await device(bulbId)).lights;
  assert.equal(light.canDim, true);
  assert.equal(light.canWarm, true);
  assert.deepEqual((await device(wheelId)).controls.map((c) => c.name), ['Channel 1', 'Channel 2', 'Channel 3']);
  assert.equal((await device(wheelId)).battery, 85);
  await waitFor(async () => (await device(wheelId)).connected && (await device(bulbId)).connected, 'both to connect');
});

test('saves what the bulb does when power comes back, on the bulb itself', async () => {
  const save = (changes) => ask(storage, 'setPowerOn', { deviceId: bulbId, endpoint: 1, changes });
  await save({ power: 'off' });
  assert.equal((await bulb.light()).startUpOnOff, 0);
  await save({ power: 'on', brightness: 50, warmth: 2700 });
  assert.deepEqual(
    (({ startUpOnOff, startUpLevel, startUpMireds }) => ({ startUpOnOff, startUpLevel, startUpMireds }))(await bulb.light()),
    { startUpOnOff: 1, startUpLevel: 127, startUpMireds: 370 },
  );
  assert.deepEqual((await device(bulbId)).lights[0].powerOn, { power: 'on', brightness: 50, warmth: 2703 });
  await save({ power: 'same', brightness: 'same', warmth: 'same' });
  assert.equal((await bulb.light()).startUpOnOff, null);
  await assert.rejects(save({ power: 'nonsense' }), /valid choice/);
});

test('can make a bulb blink', async () => {
  await ask(storage, 'blink', { deviceId: bulbId, endpoint: 1 });
});

test('does nothing to lights until you choose some', async () => {
  await wheel.press(1, { times: 3 });
  await delay(800);
  assert.equal((await bulb.light()).on, false);
});

test('turning channel 1 up switches the light on and brightens it', async () => {
  await ask(storage, 'updateControl', {
    deviceId: wheelId, controlId: 'channel1', changes: { lights: [{ deviceId: bulbId, endpoint: 1 }], step: 5 },
  });
  await wheel.press(1, { times: 8 });
  await delay(1500);
  const light = await bulb.light();
  assert.equal(light.on, true);
  assert.equal(light.level, Math.round(8 * 0.05 * 254)); // 8 clicks at 5% each, from off
});

test('turning down dims by the right amount and stops at 1%, still on', async () => {
  const { level } = await bulb.light();
  await delay(3100);
  await wheel.press(2, { times: 3 });
  await delay(1500);
  assert.equal((await bulb.light()).level, Math.round(level - 3 * 0.05 * 254));
  await wheel.press(2, { times: 18, gap: 40 });
  await delay(1500);
  const light = await bulb.light();
  assert.equal(light.level, 3);
  assert.equal(light.on, true);
});

test('pressing the wheel switches the light off, then on', async () => {
  await wheel.press(3);
  await waitFor(async () => !(await bulb.light()).on, 'the light to go off', 3000);
  await wheel.press(3);
  await waitFor(async () => (await bulb.light()).on, 'the light to go on', 3000);
});

test('double press and hold reach Apple Home without touching the light', async () => {
  engine.messages.length = 0;
  await wheel.press(3, { times: 2 });
  await delay(900);
  await wheel.press(3, { holdMs: 1000 });
  await delay(900);
  assert.deepEqual(buttons(), ['channel1-press:double', 'channel1-press:long']);
  assert.equal((await bulb.light()).on, true);
});

test('one turn is one button press in Apple Home, however far it went', async () => {
  engine.messages.length = 0;
  await wheel.press(4, { times: 10 });
  await delay(900);
  assert.deepEqual(buttons(), ['channel2-up:single']);
});

test('a virtual Home dimmer sets absolute brightness for its wheel channel', async () => {
  await ask(storage, 'updateControl', {
    deviceId: wheelId, controlId: 'channel1', changes: { lights: [{ deviceId: bulbId, endpoint: 1 }] },
  });
  const current = await device(wheelId);
  const channel = current.controls[0];
  assert.equal(channel.setup.showChannelInHome, true);
  assert.equal(channel.channelState.available, true);
  await ask(storage, 'setChannel', { deviceId: wheelId, controlId: 'channel1', changes: { on: true, brightness: 42 } });
  await waitFor(async () => (await bulb.light()).level === Math.round(0.42 * 254), 'Home dimmer brightness', 5000);
  await ask(storage, 'setChannel', { deviceId: wheelId, controlId: 'channel1', changes: { on: false } });
  await waitFor(async () => !(await bulb.light()).on, 'Home dimmer off', 5000);
});

test('the Apple Home channel exposes colour temperature for tunable-white groups', async () => {
  await ask(storage, 'updateControl', {
    deviceId: wheelId, controlId: 'channel1', changes: { lights: [{ deviceId: bulbId, endpoint: 1 }] },
  });
  const stateBefore = (await device(wheelId)).controls[0].channelState;
  assert.equal(stateBefore.canWarm, true);
  await ask(storage, 'setChannel', {
    deviceId: wheelId, controlId: 'channel1', changes: { colorTemperatureMireds: 270 },
  });
  await waitFor(async () => (await bulb.light()).mireds === 270, 'Home colour temperature', 5000);
});

test('channel 3 can change how warm the light is', async () => {
  await ask(storage, 'updateControl', {
    deviceId: wheelId, controlId: 'channel3', changes: { lights: [{ deviceId: bulbId, endpoint: 1 }], turn: 'warmth', step: 10 },
  });
  await wheel.press(7, { times: 2 });
  await delay(1500);
  assert.equal((await bulb.light()).mireds, Math.round(300 - 0.2 * (454 - 153)));
});

test('presses made while Homebridge was off are ignored when it comes back', async () => {
  await stop(engine);
  await wheel.press(3);
  await delay(700);
  await wheel.press(1, { times: 5 });
  await delay(700);
  const before = await bulb.light();
  await startEngine();
  await waitFor(async () => (await device(wheelId))?.connected && (await device(bulbId))?.connected, 'both to reconnect', 60_000);
  await delay(1500);
  assert.deepEqual(await bulb.light(), before);
  assert.deepEqual(buttons(), []);
  await wheel.press(3); // and it still works afterwards
  await waitFor(async () => (await bulb.light()).on !== before.on, 'the light to change', 3000);
});

test('a bulb losing power and coming back carries on working', async () => {
  await ask(storage, 'setPowerOn', { deviceId: bulbId, endpoint: 1, changes: { power: 'on' } });
  await bulb.stop();
  await waitFor(async () => !(await device(bulbId)).connected, 'the bulb to show as unreachable', 120_000).catch(() => {});
  bulb = await fakeDevice('bulb', bulbSpec);
  assert.equal((await bulb.light()).on, true);
  await waitFor(async () => (await device(bulbId)).connected, 'the bulb to reconnect', 120_000);
  await ask(storage, 'setPowerOn', { deviceId: bulbId, endpoint: 1, changes: { power: 'same' } });
  assert.equal((await bulb.light()).startUpOnOff, null);
});

test('removing the bulb also takes it off the wheel', async () => {
  await ask(storage, 'remove', { deviceId: bulbId });
  const now = await state();
  assert.deepEqual(now.devices.map((d) => d.id), [wheelId]);
  assert.deepEqual(now.devices[0].controls[0].setup.lights, []);
});

'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { tempFolder, start, stop, waitFor, fakeDevice, ask } = require('./helpers');

const storage = tempFolder('shared');
let home;
let engine;
let bulb;

async function askHome(action, value) {
  home.messages.length = 0;
  home.send({ action, value });
  return (await waitFor(() => home.messages.find((m) => 'result' in m), `Home to ${action}`, 100_000)).result;
}
async function homeCanControlIt() {
  for (const on of [true, false]) {
    assert.equal(await askHome('light', on), 'sent');
    await waitFor(async () => (await bulb.light()).on === on, 'the bulb to follow Home', 5000);
  }
}

before(async () => {
  home = start(path.join(__dirname, 'homeStandIn.js'), [tempFolder('home')], 7);
  engine = start(path.join(__dirname, '..', 'lib', 'engine', 'index.js'), [storage], 1);
  bulb = await fakeDevice('bulb', { folder: tempFolder('shared-bulb'), port: 5570, passcode: 20202041, discriminator: 768, host: 8 });
  await waitFor(() => home.messages.some((m) => m.ready) && engine.messages.some((m) => m.type === 'ready'), 'both to start');
});
after(() => Promise.all([home, engine, bulb?.child].filter(Boolean).map(stop)));

test('sharing a device with the plugin, then removing it, leaves the first home working', async () => {
  assert.equal(await askHome('pair', bulb.code), 'done');
  await homeCanControlIt();

  await ask(storage, 'pair', { code: await askHome('share') });
  const { pairing } = await waitFor(async () => {
    const state = await ask(storage, 'state');
    return state.pairing.status !== 'working' && state;
  }, 'the plugin to add it', 100_000);
  assert.equal(pairing.status, 'done', pairing.message);
  await homeCanControlIt(); // while both have it

  await ask(storage, 'remove', { deviceId: pairing.deviceId });
  assert.deepEqual((await ask(storage, 'state')).devices, []);
  await homeCanControlIt(); // and after the plugin lets go
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeControls } = require('../lib/engine/describe');

const loadRequest = () => import('../homebridge-ui/public/request.js');

test('page: a reply that never comes is given up on, so the page keeps updating', async () => {
  const { request } = await loadRequest();
  const lost = { request: () => new Promise(() => {}) }; // what a sleeping phone does
  await assert.rejects(request(lost, '/state', undefined, 50), /connection/i);
});

test('page: replies and refusals still come through', async () => {
  const { request } = await loadRequest();
  assert.equal(await request({ request: async (path) => path }, '/state', undefined, 50), '/state');
  await assert.rejects(request({ request: async () => { throw new Error('No'); } }, '/pair', {}, 50), /^Error: No$/);
});

const button = (number) => ({ number, behaviors: { supported: { switch: {} } }, stateOf: () => ({ featureMap: {} }) });

test('an IKEA wheel always has all three channels, even if some of it is slow to load', () => {
  const info = { vendorId: 0x117c, productId: 0x8000 };
  for (const count of [1, 5, 9]) {
    const found = describeControls(info, Array.from({ length: count }, (_, i) => button(i + 1)));
    assert.deepEqual(found.map((c) => [c.up, c.down, c.push]), [[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  }
});

test('other remotes list their buttons in order', () => {
  const found = describeControls({ vendorId: 0x117c, productId: 0x8001 }, [button(2), button(1)]);
  assert.deepEqual(found.map((c) => [c.name, c.push]), [['Button 1', 1], ['Button 2', 2]]);
});

test('IKEA\'s two-button switch always offers double press and hold, whatever it has told us so far', () => {
  const found = describeControls({ vendorId: 0x117c, productId: 0x8001 }, [button(1), button(2)]);
  assert.deepEqual(found.map((c) => [c.canDouble, c.canHold]), [[true, true], [true, true]]);
});

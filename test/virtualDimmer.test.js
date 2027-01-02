'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { VirtualDimmerAccessory } = require('../lib/home/virtualDimmerAccessory');

function fixture() {
  const handlers = new Map();
  const values = new Map();
  const characteristics = new Map();
  const characteristic = (name) => {
    if (!characteristics.has(name)) {
      characteristics.set(name, {
        onSet(fn) { handlers.set(name, fn); return this; },
      });
    }
    return characteristics.get(name);
  };
  const service = {
    setCharacteristic(name, value) { values.set(name, value); return this; },
    updateCharacteristic(name, value) { values.set(name, value); return this; },
    getCharacteristic: characteristic,
  };
  const info = { setCharacteristic() { return this; } };
  const accessory = {
    UUID: 'test-dimmer',
    services: [],
    getService(name) { return name === 'info' ? info : (name === 'light' ? service : undefined); },
    addService() { return service; },
  };
  const hap = {
    Service: { AccessoryInformation: 'info', Lightbulb: 'light' },
    Characteristic: { Manufacturer: 'manufacturer', Model: 'model', SerialNumber: 'serial', Name: 'name', On: 'on', Brightness: 'brightness' },
  };
  return { accessory, hap, handlers, values };
}

test('virtual dimmer reflects the assigned light group', () => {
  const f = fixture();
  const dimmer = new VirtualDimmerAccessory({ ...f, setState: async () => {} });
  dimmer.update({ name: 'Wheel Channel 1', lights: [{ on: true, brightness: 40 }, { on: true, brightness: 60 }] });
  assert.equal(f.values.get('name'), 'Wheel Channel 1');
  assert.equal(f.values.get('on'), true);
  assert.equal(f.values.get('brightness'), 50);
});

test('virtual dimmer sends HomeKit brightness and off changes to Matter callback', async () => {
  const f = fixture();
  const changes = [];
  const dimmer = new VirtualDimmerAccessory({ ...f, setState: async (value) => changes.push(value) });
  dimmer.update({ name: 'Wheel Channel 2', lights: [] });
  await f.handlers.get('brightness')(72);
  await f.handlers.get('brightness')(0);
  await f.handlers.get('on')(true);
  assert.deepEqual(changes, [{ on: true, brightness: 72 }, { on: false }, { on: true }]);
});

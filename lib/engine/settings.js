'use strict';

const fs = require('node:fs');
const { EventEmitter } = require('node:events');

const CHOICES = {
  turn: ['brightness', 'warmth', 'none'],
  press: ['toggle', 'on', 'off', 'full', 'none'],
  double: ['none', 'toggle', 'on', 'off', 'full'],
  hold: ['none', 'brighter', 'dimmer'],
};
const DEFAULT_STEP = 4; // percent for each click of the wheel

/** Names and remote setup. Saved to one small file, and changes work straight away. */
class Settings extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    this.data = load(file);
  }

  device(deviceId) {
    const saved = this.data.devices[deviceId] ?? {};
    return {
      name: saved.name,
      showInHome: saved.showInHome ?? true,
      showTurnsInHome: saved.showTurnsInHome ?? false,
    };
  }

  /** How one button or wheel channel is set up, with sensible defaults filled in. */
  control(deviceId, control) {
    const isWheel = control.up !== undefined;
    return {
      lights: [],
      turn: 'brightness',
      step: DEFAULT_STEP,
      press: 'toggle',
      double: 'none',
      hold: 'none',
      showChannelInHome: true,
      channelName: undefined,
      ...(isWheel ? {} : { turn: 'none' }),
      ...control.defaults,
      ...this.data.devices[deviceId]?.controls?.[control.id],
    };
  }

  updateDevice(deviceId, changes) {
    const device = this.#edit(deviceId);
    if (changes.name !== undefined) {
      device.name = String(changes.name).trim().slice(0, 60) || undefined;
    }
    for (const key of ['showInHome', 'showTurnsInHome']) {
      if (changes[key] !== undefined) {
        device[key] = Boolean(changes[key]);
      }
    }
    this.#save();
  }

  updateControl(deviceId, controlId, changes) {
    const device = this.#edit(deviceId);
    device.controls ??= {};
    const control = { ...device.controls[controlId] };
    for (const key of ['showChannelInHome']) {
      if (changes[key] !== undefined) control[key] = Boolean(changes[key]);
    }
    if (changes.channelName !== undefined) {
      control.channelName = String(changes.channelName).trim().slice(0, 60) || undefined;
    }
    for (const [key, allowed] of Object.entries(CHOICES)) {
      if (changes[key] !== undefined) {
        if (!allowed.includes(changes[key])) {
          throw new Error(`"${changes[key]}" isn't a valid choice.`);
        }
        control[key] = changes[key];
      }
    }
    if (changes.step !== undefined) {
      control.step = Math.min(25, Math.max(1, Number(changes.step) || DEFAULT_STEP));
    }
    if (changes.lights !== undefined) {
      control.lights = changes.lights.map(({ deviceId: id, endpoint }) => ({
        deviceId: String(id),
        endpoint: Number(endpoint),
      }));
    }
    device.controls[controlId] = control;
    this.#save();
  }

  /** Forgets a device, and takes it out of any remote that controlled it. */
  forget(deviceId) {
    delete this.data.devices[deviceId];
    for (const device of Object.values(this.data.devices)) {
      for (const control of Object.values(device.controls ?? {})) {
        control.lights = control.lights?.filter((light) => light.deviceId !== deviceId);
      }
    }
    this.#save();
  }

  #edit(deviceId) {
    this.data.devices[deviceId] ??= {};
    return this.data.devices[deviceId];
  }

  #save() {
    // Write to a spare file first, so a power cut can't leave half a file behind.
    const spare = `${this.file}.new`;
    fs.writeFileSync(spare, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(spare, this.file);
    this.emit('changed');
  }
}

function load(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { devices: {}, ...data };
  } catch (error) {
    if (error.code !== 'ENOENT') {
      fs.renameSync(file, `${file}.broken`);
    }
    return { devices: {} };
  }
}

module.exports = { Settings, DEFAULT_STEP };

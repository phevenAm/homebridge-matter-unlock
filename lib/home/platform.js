'use strict';

const { PLUGIN_NAME, PLATFORM_NAME } = require('../constants');
const { EngineProcess } = require('./engineProcess');
const { RemoteAccessory } = require('./remoteAccessory');
const { ChannelAccessory } = require('./channelAccessory');

/** Homebridge publishes the physical remote plus three virtual channel dimmers. */
class MatterUnlockPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.api = api;
    this.cached = new Map();
    this.remotes = new Map();
    this.channels = new Map();
    if (!config) return;

    this.engine = new EngineProcess({ storagePath: api.user.storagePath(), log, debug: Boolean(config.debug) });
    this.engine.on('state', ({ state }) => this.#sync(state));
    this.engine.on('button', ({ deviceId, button, press }) => this.remotes.get(deviceId)?.press(button, press));
    api.on('didFinishLaunching', () => this.engine.start());
    api.on('shutdown', () => this.engine.stop());
  }

  configureAccessory(accessory) {
    this.cached.set(accessory.UUID, accessory);
  }

  #sync({ devices, knownIds }) {
    for (const device of devices) {
      if (device.controls.length > 0 && device.showInHome) this.#showRemote(device);
      else this.#removeRemote(device.id);
      for (const control of device.controls.filter((candidate) => candidate.up !== undefined)) {
        if (control.setup.showChannelInHome && control.setup.lights.length) this.#showChannel(device, control);
        else this.#removeChannel(device.id, control.id);
      }
    }
    this.#removeOld(devices, knownIds);
  }

  #showRemote(device) {
    const looksLike = JSON.stringify([device.name, device.firmware, device.battery, RemoteAccessory.buttonsFor(device)]);
    if (this.remotes.get(device.id)?.looksLike === looksLike) return;
    const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:${device.id}`);
    const existing = this.cached.get(uuid);
    const accessory = existing ?? new this.api.platformAccessory(device.name, uuid, this.api.hap.Categories.PROGRAMMABLE_SWITCH);
    accessory.context.deviceId = device.id;
    const remote = new RemoteAccessory({ accessory, hap: this.api.hap });
    remote.update(device);
    remote.looksLike = looksLike;
    this.remotes.set(device.id, remote);
    this.#register(accessory, existing, `Added ${device.name} to Apple Home`);
  }

  #showChannel(device, control) {
    const key = `${device.id}/${control.id}`;
    const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:channel:${key}`);
    const existing = this.cached.get(uuid);
    const name = control.setup.channelName || `${device.name} ${control.name}`;
    const accessory = existing ?? new this.api.platformAccessory(name.slice(0, 64), uuid, this.api.hap.Categories.LIGHTBULB);
    const channel = this.channels.get(key)?.accessory === accessory
      ? this.channels.get(key)
      : new ChannelAccessory({ accessory, hap: this.api.hap, engine: this.engine, deviceId: device.id, controlId: control.id });
    const changed = channel.update(device, control);
    this.channels.set(key, channel);
    if (existing) {
      if (changed) this.api.updatePlatformAccessories([accessory]);
    } else {
      this.#register(accessory, undefined, `Added ${name} dimmer to Apple Home`);
    }
  }

  #register(accessory, existing, message) {
    if (existing) this.api.updatePlatformAccessories([accessory]);
    else {
      this.cached.set(accessory.UUID, accessory);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.log.info(message);
    }
  }

  #removeRemote(deviceId) {
    const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:${deviceId}`);
    const accessory = this.cached.get(uuid);
    if (accessory) this.#unregister(uuid, accessory);
    this.remotes.delete(deviceId);
  }

  #removeChannel(deviceId, controlId) {
    const key = `${deviceId}/${controlId}`;
    const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:channel:${key}`);
    const accessory = this.cached.get(uuid);
    if (accessory) this.#unregister(uuid, accessory);
    this.channels.delete(key);
  }

  #unregister(uuid, accessory) {
    this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
    this.cached.delete(uuid);
    this.log.info(`Removed ${accessory.displayName} from Apple Home`);
  }

  #removeOld(devices, knownIds) {
    const present = new Set(devices.map((device) => device.id));
    for (const [uuid, accessory] of this.cached) {
      const { deviceId, controlId } = accessory.context;
      if (!deviceId || present.has(deviceId)) continue;
      if (!knownIds.includes(deviceId)) {
        this.#unregister(uuid, accessory);
        this.remotes.delete(deviceId);
        if (controlId) this.channels.delete(`${deviceId}/${controlId}`);
      }
    }
  }
}

module.exports = { MatterUnlockPlatform };

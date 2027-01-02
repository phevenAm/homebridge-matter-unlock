'use strict';

const { PLUGIN_NAME, PLATFORM_NAME } = require('../constants');
const { EngineProcess } = require('./engineProcess');
const { RemoteAccessory } = require('./remoteAccessory');
const { VirtualDimmerAccessory } = require('./virtualDimmerAccessory');

/**
 * The Homebridge side. Shows remotes in Apple Home.
 * Lights aren't shown here, because they're already in Apple Home themselves.
 */
class MatterUnlockPlatform {
  constructor(log, config, api) {
    this.log = log;
    this.api = api;
    this.cached = new Map();
    this.remotes = new Map();
    this.dimmers = new Map();

    // Homebridge also starts plugins that aren't set up yet, with no settings.
    if (!config) {
      return;
    }

    this.engine = new EngineProcess({
      storagePath: api.user.storagePath(),
      log,
      debug: Boolean(config.debug),
    });
    this.engine.on('state', ({ state }) => this.#sync(state));
    this.engine.on('button', ({ deviceId, button, press }) => this.remotes.get(deviceId)?.press(button, press));

    api.on('didFinishLaunching', () => this.engine.start());
    api.on('shutdown', () => this.engine.stop());
  }

  /** Homebridge hands back the remotes it remembers from last time. */
  configureAccessory(accessory) {
    this.cached.set(accessory.UUID, accessory);
  }

  #sync({ devices, knownIds }) {
    for (const device of devices) {
      if (device.controls.length > 0 && device.showInHome) {
        this.#show(device);
        this.#showDimmers(device, devices);
      }
    }
    this.#removeOld(devices, knownIds);
  }

  #show(device) {
    const looksLike = JSON.stringify([
      device.name, device.firmware, device.battery, RemoteAccessory.buttonsFor(device),
    ]);
    if (this.remotes.get(device.id)?.looksLike === looksLike) {
      return;
    }

    const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:${device.id}`);
    const existing = this.cached.get(uuid);
    const accessory = existing ?? new this.api.platformAccessory(
      device.name,
      uuid,
      this.api.hap.Categories.PROGRAMMABLE_SWITCH,
    );
    accessory.context.deviceId = device.id;

    const remote = new RemoteAccessory({ accessory, hap: this.api.hap });
    remote.update(device);
    remote.looksLike = looksLike;
    this.remotes.set(device.id, remote);

    if (existing) {
      this.api.updatePlatformAccessories([accessory]);
    } else {
      this.cached.set(uuid, accessory);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.log.info(`Added ${device.name} to Apple Home`);
    }
  }


  #showDimmers(device) {
    const lightsById = new Map((device.lights ?? []).map((light) => [`${device.id}/${light.endpoint}`, light]));
    const wanted = new Set();
    for (const control of device.controls) {
      if (control.up === undefined || control.setup?.turn !== 'brightness' || !control.setup.lights?.length) continue;
      const id = `${device.id}/${control.id}`;
      wanted.add(id);
      const name = `${device.name} ${control.name}`;
      const targets = control.setup.lights;
      const looksLike = JSON.stringify([name, targets]);
      let entry = this.dimmers.get(id);
      const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:dimmer:${id}`);
      const existing = this.cached.get(uuid);
      if (!entry || entry.looksLike !== looksLike) {
        const accessory = existing ?? new this.api.platformAccessory(name, uuid, this.api.hap.Categories.LIGHTBULB);
        accessory.context.dimmerId = id;
        const dimmer = new VirtualDimmerAccessory({
          accessory, hap: this.api.hap,
          setState: (changes) => this.engine.setLightState({ targets, ...changes }),
        });
        entry = { accessory, dimmer, looksLike };
        this.dimmers.set(id, entry);
        if (existing) this.api.updatePlatformAccessories([accessory]);
        else {
          this.cached.set(uuid, accessory);
          this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
          this.log.info(`Added ${name} dimmer to Apple Home`);
        }
      }
      entry.dimmer.update({
        name,
        lights: targets.map((target) => lightsById.get(`${target.deviceId}/${target.endpoint}`)),
      });
    }
    for (const [id, entry] of this.dimmers) {
      if (id.startsWith(`${device.id}/`) && !wanted.has(id)) {
        this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [entry.accessory]);
        this.cached.delete(entry.accessory.UUID);
        this.dimmers.delete(id);
      }
    }
  }

  /**
   * Taking a remote out of Apple Home deletes its automations, so only do it when it was
   * really removed or hidden, never just because it hasn't loaded yet.
   */
  #removeOld(devices, knownIds) {
    for (const [uuid, accessory] of this.cached) {
      const { deviceId, dimmerId } = accessory.context;
      const ownerId = deviceId ?? dimmerId?.split('/')[0];
      const hidden = devices.some((device) => device.id === ownerId && !device.showInHome);
      if (knownIds.includes(ownerId) && !hidden) {
        continue;
      }
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      this.cached.delete(uuid);
      this.remotes.delete(ownerId);
      if (dimmerId) this.dimmers.delete(dimmerId);
      this.log.info(`Removed ${accessory.displayName} from Apple Home`);
    }
  }
}

module.exports = { MatterUnlockPlatform };

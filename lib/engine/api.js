'use strict';

const { setPowerOn } = require('./powerOn');

const BLINK_SECONDS = 5;

/** Everything the settings page can ask for. */
function createApi({ controller, settings, remotes, log }) {
  const find = (deviceId) => {
    const device = controller.devices().find((candidate) => candidate.id === deviceId);
    if (!device) {
      throw new Error('That device isn\'t here any more.');
    }
    return device;
  };

  const nameOf = (deviceId) => settings.device(deviceId).name ?? find(deviceId).name;
  const reach = (deviceId, endpoint) => {
    const name = nameOf(deviceId);
    if (!controller.isConnected(deviceId)) {
      throw new Error(`${name} isn't reachable. Check it has power, then try again.`);
    }
    const target = controller.endpoint(deviceId, Number(endpoint));
    if (!target) {
      throw new Error('That light isn\'t here any more.');
    }
    return target;
  };

  const api = {
    state() {
      return {
        pairing: controller.pairing,
        knownIds: controller.ids(),
        devices: numberSameNames(controller.devices().map((device) => {
          const saved = settings.device(device.id);
          return {
            ...device,
            ...saved,
            name: saved.name ?? device.name,
            controls: device.controls.map((control) => ({
              ...control,
              setup: settings.control(device.id, control),
              channelState: control.up !== undefined
                ? remotes.lights.snapshot(settings.control(device.id, control).lights) : undefined,
            })),
            lastAction: remotes.lastAction(device.id),
          };
        })),
      };
    },

    pair({ code }) {
      controller.pair(code);
    },

    async remove({ deviceId }) {
      await controller.remove(deviceId);
      settings.forget(deviceId);
    },

    updateDevice({ deviceId, changes }) {
      find(deviceId);
      settings.updateDevice(deviceId, changes);
    },

    async setChannel({ deviceId, controlId, changes }) {
      find(deviceId);
      await remotes.setChannel(deviceId, controlId, changes ?? {});
    },

    updateControl({ deviceId, controlId, changes }) {
      const known = find(deviceId).controls.some((control) => control.id === controlId);
      if (!known) {
        throw new Error('That button isn\'t on this remote.');
      }
      settings.updateControl(deviceId, controlId, changes);
    },

    /** Makes a light blink, so you can tell which one it is. */
    async blink({ deviceId, endpoint }) {
      const target = reach(deviceId, endpoint);
      if (target.behaviors.supported.identify === undefined) {
        throw new Error('This one can\'t blink.');
      }
      await target.commandsOf('identify').identify({ identifyTime: BLINK_SECONDS });
    },

    async setPowerOn({ deviceId, endpoint, changes }) {
      const target = reach(deviceId, endpoint);
      await setPowerOn(controller.peer(deviceId), target, changes);
      log.info(`${nameOf(deviceId)}: saved what it does when the power comes back`);
    },
  };
  return api;
}

/** Two of the same bulb would look identical in a list, so the second becomes "... 2". */
function numberSameNames(devices) {
  const seen = new Map();
  return devices.map((device) => {
    const count = (seen.get(device.name) ?? 0) + 1;
    seen.set(device.name, count);
    return count === 1 ? device : { ...device, name: `${device.name} ${count}` };
  });
}

module.exports = { createApi, numberSameNames };

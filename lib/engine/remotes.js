'use strict';

const { PressCounter } = require('./pressCounter');
const { LightGroup } = require('./lightGroup');

const HOLD_REPEAT_MS = 350;
const HOLD_STEP_PERCENT = 7;
const HOLD_LIMIT_MS = 10_000;
const NEW_TURN_AFTER_MS = 1200;

/** Turns what a remote sends into what the lights do, and into button presses for Apple Home. */
class Remotes {
  constructor({ controller, settings, log, onButton }) {
    this.controller = controller;
    this.settings = settings;
    this.log = log;
    this.onButton = onButton;
    this.lights = new LightGroup({ controller, log });
    this.counters = new Map();
    this.holds = new Map();
    this.lastTurn = new Map();
    this.lastSeen = new Map();
  }

  handle({ deviceId, endpoint, name, data }) {
    const device = this.controller.devices().find((candidate) => candidate.id === deviceId);
    const control = device?.controls.find((c) => [c.up, c.down, c.push].includes(endpoint));
    if (!control) {
      return;
    }
    const setup = this.settings.control(deviceId, control);
    if (endpoint === control.push) {
      this.#pressed({ deviceId, control, setup, name, data });
    } else {
      this.#turned({ deviceId, control, setup, name, data, direction: endpoint === control.up ? 1 : -1 });
    }
  }

  /** Apply a virtual Apple Home dimmer change to the same lights as the wheel. */
  async setChannel(deviceId, controlId, changes) {
    const device = this.controller.devices().find((candidate) => candidate.id === deviceId);
    const control = device?.controls.find((candidate) => candidate.id === controlId);
    if (!control || control.up === undefined) throw new Error('That wheel channel is no longer available.');
    const setup = this.settings.control(deviceId, control);
    if (!setup.lights.length) throw new Error('Assign at least one light to this channel first.');
    if (changes.on !== undefined) {
      if (changes.on && Number(changes.brightness ?? 100) > 0) {
        await this.lights.setBrightness(setup.lights, changes.brightness ?? 100);
      } else {
        await this.lights.setPower(setup.lights, false);
      }
    } else if (changes.brightness !== undefined) {
      if (Number(changes.brightness) <= 0) await this.lights.setPower(setup.lights, false);
      else await this.lights.setBrightness(setup.lights, changes.brightness);
    }
    if (changes.colorTemperatureMireds !== undefined) {
      await this.lights.setColorTemperature(setup.lights, changes.colorTemperatureMireds);
    }
  }

  /** The last thing each remote did, so the settings page can show it live. */
  lastAction(deviceId) {
    return this.lastSeen.get(deviceId);
  }

  #turned({ deviceId, control, setup, name, data, direction }) {
    const key = `${deviceId}/${control.id}/${direction}`;
    if (!this.counters.has(key)) {
      this.counters.set(key, new PressCounter());
    }
    const clicks = this.counters.get(key).add(name, data);
    if (clicks === 0) {
      return;
    }
    this.#saw(deviceId, control, direction > 0 ? 'turned up' : 'turned down');

    const percent = direction * clicks * setup.step;
    if (setup.turn === 'brightness') {
      this.lights.dim(setup.lights, percent);
    } else if (setup.turn === 'warmth') {
      this.lights.warm(setup.lights, percent);
    }

    // For Apple Home, one turn is one button press however far it went.
    const now = Date.now();
    const isNewTurn = now - (this.lastTurn.get(key) ?? 0) > NEW_TURN_AFTER_MS;
    this.lastTurn.set(key, now);
    if (isNewTurn) {
      this.onButton({ deviceId, button: `${control.id}-${direction > 0 ? 'up' : 'down'}`, press: 'single' });
    }
  }

  #pressed({ deviceId, control, setup, name, data }) {
    const report = (press) => {
      this.#saw(deviceId, control, { single: 'pressed', double: 'double pressed', long: 'held' }[press]);
      this.onButton({ deviceId, button: `${control.id}-press`, press });
    };

    switch (name) {
      case 'multiPressComplete': {
        const presses = data.totalNumberOfPressesCounted;
        if (presses === 1) {
          report('single');
          this.#act(setup.press, setup.lights);
        } else if (presses === 2) {
          report('double');
          this.#act(setup.double, setup.lights);
        }
        break;
      }
      case 'shortRelease': // remotes that can't double press never send the event above
        if (!control.canDouble) {
          report('single');
          this.#act(setup.press, setup.lights);
        }
        break;
      case 'longPress':
        report('long');
        this.#startHold(`${deviceId}/${control.id}`, setup);
        break;
      case 'longRelease':
        this.#stopHold(`${deviceId}/${control.id}`);
        break;
    }
  }

  #act(action, lights) {
    if (action === 'toggle') {
      this.lights.toggle(lights);
    } else if (action === 'on' || action === 'off') {
      this.lights.power(lights, action === 'on');
    } else if (action === 'full') {
      this.lights.dim(lights, 100);
    }
  }

  #startHold(key, setup) {
    this.#stopHold(key);
    const direction = { brighter: 1, dimmer: -1 }[setup.hold];
    if (!direction) {
      return;
    }
    const step = () => this.lights.dim(setup.lights, direction * HOLD_STEP_PERCENT);
    step();
    const repeat = setInterval(step, HOLD_REPEAT_MS);
    // In case the "let go" message never arrives.
    const limit = setTimeout(() => this.#stopHold(key), HOLD_LIMIT_MS);
    this.holds.set(key, { repeat, limit });
  }

  #stopHold(key) {
    const hold = this.holds.get(key);
    if (hold) {
      clearInterval(hold.repeat);
      clearTimeout(hold.limit);
      this.holds.delete(key);
    }
  }

  #saw(deviceId, control, what) {
    this.lastSeen.set(deviceId, { controlId: control.id, what, at: Date.now() });
  }
}

module.exports = { Remotes };

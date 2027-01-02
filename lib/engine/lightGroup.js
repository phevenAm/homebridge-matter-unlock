'use strict';

const LOWEST = 3; // about 1%. Going lower would switch some bulbs off.
const HIGHEST = 254;
const SETTLE_MS = 3000;
const FADE_TENTHS = 3;

/**
 * The lights one remote control works. Turning a wheel quickly makes lots of small changes,
 * so each light only ever has one command in flight and the rest are rolled into the next.
 */
class LightGroup {
  constructor({ controller, log }) {
    this.controller = controller;
    this.log = log;
    this.movers = new Map();
  }

  /** Brighter or dimmer, in percent. Turning up switches an off light on. */
  dim(targets, percent) {
    return this.#move(targets, 'dim', (percent / 100) * HIGHEST);
  }

  /** Cooler (positive) or warmer (negative), in percent of the range the light can do. */
  warm(targets, percent) {
    return this.#move(targets, 'warm', percent);
  }

  /** If any are on, all go off. Otherwise all go on. */
  async toggle(targets) {
    const lights = this.#find(targets);
    const anyOn = lights.some(({ endpoint }) => endpoint.stateOf('onOff').onOff);
    await this.#switchAll(lights, !anyOn);
  }

  async power(targets, on) {
    await this.#switchAll(this.#find(targets), on);
  }

  /** Sets an absolute brightness, matching a Home app dimmer slider. */
  async setBrightness(targets, percent) {
    const level = Math.min(100, Math.max(1, Number(percent) || 1));
    const lights = this.#find(targets);
    this.#requireAll(targets, lights);
    await Promise.all(lights.map(({ key, endpoint }) => this.#strictRun(key, async () => {
      if (endpoint.behaviors.supported.levelControl === undefined) {
        await endpoint.commandsOf('onOff').on();
        return;
      }
      await endpoint.commandsOf('levelControl').moveToLevelWithOnOff({
        level: Math.max(LOWEST, Math.round((level / 100) * HIGHEST)),
        transitionTime: FADE_TENTHS,
        optionsMask: {},
        optionsOverride: {},
      });
    })));
  }

  /** Sets the shared white colour temperature from Apple Home, in mireds. */
  async setColorTemperature(targets, mireds) {
    const lights = this.#find(targets);
    this.#requireAll(targets, lights);
    const capable = lights.filter(({ endpoint }) => {
      if (endpoint.behaviors.supported.colorControl === undefined) return false;
      const colour = endpoint.stateOf('colorControl');
      return colour.colorTempPhysicalMaxMireds > colour.colorTempPhysicalMinMireds;
    });
    if (capable.length !== lights.length) {
      throw new Error('Every light in this group needs adjustable white colour temperature.');
    }
    await Promise.all(capable.map(({ key, endpoint }) => this.#strictRun(key, () => {
      const colour = endpoint.stateOf('colorControl');
      const value = Math.max(colour.colorTempPhysicalMinMireds,
        Math.min(colour.colorTempPhysicalMaxMireds, Number(mireds)));
      return endpoint.commandsOf('colorControl').moveToColorTemperature({
        colorTemperatureMireds: Math.round(value),
        transitionTime: FADE_TENTHS,
        optionsMask: {},
        optionsOverride: {},
      });
    })));
  }

  /** Switches a virtual Home dimmer's entire group and reports failed commands. */
  async setPower(targets, on) {
    const lights = this.#find(targets);
    this.#requireAll(targets, lights);
    await Promise.all(lights.map(({ key, endpoint }) => this.#strictRun(key, () =>
      endpoint.commandsOf('onOff')[on ? 'on' : 'off']())));
  }

  #requireAll(targets, lights) {
    if (!targets.length || lights.length !== targets.length) {
      throw new Error('One or more assigned lights are not reachable.');
    }
  }

  async #strictRun(key, command) {
    try {
      await command();
    } catch (error) {
      this.log.warn(`Light ${key} didn't respond: ${error?.message ?? error}`);
      throw error;
    }
  }

  /** A compact snapshot for the virtual HomeKit dimmer. */
  snapshot(targets) {
    const lights = this.#find(targets).map(({ endpoint }) => {
      const colour = endpoint.behaviors.supported.colorControl === undefined
        ? undefined : endpoint.stateOf('colorControl');
      const canWarm = Boolean(colour && colour.colorTempPhysicalMaxMireds > colour.colorTempPhysicalMinMireds);
      return {
        on: endpoint.stateOf('onOff').onOff,
        level: endpoint.behaviors.supported.levelControl === undefined
          ? 100 : ((endpoint.stateOf('levelControl').currentLevel ?? HIGHEST) / HIGHEST) * 100,
        canWarm,
        mireds: canWarm ? colour.colorTemperatureMireds : undefined,
      };
    });
    const on = lights.some((light) => light.on);
    const canWarm = lights.length > 0 && lights.every((light) => light.canWarm);
    return {
      on,
      brightness: lights.length
        ? Math.round(lights.reduce((sum, light) => sum + light.level, 0) / lights.length) : 100,
      canWarm,
      colorTemperatureMireds: canWarm
        ? Math.round(lights.reduce((sum, light) => sum + (light.mireds ?? 370), 0) / lights.length) : undefined,
      available: lights.length === targets.length && lights.length > 0,
    };
  }

  async #switchAll(lights, on) {
    await Promise.all(lights.map(({ key, endpoint }) => {
      this.movers.delete(key);
      return this.#run(key, () => endpoint.commandsOf('onOff')[on ? 'on' : 'off']());
    }));
  }

  #find(targets) {
    return targets.flatMap(({ deviceId, endpoint: number }) => {
      const endpoint = this.controller.endpoint(deviceId, number);
      const usable = endpoint && this.controller.isConnected(deviceId);
      return usable ? [{ key: `${deviceId}/${number}`, endpoint }] : [];
    });
  }

  async #move(targets, action, amount) {
    await Promise.all(this.#find(targets).map(({ key, endpoint }) => {
      const id = `${key}/${action}`;
      let mover = this.movers.get(id);
      if (!mover) {
        mover = new Mover(action === 'dim' ? dimmer(endpoint) : warmer(endpoint));
        this.movers.set(id, mover);
      }
      return this.#run(key, () => mover.move(amount));
    }));
  }

  async #run(key, command) {
    try {
      await command();
    } catch (error) {
      this.log.warn(`Light ${key} didn't respond: ${error?.message ?? error}`);
    }
  }
}

/** Keeps one value heading to its latest target, one command at a time. */
class Mover {
  constructor({ read, write, limits }) {
    this.read = read;
    this.write = write;
    this.limits = limits;
    this.target = undefined;
    this.lastMoveAt = 0;
    this.busy = undefined;
  }

  move(amount) {
    const now = Date.now();
    // Mid-turn, build on where we're heading. The light is still fading, so its own value is behind.
    const from = this.target !== undefined && now - this.lastMoveAt < SETTLE_MS ? this.target : this.read();
    this.lastMoveAt = now;
    if (from === undefined) {
      return undefined;
    }
    const [low, high] = this.limits();
    const next = Math.min(high, Math.max(low, from + amount));
    const goingDownFromOff = from === 0 && amount < 0;
    if (goingDownFromOff) {
      return undefined;
    }
    this.target = next;
    this.busy ??= this.#send().finally(() => {
      this.busy = undefined;
    });
    return this.busy;
  }

  async #send() {
    let sent;
    while (sent !== this.target) {
      const next = this.target;
      try {
        await this.write(next, sent === undefined || next > sent);
      } catch (error) {
        this.target = undefined;
        throw error;
      }
      sent = next;
    }
  }
}

function dimmer(endpoint) {
  const isOn = () => endpoint.stateOf('onOff').onOff;
  if (endpoint.behaviors.supported.levelControl === undefined) {
    return { read: () => undefined, write: async () => {}, limits: () => [0, 0] };
  }
  return {
    read: () => (isOn() ? endpoint.stateOf('levelControl').currentLevel ?? HIGHEST : 0),
    limits: () => [LOWEST, endpoint.stateOf('levelControl').maxLevel ?? HIGHEST],
    write: (level) => endpoint.commandsOf('levelControl').moveToLevelWithOnOff({
      level: Math.round(level),
      transitionTime: FADE_TENTHS,
      optionsMask: {},
      optionsOverride: {},
    }),
  };
}

function warmer(endpoint) {
  const colour = () => endpoint.stateOf('colorControl');
  const supported = endpoint.behaviors.supported.colorControl !== undefined
    && colour().colorTempPhysicalMaxMireds > 0;
  if (!supported) {
    return { read: () => undefined, write: async () => {}, limits: () => [0, 0] };
  }
  const coolest = colour().colorTempPhysicalMinMireds;
  const warmest = colour().colorTempPhysicalMaxMireds;
  const range = warmest - coolest;
  // Worked in percent, 0 = warmest, 100 = coolest.
  return {
    read: () => (endpoint.stateOf('onOff').onOff
      ? ((warmest - (colour().colorTemperatureMireds ?? warmest)) / range) * 100
      : undefined),
    limits: () => [0, 100],
    write: (percent) => endpoint.commandsOf('colorControl').moveToColorTemperature({
      colorTemperatureMireds: Math.round(warmest - (percent / 100) * range),
      transitionTime: FADE_TENTHS,
      optionsMask: {},
      optionsOverride: {},
    }),
  };
}

module.exports = { LightGroup, LOWEST, HIGHEST };

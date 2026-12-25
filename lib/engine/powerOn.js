'use strict';

const { Read } = require('@matter/main/protocol');

/**
 * What a light does when mains power comes back.
 *
 * Matter keeps these on the bulb itself, so they still work with Homebridge switched off.
 */

const POWER = { off: 0, on: 1 }; // null means "same as before"
const FULL = 254;

const FIELDS = {
  power: {
    behavior: 'onOff',
    attribute: 'startUpOnOff',
    toDevice: (value) => (value === 'same' ? null : POWER[value]),
    fromDevice: (value) => (value === null ? 'same' : { 0: 'off', 1: 'on', 2: 'flip' }[value]),
  },
  brightness: {
    behavior: 'levelControl',
    attribute: 'startUpCurrentLevel',
    toDevice: (value) => (value === 'same' ? null : Math.max(1, Math.round((value / 100) * FULL))),
    fromDevice: (value) => (value === null ? 'same' : Math.max(1, Math.round((value / FULL) * 100))),
  },
  warmth: {
    behavior: 'colorControl',
    attribute: 'startUpColorTemperatureMireds',
    toDevice: (value, state) => (value === 'same'
      ? null
      : clamp(Math.round(1_000_000 / value), state.colorTempPhysicalMinMireds, state.colorTempPhysicalMaxMireds)),
    fromDevice: (value) => (value === null ? 'same' : Math.round(1_000_000 / value)),
  },
};

/** Current settings. A field is missing if the light doesn't support it. */
function powerOnState(endpoint) {
  const result = {};
  for (const [name, field] of Object.entries(FIELDS)) {
    if (supports(endpoint, field)) {
      const value = endpoint.stateOf(field.behavior)[field.attribute];
      result[name] = value === undefined ? 'same' : field.fromDevice(value);
    }
  }
  return result;
}

/**
 * Saves new settings on the light, then reads them back from the light itself.
 * Some bulbs say yes and then ignore it, so we check rather than trust the reply.
 */
async function setPowerOn(node, endpoint, changes) {
  for (const [name, value] of Object.entries(changes)) {
    const field = FIELDS[name];
    if (!field) {
      throw new Error(`Unknown setting: ${name}`);
    }
    if (!supports(endpoint, field)) {
      throw new Error('This device doesn\'t support that setting.');
    }
    const wanted = field.toDevice(value, endpoint.stateOf(field.behavior));
    if (wanted === undefined || Number.isNaN(wanted)) {
      throw new Error(`"${value}" isn't a valid choice.`);
    }
    await endpoint.setStateOf(field.behavior, { [field.attribute]: wanted });

    const saved = await readFresh(node, endpoint, field);
    if (saved !== wanted) {
      throw new Error('The device didn\'t keep that setting. It may need a firmware update.');
    }
  }
}

function supports(endpoint, field) {
  const type = endpoint.behaviors.supported[field.behavior];
  if (type === undefined) {
    return false;
  }
  return endpoint.behaviors.elementsOf(type).attributes.has(field.attribute);
}

async function readFresh(node, endpoint, field) {
  const { cluster } = endpoint.behaviors.supported[field.behavior];
  const request = {
    ...Read({
      attributes: [{
        endpointId: endpoint.number,
        clusterId: cluster.id,
        attributeId: cluster.attributes[field.attribute].id,
      }],
      fabricFilter: true,
    }),
    includeKnownVersions: true,
  };
  for await (const chunk of node.interaction.read(request)) {
    for await (const report of chunk) {
      if (report.kind === 'attr-value') {
        return report.value;
      }
    }
  }
  return undefined;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

module.exports = { powerOnState, setPowerOn, FIELDS };

'use strict';

const { powerOnState } = require('./powerOn');

const IKEA = 0x117c;
const SCROLL_WHEEL = 0x8000;
const TWO_BUTTON = 0x8001;

const LIGHT_TYPES = new Set([0x0100, 0x0101, 0x010c, 0x010d]);
const PLUG_TYPES = new Set([0x010a, 0x010b]);

/**
 * IKEA's BILRESA wheel shows up as nine separate buttons, three for each of its channels:
 * turned up, turned down, pressed.
 */
const WHEEL_CONTROLS = [1, 2, 3].map((channel) => ({
  id: `channel${channel}`,
  name: `Channel ${channel}`,
  up: channel * 3 - 2,
  down: channel * 3 - 1,
  push: channel * 3,
}));

/** Boils a Matter device down to the plain facts the rest of the plugin needs. */
function describeNode(peer) {
  const info = stateOf(peer, 'basicInformation') ?? {};
  const endpoints = [...peer.endpoints];
  const battery = endpoints
    .map((endpoint) => stateOf(endpoint, 'powerSource')?.batPercentRemaining)
    .find((value) => typeof value === 'number');

  return {
    id: String(peer.peerAddress.nodeId),
    name: info.nodeLabel || info.productName || 'Matter device',
    maker: info.vendorName || '',
    model: info.productName || '',
    serial: info.serialNumber || '',
    firmware: info.softwareVersionString || '',
    connected: peer.lifecycle.isConnected,
    battery: battery === undefined ? undefined : Math.round(battery / 2), // reported in half percents
    lights: endpoints.filter(isLightOrPlug).map((endpoint) => describeLight(endpoint)),
    controls: describeControls(info, endpoints),
    buttonsFound: endpoints.filter((endpoint) => endpoint.behaviors.supported.switch !== undefined).length,
    productCode: [info.vendorId, info.productId].map((n) => Number(n ?? 0).toString(16).padStart(4, '0')).join('-'),
  };
}

function isLightOrPlug(endpoint) {
  return endpoint.behaviors.supported.onOff !== undefined
    && deviceTypes(endpoint).some((type) => LIGHT_TYPES.has(type) || PLUG_TYPES.has(type));
}

function describeLight(endpoint) {
  const bridged = stateOf(endpoint, 'bridgedDeviceBasicInformation');
  const colour = stateOf(endpoint, 'colorControl');
  return {
    endpoint: endpoint.number,
    name: bridged?.nodeLabel || bridged?.productName || undefined, // only lights behind a bridge have their own
    kind: deviceTypes(endpoint).some((type) => PLUG_TYPES.has(type)) ? 'plug' : 'light',
    on: stateOf(endpoint, 'onOff')?.onOff ?? undefined,
    brightness: stateOf(endpoint, 'onOff')?.onOff
      ? Math.round(((stateOf(endpoint, 'levelControl')?.currentLevel ?? 254) / 254) * 100)
      : 0,
    canDim: stateOf(endpoint, 'levelControl') !== undefined,
    canWarm: typeof colour?.colorTempPhysicalMinMireds === 'number' && colour.colorTempPhysicalMaxMireds > 0,
    powerOn: powerOnState(endpoint),
  };
}

function describeControls(info, endpoints) {
  const buttons = endpoints
    .filter((endpoint) => endpoint.behaviors.supported.switch !== undefined)
    .sort((a, b) => a.number - b.number);
  if (info.vendorId === IKEA && info.productId === SCROLL_WHEEL) {
    return WHEEL_CONTROLS.map((control) => ({ ...control, canHold: true, canDouble: true }));
  }
  if (info.vendorId === IKEA && info.productId === TWO_BUTTON) {
    // We know what this one can do, so don't rely on it having told us yet.
    return buttons.map((endpoint, index) => ({
      id: `button${endpoint.number}`,
      name: `Button ${index + 1}`,
      push: endpoint.number,
      canHold: true,
      canDouble: true,
      defaults: { hold: index === 0 ? 'brighter' : 'dimmer' },
    }));
  }
  return buttons.map((endpoint, index) => {
    const features = stateOf(endpoint, 'switch')?.featureMap ?? {};
    return {
      id: `button${endpoint.number}`,
      name: buttons.length === 1 ? 'Button' : `Button ${index + 1}`,
      push: endpoint.number,
      canHold: Boolean(features.momentarySwitchLongPress),
      canDouble: Boolean(features.momentarySwitchMultiPress),
    };
  });
}

function deviceTypes(endpoint) {
  return (stateOf(endpoint, 'descriptor')?.deviceTypeList ?? []).map((entry) => Number(entry.deviceType));
}

function stateOf(endpoint, behaviorId) {
  if (endpoint.behaviors.supported[behaviorId] === undefined) {
    return undefined;
  }
  try {
    return endpoint.stateOf(behaviorId);
  } catch {
    return undefined;
  }
}

module.exports = { describeNode, describeControls, stateOf, WHEEL_CONTROLS };

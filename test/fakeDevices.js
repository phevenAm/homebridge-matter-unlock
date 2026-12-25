'use strict';

/**
 * Pretend devices for testing: an IKEA bulb, scroll wheel and two-button remote, and a Hue-style bridge.
 * Run on its own: node test/fakeDevices.js <folder> <bulb|wheel|twoButton|bridge> <port> <passcode> <discriminator>
 */
const { Environment, ServerNode, Endpoint, VendorId } = require('@matter/main');
const { ColorTemperatureLightDevice } = require('@matter/main/devices/color-temperature-light');
const { GenericSwitchDevice } = require('@matter/main/devices/generic-switch');
const { PowerSourceServer } = require('@matter/main/behaviors/power-source');
const { BridgedDeviceBasicInformationServer } = require('@matter/main/behaviors/bridged-device-basic-information');
const { DimmableLightDevice } = require('@matter/main/devices/dimmable-light');
const { AggregatorEndpoint } = require('@matter/main/endpoints/aggregator');
const { SwitchServer } = require('@matter/main/behaviors/switch');

const [, , folder, kind, port, passcode, discriminator] = process.argv;
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const PRODUCTS = {
  bulb: { vendorId: 0x117c, productId: 0x9012, vendorName: 'IKEA of Sweden', productName: 'KAJPLATS E27 WS G60 806lm' },
  wheel: { vendorId: 0x117c, productId: 0x8000, vendorName: 'IKEA of Sweden', productName: 'BILRESA scroll wheel' },
  twoButton: { vendorId: 0x117c, productId: 0x8001, vendorName: 'IKEA of Sweden', productName: 'BILRESA dual button' },
  bridge: { vendorId: 0x100b, productId: 0x0001, vendorName: 'Signify', productName: 'Hue Bridge' },
};

async function main() {
  Environment.default.vars.set('storage.path', folder);
  const isWheel = kind === 'wheel';
  const Root = isWheel ? ServerNode.RootEndpoint.with(PowerSourceServer.with('Battery', 'Replaceable')) : ServerNode.RootEndpoint;
  const node = await ServerNode.create(Root, {
    id: kind,
    network: { port: Number(port) },
    commissioning: { passcode: Number(passcode), discriminator: Number(discriminator) },
    productDescription: { name: kind, deviceType: isWheel ? GenericSwitchDevice.deviceType : ColorTemperatureLightDevice.deviceType },
    ...(isWheel ? {
      powerSource: {
        status: 1, order: 0, description: 'Battery', batPercentRemaining: 170, batChargeLevel: 0, batReplacementNeeded: false, batReplaceability: 2, batReplacementDescription: 'AAA', batQuantity: 2, endpointList: [],
      },
    } : {}),
    basicInformation: {
      ...PRODUCTS[kind],
      vendorId: VendorId(PRODUCTS[kind].vendorId),
      serialNumber: `serial-${kind}`,
      uniqueId: `unique-${kind}`,
    },
  });

  if (kind === 'bridge') {
    const bridge = new Endpoint(AggregatorEndpoint, { id: 'bridge', number: 1 });
    await node.add(bridge);
    for (const [index, name] of ['Kitchen', 'Hallway'].entries()) {
      await bridge.add(new Endpoint(DimmableLightDevice.with(BridgedDeviceBasicInformationServer), {
        id: name,
        number: index + 2,
        bridgedDeviceBasicInformation: { nodeLabel: name, reachable: true, uniqueId: name },
        onOff: { onOff: true },
        levelControl: { currentLevel: 100, minLevel: 1, maxLevel: 254 },
      }));
    }
  } else if (kind === 'wheel' || kind === 'twoButton') {
    for (let number = 1; number <= (isWheel ? 9 : 2); number++) {
      const isPush = !isWheel || number % 3 === 0;
      const features = ['MomentarySwitch', 'MomentarySwitchRelease', 'MomentarySwitchMultiPress'];
      if (isPush) features.push('MomentarySwitchLongPress');
      await node.add(new Endpoint(GenericSwitchDevice.with(SwitchServer.with(...features)), {
        id: `b${number}`,
        number,
        switch: { numberOfPositions: 2, currentPosition: 0, multiPressMax: isPush ? 3 : 18, multiPressDelay: 300, ...(isPush ? { longPressDelay: 600 } : {}) },
      }));
    }
  } else {
    await node.add(new Endpoint(ColorTemperatureLightDevice, {
      id: 'light',
      number: 1,
      onOff: { onOff: false },
      levelControl: { currentLevel: 128, minLevel: 1, maxLevel: 254 },
      colorControl: {
        colorMode: 2, enhancedColorMode: 2, colorTemperatureMireds: 300, colorTempPhysicalMinMireds: 153, colorTempPhysicalMaxMireds: 454,
        coupleColorTempToLevelMinMireds: 153, startUpColorTemperatureMireds: null,
      },
    }));
  }
  await node.start();
  process.send?.({ ready: true, code: node.state.commissioning.pairingCodes.manualPairingCode });

  process.on('message', async ({ ask, askBridge, press, times = 1, gap = 60, holdMs = 20 }) => {
    if (press) {
      const endpoint = node.parts.get(`b${press}`);
      for (let i = 0; i < times; i++) {
        await endpoint.set({ switch: { currentPosition: 1 } });
        await delay(holdMs);
        await endpoint.set({ switch: { currentPosition: 0 } });
        await delay(gap);
      }
      process.send({ pressed: press });
    }
    if (askBridge) {
      process.send({ light: ['Kitchen', 'Hallway'].map((name) => node.parts.get('bridge').parts.get(name).state.levelControl.currentLevel) });
    }
    if (ask) {
      const { onOff, levelControl, colorControl } = node.parts.get('light').state;
      process.send({ light: {
        on: onOff.onOff, level: levelControl.currentLevel, mireds: colorControl.colorTemperatureMireds,
        startUpOnOff: onOff.startUpOnOff, startUpLevel: levelControl.startUpCurrentLevel, startUpMireds: colorControl.startUpColorTemperatureMireds,
      } });
    }
  });
  const stop = async () => { await node.close(); process.exit(0); };
  process.on('disconnect', stop);
  process.on('SIGTERM', stop);
}
main().catch((error) => { console.error(error); process.exit(1); });

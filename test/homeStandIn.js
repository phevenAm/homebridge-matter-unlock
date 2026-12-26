'use strict';

/** Stands in for Apple Home: it owns a bulb first, shares it, then checks it can still control it. */
const { MatterController } = require('../lib/engine/controller');

const quiet = () => {};
const controller = new MatterController({
  storagePath: process.argv[2],
  log: { debug: quiet, info: quiet, warn: quiet, error: quiet },
});
const only = () => controller.peer(controller.ids()[0]);

const actions = {
  async pair(code) {
    controller.pair(code);
    while (controller.pairing.status === 'working') {
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    }
    return controller.pairing.status;
  },
  async share() {
    const { manualPairingCode } = await only().act((agent) => agent.commissioning.openEnhancedCommissioningWindow());
    return manualPairingCode;
  },
  async light(on) {
    await controller.endpoint(controller.ids()[0], 1).commandsOf('onOff')[on ? 'on' : 'off']();
    return 'sent';
  },
};

process.on('message', async ({ action, value }) => {
  try {
    process.send({ result: await actions[action](value) });
  } catch (error) {
    process.send({ result: `failed: ${error.message}` });
  }
});
process.on('disconnect', () => controller.stop().finally(() => process.exit(0)));
controller.start().then(() => process.send({ ready: true }));

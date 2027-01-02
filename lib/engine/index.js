'use strict';

/**
 * The engine: a small separate process that talks Matter.
 *
 * It is kept apart from Homebridge so a Matter problem can never take Homebridge down,
 * and so it can't clash with Homebridge's own Matter support.
 *
 * Started by lib/home/engineProcess.js. Talks to it over the process channel, and to
 * the settings page over a private socket file.
 */

const fs = require('node:fs');
const { pathsFor } = require('../constants');
const { MatterController } = require('./controller');
const { Settings } = require('./settings');
const { Remotes } = require('./remotes');
const { SocketServer } = require('./socketServer');
const { createApi } = require('./api');

const paths = pathsFor(process.argv[2]);

const send = (message) => {
  if (process.connected) {
    process.send(message);
  }
};
const log = {
  debug: (text) => send({ type: 'log', level: 'debug', text }),
  info: (text) => send({ type: 'log', level: 'info', text }),
  warn: (text) => send({ type: 'log', level: 'warn', text }),
  error: (text) => send({ type: 'log', level: 'error', text }),
};

async function main() {
  fs.mkdirSync(paths.matter, { recursive: true, mode: 0o700 });

  const settings = new Settings(paths.settings);
  const controller = new MatterController({ storagePath: paths.matter, log });
  const remotes = new Remotes({
    controller,
    settings,
    log,
    onButton: (press) => send({ type: 'button', ...press }),
  });
  const api = createApi({ controller, settings, remotes, log });
  const socket = new SocketServer(paths.socket, api);

  // Tell Homebridge whenever something it shows in Apple Home may have changed.
  let timer;
  const publish = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      send({ type: 'state', state: api.state() });
    }, 300);
  };
  controller.on('changed', publish);
  settings.on('changed', publish);
  controller.on('switch-event', (event) => remotes.handle(event));

  let stopping = false;
  const stop = async () => {
    if (stopping) {
      return;
    }
    stopping = true;
    setTimeout(() => process.exit(0), 4000).unref();
    clearTimeout(timer);
    socket.close();
    await controller.stop().catch(() => {});
    process.exit(0);
  };
  process.on('message', (message) => {
    if (message?.type === 'stop') stop();
    if (message?.type === 'set-light') {
      api.setLightState(message.state).catch((error) => log.warn(`Home dimmer: ${error.message}`));
    }
  });
  process.on('disconnect', stop);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  await socket.listen();
  await controller.start();
  send({ type: 'ready' });
  publish();
}

process.on('unhandledRejection', (error) => log.debug(`Matter: ${error?.message ?? error}`));

main().catch((error) => {
  log.error(`Could not start Matter: ${error?.stack ?? error}`);
  setTimeout(() => process.exit(1), 200);
});

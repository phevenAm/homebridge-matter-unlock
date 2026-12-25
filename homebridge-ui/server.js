'use strict';

const net = require('node:net');
const { HomebridgePluginUiServer, RequestError } = require('@homebridge/plugin-ui-utils');
const { pathsFor } = require('../lib/constants');

const METHODS = ['state', 'pair', 'remove', 'updateDevice', 'updateControl', 'setPowerOn', 'blink'];
const TIMEOUT_MS = 30_000;

/** Passes requests from the settings page to the engine. */
class UiServer extends HomebridgePluginUiServer {
  constructor() {
    super();
    this.socketFile = pathsFor(this.homebridgeStoragePath).socket;
    for (const method of METHODS) {
      this.onRequest(`/${method}`, (params) => this.#ask(method, params));
    }
    this.ready();
  }

  #ask(method, params) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(this.socketFile);
      let text = '';
      const fail = (message, reason) => {
        socket.destroy();
        reject(new RequestError(message, { reason }));
      };

      socket.setTimeout(TIMEOUT_MS, () => fail('That took too long. Try again.', 'timeout'));
      socket.on('connect', () => socket.write(`${JSON.stringify({ method, params })}\n`));
      socket.on('error', () => fail('Matter Unlock isn\'t running yet.', 'not-running'));
      socket.on('data', (data) => {
        text += data;
        if (!text.endsWith('\n')) {
          return;
        }
        const { result, error } = JSON.parse(text);
        if (error) {
          fail(error, 'refused');
        } else {
          socket.end();
          resolve(result);
        }
      });
    });
  }
}

(() => new UiServer())();

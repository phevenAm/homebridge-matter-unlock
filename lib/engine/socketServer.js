'use strict';

const fs = require('node:fs');
const net = require('node:net');
const { createInterface } = require('node:readline');

/**
 * Lets the settings page reach the engine. It's a file on this computer, not a network port,
 * and only the Homebridge user can open it. One JSON message per line.
 */
class SocketServer {
  constructor(file, api) {
    this.file = file;
    this.api = api;
    this.server = net.createServer((connection) => this.#serve(connection));
  }

  async listen() {
    fs.rmSync(this.file, { force: true });
    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.file, resolve);
    });
    fs.chmodSync(this.file, 0o600);
  }

  close() {
    this.server.close();
    fs.rmSync(this.file, { force: true });
  }

  #serve(connection) {
    connection.on('error', () => connection.destroy());
    createInterface({ input: connection }).on('line', async (line) => {
      const reply = await this.#answer(line);
      if (!connection.destroyed) {
        connection.write(`${JSON.stringify(reply)}\n`);
      }
    }).on('error', () => {});
  }

  async #answer(line) {
    try {
      const { method, params } = JSON.parse(line);
      if (!Object.hasOwn(this.api, method)) {
        throw new Error(`Unknown request: ${method}`);
      }
      return { result: (await this.api[method](params ?? {})) ?? null };
    } catch (error) {
      return { error: error?.message ?? String(error) };
    }
  }
}

module.exports = { SocketServer };

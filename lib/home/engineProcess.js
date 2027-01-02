'use strict';

const path = require('node:path');
const { fork } = require('node:child_process');
const net = require('node:net');
const { pathsFor } = require('../constants');
const { EventEmitter } = require('node:events');

const ENGINE = path.join(__dirname, '..', 'engine', 'index.js');
const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 5 * 60_000;

/** Starts the engine, restarts it if it stops, and passes its messages on. */
class EngineProcess extends EventEmitter {
  constructor({ storagePath, log, debug }) {
    super();
    this.storagePath = storagePath;
    this.socketFile = pathsFor(storagePath).socket;
    this.log = log;
    this.debug = debug;
    this.retryMs = FIRST_RETRY_MS;
    this.stopped = false;
  }

  start() {
    const child = fork(ENGINE, [this.storagePath], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        MATTER_LOG_LEVEL: this.debug ? 'info' : 'warn',
        MATTER_LOG_FORMAT: 'plain',
      },
    });
    this.child = child;

    const relay = (data) => {
      for (const line of String(data).split('\n').filter(Boolean)) {
        this.log.debug(`[matter] ${line}`);
      }
    };
    child.stdout.on('data', relay);
    child.stderr.on('data', relay);

    child.on('message', (message) => {
      if (message.type === 'log') {
        this.log[message.level](message.text);
      } else if (message.type === 'ready') {
        this.retryMs = FIRST_RETRY_MS;
        this.log.info('Ready');
      } else {
        this.emit(message.type, message);
      }
    });
    child.on('error', (error) => this.log.error(`Matter process: ${error.message}`));
    child.on('exit', () => this.#retry());
  }

  /** Calls the running Matter engine through its private local socket. */
  request(method, params = {}) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(this.socketFile);
      let text = '';
      socket.setTimeout(15000, () => { socket.destroy(); reject(new Error('Matter command timed out.')); });
      socket.on('connect', () => socket.write(`${JSON.stringify({ method, params })}\n`));
      socket.on('data', (data) => {
        text += data;
        if (!text.endsWith('\n')) return;
        socket.end();
        try {
          const reply = JSON.parse(text);
          if (reply.error) reject(new Error(reply.error));
          else resolve(reply.result);
        } catch (error) { reject(error); }
      });
      socket.on('error', (error) => reject(new Error(`Matter engine is unavailable: ${error.message}`)));
    });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.child?.connected) {
      this.child.send({ type: 'stop' });
    }
  }

  #retry() {
    if (this.stopped) {
      return;
    }
    this.log.warn(`Matter stopped. Starting it again in ${this.retryMs / 1000} seconds.`);
    this.timer = setTimeout(() => this.start(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
  }
}

module.exports = { EngineProcess };

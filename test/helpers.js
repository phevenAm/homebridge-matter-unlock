'use strict';

const { fork } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathsFor } = require('../lib/constants');

const SHIM = `--require ${path.join(__dirname, 'fakeNetwork.js')}`;
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function tempFolder(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `matter-unlock-${name}-`));
}

function start(script, args, host) {
  const child = fork(script, args, {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { ...process.env, FAKE_HOST: String(host), NODE_OPTIONS: SHIM, MATTER_LOG_LEVEL: process.env.TEST_LOG ?? 'warn', MATTER_LOG_FORMAT: 'plain' },
  });
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (data) => {
      child.output += data;
      if (process.env.TEST_LOG) process.stderr.write(`[${host}] ${data}`);
    });
  }
  child.messages = [];
  child.on('message', (message) => child.messages.push(message));
  return child;
}

async function waitFor(check, what, ms = 40_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => { child.once('exit', resolve); });
  child.disconnect();
  await gone;
}

async function fakeDevice(kind, { folder, port, passcode, discriminator, host }) {
  const child = start(path.join(__dirname, 'fakeDevices.js'), [folder, kind, port, passcode, discriminator].map(String), host);
  const { code } = await waitFor(() => {
    if (child.exitCode !== null) throw new Error(child.output);
    return child.messages.find((m) => m.ready);
  }, `${kind} to start`);
  return {
    code,
    child,
    stop: () => stop(child),
    async light() {
      child.messages.length = 0;
      child.send(kind === 'bridge' ? { askBridge: true } : { ask: true });
      return (await waitFor(() => child.messages.find((m) => m.light), 'the bulb to answer')).light;
    },
    async press(number, options = {}) {
      child.messages.length = 0;
      child.send({ press: number, ...options });
      await waitFor(() => child.messages.find((m) => m.pressed), 'the press');
    },
  };
}

function ask(storage, method, params) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pathsFor(storage).socket, () => socket.write(`${JSON.stringify({ method, params })}\n`));
    let text = '';
    socket.on('data', (data) => {
      text += data;
      if (text.endsWith('\n')) {
        socket.end();
        const reply = JSON.parse(text);
        if (reply.error) reject(new Error(reply.error));
        else resolve(reply.result);
      }
    });
    socket.on('error', reject);
  });
}

module.exports = { delay, tempFolder, start, stop, waitFor, fakeDevice, ask };

'use strict';

/**
 * A pretend IPv6 network inside this computer, so tests never touch real devices.
 * Load with: node --require ./test/fakeNetwork.js, with FAKE_HOST set to 1-9 for each process.
 * fd00::N is really 127.0.1.N, and multicast goes to all nine.
 */
const isPartOfTest = /engine.index\.js|fakeDevices\.js|homeStandIn\.js/.test(process.argv[1] ?? '');
if (!isPartOfTest) {
  return; // leave Homebridge's own networking alone
}

const dgram = require('node:dgram');
const os = require('node:os');

const HOST = Number(process.env.FAKE_HOST);
const toReal = (address) => `127.0.1.${parseInt(address.split('%')[0].split(':').pop(), 16)}`;
const toFake = (address) => `fd00::${address.split('.').pop()}`;

os.networkInterfaces = () => ({
  fake0: ['fe80::', 'fd00::'].map((prefix) => ({
    address: `${prefix}${HOST}`,
    netmask: 'ffff:ffff:ffff:ffff::',
    family: 'IPv6',
    mac: `02:00:00:00:00:0${HOST}`,
    internal: false,
    cidr: `${prefix}${HOST}/64`,
    scopeid: prefix === 'fe80::' ? 1 : 0,
  })),
});

// Matter opens a second socket on the same port for each network card. Only the first can
// receive here, so later ones just send through it.
const firstOnPort = new Map();

const createSocket = dgram.createSocket;
dgram.createSocket = (options, ...rest) => {
  const type = typeof options === 'string' ? options : options.type;
  const socket = createSocket({ type: 'udp4', reuseAddr: true }, ...rest);
  const { bind, send, emit } = socket;
  for (const method of ['addMembership', 'dropMembership', 'setMulticastInterface', 'setMulticastLoopback', 'setMulticastTTL']) {
    socket[method] = () => {};
  }
  if (type === 'udp4') {
    socket.bind = (port, host, done) => bind.call(socket, 0, '127.0.0.1', done);
    socket.send = (...args) => args.at(-1)?.(null, 0);
    return socket;
  }
  let sender = socket;
  socket.bind = (port, host, done) => {
    if (port && firstOnPort.has(port)) {
      sender = firstOnPort.get(port);
      return bind.call(socket, 0, `127.0.1.${HOST}`, done);
    }
    if (port) {
      firstOnPort.set(port, socket);
      socket.once('close', () => firstOnPort.delete(port));
    }
    return bind.call(socket, port ?? 0, `127.0.1.${HOST}`, done);
  };
  socket.send = (data, ...args) => {
    const done = typeof args.at(-1) === 'function' ? args.pop() : undefined;
    const address = args.pop();
    const port = args.pop();
    const hosts = address.startsWith('ff')
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `127.0.1.${n}`)
      : [toReal(address)];
    hosts.forEach((host, index) => send.call(sender, data, port, host, index === 0 ? done : () => {}));
  };
  socket.emit = (event, ...args) => {
    if (event === 'message') {
      args[1] = { ...args[1], address: toFake(args[1].address), family: 'IPv6' };
    }
    if (event === 'error' && args[0]?.code === 'ECONNREFUSED') {
      return true;
    }
    return emit.call(socket, event, ...args);
  };
  return socket;
};

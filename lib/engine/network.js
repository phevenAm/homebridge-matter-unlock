'use strict';

const fs = require('node:fs');

/**
 * Thread devices sit behind the HomePod on their own IPv6 network. The HomePod announces a
 * route to it, and this computer has to accept that route.
 *
 * /proc/net/ipv6_route lines: destination, prefix length, source, source length, next hop, ... interface
 */
function parseThreadRoute(table) {
  return table.split('\n').some((line) => {
    const [destination, prefixLength, , , nextHop] = line.trim().split(/\s+/);
    const isPrivateNetwork = /^f[cd]/.test(destination ?? '') && prefixLength === '40'; // 0x40 = /64
    const goesThroughAnotherDevice = nextHop !== undefined && !/^0+$/.test(nextHop);
    return isPrivateNetwork && goesThroughAnotherDevice;
  });
}

/** True if there is a route, or if we can't tell (not Linux). */
function hasThreadRoute() {
  try {
    return parseThreadRoute(fs.readFileSync('/proc/net/ipv6_route', 'utf8'));
  } catch {
    return process.platform !== 'linux';
  }
}

module.exports = { hasThreadRoute, parseThreadRoute };

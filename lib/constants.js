'use strict';

const path = require('node:path');

const PLUGIN_NAME = 'homebridge-matter-unlock';
const PLATFORM_NAME = 'MatterUnlock';

/** Everything the plugin keeps lives in one folder inside Homebridge's own storage. */
function pathsFor(homebridgeStorage) {
  const dir = path.join(homebridgeStorage, 'matter-unlock');
  return {
    dir,
    matter: path.join(dir, 'matter'),
    settings: path.join(dir, 'settings.json'),
    socket: path.join(dir, 'engine.sock'),
  };
}

module.exports = { PLUGIN_NAME, PLATFORM_NAME, pathsFor };

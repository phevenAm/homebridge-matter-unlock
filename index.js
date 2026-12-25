'use strict';

const { PLUGIN_NAME, PLATFORM_NAME } = require('./lib/constants');
const { MatterUnlockPlatform } = require('./lib/home/platform');

module.exports = (api) => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, MatterUnlockPlatform);
};

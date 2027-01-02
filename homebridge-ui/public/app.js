import { h, replaceKeepingFocus } from './dom.js';
import { showFacts } from './deviceHeader.js';
import { lightCard, allLightsCard } from './lightCard.js';
import { remoteCard } from './remoteCard.js';
import { request } from './request.js';

const { homebridge } = window;
const REFRESH_MS = 1500;
const STATE_LIMIT_MS = 5000;
const SAVE_LIMIT_MS = 35_000; // a little longer than the plugin's own limit
const $ = (id) => document.getElementById(id);

let drawn = {};
let factLines = [];
let saving = 0;

/** Saves one change. Everything here saves straight away, with no restart needed. */
async function save(method, params, message) {
  await saveAll(method, [params], message);
}

async function saveAll(method, list, message = 'Saved on all of them') {
  saving += 1;
  const problems = [];
  for (const params of list) {
    try {
      await request(homebridge, `/${method}`, params, SAVE_LIMIT_MS);
    } catch (error) {
      problems.push(error.message);
    }
  }
  saving -= 1;
  drawn = {}; // redraw, so a refused change goes back to what's really set
  await refresh();
  if (problems.length) {
    homebridge.toast.error([...new Set(problems)].join(' '));
  } else {
    homebridge.toast.success(message);
  }
}

const tools = { save, saveAll };

/** Every light, with a name you can tell apart in a list. */
function listLights(devices) {
  return devices.flatMap((device) => device.lights.map((light) => ({
    deviceId: device.id,
    endpoint: light.endpoint,
    name: light.name ?? (device.lights.length > 1 ? `${device.name} ${light.endpoint}` : device.name),
  })));
}

function draw({ devices, pairing }) {
  const lights = listLights(devices);
  const withLights = devices.filter((device) => device.lights.length);
  const remotes = devices.filter((device) => device.controls.length);
  $('content').classList.toggle('empty', devices.length === 0);

  drawIfChanged('remotes', [remotes.map(steady), lights], () => (remotes.length
    ? remotes.map((device) => remoteCard(device, lights, tools))
    : [{ card: h('p', { class: 'hint' }, 'None yet.') }]));

  drawIfChanged('lights', withLights.map(steady), () => (withLights.length
    ? [
      { card: allLightsCard(withLights, tools) },
      ...withLights.map((device) => lightCard(device, tools)),
    ]
    : [{ card: h('p', { class: 'hint' }, 'None yet.') }]));

  for (const { id, line } of factLines) {
    const device = devices.find((candidate) => candidate.id === id);
    if (device) {
      showFacts(line, device);
    }
  }
  drawPairing(pairing);
}

/** Leaves out what changes by itself, so using a remote doesn't redraw the page under your finger. */
function steady({ lastAction, battery, lights, controls, ...rest }) {
  return {
    ...rest,
    controls: controls.map(({ channelState, ...control }) => control),
    lights: lights.map(({ on, ...light }) => light),
  };
}

function drawIfChanged(section, data, build) {
  const signature = JSON.stringify(data);
  const isEditing = $(section).querySelector('form, .btn-danger');
  if (drawn[section] === signature || (isEditing && drawn[section])) {
    return;
  }
  drawn[section] = signature;
  const cards = build();
  replaceKeepingFocus($(section), cards.map(({ card }) => card).filter(Boolean));
  factLines = [
    ...factLines.filter(({ line }) => line.isConnected),
    ...cards.filter(({ facts }) => facts).map(({ card, facts }) => ({
      id: card.getAttribute('aria-labelledby').slice('device-'.length, -'-name'.length),
      line: facts,
    })),
  ];
}

let sawItStart = false;
function drawPairing(pairing) {
  const working = pairing.status === 'working';
  $('add-button').disabled = working;
  $('add-button').textContent = working ? 'Adding…' : 'Add';
  if (working) {
    sawItStart = true;
    showAddStatus('Looking for it. This can take a minute or so.');
  } else if (sawItStart) {
    sawItStart = false;
    if (pairing.status === 'done') {
      $('code').value = '';
      showAddStatus(`Added ${pairing.name}.`, 'good');
    } else {
      showAddStatus(pairing.message, 'bad');
    }
  }
}

function showAddStatus(text, tone = '') {
  const status = $('add-status');
  if (status.textContent !== text) {
    status.textContent = text;
    status.className = `status ${tone}`;
  }
}

$('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    showAddStatus('');
    await request(homebridge, '/pair', { code: $('code').value }, SAVE_LIMIT_MS);
    await refresh();
  } catch (error) {
    showAddStatus(error.message, 'bad');
    $('code').focus();
  }
});

async function refresh() {
  try {
    const state = await request(homebridge, '/state', undefined, STATE_LIMIT_MS);
    if (saving === 0) {
      $('notice').hidden = true;
      $('content').hidden = false;
      draw(state);
    }
  } catch (error) {
    if (/isn't running/.test(error.message)) {
      showNotice('Matter Unlock isn\'t running yet. Restart Homebridge, wait a minute, then open this page again.');
    } else if ($('content').hidden) {
      showNotice('Connecting…');
    }
    // Otherwise the connection dropped for a moment. Keep the page as it is and try again.
  }
}

function showNotice(text) {
  $('content').hidden = true;
  $('notice').hidden = false;
  $('notice').textContent = text;
}

/** First time here: switch the plugin on, so there's nothing to type into the config. */
async function setUp() {
  const config = await homebridge.getPluginConfig();
  if (config.length === 0) {
    await homebridge.updatePluginConfig([{ platform: 'MatterUnlock', name: 'Matter Unlock' }]);
    await homebridge.savePluginConfig();
  }
}

async function run() {
  homebridge.disableSaveButton?.();
  await setUp();
  for (;;) {
    await refresh();
    await new Promise((resolve) => { setTimeout(resolve, REFRESH_MS); });
  }
}

run();

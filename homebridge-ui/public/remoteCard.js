import { h, choice, tick } from './dom.js';
import { deviceHeader } from './deviceHeader.js';

const TURN = [['brightness', 'Brightness'], ['warmth', 'Warm to cool'], ['none', 'Nothing']];
const SPEED = [[2, 'Slow'], [4, 'Medium'], [8, 'Fast']];
const PRESS = [['toggle', 'On / off'], ['on', 'Turn on'], ['off', 'Turn off'], ['full', 'Full brightness'], ['none', 'Nothing']];
const HOLD = [['none', 'Nothing'], ['brighter', 'Get brighter'], ['dimmer', 'Get dimmer']];

/** What you've opened and closed, so it stays that way when the page updates. */
const opened = new Map();

export function remoteCard(device, lights, tools) {
  const { head, facts } = deviceHeader(device, tools);
  const { save } = tools;
  const hasWheel = device.controls.some((control) => control.up !== undefined);
  const setDevice = (key) => (value) => save('updateDevice', { deviceId: device.id, changes: { [key]: value } }, 'Saved');

  const card = h('article', { class: 'card', 'aria-labelledby': `device-${device.id}-name` },
    head,
    h('p', { class: 'hint' }, whatWasFound(device, hasWheel)),
    device.controls.map((control) => channel(device, control, lights, tools)),
    h('div', { class: 'more' },
      tick({ id: `home-${device.id}`, label: 'Show its buttons in Apple Home', checked: device.showInHome, onChange: setDevice('showInHome') }),
      hasWheel && device.showInHome && tick({
        id: `turns-${device.id}`, label: 'Also show turning up and down as buttons', checked: device.showTurnsInHome, onChange: setDevice('showTurnsInHome'),
      }),
      h('p', { class: 'hint' }, `Model ${device.productCode}, firmware ${device.firmware || 'unknown'}`)));
  return { card, facts };
}

const WHEEL_BUTTONS = 9;

/** Says plainly which buttons are there, so it's clear whether any are missing. */
function whatWasFound({ buttonsFound }, hasWheel) {
  if (!hasWheel) {
    return buttonsFound === 1 ? 'Found 1 button.' : `Found ${buttonsFound} buttons.`;
  }
  return buttonsFound >= WHEEL_BUTTONS
    ? `Found all ${WHEEL_BUTTONS} buttons. Each channel has three: turn up, turn down and press.`
    : `Found ${buttonsFound} of ${WHEEL_BUTTONS} buttons so far. Press the wheel to wake it up.`;
}

function channel(device, control, lights, { save }) {
  const id = `${device.id}-${control.id}`;
  const { setup } = control;
  const isWheel = control.up !== undefined;
  const set = (changes) => save('updateControl', { deviceId: device.id, controlId: control.id, changes }, 'Saved');
  const isChosen = (light) => setup.lights.some((l) => l.deviceId === light.deviceId && l.endpoint === light.endpoint);

  const lightPicker = h('fieldset', {},
    h('legend', {}, 'Lights it controls'),
    lights.length
      ? lights.map((light) => tick({
        id: `${id}-light-${light.deviceId}-${light.endpoint}`,
        label: light.name,
        checked: isChosen(light),
        onChange: (checked) => {
          const others = setup.lights.filter((l) => !(l.deviceId === light.deviceId && l.endpoint === light.endpoint));
          const { deviceId, endpoint } = light;
          set({ lights: checked ? [...others, { deviceId, endpoint }] : others });
        },
      }))
      : h('p', { class: 'hint' }, 'Add a light below first.'));

  const details = h('details', {
    class: 'channel',
    open: opened.get(id) ?? !isWheel, // a wheel has three long sections, so those start closed
    ontoggle: () => opened.set(id, details.open),
  },
  h('summary', { id: `${id}-summary` }, h('strong', {}, control.name), ' ', h('span', {}, summary(lights.filter(isChosen)))),
  h('div', { class: 'channel-body' },
    lightPicker,
    isWheel && setup.turn === 'brightness' && setup.lights.length > 0
      ? h('p', { class: 'hint' }, 'A matching brightness dimmer will also appear in Apple Home, with a slider for this light group.')
      : undefined,
    h('div', { class: 'fields' },
      isWheel && choice({ id: `${id}-turn`, label: 'Turning changes', options: TURN, value: setup.turn, onChange: (turn) => set({ turn }) }),
      isWheel && setup.turn !== 'none' && choice({ id: `${id}-step`, label: 'Speed', options: SPEED, value: setup.step, onChange: (step) => set({ step: Number(step) }) }),
      choice({ id: `${id}-press`, label: 'Press', options: PRESS, value: setup.press, onChange: (press) => set({ press }) }),
      control.canDouble && choice({ id: `${id}-double`, label: 'Double press', options: PRESS, value: setup.double, onChange: (double) => set({ double }) }),
      control.canHold && choice({ id: `${id}-hold`, label: 'Press and hold', options: HOLD, value: setup.hold, onChange: (hold) => set({ hold }) }))));
  return details;
}

function summary(chosen) {
  if (chosen.length === 0) {
    return 'No lights yet';
  }
  return chosen.length <= 2 ? chosen.map((light) => light.name).join(' and ') : `${chosen.length} lights`;
}

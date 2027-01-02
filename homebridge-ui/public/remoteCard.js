import { h, choice, tick } from './dom.js';
import { deviceHeader } from './deviceHeader.js';

const TURN = [['brightness', 'Brightness'], ['warmth', 'Warm to cool'], ['none', 'Nothing']];
const PRESS = [['toggle', 'On / off'], ['on', 'Turn on'], ['off', 'Turn off'], ['full', 'Full brightness'], ['none', 'Nothing']];
const HOLD = [['none', 'Nothing'], ['brighter', 'Get brighter'], ['dimmer', 'Get dimmer']];

/** What you've opened and closed, so it stays that way when the page updates. */
const opened = new Map();

export function remoteCard(device, lights, tools) {
  const { head, facts } = deviceHeader(device, tools);
  const { save } = tools;
  const hasWheel = device.controls.some((control) => control.up !== undefined);
  const setDevice = (key) => (value) => save('updateDevice', { deviceId: device.id, changes: { [key]: value } }, 'Saved');

  const card = h('article', { class: `card remote-card${hasWheel ? ' wheel-card' : ''}`, 'aria-labelledby': `device-${device.id}-name` },
    head,
    hasWheel && wheelOverview(device),
    h('p', { class: 'hint discovery-note' }, whatWasFound(device, hasWheel)),
    device.controls.map((control, index) => channel(device, control, lights, tools, index)),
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

function channel(device, control, lights, { save }, index = 0) {
  const id = `${device.id}-${control.id}`;
  const { setup } = control;
  const isWheel = control.up !== undefined;
  const set = (changes) => save('updateControl', { deviceId: device.id, controlId: control.id, changes }, 'Saved');
  const isChosen = (light) => setup.lights.some((l) => l.deviceId === light.deviceId && l.endpoint === light.endpoint);

  const lightPicker = h('fieldset', { class: 'light-assignment' },
    h('legend', {}, 'Lights in this group'),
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
    class: `channel${isWheel ? ' wheel-channel' : ''}`, 
    open: opened.get(id) ?? !isWheel, // a wheel has three long sections, so those start closed
    ontoggle: () => opened.set(id, details.open),
  },
  h('summary', { id: `${id}-summary` }, isWheel && h('span', { class: 'channel-number' }, String(index + 1).padStart(2, '0')), h('strong', {}, control.name), h('span', { class: 'channel-summary' }, summary(lights.filter(isChosen)))),
  h('div', { class: 'channel-body' },
    lightPicker,
    isWheel && h('section', { class: 'home-channel-settings' },
      h('div', { class: 'home-channel-heading' },
        h('div', {}, h('strong', {}, 'Apple Home dimmer'), h('p', { class: 'hint' }, 'Expose this group as a virtual dimmable light in Apple Home.')),
        tick({ id: `${id}-home-channel`, label: 'Show', checked: setup.showChannelInHome, onChange: (showChannelInHome) => set({ showChannelInHome }) })),
      h('label', { for: `${id}-channel-name` }, 'Apple Home accessory name'),
      h('input', { id: `${id}-channel-name`, type: 'text', maxlength: 60, value: setup.channelName || `${device.name} ${control.name}`, onchange: (event) => set({ channelName: event.target.value }) })),
    h('div', { class: 'fields' },
      isWheel && choice({ id: `${id}-turn`, label: 'Turning changes', options: TURN, value: setup.turn, onChange: (turn) => set({ turn }) }),
      isWheel && setup.turn !== 'none' && speedSlider(id, setup.step, (step) => set({ step })),
      choice({ id: `${id}-press`, label: 'Press', options: PRESS, value: setup.press, onChange: (press) => set({ press }) }),
      control.canDouble && choice({ id: `${id}-double`, label: 'Double press', options: PRESS, value: setup.double, onChange: (double) => set({ double }) }),
      control.canHold && choice({ id: `${id}-hold`, label: 'Press and hold', options: HOLD, value: setup.hold, onChange: (hold) => set({ hold }) }))));
  return details;
}

function wheelOverview(device) {
  const channels = device.controls.filter((control) => control.up !== undefined);
  return h('div', { class: 'wheel-overview' },
    h('div', { class: 'wheel-illustration', 'aria-label': 'Illustration of the three-channel BILRESA scroll wheel' },
      h('div', { class: 'wheel-leds' }, ...[0, 1, 2].map((n) => h('span', { class: 'wheel-led' }))),
      h('div', { class: 'wheel-ring' }, h('div', { class: 'wheel-disc' }, h('span', { class: 'wheel-mark' }))),
      h('span', { class: 'wheel-caption' }, 'BILRESA')),
    h('div', { class: 'wheel-intro' },
      h('p', { class: 'eyebrow' }, 'THREE CHANNEL SCROLL WHEEL'),
      h('h4', {}, 'One wheel. Three light groups.'),
      h('p', { class: 'hint' }, 'Select a channel on the remote, then turn the wheel to adjust its assigned lights. Press the wheel for the action you choose below.'),
      h('div', { class: 'channel-key' }, channels.map((control, index) => h('span', {}, h('i', {}, String(index + 1)), control.name)))));
}

function speedSlider(id, value, onChange) {
  const output = h('output', {}, `${value}% per wheel step`);
  const input = h('input', {
    id: `${id}-step`, type: 'range', min: 1, max: 25, step: 1, value,
    'aria-label': 'Brightness or warmth adjustment per wheel step',
    oninput: () => { output.textContent = `${input.value}% per wheel step`; },
    onchange: () => onChange(Number(input.value)),
  });
  return h('div', { class: 'speed-control' },
    h('div', { class: 'speed-heading' }, h('label', { for: `${id}-step` }, 'Adjustment amount'), output),
    input,
    h('div', { class: 'range-labels' }, h('span', {}, 'Precise'), h('span', {}, 'Balanced'), h('span', {}, 'Quick')));
}

function summary(chosen) {
  if (chosen.length === 0) {
    return 'No lights yet';
  }
  return chosen.length <= 2 ? chosen.map((light) => light.name).join(' and ') : `${chosen.length} lights`;
}

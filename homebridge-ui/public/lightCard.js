import { h, choice } from './dom.js';
import { deviceHeader } from './deviceHeader.js';

const POWER = [['on', 'Turn on'], ['off', 'Stay off'], ['same', 'Same as before']];
const BRIGHTNESS = [['same', 'Same as before'], ...[10, 25, 50, 75, 100].map((n) => [n, `${n}%`])];
const WARMTH = [['same', 'Same as before'], [2700, 'Warm'], [4000, 'Neutral'], [6500, 'Cool']];

/** One device with lights in it. Usually one light, or many for something like a Hue bridge. */
export function lightCard(device, tools) {
  const { head, facts } = deviceHeader(device, tools);
  const card = h('article', { class: 'card', 'aria-labelledby': `device-${device.id}-name` }, head,
    device.lights.map((light) => lightFields(device, light, tools)));
  return { card, facts };
}

function lightFields(device, light, { save }) {
  const id = `light-${device.id}-${light.endpoint}`;
  const set = (key) => (value) => save('setPowerOn', {
    deviceId: device.id,
    endpoint: light.endpoint,
    changes: { [key]: value === 'same' || key === 'power' ? value : Number(value) },
  }, 'Saved on the bulb');

  const fields = [];
  const { power, brightness, warmth } = light.powerOn;
  if (power !== undefined) {
    const options = power === 'flip' ? [...POWER, ['flip', 'Swap on and off']] : POWER;
    fields.push(choice({ id: `${id}-power`, label: 'When power returns', options, value: power, wide: true, onChange: set('power') }));
  }
  if (brightness !== undefined) {
    fields.push(choice({
      id: `${id}-brightness`, label: 'Brightness', options: withCurrent(BRIGHTNESS, brightness, (n) => `${n}%`, 1), ...picked(BRIGHTNESS, brightness, 1), onChange: set('brightness'),
    }));
  }
  if (warmth !== undefined) {
    fields.push(choice({
      id: `${id}-warmth`, label: 'Warmth', options: withCurrent(WARMTH, warmth, (n) => `${n}K`, 160), ...picked(WARMTH, warmth, 160), onChange: set('warmth'),
    }));
  }

  return h('fieldset', {},
    h('legend', light.name ? {} : { class: 'visually-hidden' }, light.name ?? `${device.name} settings`),
    fields.length
      ? h('div', { class: 'fields' }, fields)
      : h('p', { class: 'hint' }, 'The maker of this one doesn\'t let you change this.'));
}

/** The nearest option we list, allowing for rounding on the bulb. */
function nearest(options, value, slack) {
  return options.find(([key]) => key === value || (key !== 'same' && value !== 'same' && Math.abs(key - value) <= slack));
}
function picked(options, value, slack) {
  return { value: nearest(options, value, slack)?.[0] ?? value };
}
/** If another app picked a value we don't list, show it rather than hide it. */
function withCurrent(options, value, describe, slack) {
  return nearest(options, value, slack) ? options : [...options, [value, describe(value)]];
}

/** Sets every light in one go. */
export function allLightsCard(devices, { saveAll }) {
  const targets = devices.flatMap((device) => device.lights
    .filter((light) => light.powerOn.power !== undefined && device.connected)
    .map((light) => ({ deviceId: device.id, endpoint: light.endpoint })));
  if (targets.length < 2) {
    return undefined;
  }
  return h('div', { class: 'card' }, choice({
    id: 'all-lights',
    label: `Set all ${targets.length} at once`,
    options: [['', 'Choose…'], ...POWER],
    value: '',
    onChange: (power) => power && saveAll('setPowerOn', targets.map((target) => ({ ...target, changes: { power } }))),
  }));
}

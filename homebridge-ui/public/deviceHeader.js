import { h } from './dom.js';

/** Name, status, rename and remove. The same for lights and remotes. */
export function deviceHeader(device, { save }) {
  const id = `device-${device.id}`;
  const title = h('h3', { id: `${id}-name` }, device.name);
  const facts = h('p', { class: 'facts' });
  const left = h('div', {}, title, facts);

  const rename = h('button', {
    id: `${id}-rename`, type: 'button', class: 'link', 'aria-label': `Rename ${device.name}`, onclick: startRename,
  }, 'Rename');
  const remove = h('button', {
    id: `${id}-remove`, type: 'button', class: 'link', 'aria-label': `Remove ${device.name}`, onclick: startRemove,
  }, 'Remove');
  const blink = device.lights.length === 1 && h('button', {
    id: `${id}-blink`, type: 'button', class: 'link', 'aria-label': `Blink ${device.name}`,
    onclick: () => save('blink', { deviceId: device.id, endpoint: device.lights[0].endpoint }, 'Blinking'),
  }, 'Blink');
  const actions = h('div', { class: 'actions' }, blink, rename, remove);
  const head = h('div', { class: 'card-head' }, left, actions);

  function startRename() {
    const input = h('input', { class: 'form-control', value: device.name, 'aria-label': 'New name', maxlength: '60' });
    const form = h('form', {
      class: 'rename',
      onsubmit: (event) => {
        event.preventDefault();
        save('updateDevice', { deviceId: device.id, changes: { name: input.value } }, 'Renamed');
      },
    }, input, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save'));
    head.replaceChildren(form);
    input.focus();
    input.select();
  }

  function startRemove() {
    const cancel = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => head.replaceChildren(left, actions) }, 'Keep');
    const confirm = h('button', {
      type: 'button', class: 'btn btn-danger', onclick: () => save('remove', { deviceId: device.id }, `Removed ${device.name}`),
    }, 'Remove');
    head.replaceChildren(
      h('p', {}, `Remove ${device.name} from this plugin? It stays in Apple Home.`),
      h('div', { class: 'code-row' }, cancel, confirm),
    );
    cancel.focus();
  }

  return { head, facts };
}

/** The bits that change by themselves, updated without redrawing the card. */
export function showFacts(element, device) {
  const parts = [device.connected
    ? h('span', {}, 'Connected')
    : h('span', { class: 'gone' }, 'Not reachable')];
  if (device.battery !== undefined) {
    parts.push(` · Battery ${device.battery}%`);
  }
  const { lastAction } = device;
  if (lastAction && Date.now() - lastAction.at < 10_000) {
    const control = device.controls.find((c) => c.id === lastAction.controlId);
    parts.push(' · ', h('span', { class: 'live' }, `${control?.name}: ${lastAction.what}`));
  }
  element.replaceChildren(...parts);
}

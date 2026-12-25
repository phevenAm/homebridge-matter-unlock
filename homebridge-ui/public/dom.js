/** Makes an element: h('p', { class: 'hint' }, 'text', child) */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) {
      element.addEventListener(key.slice(2), value);
    } else if (key in element && typeof value === 'boolean') {
      element[key] = value;
    } else if (value !== undefined) {
      element.setAttribute(key, value);
    }
  }
  element.append(...children.flat().filter((child) => child !== undefined && child !== false));
  return element;
}

/** A labelled dropdown. `options` is a list of [value, text]. */
export function choice({ id, label, options, value, onChange, wide }) {
  const select = h('select', { id, class: 'form-control form-select', onchange: () => onChange(select.value) },
    options.map(([key, text]) => h('option', { value: key, selected: String(key) === String(value) }, text)));
  return h('div', wide ? { class: 'wide' } : {}, h('label', { for: id }, label), select);
}

export function tick({ id, label, checked, onChange }) {
  const input = h('input', { id, type: 'checkbox', checked, onchange: () => onChange(input.checked) });
  return h('label', { class: 'tick', for: id }, input, label);
}

/** Swaps in new content without losing your place on the keyboard. */
export function replaceKeepingFocus(container, children) {
  const focused = container.contains(document.activeElement) ? document.activeElement.id : '';
  container.replaceChildren(...children);
  if (focused) {
    document.getElementById(focused)?.focus();
  }
}

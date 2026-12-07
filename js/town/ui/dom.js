// Small DOM helpers shared by the UI modules.
import { BUILD } from '../data.js';

export const $ = (id) => document.getElementById(id);
export const fmt = (v) => Math.floor(v).toLocaleString('tr-TR');

/** Display name of a building type at level 1. */
export const nameOf = (type) => {
  const d = BUILD[type];
  return d.levels ? d.levels[0].name : d.name;
};

let toastTimer = 0;
export function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

export function hint(msg) {
  $('hint').hidden = !msg;
  $('hint').textContent = msg || '';
}

/**
 * Show a dialog. actions: [{label, cls?, go?}]; each button closes it and runs go().
 * onOpen(body) can wire extra controls inside the html.
 */
export function modal(html, actions = [{ label: 'Tamam' }], onOpen = null) {
  const body = $('modalBody');
  body.innerHTML = `${html}<div class="acts">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}">${a.label}</button>`).join('')}</div>`;
  body.querySelectorAll('[data-i]').forEach((b) =>
    b.addEventListener('click', () => {
      $('modal').close();
      actions[Number(b.dataset.i)].go?.();
    })
  );
  onOpen?.(body);
  if (!$('modal').open) $('modal').showModal();
}

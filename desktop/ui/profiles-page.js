'use strict';
// Профили: список, переключение, добавление, переименование, цвет и удаление. Данные — через window.profilesPage.
const api = window.profilesPage;
const $ = id => document.getElementById(id);
let state = null;
let editing = null;          // id профиля, который сейчас переименовывают
let newColor = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function btn(label, cls, onClick) {
  const b = el('button', 'pf-btn' + (cls ? ' ' + cls : ''), label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function colorPicker(box, current, onPick) {
  box.replaceChildren();
  for (const c of state.colors) {
    const b = el('button', 'pf-color');
    b.type = 'button';
    b.title = c.name;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', c.name);
    b.setAttribute('aria-checked', String(c.id === current));
    b.style.setProperty('--pf', c.hex);
    b.addEventListener('click', () => { onPick(c.id); colorPicker(box, c.id, onPick); });
    box.append(b);
  }
}

function editForm(p) {
  const form = el('form', 'pf-form');
  form.autocomplete = 'off';
  const input = el('input');
  input.type = 'text';
  input.maxLength = 30;
  input.value = p.name;
  input.setAttribute('aria-label', 'Имя профиля');
  let color = p.color;
  const colors = el('div', 'pf-colors');
  colorPicker(colors, color, c => { color = c; });
  const buttons = el('div', 'pf-buttons');
  const save = el('button', 'pf-btn main', 'Сохранить');
  save.type = 'submit';
  buttons.append(save, btn('Отмена', '', () => { editing = null; render(); }));
  form.append(input, colors, buttons);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!input.value.trim()) { input.focus(); return; }
    if (await api.update(p.id, input.value, color)) editing = null;
    render();
  });
  setTimeout(() => { input.focus(); input.select(); });
  return form;
}

function render() {
  if (!state) return;
  document.documentElement.dataset.palette = state.palette || 'default';
  const box = $('list');
  box.replaceChildren();
  for (const p of state.list) {
    const row = el('div', 'pf-item');
    const av = el('div', 'pf-avatar', p.initial);
    av.style.setProperty('--pf', p.hex);
    row.append(av);
    if (editing === p.id) {
      row.append(editForm(p));
      box.append(row);
      continue;
    }
    const main = el('div', 'pf-main');
    main.append(el('div', 'pf-name', p.name));
    main.append(el('div', 'pf-sub' + (p.current ? ' on' : ''), p.current ? 'Открыт сейчас' : p.isDefault ? 'Основной профиль' : 'Свои входы, закладки и история'));
    row.append(main);
    const actions = el('div', 'pf-actions');
    if (!p.current) actions.append(btn('Открыть', 'main', () => api.switchTo(p.id)));
    actions.append(btn('Изменить', '', () => { editing = p.id; render(); }));
    if (!p.isDefault && !p.current) actions.append(btn('Удалить', 'danger', () => api.remove(p.id)));
    row.append(actions);
    box.append(row);
  }
  $('picker').checked = state.picker !== false;
  const full = state.list.length >= state.max;
  $('new-form').hidden = full;
  $('new-limit').hidden = !full;
  if (!newColor || !state.colors.some(c => c.id === newColor)) {
    // Новому профилю — первый цвет, которого ещё нет у других
    newColor = (state.colors.find(c => !state.list.some(p => p.color === c.id)) || state.colors[0]).id;
  }
  colorPicker($('new-colors'), newColor, c => { newColor = c; });
}

async function create(open) {
  const input = $('new-name');
  if (!input.value.trim()) { input.focus(); return; }
  const id = await api.add(input.value, newColor, open);
  if (id) { input.value = ''; newColor = null; }
}

function focusNew() {
  $('new-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('new-name').focus();
}

function apply(s) {
  if (!s) return;
  state = s;
  if (editing && !s.list.some(p => p.id === editing)) editing = null;
  render();
}

$('new-form').addEventListener('submit', e => { e.preventDefault(); create(true); });
$('new-only').addEventListener('click', () => create(false));
$('picker').addEventListener('change', async e => {
  const on = await api.setPicker(e.target.checked);
  if (on != null) e.target.checked = on;
});
api.onChange(apply);
api.onNew(focusNew);
api.get().then(s => { apply(s); if (location.hash === '#new') focusNew(); });

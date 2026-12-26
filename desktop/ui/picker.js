'use strict';
// Окно выбора профиля при запуске. Данные — через window.pickerPage.
const api = window.pickerPage;
const $ = id => document.getElementById(id);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function card(cls, avatarText, hex, name, sub, onClick) {
  const b = el('button', 'pk-card' + (cls ? ' ' + cls : ''));
  b.type = 'button';
  b.setAttribute('role', 'listitem');
  const av = el('div', 'pk-avatar', avatarText);
  if (hex) av.style.setProperty('--pf', hex);
  b.append(av, el('div', 'pk-name', name), el('div', 'pk-sub', sub));
  b.addEventListener('click', onClick);
  return b;
}

async function choose(fn) {
  document.body.classList.add('busy');
  if (!(await fn())) document.body.classList.remove('busy');
}

function render(s) {
  document.documentElement.dataset.palette = s.palette || 'default';
  $('show').checked = !!s.show;
  const box = $('cards');
  box.replaceChildren();
  let focus = null;
  for (const p of s.list) {
    const last = p.id === s.last;
    const b = card(last ? 'last' : '', p.initial, p.hex, p.name, last ? 'Последний' : '', () => choose(() => api.pick(p.id)));
    b.title = `Открыть профиль «${p.name}»`;
    if (last) focus = b;
    box.append(b);
  }
  if (s.canAdd) box.append(card('add', '+', '', 'Добавить', 'Новый профиль', () => choose(() => api.add())));
  (focus || box.firstElementChild)?.focus();
}

// Стрелки переходят между карточками, Enter открывает
document.addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const list = [...document.querySelectorAll('.pk-card')];
  const i = list.indexOf(document.activeElement);
  if (i < 0) return;
  const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
  list[(i + step + list.length) % list.length].focus();
  e.preventDefault();
});

$('show').addEventListener('change', async e => { e.target.checked = !!(await api.setShow(e.target.checked)); });
api.get().then(s => { if (s) render(s); });

'use strict';
// Вкладка «Стиль»: страница настроек оформления. Данные и изменения — через window.stylePage.

const api = window.stylePage;
const $ = id => document.getElementById(id);

const THEMES = [['system', 'Как в Windows'], ['light', 'Светлая'], ['dark', 'Тёмная']];

// Цвета для маленьких превью тем: полоса вкладок, панель, акцент (светлый и тёмный вариант)
const SWATCH = {
  default: [['#dee1e6', '#ffffff', '#1a73e8'], ['#202124', '#35363a', '#8ab4f8']],
  emerald: [['#a9dcb9', '#e2f5e7', '#0b8043'], ['#0e2818', '#163a24', '#5ee08c']],
  ocean: [['#a0d9e3', '#def4f7', '#00788a'], ['#09262f', '#0f3948', '#4fdcf2']],
  sunset: [['#f7c3a3', '#fdede2', '#c4480a'], ['#2c160a', '#482411', '#ff9d57']],
  rose: [['#f4b6ce', '#fde9f1', '#c8105a'], ['#2b0e1c', '#48172f', '#ff7fae']],
  graphite: [['#b8c0ca', '#e7eaee', '#2a3038'], ['#121418', '#2a2f37', '#d6dce4']],
  aero: [['#bfe5f8', '#eef9ff', '#1a8fd8'], ['#0d2a3e', '#12344c', '#5ccbff']],
  newyear: [['#e3eef8', '#ffffff', '#c62828'], ['#0f2139', '#16283f', '#ff7a7a']],
  miami: [['#ffd2e2', '#fff7fa', '#d81b78'], ['#220a44', '#241040', '#ff4fa3']],
  summer: [['#b8e5fb', '#fffdf6', '#e8650a'], ['#0f2a40', '#172d3d', '#ffb74d']],
  autumn: [['#ffe3bf', '#fffaf2', '#c4501a'], ['#2a170e', '#2e1b10', '#ffb26b']],
  spring: [['#fde6ef', '#fffbfc', '#d1477a'], ['#21182c', '#271c31', '#ff8fb8']],
  space: [['#e2e3ff', '#fbfbff', '#5b4cdb'], ['#0b1030', '#12173a', '#a493ff']],
};

const GLASS_HINTS = {
  acrylic: 'Размытие того, что под окном',
  mica: 'Мягкий цвет обоев',
  tabbed: 'Цвет обоев насыщеннее',
  none: 'Обычные однотонные панели',
};

// Простые картинки обычного курсора Windows для сравнения: белый с чёрной обводкой
const svgUrl = body => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${body}</svg>`);
const SYSTEM_PREVIEW = {
  arrow: svgUrl('<path d="M2 2V24.5L7.3 19.4 11 27.6 14.6 26 11 18H18.2Z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>'),
  hand: svgUrl('<g fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"><path d="M10 15V4A2.5 2.5 0 0 1 15 4V10.6A2.3 2.3 0 0 1 19.2 11.8 2.2 2.2 0 0 1 23.2 13 2.1 2.1 0 0 1 27 14.1V22.5C27 26.8 24.4 29.5 20.2 29.5H16.4C13.4 29.5 11.6 28 10 25.6L5.6 19.2A2.4 2.4 0 0 1 9.5 16.4Z"/></g>'),
  text: svgUrl('<path d="M12 5.5H14.6C15.3 5.5 15.8 5.9 16 6.4C16.2 5.9 16.7 5.5 17.4 5.5H20M16 7V25M12 26.5H14.6C15.3 26.5 15.8 26.1 16 25.6C16.2 26.1 16.7 26.5 17.4 26.5H20" fill="none" stroke="#000" stroke-width="1.3" stroke-linecap="round"/>'),
};

let state = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function option(group, id, current, key, build, disabled = false) {
  const b = el('button', 'opt');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(id === current));
  b.disabled = disabled;
  build(b);
  b.addEventListener('click', async () => {
    if (b.disabled || id === current) return;
    const next = await api.set(key, id);
    if (next) render(next);
  });
  group.append(b);
}

const REGULAR_PALETTES = ['default', 'emerald', 'ocean', 'sunset', 'rose', 'graphite'];

function palOption(grid, id, label, current, dark) {
  option(grid, id, current, 'palette', b => {
    const [strip, bar, accent] = (SWATCH[id] || SWATCH.default)[dark ? 1 : 0];
    const prev = el('span', `swatch sw-${id}`);
    prev.style.setProperty('--sw-strip', strip);
    prev.style.setProperty('--sw-bar', bar);
    prev.style.setProperty('--sw-accent', accent);
    prev.append(el('span', 'sw-tab'), el('span', 'sw-field'), el('span', 'sw-dot'));
    b.append(prev, el('span', 'label', label));
  });
}

function render(s) {
  state = s;
  renderToolbar(s.toolbar, s.profile);
  document.documentElement.dataset.palette = s.palette;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;

  const theme = $('theme');
  theme.replaceChildren();
  for (const [id, label] of THEMES) {
    option(theme, id, s.theme, 'theme', b => {
      const icon = el('span', `mode mode-${id}`);
      b.append(icon, el('span', 'label', label));
    });
  }

  // Две группы: обычные цвета и особые темы (праздники, времена года, Frutiger Aero, Космос).
  // Всё, чего нет среди обычных, попадает в «Особые» — и будущие темы тоже.
  const pal = $('palette');
  pal.replaceChildren();
  const groups = [
    ['Обычные', s.palettes.filter(([id]) => REGULAR_PALETTES.includes(id))],
    ['Особые', s.palettes.filter(([id]) => !REGULAR_PALETTES.includes(id))],
  ];
  for (const [title, list] of groups) {
    if (!list.length) continue;
    const grid = el('div', 'grid');
    pal.append(el('h3', 'pal-group', title), grid);
    for (const [id, label] of list) palOption(grid, id, label, s.palette, dark);
  }

  const ds = $('dark-sites');
  ds.replaceChildren();
  for (const [id, label, hint] of [['off', 'Как есть', 'Сайты в своих цветах'], ['on', 'Тёмные сайты', 'Светлые страницы становятся тёмными (Ctrl+Shift+D)']]) {
    option(ds, id, s.darkSites, 'darkSites', b => b.append(el('span', 'label', label), el('span', 'hint', hint)));
  }

  const glassBlocked = !s.glassSupported || s.performance;
  const note = $('glass-note');
  note.hidden = !glassBlocked;
  note.textContent = !s.glassSupported
    ? 'Стекло работает в Windows 11 (версия 22H2 и новее).'
    : 'Стекло выключено, пока включён производительный режим (меню ⋮).';
  const glass = $('glass');
  glass.replaceChildren();
  for (const [id, label] of [...s.materials, ['none', 'Без стекла']]) {
    option(glass, id, s.glass, 'glass', b => {
      b.append(el('span', 'label', label.split(' — ')[0]), el('span', 'hint', GLASS_HINTS[id] || ''));
    }, glassBlocked);
  }

  const alpha = $('alpha');
  alpha.replaceChildren();
  const alphaOff = s.glass === 'none';
  for (const [a, label] of s.glassAlphas) {
    const current = s.glassAlphas.find(([x]) => Math.abs(x - s.glassAlpha) < 0.01)?.[0];
    option(alpha, a, current, 'glassAlpha', b => {
      const meter = el('span', 'meter');
      meter.style.setProperty('--a', String(a));
      b.append(meter, el('span', 'label', label));
    }, alphaOff);
  }

  const cur = $('cursor');
  cur.replaceChildren();
  const sets = [{ id: 'system', label: 'Системный', hint: 'Обычный курсор Windows', preview: SYSTEM_PREVIEW }, ...s.cursors];
  for (const set of sets) {
    option(cur, set.id, s.cursor, 'cursor', b => {
      const row = el('span', 'cursors');
      for (const k of ['arrow', 'hand', 'text']) {
        const img = el('img');
        img.src = set.preview[k];
        img.alt = '';
        row.append(img);
      }
      const text = el('span', 'text');
      text.append(el('span', 'label', set.label), el('span', 'hint', set.hint));
      b.append(row, text);
    });
  }
}

// ───── Панель инструментов ─────

async function saveToolbar(t) {
  const next = await api.set('toolbar', { order: t.order, hidden: t.hidden, bookmarksBar: t.bookmarksBar });
  if (next) render(next);
}

function checkRow(label, checked, onToggle, extra) {
  const row = el('div', 'tb-row');
  const lab = el('label', 'tb-check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = checked;
  if (onToggle) box.addEventListener('change', () => onToggle(box.checked));
  else box.disabled = true;
  lab.append(box, el('span', '', label));
  row.append(lab);
  if (extra) row.append(extra);
  return row;
}

function renderToolbar(t, profile) {
  if (!t) return;
  $('toolbar-note').textContent = 'Какие кнопки видны и в каком порядке. Стрелками кнопку можно передвинуть, в том числе на другую сторону от адресной строки.'
    + (profile ? ` Эти настройки — только для профиля «${profile}».` : ' У каждого профиля своя панель.');
  const names = Object.fromEntries(t.buttons.map(b => [b.id, b.label]));
  const hidden = new Set(t.hidden);
  const list = $('tb-buttons');
  list.replaceChildren();
  t.order.forEach((id, i) => {
    const moves = el('span', 'tb-moves');
    for (const [dir, label, title] of [[-1, '↑', 'Левее'], [1, '↓', 'Правее']]) {
      const b = el('button', 'tb-move', label);
      b.type = 'button';
      b.title = title;
      b.disabled = i + dir < 0 || i + dir >= t.order.length;
      b.addEventListener('click', () => {
        const order = [...t.order];
        order.splice(i + dir, 0, ...order.splice(i, 1));
        saveToolbar({ ...t, order });
      });
      moves.append(b);
    }
    const toggle = id === 'address' ? null : on => saveToolbar({ ...t, hidden: on ? t.hidden.filter(x => x !== id) : [...t.hidden, id] });
    const row = checkRow(id === 'address' ? `${names[id]} (всегда видна)` : names[id], !hidden.has(id), toggle, moves);
    if (id === 'address') row.classList.add('tb-address');
    list.append(row);
  });
  const addr = $('tb-address');
  addr.replaceChildren();
  for (const b of t.addressIcons) {
    addr.append(checkRow(b.label, !hidden.has(b.id), on => saveToolbar({ ...t, hidden: on ? t.hidden.filter(x => x !== b.id) : [...t.hidden, b.id] })));
  }
  const extra = $('tb-extra');
  extra.replaceChildren(checkRow('Панель закладок', t.bookmarksBar, on => saveToolbar({ ...t, bookmarksBar: on })));
  $('tb-reset').disabled = t.isDefault;
}

$('tb-reset').addEventListener('click', async () => { const next = await api.set('toolbar', 'default'); if (next) render(next); });
if (api.onScroll) api.onScroll(id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));

$('try-link').addEventListener('click', e => e.preventDefault());
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state) render(state); });
api.onChange(render);
api.get().then(s => {
  if (!s) return;
  render(s);
  if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
});

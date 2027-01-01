'use strict';

const api = window.browser;
const $ = id => document.getElementById(id);

const ICONS = {
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/>',
  shieldOff: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/><path d="M5 5l14 14"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  forward: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  reader: '<path d="M3.5 5.5c2.8-1.1 5.8-1 8.5 1 2.7-2 5.7-2.1 8.5-1V19c-2.8-1.1-5.8-1-8.5 1-2.7-2-5.7-2.1-8.5-1z"/><path d="M12 6.5V20"/>',
  speak: '<path d="M4 9.5h3.5L12 5.8v12.4l-4.5-3.7H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.5-2h4.6l1.5 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.6" r="3.4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2.4"/><rect x="11.5" y="11.5" width="7" height="5" rx="1.2"/>',
  split: '<rect x="3" y="4.5" width="7.6" height="15" rx="2.2"/><rect x="13.4" y="4.5" width="7.6" height="15" rx="2.2"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  menu: '<circle cx="12" cy="5.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.7" fill="currentColor" stroke="none"/>',
  more: '<path d="M6 7l5 5-5 5M13 7l5 5-5 5"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.4-4.4"/>',
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
  sound: '<path d="M4 9.5h3.5L12 5.8v12.4l-4.5-3.7H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  muted: '<path d="M4 9.5h3.5L12 5.8v12.4l-4.5-3.7H4z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  translate: '<path d="M3.5 5.5h9M8 3.5v2M10.8 5.5c-.8 3.6-3.4 6.4-6.8 8"/><path d="M5.6 8.8c1.2 2 3 3.6 5.2 4.6"/><path d="M12 20.5l4.2-9.5 4.3 9.5M13.4 17.4h5.6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
};
const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const setIcon = (el, name) => { el.dataset.icon = name; el.innerHTML = svg(name); };

document.querySelectorAll('[data-icon]').forEach(el => {
  if (el.id === 'downloads') el.insertAdjacentHTML('afterbegin', svg('download'));
  else el.innerHTML = svg(el.dataset.icon);
});

const address = $('address');
const findInput = $('find-input');
let state = null;
let bookmarks = [];
let lastActiveId = null;
let dirty = false;           // пользователь начал редактировать адрес
let renamingIndex = null;

// ───────────────────────────── Состояние от главного процесса ─────────────────────────────

api.on('state', s => { state = s; render(); });
api.on('perf', on => document.body.classList.toggle('perf', !!on));
api.on('glass', (on, alpha) => {
  document.body.classList.toggle('glass', !!on);
  if (typeof alpha === 'number') document.documentElement.style.setProperty('--ga', String(alpha));
});
api.on('palette', id => { document.documentElement.dataset.palette = id || 'default'; });
api.on('toolbar', applyToolbar);
api.on('bookmarks', list => { bookmarks = list || []; renamingIndex = null; renderBookmarks(); });
api.on('focus-address', () => { dirty = false; address.focus(); address.select(); });
api.on('find-open', () => {
  $('findbar').hidden = false;
  findInput.focus();
  findInput.select();
  if (findInput.value) api.send('find', findInput.value, true, true);
});
api.on('find-close', () => { $('findbar').hidden = true; $('find-count').textContent = ''; });
api.on('find-result', r => {
  $('find-count').textContent = r.total ? `${r.active} из ${r.total}` : (findInput.value ? 'Нет совпадений' : '');
});
api.on('popup', which => openPopup(which === 'downloads' ? $('downloads') : $('menu'), which));
// Параллельный просмотр: тонкая полоса цвета акцента над страницей, которая сейчас текущая
api.on('split', m => {
  const mark = $('split-mark');
  mark.hidden = !m;
  if (m) { mark.style.left = `${m.x}px`; mark.style.width = `${m.width}px`; }
});
api.on('rename-bookmark', i => { renamingIndex = i; renderBookmarks(); });
api.on('download-started', () => {
  const b = $('downloads');
  b.classList.remove('pulse');
  void b.offsetWidth;
  b.classList.add('pulse');
});

// Видео для маленького окна не нашлось — кнопка на пару секунд подсказывает, что делать
let pipTimerUi = null;
api.on('pip-none', () => {
  const b = $('pip');
  b.classList.add('none');
  b.hidden = false;
  b.title = 'На странице не нашлось видео. Запустите видео и нажмите ещё раз';
  clearTimeout(pipTimerUi);
  pipTimerUi = setTimeout(() => { b.classList.remove('none'); render(); }, 2500);
});

let shotTimer = null;

// Снимок всей страницы занимает пару секунд: страница прокручивается до конца,
// чтобы подгрузились все блоки. Пока идёт снимок, кнопка мигает.
api.on('shot-busy', () => {
  const b = $('shot');
  clearTimeout(shotTimer);
  b.classList.remove('done');
  b.classList.add('busy');
  b.title = 'Снимаю всю страницу…';
});
api.on('shot-failed', () => {
  const b = $('shot');
  b.classList.remove('busy');
  b.title = 'Снимок страницы (F8 — видимая часть, Shift+F8 — вся страница)';
});

// Снимок сохранён: кнопка на пару секунд становится галочкой цвета темы
api.on('shot-done', info => {
  const b = $('shot');
  b.classList.remove('busy');
  setIcon(b, 'check');
  b.classList.add('done');
  b.title = 'Снимок сохранён в «Загрузки»' + (info?.copied ? ' и скопирован в буфер обмена' : '')
    + (info?.cut ? '. Страница очень длинная, сохранено её начало' : '');
  clearTimeout(shotTimer);
  shotTimer = setTimeout(() => {
    setIcon(b, 'camera');
    b.classList.remove('done');
    b.title = 'Снимок страницы (F8 — видимая часть, Shift+F8 — вся страница)';
  }, 2500);
});

function openPopup(anchor, which) {
  const r = anchor.getBoundingClientRect();
  api.send('popup', which, Math.round(r.left), Math.round(r.bottom + 2));
}

function render() {
  if (!state) return;
  renderTabs();
  renderProfile();

  $('back').disabled = !state.canBack;
  $('forward').disabled = !state.canForward;

  const reload = $('reload');
  if (state.loading && reload.dataset.icon !== 'close') { setIcon(reload, 'close'); reload.title = 'Остановить загрузку (Esc)'; }
  if (!state.loading && reload.dataset.icon !== 'reload') { setIcon(reload, 'reload'); reload.title = 'Обновить (F5)'; }

  const tabSwitched = state.activeId !== lastActiveId;
  if (tabSwitched) dirty = false;
  if (!dirty) address.value = state.url;
  lastActiveId = state.activeId;

  const site = $('site-icon');
  const siteIcon = !state.url ? 'search' : state.secure ? 'lock' : 'info';
  if (site.dataset.icon !== siteIcon) setIcon(site, siteIcon);
  site.title = siteIcon === 'lock' ? 'Подключение защищено' : siteIcon === 'info' ? 'Подключение не защищено' : '';
  site.classList.toggle('spoof', !!state.spoof);
  if (state.spoof) site.title = 'Возможно, поддельный сайт: в адресе буквы-двойники';

  const reader = $('reader');
  reader.hidden = !state.readerable;
  reader.classList.toggle('on', !!state.reader);
  reader.title = state.reader ? 'Выйти из режима чтения (F9 или Esc)' : 'Режим чтения (F9)';

  const speak = $('speak');
  speak.hidden = !state.speakable;
  speak.classList.toggle('on', !!state.speaking);
  speak.title = state.speaking ? 'Остановить чтение вслух (Ctrl+Shift+U)' : 'Читать вслух (Ctrl+Shift+U)';

  $('noticebar').hidden = !state.googleBlock;
  renderSpoof(state.spoof);

  const tr = $('translate');
  tr.hidden = !state.translatable;
  tr.classList.toggle('on', !!state.translated);
  tr.title = state.translated ? 'Показать оригинал (Ctrl+Shift+Y)' : 'Перевести на русский (Ctrl+Shift+Y)';

  const pip = $('pip');
  pip.hidden = !state.pipable && !pip.classList.contains('none');
  pip.classList.toggle('on', !!state.pip);
  if (!pip.classList.contains('none'))
    pip.title = state.pip ? 'Вернуть видео на страницу (Ctrl+Shift+P)' : 'Видео в маленьком окне (Ctrl+Shift+P)';

  const split = $('split');
  split.classList.toggle('on', !!state.split);
  split.title = state.split ? 'Закрыть параллельный просмотр (Ctrl+Shift+S)' : 'Параллельный просмотр: две страницы рядом (Ctrl+Shift+S)';

  const star = $('star');
  star.classList.toggle('on', !!state.bookmarked);
  star.title = state.bookmarked ? 'Удалить из закладок (Ctrl+D)' : 'Добавить в закладки (Ctrl+D)';

  document.body.classList.toggle('incognito', !!state.incognito);
  $('incog-chip').hidden = !state.incognito;

  const sh = state.shield || {};
  const shield = $('shield');
  const shOn = sh.on && !sh.allowed;
  shield.hidden = !sh.host;
  shield.classList.toggle('off', !shOn);
  const icoName = shOn ? 'shield' : 'shieldOff';
  const ico = shield.querySelector('.shield-ico');
  if (ico.dataset.icon !== icoName) { ico.dataset.icon = icoName; ico.innerHTML = svg(icoName); }
  $('shield-count').textContent = shOn && sh.count ? (sh.count > 99 ? '99+' : String(sh.count)) : '';
  shield.title = !sh.ready ? 'Блокировка рекламы: списки загружаются'
    : !sh.on ? 'Блокировка рекламы выключена'
    : sh.allowed ? `Реклама на ${sh.host} разрешена`
    : `Заблокировано на странице: ${sh.count || 0}`;

  const zoom = $('zoom');
  zoom.hidden = state.zoom === 100;
  zoom.textContent = `${state.zoom}%`;

  const upd = $('update');
  const ready = state.update && state.update.state === 'ready';
  upd.hidden = !ready;
  if (ready) upd.textContent = `Обновить до ${state.update.version}`;

  const badge = $('dl-badge');
  badge.hidden = !state.downloadsActive;
  badge.textContent = state.downloadsProgress != null ? `${state.downloadsProgress}` : String(state.downloadsActive);
  $('downloads').title = state.downloadsActive
    ? `Загружается файлов: ${state.downloadsActive}${state.downloadsProgress != null ? ` (${state.downloadsProgress}%)` : ''}`
    : 'Загрузки (Ctrl+J)';
}

// ───────────────────────────── Вкладки ─────────────────────────────

let renamingGroup = null;

function renderTabs() {
  const box = $('tabs');
  const existing = new Map([...box.children].map(el => [el.dataset.key, el]));
  const groups = new Map((state.groups || []).map(g => [g.id, g]));
  let pos = 0;
  const place = el => { if (box.children[pos] !== el) box.insertBefore(el, box.children[pos] || null); pos++; };
  let lastGroup = 0;

  state.tabs.forEach(t => {
    // Подпись группы перед её первой вкладкой
    const g = groups.get(t.group);
    if (g && t.group !== lastGroup) {
      let chip = existing.get('g' + g.id);
      if (!chip) chip = createGroupChip(g.id);
      existing.delete('g' + g.id);
      place(chip);
      renderGroupChip(chip, g, state.tabs.filter(x => x.group === g.id).length);
    }
    lastGroup = t.group || 0;

    let el = existing.get(String(t.id));
    if (!el) el = createTabElement(t.id);
    existing.delete(String(t.id));
    place(el);

    el.classList.toggle('grouped', !!g);
    el.style.setProperty('--group', g ? g.hex : 'transparent');
    // В свёрнутой группе вкладки спрятаны (кроме текущей)
    el.hidden = !!g && g.collapsed && t.id !== state.activeId;

    el.classList.toggle('active', t.id === state.activeId);
    el.classList.toggle('incog', !!t.incognito);
    el.classList.toggle('split', !!t.split);
    el.classList.toggle('pinned', !!t.pinned);
    el.title = t.pinned ? `${t.title}\nЗакреплённая вкладка` : t.title;

    // Звук: динамик, пока вкладка играет звук, перечёркнутый динамик, если звук выключен
    const audio = el.querySelector('.audio');
    const audioIcon = t.muted ? 'muted' : t.audible ? 'sound' : '';
    el.classList.toggle('has-audio', !!audioIcon);
    audio.hidden = !audioIcon;
    if (audioIcon && audio.dataset.icon !== audioIcon) setIcon(audio, audioIcon);
    audio.title = t.muted ? 'Включить звук вкладки' : 'Выключить звук вкладки';
    const title = el.querySelector('.title');
    if (title.textContent !== t.title) title.textContent = t.title;

    const fav = el.querySelector('.fav');
    const key = t.loading ? 'loading' : t.favicon || 'globe';
    if (fav.dataset.key !== key) {
      fav.dataset.key = key;
      if (t.loading) fav.innerHTML = '<div class="spinner"></div>';
      else if (t.favicon) {
        const img = new Image();
        img.src = t.favicon;
        img.onerror = () => { fav.innerHTML = svg('globe'); };
        fav.replaceChildren(img);
      } else fav.innerHTML = svg('globe');
    }
  });
  existing.forEach(el => el.remove());

  requestAnimationFrame(updateNarrowTabs);
}

// Узкие вкладки показывают только значок, но только когда им правда не хватает места.
// Ширина вкладки зависит от её содержимого: без названия вкладка сама сжимается до 52px.
// Поэтому мерить её можно только без класса narrow, иначе вкладка, у которой название
// на миг было пустым или коротким (YouTube при переходах), так и остаётся без названия.
function updateNarrowTabs() {
  const tabs = [...$('tabs').children].filter(el => el.classList.contains('tab') && !el.hidden);
  tabs.forEach(el => el.classList.remove('narrow'));
  const narrow = tabs.map(el => {
    if (el.classList.contains('pinned') || el.getBoundingClientRect().width >= 90) return false;
    const title = el.querySelector('.title');
    // Сжата: название не помещается или содержимое вылезает за край вкладки
    return title.scrollWidth > title.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1;
  });
  tabs.forEach((el, i) => el.classList.toggle('narrow', narrow[i]));
}

function createGroupChip(gid) {
  const el = document.createElement('div');
  el.className = 'group-chip';
  el.dataset.key = 'g' + gid;
  el.dataset.gid = gid;
  el.innerHTML = '<span class="g-name"></span><span class="g-count"></span>';
  el.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  el.addEventListener('click', e => { if (!e.target.closest('input')) api.send('toggleGroup', gid); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); api.send('groupMenu', gid, e.clientX, e.clientY); });
  return el;
}

function renderGroupChip(el, g, count) {
  el.style.setProperty('--group', g.hex);
  el.classList.toggle('collapsed', !!g.collapsed);
  el.classList.toggle('unnamed', !g.name);
  el.title = `${g.name || 'Группа без названия'} · вкладок: ${count}\nЩелчок — ${g.collapsed ? 'развернуть' : 'свернуть'}, правая кнопка — меню группы`;
  el.querySelector('.g-count').textContent = g.collapsed ? String(count) : '';
  const nameEl = el.querySelector('.g-name');
  if (renamingGroup === g.id) {
    if (nameEl.querySelector('input')) return;
    const input = document.createElement('input');
    input.value = g.name;
    input.placeholder = 'Название';
    input.maxLength = 40;
    const finish = save => {
      if (renamingGroup !== g.id) return;
      renamingGroup = null;
      if (save) api.send('renameGroup', g.id, input.value); else render();
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', e => e.stopPropagation());
    nameEl.replaceChildren(input);
    requestAnimationFrame(() => { input.focus(); input.select(); });
  } else if (nameEl.textContent !== g.name || nameEl.querySelector('input')) {
    nameEl.textContent = g.name;
  }
}

api.on('rename-group', gid => { renamingGroup = gid; render(); });

function createTabElement(id) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.dataset.id = id;
  el.dataset.key = String(id);
  el.setAttribute('role', 'tab');
  el.innerHTML = `<span class="fav"></span><span class="title"></span><button class="audio" hidden></button><button class="close" title="Закрыть вкладку (Ctrl+W)">${svg('close')}</button>`;

  el.addEventListener('mousedown', e => {
    if (e.button === 0 && !e.target.closest('.close, .audio')) api.send('activate', id);
    if (e.button === 1) e.preventDefault();
  });
  // Средняя кнопка не закрывает закреплённую вкладку
  el.addEventListener('auxclick', e => { if (e.button === 1) api.send('closeTabSoft', id); });
  el.querySelector('.audio').addEventListener('click', e => { e.stopPropagation(); api.send('toggleMute', id); });
  el.querySelector('.close').addEventListener('click', e => { e.stopPropagation(); api.send('closeTab', id); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); api.send('tabMenu', id, e.clientX, e.clientY); });
  return el;
}

$('newtab').addEventListener('click', () => api.send('newTab'));
$('strip-space').addEventListener('dblclick', () => api.send('newTab'));

// ───────────────────────────── Кнопки и адресная строка ─────────────────────────────

$('back').addEventListener('click', () => api.send('back'));
$('forward').addEventListener('click', () => api.send('forward'));
$('reload').addEventListener('click', () => api.send(state?.loading ? 'stop' : 'reload'));
$('home').addEventListener('click', () => api.send('home'));
$('star').addEventListener('click', () => api.send('toggleBookmark'));
$('reader').addEventListener('click', () => api.send('toggleReader'));
$('speak').addEventListener('click', () => api.send('toggleSpeak'));
$('pip').addEventListener('click', () => api.send('togglePip'));
$('translate').addEventListener('click', () => api.send('toggleTranslate'));
$('zoom').addEventListener('click', () => api.send('resetZoom'));
$('split').addEventListener('click', () => api.send('toggleSplit'));
$('shot').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); api.send('screenshotMenu', Math.round(r.left), Math.round(r.bottom + 2)); });
$('shield').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); api.send('shieldMenu', Math.round(r.left), Math.round(r.bottom + 2)); });
$('menu').addEventListener('click', e => openPopup(e.currentTarget, 'menu'));
$('profile').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); api.send('profileMenu', Math.round(r.left), Math.round(r.bottom + 2)); });
// Правый щелчок по свободному месту панели — настройка панели инструментов
for (const bar of [$('nav'), $('bookmarks')]) {
  bar.addEventListener('contextmenu', e => {
    if (e.target.closest('input, .bm, #omnibox, button')) return;
    e.preventDefault();
    api.send('toolbarMenu', e.clientX, e.clientY);
  });
}
$('downloads').addEventListener('click', e => openPopup(e.currentTarget, 'downloads'));
$('update').addEventListener('click', () => api.send('installUpdate'));

address.addEventListener('input', () => { dirty = true; });
address.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const text = address.value.trim();
    if (!text) return;
    dirty = false;
    address.blur();
    api.send('navigate', text);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    dirty = false;
    address.value = state?.url || '';
    api.send('focusPage');
  }
});
// Первый щелчок выделяет весь адрес, как в обычных браузерах
let selectOnMouseUp = false;
address.addEventListener('mousedown', () => { selectOnMouseUp = document.activeElement !== address; });
address.addEventListener('mouseup', e => {
  if (selectOnMouseUp && address.selectionStart === address.selectionEnd) { e.preventDefault(); address.select(); }
  selectOnMouseUp = false;
});
address.addEventListener('blur', () => { if (!dirty && state) address.value = state.url; });

// ───────────────────────────── Закладки ─────────────────────────────

function renderBookmarks() {
  const list = $('bookmark-list');
  list.replaceChildren();

  if (!bookmarks.length) {
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = 'Нажмите ☆ в адресной строке или Ctrl+D, чтобы добавить сайт в закладки';
    list.append(hint);
    $('bookmark-more').hidden = true;
    return;
  }

  bookmarks.forEach((b, i) => {
    const el = document.createElement(i === renamingIndex ? 'div' : 'button');
    el.className = 'bm';
    el.title = `${b.title}\n${b.url}`;

    if (i === renamingIndex) {
      const input = document.createElement('input');
      input.value = b.title;
      const finish = save => {
        if (renamingIndex !== i) return;
        renamingIndex = null;
        if (save) api.send('renameBookmark', i, input.value);
        else renderBookmarks();
      };
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
        e.stopPropagation();
      });
      input.addEventListener('blur', () => finish(true));
      el.append(input);
      list.append(el);
      requestAnimationFrame(() => { input.focus(); input.select(); });
      return;
    }

    if (b.favicon) {
      const img = new Image();
      img.src = b.favicon;
      img.onerror = () => img.replaceWith(globeIcon());
      el.append(img);
    } else el.append(globeIcon());
    const label = document.createElement('span');
    label.textContent = b.title;
    el.append(label);

    el.addEventListener('click', () => api.send('openBookmark', i, false));
    el.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener('auxclick', e => { if (e.button === 1) api.send('openBookmark', i, true); });
    el.addEventListener('contextmenu', e => { e.preventDefault(); api.send('bookmarkMenu', i, e.clientX, e.clientY); });
    list.append(el);
  });
  requestAnimationFrame(updateOverflow);
}

function globeIcon() {
  const span = document.createElement('span');
  span.innerHTML = svg('globe');
  return span.firstChild;
}

// Закладки, которые не поместились, — в меню «»»
function updateOverflow() {
  const list = $('bookmark-list');
  const limit = list.getBoundingClientRect().right;
  const items = [...list.querySelectorAll('.bm')];
  const firstHidden = items.findIndex(el => el.getBoundingClientRect().right > limit + 1);
  const more = $('bookmark-more');
  more.hidden = firstHidden < 0;
  more.dataset.start = firstHidden;
}
$('bookmark-more').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  api.send('bookmarksOverflow', Number(e.currentTarget.dataset.start), Math.round(r.left), Math.round(r.bottom + 2));
});
window.addEventListener('resize', () => {
  requestAnimationFrame(updateOverflow);
  if (state) renderTabs();
});

// ───────────────────────────── Поиск по странице ─────────────────────────────

findInput.addEventListener('input', () => api.send('find', findInput.value, true, true));
findInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); if (findInput.value) api.send('find', findInput.value, !e.shiftKey, false); }
  if (e.key === 'Escape') { e.preventDefault(); api.send('findClose'); }
});
$('find-next').addEventListener('click', () => findInput.value && api.send('find', findInput.value, true, false));
$('find-prev').addEventListener('click', () => findInput.value && api.send('find', findInput.value, false, false));
$('find-close').addEventListener('click', () => api.send('findClose'));
$('notice-open').addEventListener('click', () => api.send('openElsewhere'));
$('notice-close').addEventListener('click', () => api.send('hideGoogleBlock'));
$('spoof-leave').addEventListener('click', () => api.send('leaveSpoof'));
$('spoof-close').addEventListener('click', () => api.send('hideSpoof'));

// Полоса о поддельном адресе: имя сайта обычными буквами, буквы чужого алфавита выделены
let spoofKey = '';
function renderSpoof(sp) {
  $('spoofbar').hidden = !sp;
  const key = sp ? sp.unicode + '|' + sp.text : '';
  if (key === spoofKey) return;
  spoofKey = key;
  const host = $('spoof-host');
  host.textContent = '';
  if (!sp) return;
  const marks = new Set(sp.marks || []);
  [...sp.unicode].forEach((ch, i) => {
    if (marks.has(i)) { const m = document.createElement('mark'); m.textContent = ch; host.append(m); }
    else host.append(ch);
  });
  $('spoof-why').textContent = sp.text;
  $('spoof-text').title = `${sp.unicode} — ${sp.text}`;
}

renderBookmarks();

// ───────────────────────────── Панель инструментов и профиль ─────────────────────────────

// Порядок и видимость кнопок задаёт пользователь (вкладка «Стиль» → «Панель инструментов»)
const TOOLBAR_EL = { back: 'back', forward: 'forward', reload: 'reload', home: 'home', address: 'omnibox', shot: 'shot', split: 'split', downloads: 'downloads' };
function applyToolbar(t) {
  if (!t) return;
  const nav = $('nav');
  const hidden = new Set(t.hidden || []);
  for (const id of t.order || []) {
    const el = $(TOOLBAR_EL[id]);
    if (!el) continue;
    nav.insertBefore(el, $('update'));
    el.classList.toggle('user-hidden', hidden.has(id));
  }
  for (const id of ['shield', 'reader', 'speak', 'translate', 'pip', 'star']) $(id).classList.toggle('user-hidden', hidden.has(id));
  $('bookmarks').classList.toggle('user-hidden', t.bookmarksBar === false);
}

// Значок профиля рядом с меню и на панели задач Windows (виден, когда профилей больше одного)
let profileKey = '';
function renderProfile() {
  const p = state.profile;
  const b = $('profile');
  b.hidden = !p;
  const key = p ? `${p.initial}|${p.hex}|${p.name}` : '';
  if (key === profileKey) return;
  profileKey = key;
  if (!p) { api.send('profileIcon', null); return; }
  b.textContent = p.initial;
  b.style.setProperty('--pf', p.hex);
  b.title = `Профиль: ${p.name}`;
  api.send('profileIcon', profileIconUrl(p));
}

function profileIconUrl(p) {
  const size = 32;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = p.hex;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '600 19px "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(p.initial, size / 2, size / 2 + 1);
  return c.toDataURL('image/png');
}

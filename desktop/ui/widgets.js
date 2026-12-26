'use strict';
// Виджеты начальной страницы: какие показывать и в каком порядке, выбор валют,
// а также часы с другими городами, календарь, заметки и список дел.
// Всё хранится в localStorage этой страницы, поэтому у каждого профиля свои настройки и записи.
// Файл общий для Windows (desktop/ui) и Android (app/src/main/assets/start).
(function () {
  const $ = id => document.getElementById(id);
  const ls = {
    get(key, fallback) {
      try { const v = localStorage.getItem('mb.' + key); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('mb.' + key, JSON.stringify(value)); return true; }
      catch { return false; }
    },
    remove(key) { try { localStorage.removeItem('mb.' + key); } catch { /* ничего */ } },
  };
  const svg = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  const ICON = {
    up: svg('<path d="M6 15l6-6 6 6"/>'),
    down: svg('<path d="M6 9l6 6 6-6"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    left: svg('<path d="M15 6l-6 6 6 6"/>'),
    right: svg('<path d="M9 6l6 6-6 6"/>'),
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const iconButton = (icon, title, onClick) => {
    const b = el('button', 'icon-btn');
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = icon;
    b.addEventListener('click', e => { e.stopPropagation(); onClick(); });
    return b;
  };
  const move = (list, i, d) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const copy = list.slice();
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  };

  // ───────────────────────────── Список виджетов, порядок и видимость ─────────────────────────────

  const WIDGETS = [
    { id: 'weather', el: 'weather', name: 'Погода' },
    { id: 'rates', el: 'rates', name: 'Курсы валют' },
    { id: 'clock', el: 'w-clock', name: 'Часы в других городах' },
    { id: 'calendar', el: 'w-calendar', name: 'Календарь' },
    { id: 'notes', el: 'w-notes', name: 'Заметки' },
    { id: 'todo', el: 'w-todo', name: 'Список дел' },
  ];
  const IDS = WIDGETS.map(w => w.id);
  // Новые виджеты по умолчанию скрыты, чтобы страница выглядела как раньше, пока их не включат
  const DEFAULT_HIDDEN = ['clock', 'calendar', 'notes', 'todo'];

  function layout() {
    const saved = ls.get('widgets', null) || {};
    const order = (Array.isArray(saved.order) ? saved.order : []).filter((id, i, a) => IDS.includes(id) && a.indexOf(id) === i);
    IDS.forEach(id => { if (!order.includes(id)) order.push(id); });
    const hidden = Array.isArray(saved.hidden) ? saved.hidden.filter(id => IDS.includes(id)) : DEFAULT_HIDDEN.slice();
    return { order, hidden };
  }
  const saveLayout = l => ls.set('widgets', l);
  const isShown = id => !layout().hidden.includes(id);

  function applyLayout() {
    const box = $('widgets');
    if (!box) return;
    const { order, hidden } = layout();
    for (const id of order) {
      const node = $(WIDGETS.find(w => w.id === id).el);
      if (!node) continue;
      box.append(node);
      node.hidden = hidden.includes(id);
    }
    box.hidden = order.every(id => hidden.includes(id));
    clockTick();
  }

  // ───────────────────────────── Валюты ─────────────────────────────

  const DEFAULT_CURRENCIES = ['USD', 'EUR', 'RUB', 'CNY'];
  const MAX_CURRENCIES = 10;
  // Валюты, курсы которых публикует Нацбанк РК. Пока курсы не загрузились, выбор идёт из этого списка.
  const CURRENCY_NAMES = {
    USD: 'Доллар США', EUR: 'Евро', RUB: 'Российский рубль', CNY: 'Китайский юань',
    KGS: 'Киргизский сом', UZS: 'Узбекский сум', TJS: 'Таджикский сомони', TRY: 'Турецкая лира',
    GBP: 'Фунт стерлингов', AED: 'Дирхам ОАЭ', CHF: 'Швейцарский франк', JPY: 'Японская иена',
    KRW: 'Южнокорейская вона', BYN: 'Белорусский рубль', UAH: 'Украинская гривна', AZN: 'Азербайджанский манат',
    AMD: 'Армянский драм', GEL: 'Грузинский лари', MDL: 'Молдавский лей', INR: 'Индийская рупия',
    CAD: 'Канадский доллар', AUD: 'Австралийский доллар', HKD: 'Гонконгский доллар', SGD: 'Сингапурский доллар',
    THB: 'Тайский бат', MYR: 'Малайзийский ринггит', SAR: 'Саудовский риял', KWD: 'Кувейтский динар',
    QAR: 'Катарский риал', PLN: 'Польский злотый', CZK: 'Чешская крона', SEK: 'Шведская крона',
    NOK: 'Норвежская крона', DKK: 'Датская крона', HUF: 'Венгерский форинт', BRL: 'Бразильский реал',
    MXN: 'Мексиканское песо', ZAR: 'Южноафриканский рэнд', IRR: 'Иранский риал', XDR: 'СДР (МВФ)',
  };
  let displayNames = null;
  try { displayNames = new Intl.DisplayNames(['ru'], { type: 'currency' }); } catch { /* старый движок */ }
  const currencyName = code => {
    if (CURRENCY_NAMES[code]) return CURRENCY_NAMES[code];
    try { const n = displayNames && displayNames.of(code); if (n && n !== code) return n[0].toUpperCase() + n.slice(1); } catch { /* нет */ }
    return code;
  };
  let available = Object.keys(CURRENCY_NAMES);

  function currencies() {
    const saved = ls.get('currencies', null);
    if (!Array.isArray(saved)) return DEFAULT_CURRENCIES.slice();
    return saved.filter((c, i, a) => typeof c === 'string' && /^[A-Z]{3}$/.test(c) && a.indexOf(c) === i).slice(0, MAX_CURRENCIES);
  }
  function setCurrencies(list) {
    ls.set('currencies', list);
    if (typeof api.onCurrencies === 'function') api.onCurrencies();
  }

  // ───────────────────────────── Часы в других городах ─────────────────────────────

  const DEFAULT_CITIES = [
    { name: 'Москва', tz: 'Europe/Moscow' },
    { name: 'Дубай', tz: 'Asia/Dubai' },
    { name: 'Лондон', tz: 'Europe/London' },
  ];
  const MAX_CITIES = 5;
  const validTz = tz => { try { new Intl.DateTimeFormat('ru-RU', { timeZone: tz }); return true; } catch { return false; } };
  function cities() {
    const saved = ls.get('clockCities', null);
    if (!Array.isArray(saved)) return DEFAULT_CITIES.slice();
    return saved.filter(c => c && typeof c.name === 'string' && typeof c.tz === 'string' && validTz(c.tz)).slice(0, MAX_CITIES);
  }
  const setCities = list => { ls.set('clockCities', list); buildClock(); };

  // Сдвиг часового пояса от UTC в минутах на данный момент
  function tzOffset(tz, date) {
    const parts = {};
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(date).forEach(p => { parts[p.type] = Number(p.value); });
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute);
    return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
  }
  function diffText(min) {
    if (min === 0) return 'как у вас';
    const sign = min > 0 ? '+' : '−';
    const a = Math.abs(min);
    const h = Math.floor(a / 60);
    const m = a % 60;
    return `${sign}${h ? h + ' ч' : ''}${h && m ? ' ' : ''}${m ? m + ' мин' : ''}`;
  }

  function buildClock() {
    const card = $('w-clock');
    if (!card) return;
    const list = card.querySelector('.wc-list');
    list.textContent = '';
    for (const c of cities()) {
      const row = el('div', 'wc-row');
      row.dataset.tz = c.tz;
      row.append(el('span', 'wc-name', c.name), el('span', 'wc-diff muted'), el('span', 'wc-time'));
      list.append(row);
    }
    if (!list.children.length) list.append(el('div', 'muted wc-empty', 'Добавьте города в «Настроить виджеты».'));
    clockTick();
  }

  function clockTick() {
    const card = $('w-clock');
    if (!card || card.hidden || document.hidden) return;
    const now = new Date();
    card.querySelector('.wc-local').textContent = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const localOff = -now.getTimezoneOffset();
    const today = now.toLocaleDateString('en-CA');
    card.querySelectorAll('.wc-row').forEach(row => {
      const tz = row.dataset.tz;
      try {
        const time = now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
        const day = now.toLocaleDateString('en-CA', { timeZone: tz });
        const dayNote = day > today ? ', завтра' : day < today ? ', вчера' : '';
        row.querySelector('.wc-time').textContent = time;
        row.querySelector('.wc-diff').textContent = diffText(tzOffset(tz, now) - localOff) + dayNote;
      } catch { row.querySelector('.wc-time').textContent = '—'; }
    });
  }

  // ───────────────────────────── Календарь ─────────────────────────────

  // Государственные праздники Казахстана с постоянной датой (Курбан айт меняется каждый год и здесь не отмечен)
  const HOLIDAYS = {
    '01-01': 'Новый год', '01-02': 'Новый год', '01-07': 'Православное Рождество',
    '03-08': 'Международный женский день', '03-21': 'Наурыз мейрамы', '03-22': 'Наурыз мейрамы', '03-23': 'Наурыз мейрамы',
    '05-01': 'Праздник единства народа Казахстана', '05-07': 'День защитника Отечества', '05-09': 'День Победы',
    '07-06': 'День столицы', '08-30': 'День Конституции', '10-25': 'День Республики', '12-16': 'День Независимости',
  };
  const pad = n => String(n).padStart(2, '0');
  const holidayOf = d => HOLIDAYS[`${pad(d.getMonth() + 1)}-${pad(d.getDate())}`] || '';
  let calMonth = null;   // первое число показанного месяца
  let calPicked = null;  // выбранный день

  function nextHoliday(from) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    for (let i = 0; i < 400; i++) {
      const name = holidayOf(d);
      if (name) return { date: new Date(d), name, days: i };
      d.setDate(d.getDate() + 1);
    }
    return null;
  }
  const daysWord = n => {
    const a = n % 100, b = n % 10;
    if (a >= 11 && a <= 14) return 'дней';
    return b === 1 ? 'день' : b >= 2 && b <= 4 ? 'дня' : 'дней';
  };

  function renderCalendar() {
    const card = $('w-calendar');
    if (!card) return;
    const now = new Date();
    if (!calMonth) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const title = calMonth.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(/\s*г\.?$/, '');
    card.querySelector('.cal-title').textContent = title[0].toUpperCase() + title.slice(1);
    const isThisMonth = calMonth.getFullYear() === now.getFullYear() && calMonth.getMonth() === now.getMonth();
    card.querySelector('.cal-today').hidden = isThisMonth;

    const grid = card.querySelector('.cal-grid');
    grid.textContent = '';
    ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].forEach((d, i) => grid.append(el('span', 'cal-dow' + (i > 4 ? ' we' : ''), d)));
    const shift = (calMonth.getDay() + 6) % 7;
    for (let i = 0; i < shift; i++) grid.append(el('span', 'cal-pad'));
    const days = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
    for (let n = 1; n <= days; n++) {
      const d = new Date(calMonth.getFullYear(), calMonth.getMonth(), n);
      const b = el('button', 'cal-day', String(n));
      b.type = 'button';
      const dow = (d.getDay() + 6) % 7;
      const hol = holidayOf(d);
      if (dow > 4) b.classList.add('we');
      if (hol) { b.classList.add('hol'); b.title = hol; }
      if (d.toDateString() === now.toDateString()) b.classList.add('today');
      if (calPicked && d.toDateString() === calPicked.toDateString()) b.classList.add('picked');
      b.addEventListener('click', () => { calPicked = d; renderCalendar(); });
      grid.append(b);
    }

    const note = card.querySelector('.cal-note');
    const day = calPicked || now;
    const hol = holidayOf(day);
    const label = calPicked && calPicked.toDateString() !== now.toDateString()
      ? day.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
      : 'Сегодня';
    if (hol) note.textContent = `${label[0].toUpperCase() + label.slice(1)}: ${hol}`;
    else {
      const next = nextHoliday(now);
      note.textContent = next
        ? `Ближайший праздник: ${next.date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}, ${next.name}` +
          (next.days ? ` (через ${next.days} ${daysWord(next.days)})` : '')
        : '';
    }
  }

  // ───────────────────────────── Заметки ─────────────────────────────

  function setupNotes() {
    const card = $('w-notes');
    const area = card.querySelector('textarea');
    const state = card.querySelector('.notes-state');
    area.value = ls.get('notes', '') || '';
    let timer = 0;
    area.addEventListener('input', () => {
      state.textContent = '…';
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.textContent = ls.set('notes', area.value) ? 'сохранено' : 'не удалось сохранить';
      }, 400);
    });
  }

  // ───────────────────────────── Список дел ─────────────────────────────

  const MAX_TODOS = 100;
  const todos = () => (Array.isArray(ls.get('todos', [])) ? ls.get('todos', []) : [])
    .filter(t => t && typeof t.text === 'string');
  const setTodos = list => { ls.set('todos', list); renderTodos(); };

  function renderTodos() {
    const card = $('w-todo');
    const list = todos();
    const ul = card.querySelector('.todo-list');
    ul.textContent = '';
    list.forEach((t, i) => {
      const li = el('li', 'todo-item' + (t.done ? ' done' : ''));
      const label = el('label', 'todo-label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !!t.done;
      box.addEventListener('change', () => {
        const copy = todos();
        if (copy[i]) copy[i].done = box.checked;
        setTodos(copy);
      });
      label.append(box, el('span', 'todo-text', t.text));
      li.append(label, iconButton(ICON.close, 'Удалить', () => setTodos(todos().filter((_, j) => j !== i))));
      ul.append(li);
    });
    const done = list.filter(t => t.done).length;
    card.querySelector('.todo-count').textContent = list.length ? `сделано ${done} из ${list.length}` : '';
    card.querySelector('.todo-clear').hidden = !done;
    card.querySelector('.todo-empty').hidden = list.length > 0;
  }

  function setupTodos() {
    const card = $('w-todo');
    const form = card.querySelector('form');
    const input = form.querySelector('input');
    form.addEventListener('submit', e => {
      e.preventDefault();
      const text = input.value.trim().slice(0, 200);
      if (!text) return;
      const list = todos();
      if (list.length >= MAX_TODOS) { input.value = ''; input.placeholder = 'Список полон, удалите сделанное'; return; }
      list.push({ text, done: false });
      input.value = '';
      setTodos(list);
    });
    card.querySelector('.todo-clear').addEventListener('click', () => setTodos(todos().filter(t => !t.done)));
    renderTodos();
  }

  // ───────────────────────────── Разметка новых виджетов ─────────────────────────────

  function card(id, headerLeft, headerRight) {
    const a = el('article', 'card wcard');
    a.id = id;
    const h = el('header');
    h.append(headerLeft, headerRight || el('span', 'muted'));
    a.append(h);
    return a;
  }

  function buildWidgets() {
    const box = $('widgets');
    if (!box || $('w-clock')) return;

    const clock = card('w-clock', el('span', null, 'Часы'), el('span', 'muted', 'ваше время'));
    clock.append(el('div', 'wc-local'), el('div', 'wc-list'));

    const calHead = el('div', 'cal-head');
    calHead.append(
      iconButton(ICON.left, 'Предыдущий месяц', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); }),
      el('span', 'cal-title'),
      iconButton(ICON.right, 'Следующий месяц', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); }));
    const todayBtn = el('button', 'cal-today link-btn', 'Сегодня');
    todayBtn.type = 'button';
    todayBtn.addEventListener('click', () => { calMonth = null; calPicked = null; renderCalendar(); });
    const calendar = card('w-calendar', calHead, todayBtn);
    calendar.append(el('div', 'cal-grid'), el('div', 'cal-note muted'));

    const notes = card('w-notes', el('span', null, 'Заметки'), el('span', 'muted notes-state'));
    const area = el('textarea');
    area.placeholder = 'Запишите что-нибудь…';
    area.maxLength = 5000;
    area.spellcheck = true;
    area.setAttribute('aria-label', 'Заметки');
    notes.append(area);

    const todo = card('w-todo', el('span', null, 'Список дел'), el('span', 'muted todo-count'));
    const form = el('form', 'todo-form');
    form.autocomplete = 'off';
    const input = el('input');
    input.type = 'text';
    input.placeholder = 'Новое дело и Enter';
    input.maxLength = 200;
    input.setAttribute('aria-label', 'Новое дело');
    const add = el('button', 'todo-add', 'Добавить');
    add.type = 'submit';
    form.append(input, add);
    const clear = el('button', 'todo-clear link-btn', 'Убрать сделанные');
    clear.type = 'button';
    todo.append(form, el('ul', 'todo-list'), el('div', 'todo-empty muted', 'Пока ничего нет.'), clear);

    box.append(clock, calendar, notes, todo);

    const edit = el('button', 'widgets-edit');
    edit.type = 'button';
    edit.id = 'widgets-edit';
    edit.innerHTML = ICON.gear;
    edit.append(el('span', null, 'Настроить виджеты'));
    edit.addEventListener('click', openSettings);
    box.after(edit);

    buildClock();
    renderCalendar();
    setupNotes();
    setupTodos();
  }

  // ───────────────────────────── Окно «Настроить виджеты» ─────────────────────────────

  let dialog = null;

  function openSettings() {
    if (!dialog) {
      dialog = el('div', 'wdlg');
      dialog.id = 'widgets-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-label', 'Настроить виджеты');
      dialog.addEventListener('mousedown', e => { if (e.target === dialog) closeSettings(); });
      document.body.append(dialog);
    }
    renderSettings();
    dialog.hidden = false;
  }
  function closeSettings() { if (dialog) dialog.hidden = true; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSettings(); });

  function renderSettings() {
    const panel = el('div', 'card wpanel');
    const top = el('div', 'wpanel-top');
    top.append(el('div', 'panel-title', 'Настроить виджеты'), iconButton(ICON.close, 'Закрыть', closeSettings));
    panel.append(top);

    // Виджеты: показать или скрыть, порядок
    panel.append(el('div', 'wsec', 'Виджеты'));
    const { order, hidden } = layout();
    order.forEach((id, i) => {
      const w = WIDGETS.find(x => x.id === id);
      const row = el('div', 'wrow');
      const sw = el('input', 'wswitch');
      sw.type = 'checkbox';
      sw.setAttribute('role', 'switch');
      sw.checked = !hidden.includes(id);
      sw.setAttribute('aria-label', 'Показывать: ' + w.name);
      sw.addEventListener('change', () => {
        const l = layout();
        l.hidden = sw.checked ? l.hidden.filter(x => x !== id) : [...new Set([...l.hidden, id])];
        saveLayout(l);
        applyLayout();
        if (id === 'calendar' && sw.checked) renderCalendar();
      });
      const name = el('label', 'grow', w.name);
      name.addEventListener('click', () => sw.click());
      const up = iconButton(ICON.up, 'Выше', () => { const l = layout(); l.order = move(l.order, i, -1); saveLayout(l); applyLayout(); renderSettings(); });
      const down = iconButton(ICON.down, 'Ниже', () => { const l = layout(); l.order = move(l.order, i, 1); saveLayout(l); applyLayout(); renderSettings(); });
      up.disabled = i === 0;
      down.disabled = i === order.length - 1;
      row.append(sw, name, up, down);
      panel.append(row);
    });
    panel.append(el('p', 'hint-small', 'Порядок: первый виджет стоит слева вверху, дальше по строкам.'));

    // Валюты
    const chosen = currencies();
    panel.append(el('div', 'wsec', `Валюты (${chosen.length} из ${MAX_CURRENCIES})`));
    chosen.forEach((code, i) => {
      const row = el('div', 'wrow');
      row.append(el('span', 'wcode', code), el('span', 'grow wname', currencyName(code)));
      const up = iconButton(ICON.up, 'Выше', () => { setCurrencies(move(currencies(), i, -1)); renderSettings(); });
      const down = iconButton(ICON.down, 'Ниже', () => { setCurrencies(move(currencies(), i, 1)); renderSettings(); });
      up.disabled = i === 0;
      down.disabled = i === chosen.length - 1;
      row.append(up, down, iconButton(ICON.close, 'Убрать', () => { setCurrencies(currencies().filter(c => c !== code)); renderSettings(); }));
      panel.append(row);
    });
    if (!chosen.length) panel.append(el('p', 'hint-small', 'Ни одной валюты не выбрано.'));
    const rest = available.filter(c => !chosen.includes(c))
      .sort((a, b) => currencyName(a).localeCompare(currencyName(b), 'ru'));
    if (rest.length && chosen.length < MAX_CURRENCIES) {
      const addRow = el('div', 'wadd');
      const select = el('select', 'wfield');
      select.setAttribute('aria-label', 'Валюта');
      rest.forEach(c => { const o = el('option', null, `${c} — ${currencyName(c)}`); o.value = c; select.append(o); });
      const add = el('button', 'wbtn', 'Добавить');
      add.type = 'button';
      add.addEventListener('click', () => { setCurrencies([...currencies(), select.value].slice(0, MAX_CURRENCIES)); renderSettings(); });
      addRow.append(select, add);
      panel.append(addRow);
    }
    panel.append(el('p', 'hint-small', 'Курсы Национального банка РК, в тенге за одну единицу валюты.'));

    // Часы
    const list = cities();
    panel.append(el('div', 'wsec', 'Города для часов'));
    list.forEach((c, i) => {
      const row = el('div', 'wrow');
      row.append(el('span', 'grow', c.name));
      const up = iconButton(ICON.up, 'Выше', () => { setCities(move(cities(), i, -1)); renderSettings(); });
      const down = iconButton(ICON.down, 'Ниже', () => { setCities(move(cities(), i, 1)); renderSettings(); });
      up.disabled = i === 0;
      down.disabled = i === list.length - 1;
      row.append(up, down, iconButton(ICON.close, 'Убрать', () => { setCities(cities().filter((_, j) => j !== i)); renderSettings(); }));
      panel.append(row);
    });
    if (list.length < MAX_CITIES) {
      const form = el('form', 'wadd');
      form.autocomplete = 'off';
      const input = el('input', 'wfield');
      input.type = 'text';
      input.placeholder = 'Город, например Сеул';
      input.setAttribute('aria-label', 'Город');
      const add = el('button', 'wbtn', 'Добавить');
      add.type = 'submit';
      const msg = el('p', 'hint-small');
      form.append(input, add);
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const query = input.value.trim();
        if (!query) return;
        add.disabled = true;
        msg.textContent = 'Ищу…';
        try {
          const res = await fetch('https://geocoding-api.open-meteo.com/v1/search?' +
            new URLSearchParams({ name: query, count: '1', language: 'ru', format: 'json' }));
          const place = (await res.json()).results?.[0];
          if (!place || !place.timezone || !validTz(place.timezone)) throw new Error('not found');
          setCities([...cities(), { name: place.name, tz: place.timezone }].slice(0, MAX_CITIES));
          renderSettings();
        } catch {
          add.disabled = false;
          msg.textContent = `Город «${query}» не найден или нет подключения к интернету.`;
        }
      });
      panel.append(form, msg);
    }

    const actions = el('div', 'actions');
    const reset = el('button', null, 'Как было');
    reset.type = 'button';
    reset.title = 'Вернуть набор виджетов, валюты и города по умолчанию. Заметки и дела останутся.';
    reset.addEventListener('click', () => {
      ls.remove('widgets');
      ls.remove('clockCities');
      ls.remove('currencies');
      if (typeof api.onCurrencies === 'function') api.onCurrencies();
      buildClock();
      applyLayout();
      renderSettings();
    });
    const done = el('button', 'primary', 'Готово');
    done.type = 'button';
    done.addEventListener('click', closeSettings);
    actions.append(reset, done);
    panel.append(actions);

    const keepScroll = dialog.firstChild ? dialog.firstChild.scrollTop : 0;
    dialog.replaceChildren(panel);
    panel.scrollTop = keepScroll;
  }

  // ───────────────────────────── Запуск ─────────────────────────────

  const api = {
    currencies,
    currencyName,
    // Начальная страница сообщает, какие валюты есть в загруженных курсах
    setAvailable(codes) {
      const list = (codes || []).filter(c => /^[A-Z]{3}$/.test(c) && c !== 'KZT');
      if (list.length) available = list;
      if (dialog && !dialog.hidden) renderSettings();
    },
    onCurrencies: null,
  };
  window.gbWidgets = api;

  buildWidgets();
  applyLayout();
  setInterval(clockTick, 1000);
  // Календарь переходит на новый день сам, если вкладка открыта всю ночь
  let lastDay = new Date().toDateString();
  setInterval(() => {
    const d = new Date().toDateString();
    if (d !== lastDay) { lastDay = d; renderCalendar(); }
  }, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) clockTick(); });
})();

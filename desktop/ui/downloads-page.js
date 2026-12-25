'use strict';
// Менеджер загрузок: список, пауза, продолжение, отмена, повтор. Данные — через window.downloadsPage.
const api = window.downloadsPage;
const $ = id => document.getElementById(id);
let items = [];

const fmt = n => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} ГБ`
  : n >= 1048576 ? `${(n / 1048576).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
const ext = name => { const m = /\.([a-z0-9]{1,5})$/i.exec(name); return m ? m[1] : 'файл'; };
const host = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

function dayLabel(t) {
  if (!t) return 'Раньше';
  const d = new Date(t), today = new Date();
  const start = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400000);
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function timeLeft(d) {
  if (!d.speed || !d.total) return '';
  const s = Math.round((d.total - d.received) / d.speed);
  if (s < 60) return `, осталось ${s} с`;
  if (s < 3600) return `, осталось ${Math.round(s / 60)} мин`;
  return `, осталось ${Math.floor(s / 3600)} ч ${Math.round((s % 3600) / 60)} мин`;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function button(label, action, id, cls) {
  const b = el('button', cls || '', label);
  b.addEventListener('click', () => api.act(id, action));
  return b;
}

function render() {
  const q = $('search').value.trim().toLowerCase();
  const list = items.filter(d => !q || d.name.toLowerCase().includes(q) || (d.url || '').toLowerCase().includes(q));
  const box = $('list');
  box.replaceChildren();
  let lastDay = null;
  for (const d of list) {
    const day = dayLabel(d.time);
    if (day !== lastDay) { box.append(el('div', 'dl-day', day)); lastDay = day; }
    const row = el('div', 'dl-item');
    const active = d.state === 'progressing';
    const gone = d.state === 'completed' && !d.exists;
    const failed = d.state === 'cancelled' || d.state === 'interrupted';
    row.classList.toggle('paused', active && d.paused);
    row.classList.toggle('gone', gone);
    row.classList.toggle('failed', failed);
    row.append(el('div', 'dl-icon', ext(d.name)));

    const main = el('div', 'dl-main');
    const name = el('div', 'dl-name');
    if (d.state === 'completed' && d.exists) {
      const a = el('a', '', d.name);
      a.href = '#';
      a.title = 'Открыть файл';
      a.addEventListener('click', e => { e.preventDefault(); api.act(d.id, 'open'); });
      name.append(a);
    } else name.textContent = d.name;
    main.append(name);

    let sub;
    if (active) {
      const pct = d.total ? Math.round((d.received / d.total) * 100) : null;
      sub = d.paused
        ? `Пауза · ${fmt(d.received)}${d.total ? ` из ${fmt(d.total)}` : ''}`
        : `${fmt(d.received)}${d.total ? ` из ${fmt(d.total)}` : ''}${d.speed ? ` · ${fmt(d.speed)}/с` : ''}${timeLeft(d)}`;
      main.append(el('div', 'dl-sub', sub));
      const bar = el('div', 'dl-bar' + (pct == null ? ' indef' : ''));
      const fill = el('span');
      fill.style.width = `${pct ?? 30}%`;
      bar.append(fill);
      main.append(bar);
    } else {
      const where = host(d.url);
      sub = gone ? 'Файл удалён или перемещён'
        : d.state === 'cancelled' ? 'Отменено'
        : d.state === 'interrupted' ? 'Не удалось скачать'
        : fmt(d.total || d.received);
      main.append(el('div', 'dl-sub', where ? `${sub} · ${where}` : sub));
    }
    row.append(main);

    const actions = el('div', 'dl-actions');
    if (active) {
      if (d.paused) actions.append(button('Продолжить', 'resume', d.id, 'main'));
      else actions.append(button('Пауза', 'pause', d.id));
      actions.append(button('Отменить', 'cancel', d.id));
    } else {
      if (d.state === 'completed' && d.exists) actions.append(button('Показать в папке', 'show', d.id));
      if ((failed || gone) && /^https?:/i.test(d.url || '')) actions.append(button('Скачать снова', 'retry', d.id, 'main'));
      const x = button('✕', 'remove', d.id, 'x');
      x.title = 'Убрать из списка (файл останется)';
      actions.append(x);
    }
    row.append(actions);
    box.append(row);
  }
  $('empty').hidden = list.length > 0;
  $('empty').textContent = items.length ? 'Ничего не найдено.' : 'Загрузок пока нет. Скачанные файлы появятся здесь.';
  const running = items.filter(d => d.state === 'progressing').length;
  $('summary').textContent = running
    ? `Скачивается файлов: ${running}. Загрузку можно поставить на паузу и продолжить.`
    : 'Все скачанные файлы. Загрузку можно поставить на паузу и продолжить.';
  $('clear').disabled = !items.some(d => d.state !== 'progressing');
}

function apply(s) {
  if (!s) return;
  document.documentElement.dataset.palette = s.palette || 'default';
  items = s.items || [];
  render();
}

api.get().then(apply);
api.onChange(apply);
$('search').addEventListener('input', render);
$('folder').addEventListener('click', () => api.folder());
$('clear').addEventListener('click', () => api.clear());

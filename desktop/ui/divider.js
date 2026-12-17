'use strict';
// Разделитель параллельного просмотра. Сам ничего не решает: сообщает главному процессу,
// что его тянут, а ширину страниц тот считает по положению курсора.

const api = window.browser;
const bar = document.getElementById('bar');
let dragging = false;

api.on('bar', b => {
  bar.style.left = `${b.x}px`;
  bar.style.width = `${b.width}px`;
  if (b.accent) document.documentElement.style.setProperty('--accent', b.accent);
});

bar.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  dragging = true;
  bar.setPointerCapture(e.pointerId);
  document.body.classList.add('drag');
  api.send('splitDragStart');
});

function end() {
  if (!dragging) return;
  dragging = false;
  document.body.classList.remove('drag');
  api.send('splitDragEnd');
}

window.addEventListener('pointermove', e => {
  if (!dragging) return;
  if (e.buttons === 0) { end(); return; }   // кнопку отпустили за пределами окна
  api.send('splitDrag');
});
window.addEventListener('pointerup', end);
window.addEventListener('pointercancel', end);
window.addEventListener('blur', end);
bar.addEventListener('dblclick', () => api.send('splitReset'));

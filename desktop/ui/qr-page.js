'use strict';
// Окно QR-кода: картинка, адрес и кнопки. Всё делает главный процесс.
const $ = id => document.getElementById(id);
let doneTimer = null;

function done(text) {
  $('done').textContent = text;
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => { $('done').textContent = ''; }, 2500);
}

window.qr.get().then(d => {
  if (!d) return;
  $('code').src = d.image;
  $('title').textContent = d.title || 'QR-код страницы';
  $('title').title = d.title || '';
  $('url').textContent = d.url;
  $('url').title = d.url;
  if (d.accent) document.documentElement.style.setProperty('--accent', d.accent);
});

$('copy-link').addEventListener('click', async () => { if (await window.qr.action('copy-link')) done('Ссылка скопирована'); });
$('copy-image').addEventListener('click', async () => { if (await window.qr.action('copy-image')) done('Картинка скопирована'); });
$('save').addEventListener('click', async () => { if (await window.qr.action('save')) done('Картинка сохранена'); });
$('close').addEventListener('click', () => window.qr.action('close'));

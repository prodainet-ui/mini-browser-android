'use strict';
// Окно «Установить как приложение»: значок сайта, название и ярлык на рабочем столе.
const $ = id => document.getElementById(id);
let nameEdited = false;
let existing = false;

$('name').addEventListener('input', () => { nameEdited = true; });

window.siteApp.get().then(d => {
  if (!d) return;
  if (d.accent) document.documentElement.style.setProperty('--accent', d.accent);
  $('host').textContent = d.host;
  $('host').title = d.url;
  $('name').value = d.name;
  if (!d.windows) { $('desktop-row').hidden = true; $('hint').textContent = 'Сайт откроется в своём окне без адресной строки и вкладок.'; }
  if (d.existing) {
    existing = true;
    $('name').value = d.existing;
    $('name').disabled = true;
    $('desktop-row').hidden = true;
    $('hint').textContent = 'Этот сайт уже установлен как приложение.';
    $('install').textContent = 'Открыть';
  }
  $('name').focus();
  $('name').select();
});

window.siteApp.icon().then(r => {
  $('spinner').classList.add('hidden');
  if (!r) return;
  if (r.icon) $('icon').src = r.icon;
  if (r.suggested && !nameEdited && !existing) $('name').value = r.suggested;
});

async function install() {
  $('install').disabled = true;
  $('error').textContent = '';
  if (!existing) $('install').textContent = 'Устанавливаем…';
  const r = await window.siteApp.install($('name').value, $('desktop').checked);
  if (!r || !r.ok) {
    $('install').disabled = false;
    $('install').textContent = existing ? 'Открыть' : 'Установить';
    $('error').textContent = (r && r.error) || 'Не удалось установить.';
  }
}

$('install').addEventListener('click', install);
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') install(); });
$('cancel').addEventListener('click', () => window.siteApp.cancel());

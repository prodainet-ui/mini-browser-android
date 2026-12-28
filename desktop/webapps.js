'use strict';
// Сайты, установленные как приложения: своё окно без адресной строки и вкладок,
// значок сайта, ярлык на рабочем столе и в меню «Пуск», отдельная кнопка на панели задач.
// Ярлык запускает Glassbrowser с ключом --site-app=<id>.

const {
  app, BrowserWindow, Menu, shell, nativeImage, dialog, clipboard, nativeTheme, ipcMain, screen,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const SWITCH = '--site-app=';
const FILE = 'site-apps.json';
const ICON_SIZES = [256, 64, 48, 32, 24, 16];

let ctx = null;            // { readJson, writeJson, openInBrowser, appName, iconPng, cookieScript, errorPage, onChange }
let list = [];             // [{ id, name, url, icon, png, shortcuts: [], bounds, maximized }]
const windows = new Map(); // id → BrowserWindow
const darkState = new Map(); // id → { wc, darkApplied } для «Тёмных сайтов»
let dialogWin = null;      // окно «Установить как приложение»
let pending = null;        // данные для этого окна: { url, name, existing, iconPromise, icon }

const validId = id => typeof id === 'string' && /^[a-f0-9]{12}$/.test(id);
const isWeb = u => /^https?:\/\//i.test(u || '');
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const iconDir = () => path.join(app.getPath('userData'), 'site-apps');
const aumid = a => `kz.marzhan.minibrowser.site.${a.id}`;
const sameUrl = (a, b) => String(a).split('#')[0].replace(/\/$/, '') === String(b).split('#')[0].replace(/\/$/, '');

function init(options) {
  ctx = options;
  const saved = ctx.readJson(FILE, []);
  list = (Array.isArray(saved) ? saved : []).filter(a => a && validId(a.id) && isWeb(a.url) && typeof a.name === 'string'
    && (a.profile == null || /^[a-z0-9]{0,24}$/.test(a.profile)));
}

const save = () => { ctx.writeJson(FILE, list); ctx.onChange?.(); };
const find = id => list.find(a => a.id === id) || null;
const installed = () => list.map(a => ({ id: a.id, name: a.name, url: a.url }));
const openCount = () => [...windows.values()].filter(w => !w.isDestroyed()).length;

/** id приложения из командной строки (ярлык запускает Glassbrowser с --site-app=<id>). */
function idFromArgv(argv) {
  const arg = (argv || []).find(a => typeof a === 'string' && a.startsWith(SWITCH));
  return arg ? arg.slice(SWITCH.length).replace(/"/g, '').trim() : null;
}

// ───────────────────────────── Значок ─────────────────────────────

// Ссылки на значки, которые указал сам сайт: <link rel=icon>, apple-touch-icon, манифест.
const PAGE_INFO_JS = `(() => {
  const icons = [];
  for (const l of document.querySelectorAll('link[rel][href]')) {
    const rel = (l.getAttribute('rel') || '').toLowerCase();
    if (!/(^|\\s)(icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon)(\\s|$)/.test(rel) || rel.includes('mask')) continue;
    let size = 0;
    for (const s of (l.getAttribute('sizes') || '').split(/\\s+/)) {
      if (s.toLowerCase() === 'any') size = Math.max(size, 512);
      const m = /^(\\d+)x\\d+$/i.exec(s);
      if (m) size = Math.max(size, +m[1]);
    }
    if (!size) size = rel.includes('apple-touch') ? 180 : 32;
    icons.push({ href: l.href, size });
  }
  const meta = sel => (document.querySelector(sel) || {}).content || '';
  const mf = document.querySelector('link[rel="manifest"][href]');
  return {
    icons, manifest: mf ? mf.href : '',
    appName: meta('meta[name="application-name"]') || meta('meta[name="apple-mobile-web-app-title"]'),
    themeColor: meta('meta[name="theme-color"]'),
  };
})()`;

async function fetchBytes(ses, url, max = 2 * 1024 * 1024) {
  if (!isWeb(url)) return null;
  try {
    const res = await ses.fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > max) return null;
    return { buf, type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
  } catch { return null; }
}

function mimeOf(buf, type, url) {
  if (/^image\//.test(type)) return type;
  const head = buf.subarray(0, 64).toString('latin1');
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (/<svg|<\?xml/i.test(buf.subarray(0, 512).toString('utf8'))) return 'image/svg+xml';
  if (/\.ico(\?|$)/i.test(url)) return 'image/x-icon';
  return null;
}

// Скрытое окно с <canvas>: переводит любой формат (PNG, ICO, SVG, WebP) в квадратную картинку 256×256.
// Маленький значок рисуется в середине плитки, а без значка — плитка с первой буквой названия.
const RENDER_JS = (src, letter, color) => `new Promise(done => {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const tile = fill => { g.fillStyle = fill; g.beginPath(); g.roundRect(8, 8, S - 16, S - 16, 52); g.fill(); };
  const letterTile = () => {
    tile(${JSON.stringify(color)});
    g.fillStyle = '#fff'; g.font = '600 140px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(${JSON.stringify(letter)}, S / 2, S / 2 + 8);
    done({ png: c.toDataURL('image/png'), size: 0 });
  };
  const src = ${JSON.stringify(src)};
  if (!src) return letterTile();
  const img = new Image();
  img.onload = () => {
    const w = img.naturalWidth || S, h = img.naturalHeight || S, size = Math.min(w, h);
    g.imageSmoothingQuality = 'high';
    if (size >= 96) {
      const k = Math.min(S / w, S / h);
      g.drawImage(img, (S - w * k) / 2, (S - h * k) / 2, w * k, h * k);
    } else {
      tile('#f1f3f4');
      const k = 128 / Math.max(w, h);
      g.drawImage(img, (S - w * k) / 2, (S - h * k) / 2, w * k, h * k);
    }
    done({ png: c.toDataURL('image/png'), size });
  };
  img.onerror = () => done(null);
  img.src = src;
})`;

function letterColor(seed) {
  const colors = ['#1a73e8', '#188038', '#d93025', '#e37400', '#9334e6', '#007b83', '#c5221f', '#3c4043'];
  const n = crypto.createHash('md5').update(seed).digest()[0];
  return colors[n % colors.length];
}

async function makeIcon(wc, url, name, favicon) {
  const info = await wc.executeJavaScript(PAGE_INFO_JS, true).catch(() => null) || { icons: [] };
  const candidates = (info.icons || []).filter(i => isWeb(i.href));
  // Манифест сайта обычно даёт самые чёткие значки (192 и 512 точек) и короткое название
  let manifestName = '';
  if (isWeb(info.manifest)) {
    const m = await fetchBytes(wc.session, info.manifest, 512 * 1024);
    try {
      const json = JSON.parse(m.buf.toString('utf8'));
      manifestName = String(json.short_name || json.name || '').trim();
      for (const i of Array.isArray(json.icons) ? json.icons : []) {
        if (!i?.src || String(i.purpose || '').includes('monochrome')) continue;
        const href = new URL(i.src, info.manifest).href;
        const size = Math.max(0, ...String(i.sizes || '').split(/\s+/).map(s => (s === 'any' ? 512 : parseInt(s, 10) || 0)));
        candidates.push({ href, size: size || 192 });
      }
    } catch { /* манифест не прочитался — обойдёмся значками страницы */ }
  }
  try { candidates.push({ href: new URL('/apple-touch-icon.png', url).href, size: 100 }); } catch { /* */ }
  if (isWeb(favicon)) candidates.push({ href: favicon, size: 16 });
  candidates.sort((a, b) => b.size - a.size);

  const renderer = new BrowserWindow({ show: false, width: 300, height: 300, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await renderer.loadURL('data:text/html;charset=utf-8,<!doctype html><title>icon</title>');
    let best = null;
    const seen = new Set();
    for (const c of candidates) {
      if (seen.has(c.href)) continue;
      seen.add(c.href);
      const got = await fetchBytes(wc.session, c.href);
      const mime = got && mimeOf(got.buf, got.type, c.href);
      if (!mime) continue;
      const r = await renderer.webContents.executeJavaScript(RENDER_JS(`data:${mime};base64,${got.buf.toString('base64')}`, '', '')).catch(() => null);
      if (!r) continue;
      if (!best || r.size > best.size) best = r;
      if (best.size >= 96) break;
    }
    if (!best) {
      const letter = (name || hostOf(url) || '?').trim().charAt(0).toUpperCase() || '?';
      best = await renderer.webContents.executeJavaScript(RENDER_JS('', letter, info.themeColor && /^#[0-9a-f]{3,8}$/i.test(info.themeColor) ? info.themeColor : letterColor(hostOf(url)))).catch(() => null);
    }
    const image = best && nativeImage.createFromDataURL(best.png);
    return { image: image && !image.isEmpty() ? image : null, name: manifestName || info.appName || '' };
  } finally {
    if (!renderer.isDestroyed()) renderer.destroy();
  }
}

/** Файл .ico из картинок PNG нужных размеров (Windows принимает PNG внутри .ico). */
function toIco(image) {
  const pngs = ICON_SIZES.map(s => image.resize({ width: s, height: s, quality: 'best' }).toPNG());
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const o = 6 + 16 * i, s = ICON_SIZES[i] >= 256 ? 0 : ICON_SIZES[i];
    head.writeUInt8(s, o);
    head.writeUInt8(s, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs]);
}

// ───────────────────────────── Ярлыки Windows ─────────────────────────────

const startMenuDir = () => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const launchArgs = a => {
  const own = `${a.profile && ctx.profileArg ? ctx.profileArg(a.profile) + ' ' : ''}${SWITCH}${a.id}`;
  return app.isPackaged ? own : `"${app.getAppPath()}" ${own}`;
};
const launch = id => (ctx.launch ? ctx.launch(id) : open(id));

function isOurShortcut(file, a) {
  try { return shell.readShortcutLink(file).args.includes(`${SWITCH}${a.id}`); } catch { return false; }
}

function shortcutPath(dir, a) {
  const base = a.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 60) || 'Сайт';
  for (let i = 0; i < 50; i++) {
    const name = i === 0 ? base : i === 1 ? `${base} (Glassbrowser)` : `${base} (Glassbrowser ${i})`;
    const file = path.join(dir, `${name}.lnk`);
    if (!fs.existsSync(file) || isOurShortcut(file, a)) return file;
  }
  return null;
}

function createShortcuts(a, desktop) {
  if (process.platform !== 'win32') return [];
  const made = [];
  const dirs = [startMenuDir(), ...(desktop ? [app.getPath('desktop')] : [])];
  for (const dir of dirs) {
    const file = shortcutPath(dir, a);
    if (!file) continue;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const ok = shell.writeShortcutLink(file, 'create', {
        target: process.execPath, cwd: path.dirname(process.execPath), args: launchArgs(a),
        description: `${a.name} — сайт в Glassbrowser`, icon: a.icon, iconIndex: 0, appUserModelId: aumid(a),
      });
      if (ok) made.push(file);
    } catch { /* нет доступа к папке — пропускаем */ }
  }
  return made;
}

// ───────────────────────────── Установка ─────────────────────────────

/** Открыть окно «Установить как приложение» для страницы вкладки. */
function beginInstall(wc, parent, opts = {}) {
  const url = wc.getURL();
  if (!isWeb(url)) return;
  const profile = ctx.profile?.() || '';
  const existing = list.find(a => sameUrl(a.url, url) && (a.profile || '') === profile);
  const title = (opts.title || wc.getTitle() || hostOf(url)).trim();
  pending = { url, name: title.slice(0, 60), existing: existing ? existing.id : null, image: null };
  pending.iconPromise = existing
    ? Promise.resolve({ image: nativeImage.createFromPath(existing.png), name: '' })
    : makeIcon(wc, url, title, opts.favicon).catch(() => ({ image: null, name: '' }));
  pending.iconPromise.then(r => {
    if (!pending || pending.url !== url) return;
    pending.image = r.image;
    // Короткое название из манифеста сайта лучше длинного заголовка страницы
    if (r.name && r.name.length <= 40) pending.suggested = r.name;
  });

  if (dialogWin && !dialogWin.isDestroyed()) { dialogWin.webContents.reload(); dialogWin.focus(); return; }
  dialogWin = new BrowserWindow({
    parent, modal: !!parent, width: 420, height: 350, useContentSize: true, resizable: false, minimizable: false, maximizable: false,
    title: 'Установить как приложение', icon: ctx.iconPng, autoHideMenuBar: true, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'install-preload.js'), contextIsolation: true, sandbox: true },
  });
  dialogWin.setMenu(null);
  dialogWin.loadFile(path.join(__dirname, 'ui', 'install.html'));
  dialogWin.once('ready-to-show', () => dialogWin?.show());
  dialogWin.on('closed', () => { dialogWin = null; pending = null; });
  dialogWin.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); dialogWin?.close(); }
  });
}

const fromDialog = e => !!dialogWin && !dialogWin.isDestroyed() && e.sender === dialogWin.webContents;

ipcMain.handle('siteapp:get', async e => {
  if (!fromDialog(e) || !pending) return null;
  const p = pending;
  return {
    url: p.url, host: hostOf(p.url), name: p.name, existing: p.existing ? find(p.existing)?.name || '' : '',
    windows: process.platform === 'win32', accent: ctx.accent?.() || null,
  };
});

ipcMain.handle('siteapp:icon', async e => {
  if (!fromDialog(e) || !pending) return null;
  const p = pending;
  await p.iconPromise;
  if (pending !== p) return null;
  return { icon: p.image ? p.image.resize({ width: 128, height: 128, quality: 'best' }).toDataURL() : null, suggested: p.suggested || '' };
});

ipcMain.handle('siteapp:install', async (e, rawName, desktop) => {
  if (!fromDialog(e) || !pending) return { ok: false };
  const p = pending;
  if (p.existing) { const id = p.existing; dialogWin?.close(); launch(id); return { ok: true }; }
  await p.iconPromise;
  const name = String(rawName || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 60) || hostOf(p.url) || 'Сайт';
  const id = crypto.randomBytes(6).toString('hex');
  const a = { id, name, url: p.url, profile: ctx.profile?.() || '', icon: '', png: '', shortcuts: [] };
  try {
    fs.mkdirSync(iconDir(), { recursive: true });
    const image = p.image || nativeImage.createFromPath(ctx.iconPng);
    a.png = path.join(iconDir(), `${id}.png`);
    a.icon = path.join(iconDir(), `${id}.ico`);
    fs.writeFileSync(a.png, image.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
    fs.writeFileSync(a.icon, toIco(image));
  } catch (err) {
    return { ok: false, error: 'Не удалось сохранить значок: ' + String(err?.message || err).slice(0, 120) };
  }
  a.shortcuts = createShortcuts(a, desktop !== false);
  list.push(a);
  save();
  dialogWin?.close();
  open(id);
  return { ok: true };
});

ipcMain.handle('siteapp:cancel', e => { if (fromDialog(e)) dialogWin?.close(); return true; });

// ───────────────────────────── Удаление ─────────────────────────────

async function uninstall(id, parent = null) {
  const a = find(id);
  if (!a) return false;
  const r = await dialog.showMessageBox(parent && !parent.isDestroyed() ? parent : null, {
    type: 'question', buttons: ['Удалить', 'Отмена'], defaultId: 1, cancelId: 1, title: ctx.appName,
    message: `Удалить приложение «${a.name}»?`,
    detail: 'Исчезнут его окно и ярлыки на рабочем столе и в меню «Пуск». Вход на сайт и его данные в Glassbrowser останутся.',
  });
  if (r.response !== 0) return false;
  const w = windows.get(id);
  if (w && !w.isDestroyed()) w.destroy();
  windows.delete(id);
  const files = new Set(a.shortcuts || []);
  // Ярлык могли переместить или переименовать — ищем и по обычным местам
  for (const dir of process.platform === 'win32' ? [startMenuDir(), app.getPath('desktop')] : []) {
    try { for (const f of fs.readdirSync(dir)) if (f.toLowerCase().endsWith('.lnk')) files.add(path.join(dir, f)); } catch { /* */ }
  }
  for (const f of files) if (isOurShortcut(f, a)) { try { fs.unlinkSync(f); } catch { /* */ } }
  for (const f of [a.icon, a.png]) { try { if (f && f.startsWith(iconDir())) fs.unlinkSync(f); } catch { /* */ } }
  list = list.filter(x => x.id !== id);
  save();
  return true;
}

// ───────────────────────────── Окно приложения ─────────────────────────────

function boundsVisible(b) {
  if (!b || b.x == null || b.y == null) return false;
  return screen.getAllDisplays().some(({ workArea: w }) =>
    b.x < w.x + w.width - 100 && b.x + b.width > w.x + 100 && b.y >= w.y - 10 && b.y < w.y + w.height - 100);
}

function open(id) {
  const a = find(id);
  if (!a) return false;
  let w = windows.get(id);
  if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); return true; }

  const b = a.bounds || {};
  const opts = { width: b.width || 1100, height: b.height || 760 };
  if (boundsVisible(b)) Object.assign(opts, { x: b.x, y: b.y });
  const icon = nativeImage.createFromPath(a.icon || a.png);
  w = new BrowserWindow({
    ...opts, minWidth: 360, minHeight: 300, title: a.name, show: false, autoHideMenuBar: true,
    icon: icon.isEmpty() ? ctx.iconPng : icon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff',
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  w.setMenu(null);
  // Своя кнопка на панели задач со значком сайта; её можно закрепить, и она запустит это приложение
  if (process.platform === 'win32' && a.icon) {
    try {
      w.setAppDetails({
        appId: aumid(a), appIconPath: a.icon, appIconIndex: 0,
        relaunchCommand: `"${process.execPath}" ${launchArgs(a)}`, relaunchDisplayName: a.name,
      });
    } catch { /* старая Windows */ }
  }
  if (a.maximized) w.maximize();
  windows.set(id, w);
  const shown = setTimeout(() => { if (!w.isDestroyed()) w.show(); }, 2500);
  w.once('ready-to-show', () => { clearTimeout(shown); w.show(); });
  w.on('close', () => {
    const cur = find(id);
    if (!cur) return;
    cur.bounds = w.getNormalBounds();
    cur.maximized = w.isMaximized();
    ctx.writeJson(FILE, list);
  });
  w.on('closed', () => { if (windows.get(id) === w) windows.delete(id); });
  wireApp(a, w);
  w.loadURL(a.url).catch(() => {});
  return true;
}

function wireApp(a, w) {
  const wc = w.webContents;
  const appOrigin = (() => { try { return new URL(a.url).origin; } catch { return ''; } })();

  // «Тёмные сайты» — как во вкладках браузера
  const dark = { wc, darkApplied: false };
  darkState.set(a.id, dark);
  wc.once('destroyed', () => { if (darkState.get(a.id) === dark) darkState.delete(a.id); });
  wc.on('did-stop-loading', () => ctx.applyDark?.(dark, true));
  wc.on('did-navigate', () => { dark.darkApplied = false; });
  wc.on('dom-ready', () => {
    ctx.applyDark?.(dark);
    if (ctx.cookieRejectOn?.() && isWeb(wc.getURL()) && ctx.cookieScript)
      wc.executeJavaScriptInIsolatedWorld(1001, [{ code: ctx.cookieScript }]).catch(() => {});
  });
  wc.on('page-title-updated', (e, title) => {
    // Название окна: «Страница — Приложение», если сайт сам не пишет своё имя
    e.preventDefault();
    w.setTitle(!title || title === a.name || title.includes(a.name) ? (title || a.name) : `${title} — ${a.name}`);
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !ctx.errorPage) return;
    wc.loadURL(ctx.errorPage(url, code, desc)).catch(() => {});
  });
  wc.on('will-navigate', (e, url) => {
    if (isWeb(url) || url.startsWith('data:')) return;
    e.preventDefault();
    if (/^(mailto|tel):/i.test(url)) shell.openExternal(url).catch(() => {});
  });
  // Окна входа (OAuth) открываются поверх, а ссылки «в новой вкладке» — во вкладке Glassbrowser
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === 'new-window' && isWeb(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: w, width: 900, height: 700, autoHideMenuBar: true,
          webPreferences: { contextIsolation: true, sandbox: true },
        },
      };
    }
    if (isWeb(url)) ctx.openInBrowser(url);
    else if (/^(mailto|tel):/i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  wc.on('enter-html-full-screen', () => w.setFullScreen(true));
  wc.on('leave-html-full-screen', () => w.setFullScreen(false));

  const zoom = step => {
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    if (step === 0) return wc.setZoomFactor(1);
    const cur = wc.getZoomFactor();
    const i = steps.findIndex(s => s >= cur - 0.001);
    const next = steps[Math.min(steps.length - 1, Math.max(0, (i < 0 ? steps.length - 1 : i) + step))];
    wc.setZoomFactor(next);
  };
  wc.on('zoom-changed', (_e, dir) => zoom(dir === 'in' ? 1 : -1));
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta, k = input.key;
    let handled = true;
    if (input.alt && k === 'ArrowLeft') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if (input.alt && k === 'ArrowRight') { if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
    else if (k === 'F5' || (ctrl && k.toLowerCase() === 'r')) (input.shift ? wc.reloadIgnoringCache() : wc.reload());
    else if (ctrl && (k === '=' || k === '+')) zoom(1);
    else if (ctrl && k === '-') zoom(-1);
    else if (ctrl && k === '0') zoom(0);
    else if (k === 'F11') w.setFullScreen(!w.isFullScreen());
    else if (k === 'F12') wc.toggleDevTools();
    else if (ctrl && k.toLowerCase() === 'w') w.close();
    else if (ctrl && k.toLowerCase() === 'p') wc.print();
    else handled = false;
    if (handled) e.preventDefault();
  });

  wc.on('context-menu', (_e, p) => {
    const items = [];
    if (p.linkURL && isWeb(p.linkURL)) {
      items.push(
        { label: 'Открыть ссылку в Glassbrowser', click: () => ctx.openInBrowser(p.linkURL) },
        { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(p.linkURL) },
        { type: 'separator' },
      );
    }
    if (p.isEditable) {
      const f = p.editFlags;
      items.push(
        { label: 'Вырезать', role: 'cut', enabled: f.canCut },
        { label: 'Копировать', role: 'copy', enabled: f.canCopy },
        { label: 'Вставить', role: 'paste', enabled: f.canPaste },
        { label: 'Выделить всё', role: 'selectAll' },
        { type: 'separator' },
      );
    } else if (p.selectionText && p.selectionText.trim()) {
      items.push({ label: 'Копировать', role: 'copy' }, { type: 'separator' });
    }
    const here = wc.getURL();
    items.push(
      { label: 'Назад', accelerator: 'Alt+Left', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Вперёд', accelerator: 'Alt+Right', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Обновить', accelerator: 'F5', click: () => wc.reload() },
      { label: 'На главную страницу приложения', enabled: !sameUrl(here, a.url), click: () => wc.loadURL(a.url).catch(() => {}) },
      { type: 'separator' },
      { label: 'Открыть в Glassbrowser', enabled: isWeb(here), click: () => ctx.openInBrowser(here) },
      { label: 'Копировать адрес страницы', enabled: isWeb(here), click: () => clipboard.writeText(here) },
      { label: 'Печать…', accelerator: 'Ctrl+P', click: () => wc.print() },
      { type: 'separator' },
      { label: `Удалить приложение «${a.name}»…`, click: () => uninstall(a.id, w) },
    );
    if (appOrigin && isWeb(here) && new URL(here).origin !== appOrigin)
      items.splice(items.length - 2, 0, { label: `Вы на другом сайте: ${hostOf(here)}`, enabled: false });
    Menu.buildFromTemplate(items).popup({ window: w });
  });
}

/** Пункты меню Glassbrowser: установленные приложения, открыть и удалить. */
function menuItems(parent) {
  if (!list.length) return [{ label: 'Пока нет установленных сайтов', enabled: false }];
  return list.map(a => ({
    label: (ctx.profileLabel?.(a.profile) ? `${a.name} — профиль «${ctx.profileLabel(a.profile)}»` : a.name).replace(/&/g, '&&'),
    submenu: [
      { label: 'Открыть', click: () => launch(a.id) },
      { label: 'Удалить…', click: () => uninstall(a.id, parent) },
    ],
  }));
}

/** Включили или выключили «Тёмные сайты» в браузере — обновляем открытые окна сайтов. */
function refreshDark() {
  for (const d of darkState.values()) if (!d.wc.isDestroyed()) ctx.applyDark?.(d);
}

module.exports = { init, refreshDark, idFromArgv, open, find, installed, openCount, beginInstall, uninstall, menuItems };

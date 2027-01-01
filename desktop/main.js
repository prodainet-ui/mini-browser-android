'use strict';

const {
  app, BaseWindow, BrowserWindow, WebContentsView, ipcMain, Menu, shell, clipboard,
  session, nativeTheme, screen, dialog, net, Notification, nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const cursors = require('./cursors');
const qr = require('./qr');
const webapps = require('./webapps');
const external = require('./external');
const fullshot = require('./fullshot');
const homoglyph = require('./homoglyph');

const APP_NAME = 'Glassbrowser';
// Тестовая версия «в разработке»: номер вида 2.1.0-beta.1. Обычная версия (2.1.0) снимает метку.
const BETA = /-/.test(app.getVersion());
const BETA_LABEL = BETA ? ' (бета)' : '';
// Системное размытие Acrylic есть только в Windows 11 22H2 (сборка 22621) и новее.
const GLASS_SUPPORTED = process.platform === 'win32' && Number(os.release().split('.')[2] || 0) >= 22621;
const START_URL = pathToFileURL(path.join(__dirname, 'ui', 'start.html')).href;
const HOME = START_URL;
const isStartUrl = u => typeof u === 'string' && u.split(/[?#]/)[0] === START_URL;
// Вкладка «Стиль»: темы, стекло и курсор. В адресной строке показывается как glass://style
const STYLE_URL = pathToFileURL(path.join(__dirname, 'ui', 'style.html')).href;
const STYLE_ADDRESS = 'glass://style';
const isStyleUrl = u => typeof u === 'string' && u.split(/[?#]/)[0] === STYLE_URL;
// Менеджер загрузок: список всех загрузок с паузой. В адресной строке — glass://downloads
const DOWNLOADS_URL = pathToFileURL(path.join(__dirname, 'ui', 'downloads.html')).href;
const DOWNLOADS_ADDRESS = 'glass://downloads';
const isDownloadsUrl = u => typeof u === 'string' && u.split(/[?#]/)[0] === DOWNLOADS_URL;
// Профили: список, добавление, переименование и удаление. В адресной строке — glass://profiles
const PROFILES_URL = pathToFileURL(path.join(__dirname, 'ui', 'profiles.html')).href;
const PROFILES_ADDRESS = 'glass://profiles';
const isProfilesUrl = u => typeof u === 'string' && u.split(/[?#]/)[0] === PROFILES_URL;
// Короткие адреса glass:// понимает только сам браузер. Перед загрузкой их всегда меняем на настоящий
// адрес страницы: иначе Chromium отдаёт glass:// в Windows, и та показывает «Получите приложение».
const INTERNAL_PAGES = { style: STYLE_URL, downloads: DOWNLOADS_URL, profiles: PROFILES_URL, start: START_URL, newtab: START_URL };
const isGlassAddress = u => typeof u === 'string' && /^\s*glass:/i.test(u);
/** glass://style#cursor → file:///…/style.html#cursor. Незнакомый glass:// — стартовая страница. */
function resolveInternal(u) {
  if (!isGlassAddress(u)) return u;
  const m = /^\s*glass:(?:\/\/)?([a-z-]*)\/?(#.*)?$/i.exec(u);
  const page = m && INTERNAL_PAGES[m[1].toLowerCase()];
  return page ? page + (m[2] || '') : START_URL;
}
const SEARCH = 'https://www.google.com/search?q=';
const CHROME_HEIGHT = 112;   // полоса вкладок 38 + адресная строка 44 + закладки 30
const BOOKMARKS_HEIGHT = 30;
const FIND_HEIGHT = 40;
const NOTICE_HEIGHT = 40;   // полоса «Google не пускает в аккаунт из этого браузера» и полоса о поддельном адресе
const spoofHidden = new Set();   // сайты, где предупреждение о поддельном адресе скрыли (до закрытия браузера)
let spoofShown = false;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

// Убираем «Electron» из User-Agent — некоторые сайты иначе считают браузер устаревшим.
app.userAgentFallback = app.userAgentFallback
  .replace(/\sElectron\/\S+/i, '')
  .replace(/\sminibrowser\/\S+/i, '');

// ───────────────────────────── Хранение данных ─────────────────────────────

// Закладки, история, вкладки и загрузки у каждого профиля свои; настройки (тема, курсор и т. д.) общие.
const dataPath = name => (PROFILE_FILES.has(name) && ACTIVE_PROFILE !== DEFAULT_PROFILE
  ? path.join(profileDir(ACTIVE_PROFILE), name)
  : path.join(app.getPath('userData'), name));

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(dataPath(name), 'utf8')); } catch { return fallback; }
}

function writeJson(name, value) {
  try {
    fs.mkdirSync(path.dirname(dataPath(name)), { recursive: true });
    fs.writeFileSync(dataPath(name), JSON.stringify(value, null, 2));
  } catch { /* не мешаем работе, если запись не удалась */ }
}

const pendingWrites = new Map();
function saveLater(name, value, delay = 1500) {
  clearTimeout(pendingWrites.get(name)?.timer);
  const timer = setTimeout(() => { pendingWrites.delete(name); writeJson(name, value); }, delay);
  pendingWrites.set(name, { timer, value });
}
function flushWrites() {
  for (const [name, { timer, value }] of pendingWrites) { clearTimeout(timer); writeJson(name, value); }
  pendingWrites.clear();
}

// ───────────────────────────── Профили ─────────────────────────────
// У каждого профиля свои входы на сайты (cookie и хранилище сайтов), закладки, история, вкладки и загрузки.
// Основной профиль хранит всё там же, где и раньше, поэтому прежние данные никуда не деваются.
// Остальные профили лежат в папке Profiles/<id>. Переключение перезапускает браузер в выбранном профиле.

const DEFAULT_PROFILE = 'default';
const MAX_PROFILES = 20;
const PROFILE_FILES = new Set(['bookmarks.json', 'history.json', 'session.json', 'downloads.json', 'toolbar.json']);
const PROFILE_COLORS = [
  ['blue', 'Синий', '#1a73e8'], ['red', 'Красный', '#d93025'], ['yellow', 'Жёлтый', '#e8a600'],
  ['green', 'Зелёный', '#188038'], ['pink', 'Розовый', '#d01884'], ['purple', 'Фиолетовый', '#9334e6'],
  ['cyan', 'Бирюзовый', '#007b83'], ['orange', 'Оранжевый', '#fa7b17'], ['grey', 'Серый', '#5f6368'],
];
const profilesFile = () => path.join(app.getPath('userData'), 'profiles.json');
const profileDir = id => path.join(app.getPath('userData'), 'Profiles', id);
const profileColor = c => (PROFILE_COLORS.some(([id]) => id === c) ? c : 'blue');
const profileName = n => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 30);

function loadProfiles() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(profilesFile(), 'utf8')) || {}; } catch { /* профилей ещё нет */ }
  const list = [];
  for (const p of Array.isArray(raw.list) ? raw.list : []) {
    if (!p || typeof p.id !== 'string' || !/^[a-z0-9]{1,24}$/.test(p.id) || list.some(x => x.id === p.id)) continue;
    list.push({ id: p.id, name: profileName(p.name) || 'Профиль', color: profileColor(p.color) });
  }
  if (!list.some(p => p.id === DEFAULT_PROFILE)) list.unshift({ id: DEFAULT_PROFILE, name: 'Основной', color: 'blue' });
  const current = list.some(p => p.id === raw.current) ? raw.current : DEFAULT_PROFILE;
  const trash = (Array.isArray(raw.trash) ? raw.trash : []).filter(id => typeof id === 'string' && /^[a-z0-9]{1,24}$/.test(id) && id !== DEFAULT_PROFILE);
  // picker — показывать окно выбора профиля при запуске; skipPickerUntil — браузер сам себя перезапускает, выбор не нужен
  return { current, list, trash, picker: raw.picker !== false, skipPickerUntil: Number(raw.skipPickerUntil) || 0 };
}

function saveProfiles() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(profilesFile(), JSON.stringify(profiles, null, 2));
  } catch { /* не мешаем работе */ }
}

const profiles = loadProfiles();
// Ярлык профиля в меню значка на панели задач запускает браузер с --glass-profile=<id>
const PROFILE_ARG = '--glass-profile=';
const argProfile = argv => (argv.find(a => typeof a === 'string' && a.startsWith(PROFILE_ARG)) || '').slice(PROFILE_ARG.length);
const startProfile = argProfile(process.argv);
if (profiles.list.some(p => p.id === startProfile)) profiles.current = startProfile;
const ACTIVE_PROFILE = profiles.current;
// Окно выбора профиля пропускаем, если профиль уже назван (меню значка, сайт-приложение)
// или браузер только что перезапустил сам себя (смена профиля, установка обновления).
const PROFILE_NAMED = profiles.list.some(p => p.id === startProfile);
const SELF_RELAUNCH = profiles.skipPickerUntil > Date.now() && profiles.skipPickerUntil - Date.now() < 5 * 60000;
profiles.skipPickerUntil = 0;
// Cookie, хранилище сайтов и кэш профиля — в его собственной папке (до запуска приложения, иначе не сработает)
if (ACTIVE_PROFILE !== DEFAULT_PROFILE) app.setPath('sessionData', profileDir(ACTIVE_PROFILE));

// ───────────────────────────── Состояние ─────────────────────────────

let win = null;
let pickerWin = null;       // окно выбора профиля при запуске
let chrome = null;          // панель браузера (вкладки, адресная строка, закладки)
const tabs = [];
let activeId = null;
let nextId = 1;
let findOpen = false;
let fullscreen = false;
let bookmarks = [];
let settings = { theme: 'system' };
let history = [];
const closedTabs = [];
const downloads = [];
let split = null;           // параллельный просмотр: { a: id левой вкладки, b: id правой, ratio: доля левой }
let divider = null;         // разделитель между двумя страницами
let splitDragging = false;

const activeTab = () => tabs.find(t => t.id === activeId) || null;
const canGoBack = wc => !!wc && !wc.isDestroyed() && wc.navigationHistory.canGoBack();
const canGoForward = wc => !!wc && !wc.isDestroyed() && wc.navigationHistory.canGoForward();
const escMenu = s => String(s).replace(/&/g, '&&');
const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

function chromeSend(channel, ...args) {
  if (chrome && !chrome.webContents.isDestroyed()) chrome.webContents.send(channel, ...args);
}

// ───────────────────────────── Запуск ─────────────────────────────

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    // Ярлык сайта, установленного как приложение, — открываем его окно
    const siteId = webapps.idFromArgv(argv);
    if (siteId && openSiteApp(siteId)) return;
    const asked = argProfile(argv);
    if (pickerWin) {   // ещё выбирают профиль: названный профиль открываем, иначе показываем окно выбора
      if (profiles.list.some(p => p.id === asked)) { pickProfile(asked); return; }
      const u = argv.find(a => /^https?:\/\//i.test(a));
      if (u && !pickerUrls.includes(u)) pickerUrls.push(u);
      if (pickerWin.isMinimized()) pickerWin.restore();
      pickerWin.focus();
      return;
    }
    if (asked && asked !== ACTIVE_PROFILE && profiles.list.some(p => p.id === asked)) { switchProfile(asked); return; }
    const url = argv.find(a => /^https?:\/\//i.test(a));
    if (!win) { createMainWindow(); if (url) createTab(url); return; }
    if (win.isMinimized()) win.restore();
    win.focus();
    if (url) createTab(url);
  });
  app.whenReady().then(start);
}
app.on('window-all-closed', () => app.quit());

function savedBoundsAreVisible(b) {
  if (b.x == null || b.y == null) return false;
  return screen.getAllDisplays().some(({ workArea: w }) =>
    b.x < w.x + w.width - 100 && b.x + b.width > w.x + 100 && b.y >= w.y - 10 && b.y < w.y + w.height - 100);
}

function start() {
  Menu.setApplicationMenu(null);
  saveProfiles();          // запоминаем профиль, в котором открылись (в том числе из меню значка)
  emptyProfileTrash();
  toolbar = normalizeToolbar(readJson('toolbar.json', {}));
  bookmarks = readJson('bookmarks.json', []);
  settings = { theme: 'system', palette: 'default', glass: true, material: 'acrylic', glassAlpha: 0.58, performance: false, adblock: true, adblockAllow: [], cookieReject: true, cursor: 'system', ...readJson('settings.json', {}) };
  nativeTheme.themeSource = ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system';
  nativeTheme.on('updated', () => { if (!win) return; applyThemeColors(); refreshReaders(); if (split) layout(); });
  history = readJson('history.json', []);
  loadDownloads();
  webapps.init({
    readJson, writeJson, appName: APP_NAME, iconPng: path.join(__dirname, 'ui', 'icon.png'),
    cookieScript: COOKIE_SCRIPT, cookieRejectOn: () => settings.cookieReject !== false, errorPage,
    openInBrowser, accent: () => (READER_ACCENTS[palette()] || READER_ACCENTS.default)[nativeTheme.shouldUseDarkColors ? 1 : 0],
    // Сайт открывается в том профиле, из которого его установили (там его вход на сайт)
    profile: () => ACTIVE_PROFILE, profileArg: id => `${PROFILE_ARG}${id}`,
    profileLabel: id => (id && id !== ACTIVE_PROFILE ? profiles.list.find(p => p.id === id)?.name || '' : ''),
    launch: id => openSiteApp(id),
    applyDark: (state, recheck) => applyDark(state, recheck),
  });
  setupSession();
  updateJumpList();
  setupUpdater();

  // Запуск с ярлыка сайта-приложения: только его окно, без окна браузера
  const siteId = webapps.idFromArgv(process.argv);
  if (siteId && openSiteApp(siteId)) return;
  if (shouldShowPicker()) openPicker();
  else createMainWindow();
}

// ───── Выбор профиля при запуске: карточки профилей, как в Chrome ─────

const pickerUrls = [];      // ссылки, открытые, пока окно выбора на экране

function shouldShowPicker() {
  return profiles.list.length > 1 && profiles.picker && !PROFILE_NAMED && !SELF_RELAUNCH && !webapps.idFromArgv(process.argv);
}

function openPicker() {
  const dark = nativeTheme.shouldUseDarkColors;
  pickerWin = new BrowserWindow({
    width: 780, height: 560, minWidth: 520, minHeight: 440, center: true, show: false,
    title: `${APP_NAME} — выбор профиля`,
    icon: path.join(__dirname, 'ui', 'icon.png'),
    backgroundColor: dark ? '#202124' : '#f6f7f9',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true },
  });
  const wc = pickerWin.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', e => e.preventDefault());
  wc.on('dom-ready', () => applyCursor(wc));
  pickerWin.once('ready-to-show', () => pickerWin?.show());
  pickerWin.on('closed', () => { pickerWin = null; });   // закрыли без выбора — браузер не открываем
  pickerWin.loadFile(path.join(__dirname, 'ui', 'picker.html'));
}

function pickerState() {
  return {
    palette: palette(),
    show: profiles.picker,
    last: ACTIVE_PROFILE,
    canAdd: profiles.list.length < MAX_PROFILES,
    list: profiles.list.map(p => ({ id: p.id, ...profileBadge(p), isDefault: p.id === DEFAULT_PROFILE })),
  };
}

/** Открыть браузер в выбранном профиле. Последний профиль открывается сразу, другой — перезапуском. */
function pickProfile(id, then) {
  if (!pickerWin || !profiles.list.some(p => p.id === id)) return false;
  if (id !== ACTIVE_PROFILE) {
    profiles.current = id;
    saveProfiles();
    const keep = process.argv.slice(1).filter(a => !/^https?:\/\//i.test(a) && !a.startsWith(PROFILE_ARG));
    app.relaunch({ args: [...keep, `${PROFILE_ARG}${id}`] });
    app.quit();
    return true;
  }
  const urls = pickerUrls.splice(0);
  createMainWindow();
  for (const u of urls) createTab(u);
  if (then) then();
  const old = pickerWin;
  pickerWin = null;
  old.destroy();
  win.focus();
  return true;
}

function setPickerShown(on) {
  profiles.picker = !!on;
  saveProfiles();
  const st = profilesState();
  tabs.filter(t => !t.pendingUrl && !t.wc.isDestroyed() && isProfilesUrl(t.wc.getURL()))
    .forEach(t => t.wc.send('profiles:changed', st));
  return profiles.picker;
}

const fromPicker = e => !!pickerWin && e.sender === pickerWin.webContents;
ipcMain.handle('picker:get', e => (fromPicker(e) ? pickerState() : null));
ipcMain.handle('picker:pick', (e, id) => (fromPicker(e) ? pickProfile(String(id)) : false));
ipcMain.handle('picker:show', (e, on) => (fromPicker(e) ? setPickerShown(on) : null));
ipcMain.handle('picker:add', e => (fromPicker(e) && profiles.list.length < MAX_PROFILES
  ? pickProfile(ACTIVE_PROFILE, () => openProfilesPage('#new')) : false));

/** Браузер перезапускает сам себя — следующий запуск без окна выбора профиля. */
function markSelfRelaunch() {
  profiles.skipPickerUntil = Date.now() + 2 * 60000;
  saveProfiles();
}

function createMainWindow() {
  const ws = readJson('window.json', {});
  const bounds = { width: ws.width || 1280, height: ws.height || 820 };
  if (savedBoundsAreVisible(ws)) Object.assign(bounds, { x: ws.x, y: ws.y });

  win = new BaseWindow({
    ...bounds,
    minWidth: 600,
    minHeight: 400,
    title: APP_NAME,
    icon: path.join(__dirname, 'ui', 'icon.png'),
    backgroundColor: glassOn() ? '#00000000' : pageBackground(),
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarOverlay(),
  });
  if (ws.maximized) win.maximize();

  chrome = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.contentView.addChildView(chrome);
  applyGlass();
  chrome.webContents.loadFile(path.join(__dirname, 'ui', 'index.html'));
  chrome.webContents.on('did-finish-load', () => { chromeSend('toolbar', toolbarView()); chromeSend('glass', glassOn(), settings.glassAlpha); chromeSend('palette', palette()); chromeSend('perf', !!settings.performance); chromeSend('bookmarks', bookmarks); sendState(); });
  chrome.webContents.on('dom-ready', () => applyCursor(chrome.webContents));
  fixCaptionCursor();
  chrome.webContents.on('before-input-event', (e, input) => { if (handleShortcut(input)) e.preventDefault(); });

  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen'])
    win.on(ev, layout);
  win.on('leave-full-screen', () => { fullscreen = false; layout(); });
  win.on('close', saveAll);
  win.on('closed', () => { win = null; if (webapps.openCount()) resetMainWindowState(); });

  restoreSession();
  layout();
}

// Окно браузера закрыто, а сайты-приложения ещё открыты: закрываем страницы вкладок,
// чтобы они не играли звук в фоне. Следующее окно браузера восстановит вкладки из session.json.
function resetMainWindowState() {
  for (const t of tabs.splice(0)) { try { if (!t.wc.isDestroyed()) t.wc.close(); } catch { /* уже закрыта */ } }
  for (const v of [chrome, divider]) { try { if (v && !v.webContents.isDestroyed()) v.webContents.close(); } catch { /* */ } }
  chrome = null;
  divider = null;
  activeId = null;
  split = null;
  findOpen = false;
  fullscreen = false;
  groups.clear();
}

/**
 * Открыть сайт-приложение. Если его установили из другого профиля, браузер перезапускается
 * в том профиле (только с окном сайта), иначе вход на сайт был бы не тот.
 */
function openSiteApp(id) {
  const a = webapps.find(id);
  if (!a) return false;
  const other = a.profile && a.profile !== ACTIVE_PROFILE && profiles.list.find(p => p.id === a.profile);
  if (!other) return webapps.open(id);
  (async () => {
    if (win && !(await confirm(`Открыть «${a.name}» в профиле «${other.name}»?`,
      'Сайт установлен из этого профиля, там его вход на сайт. Glassbrowser перезапустится в профиле, вкладки сохранятся, вкладки инкогнито закроются.'))) return;
    saveAll();
    const keep = process.argv.slice(1).filter(x => !/^https?:\/\//i.test(x) && !x.startsWith(PROFILE_ARG) && !x.startsWith('--site-app='));
    app.relaunch({ args: [...keep, `${PROFILE_ARG}${other.id}`, `--site-app=${id}`] });
    app.quit();
  })();
  return true;
}

/** Открыть адрес во вкладке Glassbrowser (из окна сайта-приложения). */
function openInBrowser(url) {
  if (!win) createMainWindow();
  else if (win.isMinimized()) win.restore();
  createTab(url);
  win.focus();
}

function installActivePage(tab = activeTab()) {
  if (!tab || tab.pendingUrl || tab.incognito || !isWebPage(tab.wc.getURL())) return;
  webapps.beginInstall(tab.wc, win, { title: tab.title, favicon: tab.favicon });
}

const INCOGNITO_PARTITION = 'incognito';   // без префикса persist: — хранится только в памяти
const incognitoSession = () => session.fromPartition(INCOGNITO_PARTITION);

function setupSession() {
  for (const ses of [session.defaultSession, incognitoSession()]) setupOneSession(ses);
  setupAdblock();
}

function setupOneSession(ses) {
  try { ses.setSpellCheckerLanguages(['ru', 'en-US']); } catch { /* словари недоступны */ }
  // Последняя защита: адрес glass:// никогда не уходит в Windows. Остальные разрешения — как раньше (все разрешены).
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(!(permission === 'openExternal' && isGlassAddress(details && details.externalURL)));
  });

  ses.on('will-download', (_e, item) => {
    const file = uniquePath(app.getPath('downloads'), item.getFilename() || 'download');
    item.setSavePath(file);
    const d = {
      id: nextDownloadId++, name: path.basename(file), path: file, state: 'progressing', received: 0, total: item.getTotalBytes(),
      item, url: item.getURL(), time: Date.now(), paused: false, speed: 0, incognito: ses !== session.defaultSession,
    };
    let lastBytes = 0, lastTime = Date.now();
    downloads.unshift(d);
    if (downloads.length > MAX_DOWNLOADS) downloads.pop();

    item.on('updated', (_ev, state) => {
      d.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      d.paused = item.isPaused();
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes();
      const now = Date.now();
      if (now - lastTime >= 900) {     // скорость за последнюю секунду, сглаженная
        const v = ((d.received - lastBytes) * 1000) / (now - lastTime);
        d.speed = d.paused ? 0 : Math.max(0, d.speed ? d.speed * 0.5 + v * 0.5 : v);
        lastBytes = d.received;
        lastTime = now;
      }
      scheduleState();
    });
    item.once('done', (_ev, state) => {
      d.state = state;          // completed | cancelled | interrupted
      d.item = null;
      d.paused = false;
      d.speed = 0;
      if (state === 'completed') d.received = d.total = d.total || d.received;
      saveDownloads();
      sendState();
      if (state === 'completed' && win && !win.isFocused()) win.flashFrame(true);
    });
    chromeSend('download-started');
    sendState();
  });
}

function uniquePath(dir, filename) {
  const safe = filename.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  let candidate = path.join(dir, safe);
  for (let n = 1; fs.existsSync(candidate); n++) candidate = path.join(dir, `${base} (${n})${ext}`);
  return candidate;
}

// ───────────────────────────── Сессия ─────────────────────────────

function restoreSession() {
  const saved = readJson('session.json', null);
  const list = (saved?.tabs || []).filter(t => t && typeof t.url === 'string' && t.url);
  if (!list.length) {
    createTab(HOME);
    return;
  }
  // Группы вкладок прошлого сеанса
  for (const g of Array.isArray(saved.groups) ? saved.groups : []) {
    if (!Number.isInteger(g?.id) || g.id <= 0) continue;
    groups.set(g.id, { id: g.id, name: String(g.name || '').slice(0, 40), color: groupColor(g.color), collapsed: !!g.collapsed });
    nextGroupId = Math.max(nextGroupId, g.id + 1);
  }
  // Загружаем только активную вкладку, остальные — при первом открытии.
  const active = Math.min(Math.max(saved.active || 0, 0), list.length - 1);
  const saved2url = u => (u === 'start' ? START_URL : u === 'style' ? STYLE_URL : u === 'downloads' ? DOWNLOADS_URL : u === 'profiles' ? PROFILES_URL : u);
  list.forEach((t, i) => createTab(saved2url(t.url),
    { activate: false, lazy: i !== active, pinned: !!t.pinned, groupId: groups.has(t.group) ? t.group : 0, title: t.url === 'start' ? 'Новая вкладка' : t.url === 'style' ? 'Стиль' : t.title }));
  const sp = saved.split;
  if (sp && Number.isInteger(sp.a) && Number.isInteger(sp.b) && sp.a !== sp.b && tabs[sp.a] && tabs[sp.b])
    split = { a: tabs[sp.a].id, b: tabs[sp.b].id, ratio: splitRatio() };
  activateTab(tabs[active].id);
}

function saveAll() {
  if (!win) return;
  const saved = tabs.filter(t => !t.incognito)
    .map(t => {
      const u = t.pendingUrl || t.wc.getURL();
      return {
        tab: t, url: isStartUrl(u) ? 'start' : isStyleUrl(u) ? 'style' : isDownloadsUrl(u) ? 'downloads' : isProfilesUrl(u) ? 'profiles' : displayUrl(t),
        title: t.title, pinned: !!t.pinned, group: t.groupId || 0,
      };
    })
    .filter(t => t.url);
  const savedIndex = id => saved.findIndex(e => e.tab.id === id);
  const sp = split && { a: savedIndex(split.a), b: savedIndex(split.b) };
  const usedGroups = new Set(saved.map(e => e.group).filter(Boolean));
  writeJson('session.json', {
    active: Math.max(0, savedIndex(activeId)),
    tabs: saved.map(({ url, title, pinned, group }) => ({ url, title, ...(pinned ? { pinned: true } : {}), ...(group ? { group } : {}) })),
    groups: [...groups.values()].filter(g => usedGroups.has(g.id)),
    ...(sp && sp.a >= 0 && sp.b >= 0 ? { split: sp } : {}),
  });
  const b = win.getNormalBounds();
  writeJson('window.json', { ...b, maximized: win.isMaximized() });
  writeJson('settings.json', settings);
  flushWrites();
}

// ───────────────────────────── Вкладки ─────────────────────────────

function createTab(url, opts = {}) {
  const { activate = true, lazy = false, title, incognito = false, pinned = false } = opts;
  const groupId = !pinned && groups.has(opts.groupId) ? opts.groupId : 0;
  let { index } = opts;
  // Закреплённые вкладки всегда стоят слева, обычные — после них
  const pins = pinnedCount();
  if (pinned) index = index != null && index >= 0 && index <= pins ? index : pins;
  else if (index != null && index < pins) index = pins;
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true,
      preload: path.join(__dirname, 'start-preload.js'),
      ...(incognito ? { partition: INCOGNITO_PARTITION } : {}),
    },
  });
  view.setBackgroundColor(pageBackground());
  view.setVisible(false);

  const tab = {
    id: nextId++, view, wc: view.webContents,
    title: title || (incognito ? 'Инкогнито' : 'Новая вкладка'), favicon: null, loading: false, errorUrl: null, pendingUrl: null,
    incognito, pinned: !!pinned && !incognito, audible: false, groupId,
  };
  if (index != null && index >= 0 && index <= tabs.length) tabs.splice(index, 0, tab);
  else tabs.push(tab);
  win.contentView.addChildView(view);
  if (groupId) normalizeOrder();
  wireTab(tab);

  url = resolveInternal(url);
  if (url) {
    if (lazy) tab.pendingUrl = url;
    else loadInTab(tab, url);
  }
  if (activate || activeId == null) activateTab(tab.id);
  else { layout(); sendState(); }
  return tab;
}

function loadInTab(tab, url) {
  url = resolveInternal(url);
  tab.pendingUrl = null;
  tab.errorUrl = null;
  tab.wc.loadURL(url).catch(() => { /* ошибки показывает did-fail-load */ });
}

function displayUrl(tab) {
  if (tab.pendingUrl) {
    return isStartUrl(tab.pendingUrl) ? '' : isStyleUrl(tab.pendingUrl) ? STYLE_ADDRESS
      : isDownloadsUrl(tab.pendingUrl) ? DOWNLOADS_ADDRESS : isProfilesUrl(tab.pendingUrl) ? PROFILES_ADDRESS : tab.pendingUrl;
  }
  if (tab.wc.isDestroyed()) return '';
  const u = tab.wc.getURL();
  if (isStartUrl(u)) return '';
  if (isStyleUrl(u)) return STYLE_ADDRESS;
  if (isDownloadsUrl(u)) return DOWNLOADS_ADDRESS;
  if (isProfilesUrl(u)) return PROFILES_ADDRESS;
  if (tab.errorUrl && u.startsWith('data:')) return tab.errorUrl;
  if (isTranslatedUrl(u)) return originalUrl(u);   // переведённая страница показывает свой настоящий адрес
  return u === 'about:blank' ? '' : u;
}

function activateTab(id, focusPage = false) {
  const tab = tabs.find(t => t.id === id);
  if (!tab) return;
  if (findOpen && activeId !== id) closeFind();
  const prev = tabs.find(t => t.id === activeId);
  if (prev) prev.lastActive = Date.now();
  tab.lastActive = Date.now();
  activeId = id;
  if (tab.groupId && groups.get(tab.groupId)?.collapsed) groups.get(tab.groupId).collapsed = false;
  if (tab.pendingUrl) loadInTab(tab, tab.pendingUrl);
  const partner = splitPartner(id);
  if (partner) { partner.lastActive = Date.now(); if (partner.pendingUrl) loadInTab(partner, partner.pendingUrl); }
  layout();
  sendState();
  if (focusPage) tab.wc.focus();
}

function closeTab(id) {
  const i = tabs.findIndex(t => t.id === id);
  if (i < 0) return;
  const partner = splitPartner(id);
  if (partner) split = null;           // вторая страница остаётся обычной вкладкой
  if (pipTabId === id) setPipTab(null);   // маленькое окно закрывается вместе со вкладкой
  const [tab] = tabs.splice(i, 1);
  const url = displayUrl(tab);
  if (url && !tab.incognito) {
    closedTabs.push({ url, title: tab.title, index: i, pinned: !!tab.pinned });
    if (closedTabs.length > 25) closedTabs.shift();
  }
  win.contentView.removeChildView(tab.view);
  if (tab.groupId && !tabs.some(t => t.groupId === tab.groupId)) groups.delete(tab.groupId);
  blockedOnPage.delete(tab.wc.id);
  try { tab.wc.close(); } catch { /* уже закрыта */ }
  // Закрыта последняя вкладка инкогнито — стираем её cookie, кэш и данные сайтов
  if (tab.incognito && !tabs.some(t => t.incognito)) {
    const ses = incognitoSession();
    ses.clearStorageData().catch(() => {});
    ses.clearCache().catch(() => {});
    ses.clearAuthCache().catch(() => {});
  }

  if (!tabs.length) { newTabFocused(); return; }
  if (activeId === id) activateTab((partner || tabs[Math.min(i, tabs.length - 1)]).id, true);
  else { layout(); sendState(); }
}

function newTabFocused() {
  createTab(HOME);
  focusAddress();
}

function reopenClosedTab() {
  const c = closedTabs.pop();
  if (c) createTab(c.url, { index: c.index, title: c.title, pinned: c.pinned });
}

function switchTab(delta) {
  if (tabs.length < 2) return;
  const i = tabs.findIndex(t => t.id === activeId);
  activateTab(tabs[(i + delta + tabs.length) % tabs.length].id, true);
}

// ───── Закреплённые вкладки: маленькие значки слева, не закрываются случайно ─────

function pinnedCount() { return tabs.filter(t => t.pinned).length; }

function setPinned(tab, on) {
  if (!tab || tab.incognito || !!tab.pinned === !!on) return;
  tabs.splice(tabs.indexOf(tab), 1);
  const pins = pinnedCount();
  tab.pinned = !!on;
  if (on && tab.groupId) {                // закреплённая вкладка выходит из группы
    const gid = tab.groupId;
    tab.groupId = 0;
    if (!tabs.some(t => t.groupId === gid)) groups.delete(gid);
  }
  tabs.splice(pins, 0, tab);           // закреплённая — в конец закреплённых, открепленная — сразу после них
  layout();
  sendState();
  saveAll();
}

// Вкладка, которую нельзя закрыть случайно (Ctrl+W, средняя кнопка мыши, «Закрыть другие»)
const closableByShortcut = tab => !!tab && !tab.pinned;

// ───── Группы вкладок: вкладки одной группы стоят рядом под цветной подписью ─────

const GROUP_COLORS = [
  ['blue', 'Синий', '#1a73e8'], ['red', 'Красный', '#d93025'], ['yellow', 'Жёлтый', '#e8a600'],
  ['green', 'Зелёный', '#188038'], ['pink', 'Розовый', '#d01884'], ['purple', 'Фиолетовый', '#9334e6'],
  ['cyan', 'Бирюзовый', '#007b83'], ['orange', 'Оранжевый', '#fa7b17'], ['grey', 'Серый', '#5f6368'],
];
const groups = new Map();    // id → { id, name, color, collapsed }
let nextGroupId = 1;
const groupColor = c => (GROUP_COLORS.some(([id]) => id === c) ? c : 'blue');

// Порядок: закреплённые, затем обычные; вкладки одной группы — подряд, с места первой из них
function normalizeOrder() {
  const pinned = tabs.filter(t => t.pinned);
  const rest = [];
  const placed = new Set();
  for (const t of tabs) {
    if (t.pinned) continue;
    if (!t.groupId) { rest.push(t); continue; }
    if (placed.has(t.groupId)) continue;
    placed.add(t.groupId);
    rest.push(...tabs.filter(x => !x.pinned && x.groupId === t.groupId));
  }
  tabs.splice(0, tabs.length, ...pinned, ...rest);
}

function addToNewGroup(tab) {
  if (!tab || tab.incognito) return;
  if (tab.pinned) setPinned(tab, false);
  const used = new Set([...groups.values()].map(g => g.color));
  const color = (GROUP_COLORS.find(([id]) => !used.has(id)) || GROUP_COLORS[groups.size % GROUP_COLORS.length])[0];
  const g = { id: nextGroupId++, name: '', color, collapsed: false };
  groups.set(g.id, g);
  const old = tab.groupId;
  tab.groupId = g.id;
  if (old && !tabs.some(t => t.groupId === old)) groups.delete(old);
  normalizeOrder();
  layout();
  sendState();
  chromeSend('rename-group', g.id);     // сразу предлагаем дать группе имя
}

function addToGroup(tab, gid) {
  if (!tab || tab.incognito || !groups.has(gid)) return;
  if (tab.pinned) setPinned(tab, false);
  const old = tab.groupId;
  tab.groupId = gid;
  if (old && old !== gid && !tabs.some(t => t.groupId === old)) groups.delete(old);
  // ставим в конец своей группы
  tabs.splice(tabs.indexOf(tab), 1);
  let last = -1;
  tabs.forEach((t, i) => { if (t.groupId === gid) last = i; });
  tabs.splice(last >= 0 ? last + 1 : tabs.length, 0, tab);
  normalizeOrder();
  layout();
  sendState();
}

function leaveGroup(tab) {
  if (!tab || !tab.groupId) return;
  const gid = tab.groupId;
  // вкладка встаёт сразу за группой
  tabs.splice(tabs.indexOf(tab), 1);
  let last = -1;
  tabs.forEach((t, i) => { if (t.groupId === gid) last = i; });
  tab.groupId = 0;
  tabs.splice(last >= 0 ? last + 1 : tabs.length, 0, tab);
  if (!tabs.some(t => t.groupId === gid)) groups.delete(gid);
  normalizeOrder();
  layout();
  sendState();
}

function ungroup(gid) {
  for (const t of tabs) if (t.groupId === gid) t.groupId = 0;
  groups.delete(gid);
  sendState();
}

function closeGroup(gid) {
  tabs.filter(t => t.groupId === gid).forEach(t => closeTab(t.id));
  groups.delete(gid);
  sendState();
}

function toggleGroupCollapsed(gid) {
  const g = groups.get(gid);
  if (!g) return;
  g.collapsed = !g.collapsed;
  // Свернули группу с текущей вкладкой — переходим на ближайшую вкладку вне группы
  const t = activeTab();
  if (g.collapsed && t && t.groupId === gid) {
    const i = tabs.indexOf(t);
    const outside = [...tabs.slice(i + 1), ...tabs.slice(0, i).reverse()].find(x => x.groupId !== gid);
    if (outside) activateTab(outside.id);
  }
  sendState();
}

function groupMenu(gid, x, y) {
  const g = groups.get(gid);
  if (!g) return;
  const first = tabs.findIndex(t => t.groupId === gid);
  const count = tabs.filter(t => t.groupId === gid).length;
  popup([
    { label: g.collapsed ? 'Развернуть группу' : 'Свернуть группу', click: () => toggleGroupCollapsed(gid) },
    { label: 'Переименовать…', click: () => chromeSend('rename-group', gid) },
    { label: 'Цвет', submenu: GROUP_COLORS.map(([id, label]) => ({
      label, type: 'radio', checked: g.color === id, click: () => { g.color = id; sendState(); },
    })) },
    { type: 'separator' },
    { label: 'Новая вкладка в группе', click: () => {
      let last = first;
      tabs.forEach((t, i) => { if (t.groupId === gid) last = i; });
      g.collapsed = false;
      createTab(HOME, { index: last + 1, groupId: gid });
      focusAddress();
    } },
    { label: 'Разгруппировать', click: () => ungroup(gid) },
    { label: `Закрыть группу (вкладок: ${count})`, click: () => closeGroup(gid) },
  ], x, y);
}

// ───── Звук вкладки ─────

function toggleMute(tab = activeTab()) {
  if (!tab || tab.wc.isDestroyed()) return;
  tab.wc.setAudioMuted(!tab.wc.isAudioMuted());
  sendState();
}

function refreshAudible(tab) {
  if (tab.wc.isDestroyed()) return;
  const now = tab.wc.isCurrentlyAudible();
  if (now !== tab.audible) { tab.audible = now; sendState(); }
}

function wireTab(tab) {
  const { wc } = tab;

  // Звук: значок динамика на вкладке, пока страница играет звук или звук выключен
  wc.on('audio-state-changed', e => { tab.audible = typeof e?.audible === 'boolean' ? e.audible : wc.isCurrentlyAudible(); sendState(); });
  wc.on('media-started-playing', () => setTimeout(() => { refreshAudible(tab); checkVideo(tab); }, 300));
  wc.on('media-paused', () => setTimeout(() => refreshAudible(tab), 300));

  wc.on('page-title-updated', (_e, title) => {
    if (tab.pendingUrl) return; // выгруженная вкладка сохраняет прежнее название
    tab.title = title;
    const last = history[history.length - 1];
    if (last && last.url === wc.getURL()) { last.title = title; saveLater('history.json', history); }
    sendState();
  });
  wc.on('page-favicon-updated', (_e, favicons) => {
    if (tab.pendingUrl) return; tab.favicon = favicons[0] || null; sendState(); });
  wc.on('did-start-loading', () => { tab.loading = true; sendState(); });
  wc.on('dom-ready', () => {
    applyCursor(wc);
    applyDark(tab);
    if (settings.cookieReject === false || !/^https?:/i.test(wc.getURL())) return;
    wc.executeJavaScriptInIsolatedWorld(1001, [{ code: COOKIE_SCRIPT }]).catch(() => {});
  });
  wc.on('did-stop-loading', () => { tab.loading = false; sendState(); checkReaderable(tab); checkPageLanguage(tab); applyDark(tab, true); setTimeout(() => checkVideo(tab), 800); checkGoogleBlock(tab); });
  // Уходим на другую страницу — чтение вслух прежней страницы останавливается
  wc.on('did-start-navigation', (details, ...rest) => {
    const inPage = typeof details === 'object' && details ? details.isSameDocument : rest[1];
    const mainFrame = typeof details === 'object' && details ? details.isMainFrame : rest[2];
    if (mainFrame && !inPage && tab.speaking) stopSpeak(tab);
  });
  wc.on('did-navigate', (_e, url) => {
    if (tab.pendingUrl) return;
    tab.reader = false;        // новая страница открывается в обычном виде
    tab.readerable = false;
    tab.speaking = false;
    tab.pageLang = '';
    tab.hasVideo = false;
    tab.lastPageUrl = url;
    setGoogleBlock(tab, false);
    if (!url.startsWith('data:')) {
      tab.errorUrl = null;
      tab.favicon = null;
      blockedOnPage.delete(wc.id);
      if (!tab.incognito) addHistory(isTranslatedUrl(url) ? originalUrl(url) : url, wc.getTitle());
    }
    sendState();
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return;
    // Сайт сменил статью без перезагрузки (адрес изменился не только после #) — выходим из режима чтения
    if (readerPage(url) !== readerPage(tab.lastPageUrl)) {
      setTimeout(() => checkVideo(tab), 1500);
      if (tab.reader) closeReader(tab);
      if (tab.speaking) stopSpeak(tab);
      tab.readerable = false;
      setTimeout(() => checkReaderable(tab), 1200);
      setGoogleBlock(tab, false);
      setTimeout(() => checkGoogleBlock(tab), 1200);
    }
    tab.lastPageUrl = url;
    sendState();
  });
  wc.on('console-message', (e, _level, message) => {
    const text = typeof e?.message === 'string' ? e.message : message;
    if (typeof text !== 'string') return;
    if (text.startsWith(READER_MSG)) onReaderMessage(tab, text);
    else if (text.startsWith(SPEAK_MSG)) onSpeakMessage(tab, text);
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 — загрузка прервана (это не ошибка)
    tab.errorUrl = url;
    wc.loadURL(errorPage(url, code, desc)).catch(() => {});
  });

  // Сайт не может открыть внутреннюю страницу ссылкой glass://: такой переход просто отменяем,
  // чтобы адрес не ушёл в Windows (окно «Получите приложение, чтобы открыть эту ссылку»).
  wc.on('will-frame-navigate', e => { if (isGlassAddress(e.url)) e.preventDefault(); });

  // Ссылки «в новой вкладке» открываем вкладкой; всплывающие окна входа (OAuth) — отдельным окном.
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (isGlassAddress(url)) return { action: 'deny' };
    if (disposition === 'new-window') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 900, height: 700, autoHideMenuBar: true,
          webPreferences: { contextIsolation: true, sandbox: true },
        },
      };
    }
    createTab(url, { activate: disposition !== 'background-tab', index: tabs.indexOf(tab) + 1, groupId: tab.groupId });
    return { action: 'deny' };
  });

  // Окно входа, открытое сайтом (OAuth): если Google откажет в нём, предлагаем другой браузер
  wc.on('did-create-window', child => watchLoginPopup(child, tab));
  wc.on('context-menu', (_e, params) => showContextMenu(tab, params));
  // Щелчок по второй странице параллельного просмотра делает её текущей (адресная строка — для неё)
  wc.on('focus', () => { if (tab.id !== activeId && splitShown() && splitPartner(tab.id)?.id === activeId) activateTab(tab.id); });
  wc.once('destroyed', () => cursorKeys.delete(wc));
  wc.on('before-input-event', (e, input) => { if (handleShortcut(input)) e.preventDefault(); });
  wc.on('enter-html-full-screen', () => setFullscreen(true));
  wc.on('leave-html-full-screen', () => setFullscreen(false));
  wc.on('found-in-page', (_e, r) => {
    if (tab.id === activeId) chromeSend('find-result', { active: r.activeMatchOrdinal, total: r.matches });
  });
  wc.on('zoom-changed', (_e, direction) => zoom(tab, direction === 'in' ? 1 : -1));
  wc.on('render-process-gone', () => { tab.title = 'Страница не отвечает — обновите'; tab.loading = false; sendState(); });
}

function errorPage(url, code, desc) {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hints = {
    '-105': 'Сайт с таким адресом не найден. Проверьте, нет ли опечатки.',
    '-106': 'Нет подключения к интернету. Проверьте сеть или Wi-Fi.',
    '-109': 'Адрес недоступен.',
    '-102': 'Сайт отклонил подключение.',
    '-118': 'Сайт слишком долго не отвечает.',
    '-137': 'Не удалось определить адрес сайта. Проверьте подключение к интернету.',
    '-200': 'У сайта проблема с сертификатом безопасности. Подключение может быть небезопасным.',
    '-201': 'У сертификата сайта истёк срок действия или неверная дата на компьютере.',
    '-202': 'Сертификат сайта выдан ненадёжным центром.',
  };
  const hint = hints[String(code)] || (code <= -200 && code > -300
    ? 'Проблема с сертификатом безопасности сайта.'
    : 'Сайт не открылся. Попробуйте ещё раз чуть позже.');
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Не удаётся открыть сайт</title>
<style>
  body{font-family:"Segoe UI",system-ui,sans-serif;color:#3c4043;background:#fff;margin:0;display:flex;justify-content:center}
  .box{max-width:560px;margin:12vh 24px 0}
  h1{font-weight:500;font-size:26px;color:#202124;margin:0 0 12px}
  .url{color:#5f6368;word-break:break-all;margin:0 0 20px}
  .code{color:#80868b;font-size:13px;margin-top:20px}
  a.btn{display:inline-block;margin-top:24px;background:#1a73e8;color:#fff;text-decoration:none;padding:9px 22px;border-radius:6px;font-weight:500}
  a.btn:hover{background:#1765cc}
  @media (prefers-color-scheme:dark){body{background:#202124;color:#bdc1c6}h1{color:#e8eaed}}
</style></head><body><div class="box">
  <h1>Не удаётся открыть сайт</h1>
  <p class="url">${esc(url)}</p>
  <p>${esc(hint)}</p>
  <a class="btn" href="${esc(url)}">Повторить</a>
  <p class="code">${esc(desc)} (${code})</p>
</div></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

// ───────────────────────────── Тема оформления ─────────────────────────────

const pageBackground = () => (nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff');

function setTheme(theme) {
  settings.theme = theme;
  writeJson('settings.json', settings);
  nativeTheme.themeSource = theme; // system | light | dark — сайты тоже получают prefers-color-scheme
  refreshReaders();
}

// Кнопки «свернуть / развернуть / закрыть» рисует Windows поверх прозрачной полосы вкладок.
function titleBarOverlay() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: '#00000000', symbolColor: dark ? '#e8eaed' : '#202124', height: 38 };
}

function applyThemeColors() {
  if (!win) return;
  try { win.setTitleBarOverlay(titleBarOverlay()); } catch { /* не Windows */ }
  win.setBackgroundColor(glassOn() ? '#00000000' : pageBackground());
  for (const t of tabs) t.view.setBackgroundColor(pageBackground());
}

// ───── Цветовые темы: оттенок панелей и цвет выделения, для светлого и тёмного режима ─────

const PALETTES = [
  ['default', 'Стандартная'], ['emerald', 'Изумруд'], ['ocean', 'Океан'],
  ['sunset', 'Закат'], ['rose', 'Роза'], ['graphite', 'Графит'],
  ['aero', 'Frutiger Aero'],
  ['newyear', 'Новогодний'], ['miami', 'Miami city'], ['summer', 'Летний'],
  ['autumn', 'Осенний'], ['spring', 'Весенний'], ['space', 'Космос'],
];
const palette = () => (PALETTES.some(([id]) => id === settings.palette) ? settings.palette : 'default');

function setPalette(id) {
  settings.palette = id;
  writeJson('settings.json', settings);
  chromeSend('palette', palette());
  refreshReaders();
  notifyDownloadsPages();
  if (split) layout();
}

// ───── Стеклянный интерфейс: панель браузера прозрачная, под ней материал Windows 11 ─────
// Acrylic — размытие того, что под окном; Mica — мягкий цвет обоев; Mica Alt — то же, насыщеннее.

const MATERIALS = [
  ['acrylic', 'Acrylic — размытие'], ['mica', 'Mica — цвет обоев'], ['tabbed', 'Mica Alt — насыщенный цвет обоев'],
];
const glassOn = () => GLASS_SUPPORTED && settings.glass !== false && !settings.performance;
const material = () => (MATERIALS.some(([id]) => id === settings.material) ? settings.material : 'acrylic');

function applyGlass() {
  if (!win) return;
  const on = glassOn();
  try { if (GLASS_SUPPORTED) win.setBackgroundMaterial(on ? material() : 'none'); } catch { /* нет поддержки */ }
  win.setBackgroundColor(on ? '#00000000' : pageBackground());
  chrome.setBackgroundColor(on ? '#00000000' : pageBackground());
  chromeSend('glass', on, settings.glassAlpha);
}

// ───── Производительный режим: без размытия и анимаций, фоновые вкладки выгружаются ─────

const UNLOAD_AFTER_MS = 10 * 60 * 1000;

function togglePerformance() {
  settings.performance = !settings.performance;
  writeJson('settings.json', settings);
  applyGlass();
  chromeSend('perf', settings.performance);
  notifyStylePages();
  // Открытые начальные страницы перерисуются в новом режиме
  for (const t of tabs) if (!t.pendingUrl && isStartUrl(t.wc.getURL())) t.wc.reload();
}

function unloadIdleTabs() {
  if (!settings.performance) return;
  const now = Date.now();
  for (const t of tabs) {
    if (t.id === activeId || t.pendingUrl || t.wc.isDestroyed()) continue;
    if (splitShown() && splitPartner(t.id)?.id === activeId) continue;   // видна рядом с текущей
    if (now - (t.lastActive || now) < UNLOAD_AFTER_MS) continue;
    if (t.loading || t.wc.isCurrentlyAudible() || t.id === pipTabId) continue;
    const url = t.wc.getURL();
    if (!/^https?:/i.test(url)) continue;
    t.pendingUrl = url;           // при открытии вкладка загрузится снова
    t.reader = false;
    t.readerable = false;
    t.wc.loadURL('about:blank').catch(() => {});
  }
  sendState();
}
setInterval(unloadIdleTabs, 60 * 1000);

ipcMain.handle('start:perf', () => !!settings.performance);

function setGlassAlpha(alpha) {
  settings.glassAlpha = alpha;
  writeJson('settings.json', settings);
  chromeSend('glass', glassOn(), alpha);
}

function setMaterial(id) {
  settings.glass = id !== 'none';
  if (id !== 'none') settings.material = id;
  writeJson('settings.json', settings);
  applyGlass();
}

// ───────────────────────────── Вкладка «Стиль» ─────────────────────────────
// Все настройки оформления на одной странице: режим, цветовая тема, стекло, прозрачность, курсор.

const GLASS_ALPHAS = [[0.85, 'Почти матовое'], [0.58, 'Обычная'], [0.38, 'Прозрачное'], [0.2, 'Максимальная']];
// Курсоры: системный или один из нарисованных наборов (desktop/cursors.js)
const cursorChoice = () => (cursors.ids().includes(settings.cursor) ? settings.cursor : 'system');

function openStylePage(hash = '') {
  if (typeof hash !== 'string') hash = '';
  const open = tabs.find(t => isStyleUrl(t.pendingUrl || (t.wc.isDestroyed() ? '' : t.wc.getURL())));
  if (open) {
    activateTab(open.id, true);
    if (hash && !open.pendingUrl) open.wc.send('style:scroll', hash.slice(1));
  } else createTab(STYLE_URL + hash, { title: 'Стиль', index: tabs.findIndex(t => t.id === activeId) + 1 });
}

function styleState() {
  return {
    theme: ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system',
    palette: palette(),
    palettes: PALETTES,
    glassSupported: GLASS_SUPPORTED,
    performance: !!settings.performance,
    glass: glassOn() ? material() : 'none',
    materials: MATERIALS,
    glassAlpha: settings.glassAlpha ?? 0.58,
    glassAlphas: GLASS_ALPHAS,
    cursor: cursorChoice(),
    cursors: cursors.list(),
    darkSites: darkSitesOn() ? 'on' : 'off',
    toolbar: toolbarView(),
    profile: profiles.list.length > 1 ? activeProfile().name : '',
  };
}

// Открытые вкладки «Стиль» узнают об изменениях (например, из другой вкладки «Стиль» или из меню)
function notifyStylePages() {
  const st = styleState();
  for (const t of tabs) {
    if (!t.pendingUrl && !t.wc.isDestroyed() && isStyleUrl(t.wc.getURL())) t.wc.send('style:changed', st);
  }
}

// ───── Курсор: системный или нарисованный набор (на панели браузера и на всех сайтах) ─────

const cursorKeys = new Map();   // webContents → ключ вставленной таблицы стилей

function applyCursor(wc) {
  if (!wc || wc.isDestroyed()) return;
  const old = cursorKeys.get(wc);
  cursorKeys.delete(wc);
  if (old) wc.removeInsertedCSS(old).catch(() => {});
  // Панель браузера и его собственные страницы получают упрощённые правила (см. cursors.js)
  const own = wc === chrome?.webContents || wc === pickerWin?.webContents || isStartUrl(wc.getURL()) || isStyleUrl(wc.getURL()) || isDownloadsUrl(wc.getURL()) || isProfilesUrl(wc.getURL());
  const css = cursors.css(cursorChoice(), { ui: own });
  if (!css) return;
  wc.insertCSS(css, { cssOrigin: 'user' })
    .then(key => { if (!wc.isDestroyed()) cursorKeys.set(wc, key); })
    .catch(() => {});
}

function setCursor(id) {
  settings.cursor = id;
  writeJson('settings.json', settings);
  if (chrome) applyCursor(chrome.webContents);
  for (const t of tabs) if (!t.pendingUrl) applyCursor(t.wc);
}

const fromStylePage = e => { try { return isStyleUrl(e.senderFrame?.url); } catch { return false; } };

ipcMain.handle('style:get', e => (fromStylePage(e) ? styleState() : null));

ipcMain.handle('style:set', (e, key, value) => {
  if (!fromStylePage(e)) return null;
  const known = list => list.some(([id]) => id === value);
  if (key === 'theme' && ['system', 'light', 'dark'].includes(value)) setTheme(value);
  else if (key === 'palette' && known(PALETTES)) setPalette(value);
  else if (key === 'glass' && GLASS_SUPPORTED && !settings.performance && (value === 'none' || known(MATERIALS))) setMaterial(value);
  else if (key === 'glassAlpha' && known(GLASS_ALPHAS) && glassOn()) setGlassAlpha(value);
  else if (key === 'cursor' && (value === 'system' || cursors.ids().includes(value))) setCursor(value);
  else if (key === 'darkSites' && ['on', 'off'].includes(value) && (value === 'on') !== darkSitesOn()) { toggleDarkSites(); return styleState(); }
  else if (key === 'toolbar' && value && typeof value === 'object') { setToolbar(value === 'default' ? TOOLBAR_DEFAULT : value); return styleState(); }
  else if (key === 'toolbar' && value === 'default') { setToolbar(TOOLBAR_DEFAULT); return styleState(); }
  notifyStylePages();
  return styleState();
});

// ─────────────── Курсор над полосой вкладок (Windows) ───────────────
// Свободное место полосы вкладок — это область перетаскивания окна. Над ней
// Chromium не спрашивает страницу о курсоре и оставляет последний: если мышь
// пришла из адресной строки, там так и висит текстовый курсор (или рука).
// Когда мышь входит в эту область, отправляем панели одно «движение мыши»
// в той же точке: страница отвечает обычной стрелкой, и Chromium её ставит.
const WM_SETCURSOR = 0x0020;
const CAPTION_HITS = new Set([2, 8, 9, 20]);   // заголовок, свернуть, развернуть, закрыть

function fixCaptionCursor() {
  if (process.platform !== 'win32' || !win.hookWindowMessage) return;
  let inCaption = false;
  win.hookWindowMessage(WM_SETCURSOR, (_wParam, lParam) => {
    const hit = lParam.readUInt16LE(0);
    const caption = CAPTION_HITS.has(hit);
    if (caption && !inCaption) resetChromeCursor();
    inCaption = caption;
  });
}

function resetChromeCursor() {
  if (!win || !chrome || chrome.webContents.isDestroyed()) return;
  try {
    const p = screen.getCursorScreenPoint();
    const area = win.getContentBounds(), view = chrome.getBounds();
    const x = Math.round(p.x - area.x - view.x), y = Math.round(p.y - area.y - view.y);
    if (x < 0 || y < 0 || x >= view.width || y >= view.height) return;
    chrome.webContents.sendInputEvent({ type: 'mouseMove', x, y });
    chrome.webContents.sendInputEvent({ type: 'mouseLeave', x, y });   // без подсказок и подсветки
  } catch { /* окно закрывается */ }
}

// ───────────────────────────── Раскладка окна ─────────────────────────────

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  const top = fullscreen ? 0 : CHROME_HEIGHT - (toolbar.bookmarksBar ? 0 : BOOKMARKS_HEIGHT) + (findOpen ? FIND_HEIGHT : 0)
    + (activeTab()?.googleBlock ? NOTICE_HEIGHT : 0) + (spoofWarning(activeTab()) ? NOTICE_HEIGHT : 0);
  const h = Math.max(0, height - top);
  chrome.setVisible(!fullscreen);
  chrome.setBounds({ x: 0, y: 0, width, height: top });

  if (!splitShown()) {
    for (const t of tabs) {
      t.view.setBounds({ x: 0, y: top, width, height: h });
      t.view.setVisible(t.id === activeId);
    }
    if (divider) divider.setVisible(false);
    chromeSend('split', null);
    return;
  }

  // Параллельный просмотр: две страницы рядом, между ними — разделитель
  const avail = Math.max(0, width - SPLIT_GAP);
  const minW = Math.min(SPLIT_MIN_WIDTH, Math.floor(avail / 2));
  const left = Math.round(Math.min(avail - minW, Math.max(minW, avail * split.ratio)));
  const rects = {
    [split.a]: { x: 0, y: top, width: left, height: h },
    [split.b]: { x: left + SPLIT_GAP, y: top, width: avail - left, height: h },
  };
  for (const t of tabs) {
    const r = rects[t.id];
    t.view.setBounds(r || { x: 0, y: top, width, height: h });
    t.view.setVisible(!!r);
  }
  ensureDivider();
  // Во время перетаскивания разделитель накрывает обе страницы, чтобы они не перехватывали мышь
  divider.setBounds(splitDragging ? { x: 0, y: top, width, height: h } : { x: left, y: top, width: SPLIT_GAP, height: h });
  divider.setVisible(true);
  const [accent, accentDark] = READER_ACCENTS[palette()] || READER_ACCENTS.default;
  divider.webContents.send('bar', {
    x: splitDragging ? left : 0, width: SPLIT_GAP, dragging: splitDragging,
    accent: nativeTheme.shouldUseDarkColors ? accentDark : accent,
  });
  const leftActive = activeId === split.a;
  chromeSend('split', leftActive ? { x: 0, width: left } : { x: left + SPLIT_GAP, width: avail - left });
}

// ───────────────────────────── Параллельный просмотр ─────────────────────────────
// Две вкладки рядом в одном окне. Текущая — та, по которой щёлкнули последней: для неё работают
// адресная строка, кнопки и горячие клавиши. Переход на другую вкладку показывает её одну,
// а возврат на любую из пары снова открывает обе.

const SPLIT_GAP = 8;
const SPLIT_MIN_WIDTH = 240;
const DIVIDER_URL = pathToFileURL(path.join(__dirname, 'ui', 'divider.html')).href;

const splitRatio = () => (Number.isFinite(settings.splitRatio) ? Math.min(0.85, Math.max(0.15, settings.splitRatio)) : 0.5);

function splitPartner(id) {
  if (!split) return null;
  const other = id === split.a ? split.b : id === split.b ? split.a : null;
  return other == null ? null : tabs.find(t => t.id === other) || null;
}

function splitShown() {
  return !!split && !fullscreen && !!splitPartner(activeId);
}

function ensureDivider() {
  if (divider) return;
  divider = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  divider.setBackgroundColor('#00000000');
  divider.webContents.loadURL(DIVIDER_URL);
  divider.webContents.on('did-finish-load', layout);
  divider.webContents.on('before-input-event', (e, input) => { if (handleShortcut(input)) e.preventDefault(); });
  win.contentView.addChildView(divider);
}

// Открыть рядом с текущей вкладкой: уже открытую вкладку или новую начальную страницу
function openSplit(withId = null) {
  const cur = activeTab();
  if (!cur) return;
  if (split) split = null;
  let other = withId != null ? tabs.find(t => t.id === withId && t.id !== cur.id) : null;
  const fresh = !other;
  if (fresh) {
    other = createTab(cur.incognito ? HOME + '#incognito' : HOME, { activate: false, index: tabs.indexOf(cur) + 1, incognito: cur.incognito, title: cur.incognito ? 'Инкогнито' : undefined });
    other.splitPicker = true;   // на начальной странице показываем выбор вкладки
  }
  split = { a: cur.id, b: other.id, ratio: splitRatio() };
  if (fresh) { activateTab(other.id); focusAddress(); }
  else activateTab(other.id, true);
  if (divider) win.contentView.addChildView(divider);   // поверх новых вкладок
}

function closeSplit() {
  if (!split) return;
  split = null;
  splitDragging = false;
  layout();
  sendState();
}

function toggleSplit() {
  if (splitShown()) closeSplit();
  else openSplit();
}

function swapSplit() {
  if (!split) return;
  split = { ...split, a: split.b, b: split.a, ratio: 1 - split.ratio };
  layout();
}

// Выбор вкладки для второй половины (как в Chrome): список на новой начальной странице
function splitPickerTab(e) {
  const tab = tabs.find(t => t.wc === e.sender);
  if (!tab || !tab.splitPicker || !isStartUrl(tab.wc.getURL()) || !splitPartner(tab.id)) return null;
  return tab;
}

function splitPickChoices(pickerTab) {
  const keep = splitPartner(pickerTab.id);
  return tabs
    .filter(t => t !== pickerTab && t !== keep)
    .map(t => {
      const url = displayUrl(t);
      let host = '';
      try { host = url ? new URL(url).host.replace(/^www\./, '') : ''; } catch { /* не адрес */ }
      return { id: t.id, title: t.title || 'Новая вкладка', host, favicon: t.favicon || null, incognito: !!t.incognito };
    });
}

function pickForSplit(pickerTab, chosenId) {
  const keep = splitPartner(pickerTab.id);
  const chosen = tabs.find(t => t.id === chosenId && t !== pickerTab && t !== keep);
  if (!keep || !chosen) return;
  // Выбранная вкладка встаёт на место начальной страницы — и в окне, и в полосе вкладок
  split = split.a === pickerTab.id ? { ...split, a: chosen.id } : { ...split, b: chosen.id };
  tabs.splice(tabs.indexOf(chosen), 1);
  tabs.splice(tabs.indexOf(pickerTab), 0, chosen);
  activateTab(chosen.id, true);
  closeTab(pickerTab.id);
}

function cancelSplitPicker(pickerTab) {
  const keep = splitPartner(pickerTab.id);
  split = null;
  if (keep) activateTab(keep.id, true);
  closeTab(pickerTab.id);
}

// Список вкладок изменился — обновляем выбор на начальной странице
function notifySplitPickers() {
  for (const t of tabs) {
    if (!t.splitPicker || t.wc.isDestroyed()) continue;
    const u = t.wc.getURL();
    if (!u) continue;                                   // страница ещё не открылась
    const live = isStartUrl(u) && !!splitPartner(t.id);
    const key = live ? JSON.stringify(splitPickChoices(t)) : '';
    if (key === t.splitPickKey) continue;
    t.splitPickKey = key;
    t.wc.send('start:split-tabs-changed');
    if (!live) t.splitPicker = false;   // ушли со страницы или закрыли параллельный просмотр
  }
}

ipcMain.handle('start:split-tabs', e => {
  const tab = splitPickerTab(e);
  return tab ? splitPickChoices(tab) : null;
});
ipcMain.on('start:split-pick', (e, id) => {
  const tab = splitPickerTab(e);
  if (tab && Number.isInteger(id)) pickForSplit(tab, id);
});
ipcMain.on('start:split-cancel', e => {
  const tab = splitPickerTab(e);
  if (tab) cancelSplitPicker(tab);
});

// Ссылка открывается во второй половине (или создаёт параллельный просмотр)
function openLinkBeside(tab, url) {
  const partner = splitShown() ? splitPartner(tab.id) : null;
  if (partner) { loadInTab(partner, url); activateTab(partner.id, true); return; }
  const t = createTab(url, { activate: false, index: tabs.indexOf(tab) + 1, incognito: tab.incognito });
  activateTab(tab.id);
  openSplit(t.id);
}

const dividerCommands = {
  splitDragStart: () => {
    if (!splitShown()) return;
    splitDragging = true;
    win.contentView.addChildView(divider);   // поверх страниц
    layout();
  },
  splitDrag: () => {
    if (!splitDragging || !split) return;
    const area = win.getContentBounds();
    const x = screen.getCursorScreenPoint().x - area.x;
    const avail = Math.max(1, area.width - SPLIT_GAP);
    split.ratio = Math.min(0.85, Math.max(0.15, (x - SPLIT_GAP / 2) / avail));
    layout();
  },
  splitDragEnd: () => {
    if (!splitDragging) return;
    splitDragging = false;
    if (split) { settings.splitRatio = split.ratio; saveLater('settings.json', settings); }
    layout();
  },
  splitReset: () => {
    if (!split) return;
    split.ratio = 0.5;
    settings.splitRatio = 0.5;
    saveLater('settings.json', settings);
    layout();
  },
};

function setFullscreen(on) {
  if (fullscreen === on) return;
  fullscreen = on;
  win.setFullScreen(on);
  layout();
}

// ───────────────────────────── Состояние для панели ─────────────────────────────

let stateTimer = null;
function scheduleState() {
  if (!stateTimer) stateTimer = setTimeout(() => { stateTimer = null; sendState(); }, 300);
}

function sendState() {
  if (!win) return;
  const t = activeTab();
  const url = t ? displayUrl(t) : '';
  const active = downloads.filter(d => d.state === 'progressing');
  const total = active.reduce((s, d) => s + (d.total || 0), 0);
  const received = active.reduce((s, d) => s + (d.received || 0), 0);

  // Полоса о поддельном адресе появилась или пропала — страница сдвигается
  const spoof = spoofWarning(t);
  if (!!spoof !== spoofShown) { spoofShown = !!spoof; layout(); }

  notifySplitPickers();
  notifyDownloadsPages();
  chromeSend('state', {
    tabs: tabs.map(x => ({
      id: x.id, title: x.title, favicon: x.favicon, loading: x.loading && !x.pendingUrl, incognito: !!x.incognito, split: !!splitPartner(x.id),
      pinned: !!x.pinned, audible: !!x.audible, muted: !x.wc.isDestroyed() && x.wc.isAudioMuted(), group: x.groupId || 0,
    })),
    groups: [...groups.values()].map(g => ({ ...g, hex: (GROUP_COLORS.find(([id]) => id === g.color) || GROUP_COLORS[0])[2] })),
    split: splitShown(),
    incognito: !!t?.incognito,
    shield: shieldState(t),
    reader: !!t?.reader,
    readerable: !!t && !t.pendingUrl && (!!t.readerable || !!t.reader),
    speakable: !!t && !t.pendingUrl && isWebPage(displayUrl(t)),
    speaking: !!t?.speaking,
    pipable: canPip(t) && (!!t.hasVideo || pipTabId === t.id),
    pip: !!t && pipTabId === t.id,
    translated: !!t && !t.pendingUrl && isTranslatedUrl(t.wc.getURL()),
    translatable: !!t && canTranslate(t) && (isTranslatedUrl(t.wc.getURL()) || foreignLang(t.pageLang)),
    muted: !!t && !t.wc.isDestroyed() && t.wc.isAudioMuted(),
    googleBlock: !!t?.googleBlock,
    spoof: spoof ? { unicode: spoof.unicode, text: homoglyph.describe(spoof), marks: spoof.marks } : null,
    activeId,
    url,
    secure: url.startsWith('https://'),
    canBack: !!t && canGoBack(t.wc),
    canForward: !!t && canGoForward(t.wc),
    loading: !!t?.loading,
    bookmarked: !!url && bookmarks.some(b => b.url === url),
    zoom: t && !t.wc.isDestroyed() ? Math.round(t.wc.getZoomFactor() * 100) : 100,
    update: updateState,
    downloadsActive: active.length,
    downloadsProgress: total ? Math.round((received / total) * 100) : null,
    hasDownloads: downloads.length > 0,
    profile: profiles.list.length > 1 ? profileBadge(activeProfile()) : null,
  });
  const who = profiles.list.length > 1 ? ` (${activeProfile().name})` : '';
  win.setTitle(t && t.title && !t.pendingUrl ? `${t.title} — ${APP_NAME}${BETA_LABEL}${who}` : APP_NAME + BETA_LABEL + who);
}

function focusAddress() {
  chrome.webContents.focus();
  chromeSend('focus-address');
}

// ───────────────────────────── Навигация ─────────────────────────────

/** Превращает ввод в адресной строке в URL: адрес открываем, всё остальное ищем в Google. */
function toUrl(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  if (isGlassAddress(text)) return resolveInternal(text);
  if (/^(https?|file|about|data):/i.test(text)) return text;
  if (/^[a-z]:[\\/]/i.test(text)) return 'file:///' + text.replace(/\\/g, '/');

  const hostLike = !/\s/.test(text) && (
    /^[^\s/?#]+\.[a-zа-яё][a-zа-яё0-9-]+(:\d+)?([/?#].*)?$/i.test(text) ||
    /^localhost(:\d+)?([/?#].*)?$/i.test(text) ||
    /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#].*)?$/.test(text)
  );
  if (hostLike) {
    try { return new URL((/^localhost|^\d/.test(text) ? 'http://' : 'https://') + text).href; } catch { /* ищем */ }
  }
  return SEARCH + encodeURIComponent(text);
}

function navigateActive(input) {
  const t = activeTab();
  const url = toUrl(input);
  if (!t || !url) return;
  loadInTab(t, url);
  t.wc.focus();
}

function zoom(tab, step) {
  if (!tab || tab.wc.isDestroyed()) return;
  const cur = tab.wc.getZoomFactor();
  let next = 1;
  if (step > 0) next = ZOOM_STEPS.find(z => z > cur + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  if (step < 0) next = [...ZOOM_STEPS].reverse().find(z => z < cur - 0.001) ?? ZOOM_STEPS[0];
  tab.wc.setZoomFactor(next);
  sendState();
}

// ───────────────────────────── Адрес с буквами-двойниками ─────────────────────────────
// «gооgle.com» с русскими «о» выглядит как google.com. Если в одной части адреса смешаны алфавиты
// (или имя целиком из русских двойников латинских букв), над страницей появляется полоса-предупреждение.
// Адресная строка и так показывает такой адрес в виде xn--…, как его видит Chromium. Правила — в homoglyph.js.

function spoofWarning(tab) {
  if (!tab) return null;
  const w = homoglyph.checkUrl(displayUrl(tab));
  return w && !spoofHidden.has(w.host) ? w : null;
}

function hideSpoof() {
  const w = spoofWarning(activeTab());
  if (!w) return;
  spoofHidden.add(w.host);
  sendState();
}

/** «Уйти»: назад, а если некуда — на домашнюю страницу. */
function leaveSpoof() {
  const t = activeTab();
  if (!t) return;
  if (!t.pendingUrl && canGoBack(t.wc)) t.wc.navigationHistory.goBack();
  else navigateActive(HOME);
}

// ───────────────────────────── Открыть в другом браузере ─────────────────────────────
// Страница уходит в браузер, выбранный в Windows по умолчанию. Google не пускает в аккаунт из
// встроенных браузеров — на его странице отказа появляется полоса с этой кнопкой.
// Проверку Google мы не обходим и браузер под Chrome не маскируем.

function setGoogleBlock(tab, on) {
  if (!tab || !!tab.googleBlock === !!on) return;
  tab.googleBlock = !!on;
  if (tab.id === activeId) { layout(); sendState(); }
}

async function checkGoogleBlock(tab) {
  if (!tab || tab.pendingUrl || tab.wc.isDestroyed()) return;
  const url = tab.wc.getURL();
  const blocked = await external.detectGoogleBlock(tab.wc);
  if (!tab.wc.isDestroyed() && tab.wc.getURL() === url) setGoogleBlock(tab, blocked);
}

/** Адрес, который откроется в другом браузере: со страницы отказа Google — сайт, куда шли; иначе — текущий. */
function elsewhereUrl(tab) {
  if (!tab) return null;
  if (tab.googleBlock && !tab.pendingUrl && !tab.wc.isDestroyed()) return external.blockTarget(tab.wc);
  const u = displayUrl(tab);
  return external.isWeb(u) ? u : null;
}

const canOpenElsewhere = tab => !!elsewhereUrl(tab);

function openElsewhere(tab) {
  const url = elsewhereUrl(tab);
  if (url) external.openInOtherBrowser(url);
}

/** Окно входа, которое открыл сайт: если Google откажет в нём, спрашиваем, открыть ли сайт в другом браузере. */
function watchLoginPopup(child, openerTab) {
  let asked = false;
  child.webContents.on('did-stop-loading', async () => {
    if (asked || child.isDestroyed()) return;
    if (!(await external.detectGoogleBlock(child.webContents))) return;
    asked = true;
    const opener = openerTab && !openerTab.wc.isDestroyed() ? openerTab.wc.getURL() : null;
    const target = external.blockTarget(child.webContents, opener);
    const { response } = await dialog.showMessageBox(child, {
      type: 'info',
      title: 'Вход через Google',
      message: 'Google не пускает в аккаунт из Glassbrowser',
      detail: 'Google разрешает вход только в обычных браузерах вроде Chrome, Edge или Firefox. '
        + `Откройте сайт в другом браузере и войдите там.\n\n${target}`,
      buttons: ['Открыть в другом браузере', 'Закрыть'],
      defaultId: 0, cancelId: 1, noLink: true,
    }).catch(() => ({ response: 1 }));
    if (response === 0) external.openInOtherBrowser(target);
    if (!child.isDestroyed()) child.close();
  });
}

// ───────────────────────────── Поиск по странице ─────────────────────────────

function openFind() {
  if (!activeTab()) return;
  if (!findOpen) { findOpen = true; layout(); }
  chrome.webContents.focus();
  chromeSend('find-open');
}

function closeFind() {
  if (!findOpen) return;
  findOpen = false;
  const t = activeTab();
  if (t && !t.wc.isDestroyed()) { t.wc.stopFindInPage('clearSelection'); t.wc.focus(); }
  layout();
  chromeSend('find-close');
}

// ───────────────────────────── Закладки и история ─────────────────────────────

function toggleBookmark() {
  const t = activeTab();
  const url = t ? displayUrl(t) : '';
  if (!/^https?:/i.test(url)) return;
  const i = bookmarks.findIndex(b => b.url === url);
  if (i >= 0) bookmarks.splice(i, 1);
  else bookmarks.push({ title: t.title || url, url, favicon: t.favicon });
  bookmarksChanged();
}

function bookmarksChanged() {
  saveLater('bookmarks.json', bookmarks, 200);
  chromeSend('bookmarks', bookmarks);
  sendState();
}

function addHistory(url, title) {
  if (!/^https?:/i.test(url)) return;
  const last = history[history.length - 1];
  if (last && last.url === url) last.time = Date.now();
  else history.push({ url, title: title || url, time: Date.now() });
  if (history.length > 2000) history.splice(0, history.length - 2000);
  saveLater('history.json', history);
}

function formatTime(ms) {
  const d = new Date(ms);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? hm
    : `${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${hm}`;
}

function historyItems() {
  const seen = new Set();
  const items = [];
  for (let i = history.length - 1; i >= 0 && items.length < 25; i--) {
    const h = history[i];
    if (seen.has(h.url)) continue;
    seen.add(h.url);
    items.push({ label: escMenu(`${formatTime(h.time)}    ${shorten(h.title || h.url, 60)}`), click: () => navigateActive(h.url) });
  }
  if (!items.length) items.push({ label: 'История пуста', enabled: false });
  items.push({ type: 'separator' }, {
    label: 'Очистить историю…', enabled: history.length > 0,
    click: async () => {
      if (await confirm('Удалить всю историю посещений?', 'Закладки и открытые вкладки сохранятся.')) {
        history = [];
        saveLater('history.json', history, 0);
      }
    },
  });
  return items;
}

function downloadItems() {
  const fmt = n => (n > 1048576 ? `${(n / 1048576).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);
  const items = downloads.slice(0, 15).map(d => {
    let status = 'загружено';
    let submenu;
    if (d.state === 'progressing') {
      status = d.total ? `${Math.round((d.received / d.total) * 100)}% из ${fmt(d.total)}` : `${fmt(d.received)}…`;
      submenu = [
        d.paused ? { label: 'Продолжить', click: () => downloadAction(d.id, 'resume') } : { label: 'Пауза', click: () => downloadAction(d.id, 'pause') },
        { label: 'Отменить загрузку', click: () => d.item?.cancel() },
      ];
      if (d.paused) status = `пауза, ${status}`;
    } else if (d.state === 'completed') {
      submenu = [
        { label: 'Открыть', click: () => shell.openPath(d.path) },
        { label: 'Показать в папке', click: () => shell.showItemInFolder(d.path) },
      ];
    } else {
      status = d.state === 'cancelled' ? 'отменено' : 'ошибка';
      submenu = [{ label: 'Удалить из списка', click: () => { downloads.splice(downloads.indexOf(d), 1); sendState(); } }];
    }
    return { label: escMenu(`${shorten(d.name, 50)} — ${status}`), submenu };
  });
  if (!items.length) items.push({ label: 'Загрузок пока нет', enabled: false });
  items.unshift({ label: 'Менеджер загрузок', accelerator: 'Ctrl+J', click: openDownloadsPage }, { type: 'separator' });
  items.push({ type: 'separator' }, { label: 'Открыть папку «Загрузки»', click: () => shell.openPath(app.getPath('downloads')) });
  return items;
}

// ───────────────────────────── Менеджер загрузок ─────────────────────────────
// Все загрузки на одной странице (glass://downloads): прогресс, скорость, пауза и продолжение,
// отмена, повтор, открыть файл или папку. Готовые загрузки помнятся после перезапуска.

const MAX_DOWNLOADS = 200;
let nextDownloadId = 1;

function loadDownloads() {
  const list = readJson('downloads.json', []);
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || typeof d.path !== 'string' || typeof d.name !== 'string') continue;
    downloads.push({
      id: nextDownloadId++, name: d.name, path: d.path, url: typeof d.url === 'string' ? d.url : '',
      state: ['completed', 'cancelled'].includes(d.state) ? d.state : 'interrupted',
      received: Number(d.received) || 0, total: Number(d.total) || 0, time: Number(d.time) || 0, item: null,
    });
    if (downloads.length >= MAX_DOWNLOADS) break;
  }
}

function saveDownloads() {
  saveLater('downloads.json', downloads
    .filter(d => d.state !== 'progressing' && !d.incognito)
    .map(({ name, path: p, url, state, received, total, time }) => ({ name, path: p, url, state, received, total, time })));
}

function openDownloadsPage() {
  const open = tabs.find(t => isDownloadsUrl(t.pendingUrl || (t.wc.isDestroyed() ? '' : t.wc.getURL())));
  if (open) activateTab(open.id);
  else createTab(DOWNLOADS_URL, { title: 'Загрузки', index: tabs.findIndex(t => t.id === activeId) + 1 });
}

function downloadsState() {
  return { palette: palette(), items: downloadItemsState() };
}

function downloadItemsState() {
  return downloads.map(d => ({
    id: d.id, name: d.name, url: d.url || '', state: d.state, paused: !!d.paused, received: d.received || 0,
    total: d.total || 0, speed: Math.round(d.speed || 0), time: d.time || 0, canResume: !!d.item?.canResume(),
    exists: d.state === 'completed' ? fs.existsSync(d.path) : false, incognito: !!d.incognito,
  }));
}

let downloadsTimer = null;
function notifyDownloadsPages() {
  if (downloadsTimer) return;
  downloadsTimer = setTimeout(() => {
    downloadsTimer = null;
    const pages = tabs.filter(t => !t.pendingUrl && !t.wc.isDestroyed() && isDownloadsUrl(t.wc.getURL()));
    if (!pages.length) return;
    const st = downloadsState();
    pages.forEach(t => t.wc.send('downloads:changed', st));
  }, 250);
}

function downloadAction(id, action) {
  const d = downloads.find(x => x.id === id);
  if (!d) return false;
  switch (action) {
    case 'pause': if (d.item && !d.item.isPaused()) { d.item.pause(); d.paused = true; d.speed = 0; } break;
    case 'resume': if (d.item && d.item.canResume()) { d.item.resume(); d.paused = false; } break;
    case 'cancel': d.item?.cancel(); break;
    case 'open': if (d.state === 'completed') shell.openPath(d.path); break;
    case 'show': if (fs.existsSync(d.path)) shell.showItemInFolder(d.path); else shell.openPath(path.dirname(d.path)); break;
    case 'retry': {
      if (!/^https?:/i.test(d.url || '')) return false;
      const ses = d.incognito ? incognitoSession() : session.defaultSession;
      downloads.splice(downloads.indexOf(d), 1);
      ses.downloadURL(d.url);
      break;
    }
    case 'remove': if (d.state !== 'progressing') downloads.splice(downloads.indexOf(d), 1); break;
    case 'copy-link': if (d.url) clipboard.writeText(d.url); break;
    default: return false;
  }
  saveDownloads();
  sendState();
  return true;
}

const fromDownloadsPage = e => { try { return isDownloadsUrl(e.senderFrame?.url); } catch { return false; } };
ipcMain.handle('downloads:get', e => (fromDownloadsPage(e) ? downloadsState() : null));
ipcMain.handle('downloads:act', (e, id, action) => (fromDownloadsPage(e) ? downloadAction(Number(id), String(action)) : false));
ipcMain.handle('downloads:clear', e => {
  if (!fromDownloadsPage(e)) return false;
  for (let i = downloads.length - 1; i >= 0; i--) if (downloads[i].state !== 'progressing') downloads.splice(i, 1);
  saveDownloads();
  sendState();
  return true;
});
ipcMain.handle('downloads:folder', e => { if (fromDownloadsPage(e)) shell.openPath(app.getPath('downloads')); return true; });

// ───────────────────────────── Профили: переключение и управление ─────────────────────────────

const activeProfile = () => profiles.list.find(p => p.id === ACTIVE_PROFILE) || profiles.list[0];
const profileHex = c => (PROFILE_COLORS.find(([id]) => id === c) || PROFILE_COLORS[0])[2];
const profileBadge = p => ({ name: p.name, initial: (p.name.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase(), hex: profileHex(p.color) });

function profilesState() {
  return {
    palette: palette(),
    max: MAX_PROFILES,
    picker: profiles.picker,
    colors: PROFILE_COLORS.map(([id, name, hex]) => ({ id, name, hex })),
    list: profiles.list.map(p => ({
      id: p.id, name: p.name, color: p.color, ...profileBadge(p),
      current: p.id === ACTIVE_PROFILE, isDefault: p.id === DEFAULT_PROFILE,
    })),
  };
}

function profilesChanged() {
  saveProfiles();
  updateJumpList();
  sendState();
  const st = profilesState();
  tabs.filter(t => !t.pendingUrl && !t.wc.isDestroyed() && isProfilesUrl(t.wc.getURL()))
    .forEach(t => t.wc.send('profiles:changed', st));
}

function openProfilesPage(hash = '') {
  const open = tabs.find(t => isProfilesUrl(t.pendingUrl || (t.wc.isDestroyed() ? '' : t.wc.getURL())));
  if (open) {
    activateTab(open.id, true);
    if (hash && !open.pendingUrl) open.wc.send('profiles:new');
  } else createTab(PROFILES_URL + hash, { title: 'Профили', index: tabs.findIndex(t => t.id === activeId) + 1 });
}

function profileMenuItems() {
  return [
    ...profiles.list.map(p => ({
      label: escMenu(p.name), type: 'radio', checked: p.id === ACTIVE_PROFILE,
      click: () => { if (p.id !== ACTIVE_PROFILE) switchProfile(p.id); },
    })),
    { type: 'separator' },
    { label: 'Добавить профиль…', enabled: profiles.list.length < MAX_PROFILES, click: () => openProfilesPage('#new') },
    { label: 'Управление профилями…', click: () => openProfilesPage() },
  ];
}

/** Открывает браузер в другом профиле: сохраняет вкладки этого профиля и перезапускается. */
async function switchProfile(id) {
  if (id === ACTIVE_PROFILE || !profiles.list.some(p => p.id === id)) return false;
  if (tabs.some(t => t.incognito)
    && !(await confirm('Закрыть вкладки инкогнито?', 'Браузер перезапустится в другом профиле, и вкладки инкогнито закроются.'))) return false;
  profiles.current = id;
  markSelfRelaunch();
  saveAll();
  if (updater && updateState.state === 'ready') {   // обновление уже скачано: ставим его и открываемся в новом профиле
    setImmediate(() => updater.quitAndInstall(false, true));
    return true;
  }
  app.relaunch({ args: process.argv.slice(1).filter(a => !/^https?:\/\//i.test(a) && !a.startsWith(PROFILE_ARG)) });
  app.quit();
  return true;
}

function addProfile(name, color) {
  name = profileName(name);
  if (!name || profiles.list.length >= MAX_PROFILES) return null;
  let id;
  do id = Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, '') || 'p';
  while (id === DEFAULT_PROFILE || profiles.list.some(p => p.id === id) || profiles.trash.includes(id));
  profiles.list.push({ id, name, color: profileColor(color) });
  profilesChanged();
  return id;
}

function updateProfile(id, name, color) {
  const p = profiles.list.find(x => x.id === id);
  name = profileName(name);
  if (!p || !name) return false;
  p.name = name;
  p.color = profileColor(color);
  profilesChanged();
  return true;
}

function removeProfileFolder(id) {
  try {
    fs.rmSync(profileDir(id), { recursive: true, force: true, maxRetries: 3 });
    return !fs.existsSync(profileDir(id));
  } catch { return false; }
}

/** Удаляет профиль вместе с его входами на сайты, закладками и историей. Открытый и основной удалить нельзя. */
async function deleteProfile(id) {
  const p = profiles.list.find(x => x.id === id);
  if (!p || id === DEFAULT_PROFILE || id === ACTIVE_PROFILE) return false;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Удалить', 'Отмена'], defaultId: 1, cancelId: 1, title: APP_NAME,
    message: `Удалить профиль «${p.name}»?`,
    detail: 'Входы на сайты, закладки, история и вкладки этого профиля будут стёрты. Отменить это нельзя.',
  });
  if (response !== 0 || !profiles.list.includes(p)) return false;
  profiles.list.splice(profiles.list.indexOf(p), 1);
  if (!removeProfileFolder(id)) profiles.trash.push(id);   // файл занят — сотрём при следующем запуске
  profilesChanged();
  return true;
}

function emptyProfileTrash() {
  if (!profiles.trash.length) return;
  profiles.trash = profiles.trash.filter(id => id === ACTIVE_PROFILE || profiles.list.some(p => p.id === id) ? false : !removeProfileFolder(id));
  saveProfiles();
}

// ───── Панель задач Windows: значок профиля и профили в меню значка ─────

function setProfileOverlay(dataUrl) {
  if (!win || process.platform !== 'win32' || typeof win.setOverlayIcon !== 'function') return;
  try {
    if (profiles.list.length < 2 || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 200000) {
      win.setOverlayIcon(null, '');
      return;
    }
    const img = nativeImage.createFromDataURL(dataUrl);
    win.setOverlayIcon(img.isEmpty() ? null : img, img.isEmpty() ? '' : `Профиль: ${activeProfile().name}`);
  } catch { /* значок не обязателен */ }
}

function updateJumpList() {
  if (process.platform !== 'win32') return;
  try {
    // Пока профиль один, меню значка не меняем
    const tasks = profiles.list.length < 2 ? [] : profiles.list.map(p => ({
      program: process.execPath,
      arguments: `${app.isPackaged ? '' : `"${app.getAppPath()}" `}${PROFILE_ARG}${p.id}`,
      title: p.id === ACTIVE_PROFILE ? `${p.name} (открыт)` : p.name,
      description: `Открыть Glassbrowser в профиле «${p.name}»`,
      iconPath: process.execPath,
      iconIndex: 0,
    }));
    app.setUserTasks(tasks);
  } catch { /* меню значка недоступно */ }
}

// ───── Панель инструментов: какие кнопки видны и в каком порядке (у каждого профиля своя) ─────

const TOOLBAR_BUTTONS = [
  ['back', 'Назад'], ['forward', 'Вперёд'], ['reload', 'Обновить'], ['home', 'Домашняя страница'],
  ['address', 'Адресная строка'], ['shot', 'Снимок страницы'], ['split', 'Параллельный просмотр'], ['downloads', 'Загрузки'],
];
const TOOLBAR_ADDRESS_ICONS = [
  ['shield', 'Блокировка рекламы'], ['reader', 'Режим чтения'], ['speak', 'Читать вслух'],
  ['translate', 'Перевод'], ['pip', 'Видео в маленьком окне'], ['star', 'Добавить в закладки'],
];
const TOOLBAR_DEFAULT = { order: TOOLBAR_BUTTONS.map(([id]) => id), hidden: [], bookmarksBar: true };
let toolbar = { ...TOOLBAR_DEFAULT };

function normalizeToolbar(t) {
  const ids = TOOLBAR_BUTTONS.map(([id]) => id);
  const order = (Array.isArray(t?.order) ? t.order : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i);
  for (const id of ids) if (!order.includes(id)) order.splice(Math.min(ids.indexOf(id), order.length), 0, id);
  const hideable = [...ids.filter(id => id !== 'address'), ...TOOLBAR_ADDRESS_ICONS.map(([id]) => id)];
  const hidden = (Array.isArray(t?.hidden) ? t.hidden : []).filter((id, i, a) => hideable.includes(id) && a.indexOf(id) === i);
  return { order, hidden, bookmarksBar: t?.bookmarksBar !== false };
}

function toolbarView() {
  return {
    ...toolbar,
    buttons: TOOLBAR_BUTTONS.map(([id, label]) => ({ id, label })),
    addressIcons: TOOLBAR_ADDRESS_ICONS.map(([id, label]) => ({ id, label })),
    isDefault: JSON.stringify(toolbar) === JSON.stringify(normalizeToolbar(TOOLBAR_DEFAULT)),
  };
}

function setToolbar(next) {
  const before = toolbar.bookmarksBar;
  toolbar = normalizeToolbar(next);
  saveLater('toolbar.json', toolbar, 300);
  chromeSend('toolbar', toolbarView());
  if (before !== toolbar.bookmarksBar) layout();
  notifyStylePages();
}

function toolbarMenuItems() {
  return [
    { label: 'Показывать панель закладок', type: 'checkbox', checked: toolbar.bookmarksBar, click: () => setToolbar({ ...toolbar, bookmarksBar: !toolbar.bookmarksBar }) },
    { label: 'Настроить панель инструментов…', click: () => openStylePage('#toolbar') },
    { label: 'Вернуть как было', enabled: !toolbarView().isDefault, click: () => setToolbar(TOOLBAR_DEFAULT) },
  ];
}

const fromProfilesPage = e => { try { return isProfilesUrl(e.senderFrame?.url); } catch { return false; } };
ipcMain.handle('profiles:get', e => (fromProfilesPage(e) ? profilesState() : null));
ipcMain.handle('profiles:switch', (e, id) => (fromProfilesPage(e) ? switchProfile(String(id)) : false));
ipcMain.handle('profiles:add', (e, name, color, open) => {
  if (!fromProfilesPage(e)) return null;
  const id = addProfile(name, String(color));
  if (id && open) setImmediate(() => switchProfile(id));
  return id;
});
ipcMain.handle('profiles:update', (e, id, name, color) => (fromProfilesPage(e) ? updateProfile(String(id), name, String(color)) : false));
ipcMain.handle('profiles:delete', (e, id) => (fromProfilesPage(e) ? deleteProfile(String(id)) : false));
ipcMain.handle('profiles:set-picker', (e, on) => (fromProfilesPage(e) ? setPickerShown(on) : null));

// ───────────────────────────── Меню ─────────────────────────────

function popup(template, x, y) {
  const opts = { window: win };
  if (Number.isFinite(x) && Number.isFinite(y)) Object.assign(opts, { x: Math.round(x), y: Math.round(y) });
  Menu.buildFromTemplate(template).popup(opts);
}

async function confirm(message, detail) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Да', 'Отмена'], defaultId: 0, cancelId: 1, title: APP_NAME, message, detail,
  });
  return response === 0;
}

function mainMenuTemplate() {
  const t = activeTab();
  const z = t ? Math.round(t.wc.getZoomFactor() * 100) : 100;
  return [
    { label: 'Новая вкладка', accelerator: 'Ctrl+T', click: newTabFocused },
    { label: 'Новая вкладка инкогнито', accelerator: 'Ctrl+Shift+N', click: newIncognitoTab },
    { label: `Профиль: ${escMenu(activeProfile().name)}`, submenu: profileMenuItems() },
    { label: 'Восстановить закрытую вкладку', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: reopenClosedTab },
    { type: 'separator' },
    { label: 'История', accelerator: 'Ctrl+H', submenu: historyItems() },
    { label: 'Загрузки', accelerator: 'Ctrl+J', submenu: downloadItems() },
    { type: 'separator' },
    {
      label: `Масштаб: ${z}%`, submenu: [
        { label: 'Увеличить', accelerator: 'Ctrl+=', click: () => zoom(activeTab(), 1) },
        { label: 'Уменьшить', accelerator: 'Ctrl+-', click: () => zoom(activeTab(), -1) },
        { label: 'Обычный (100%)', accelerator: 'Ctrl+0', click: () => zoom(activeTab(), 0) },
      ],
    },
    { label: 'Найти на странице…', accelerator: 'Ctrl+F', click: openFind },
    {
      label: 'Перевести на русский', type: 'checkbox', accelerator: 'Ctrl+Shift+Y',
      checked: !!activeTab() && isTranslatedUrl(activeTab().wc.getURL()), enabled: canTranslate(activeTab()), click: () => toggleTranslate(),
    },
    { label: 'QR-код страницы', enabled: !!activeTab() && isWebPage(displayUrl(activeTab())), click: () => showQr(activeTab()) },
    { label: 'Установить как приложение…', enabled: !!t && !t.pendingUrl && !t.incognito && isWebPage(t.wc.getURL()), click: () => installActivePage() },
    { label: 'Открыть в другом браузере', enabled: canOpenElsewhere(t), click: () => openElsewhere(activeTab()) },
    { label: 'Приложения сайтов', submenu: webapps.menuItems(win) },
    { label: 'Тёмные сайты', type: 'checkbox', accelerator: 'Ctrl+Shift+D', checked: darkSitesOn(), click: toggleDarkSites },
    ...(darkSitesOn() && activeTab() && isWebPage(activeTab().wc.getURL()) ? [{
      label: `Затемнять ${hostOf(activeTab().wc.getURL())}`, type: 'checkbox',
      checked: !darkSkipped(hostOf(activeTab().wc.getURL())), click: () => toggleDarkForSite(hostOf(activeTab().wc.getURL())),
    }] : []),
    {
      label: 'Выключить звук вкладки', type: 'checkbox', checked: !!activeTab() && !activeTab().wc.isDestroyed() && activeTab().wc.isAudioMuted(),
      enabled: !!activeTab(), click: () => toggleMute(),
    },
    { label: 'Параллельный просмотр', type: 'checkbox', accelerator: 'Ctrl+Shift+S', checked: splitShown(), enabled: !!activeTab(), click: toggleSplit },
    {
      label: 'Режим чтения', type: 'checkbox', accelerator: 'F9', checked: !!activeTab()?.reader,
      enabled: !!activeTab() && isWebPage(displayUrl(activeTab())), click: () => toggleReader(),
    },
    {
      label: 'Читать вслух', type: 'checkbox', accelerator: 'Ctrl+Shift+U', checked: !!activeTab()?.speaking,
      enabled: !!activeTab() && isWebPage(displayUrl(activeTab())), click: () => toggleSpeak(),
    },
    { label: 'Снимок страницы', submenu: screenshotMenuItems() },
    { label: pipMenuLabel(activeTab()), accelerator: 'Ctrl+Shift+P', enabled: canPip(activeTab()), click: () => togglePip() },
    { label: 'Печать…', accelerator: 'Ctrl+P', click: () => activeTab()?.wc.print() },
    { label: 'Во весь экран', accelerator: 'F11', click: () => setFullscreen(!fullscreen) },
    { label: 'Стиль…', click: () => openStylePage() },
    { label: 'Панель инструментов', submenu: toolbarMenuItems() },
    {
      label: 'Блокировка рекламы', type: 'checkbox', checked: settings.adblock !== false, click: toggleAdblock,
    },
    {
      label: 'Отклонять cookie автоматически', type: 'checkbox', checked: settings.cookieReject !== false,
      click: () => { settings.cookieReject = settings.cookieReject === false; writeJson('settings.json', settings); },
    },
    {
      label: 'Производительный режим', type: 'checkbox', checked: !!settings.performance, click: togglePerformance,
      toolTip: 'Без размытия и анимаций, фоновые вкладки выгружаются через 10 минут',
    },
    { type: 'separator' },
    { label: 'Очистить данные браузера…', click: clearBrowsingData },
    { label: 'Инструменты разработчика', accelerator: 'F12', click: () => activeTab()?.wc.openDevTools() },
    { label: updateState.state === 'ready' ? `Перезапустить и обновить до ${updateState.version}` : 'Проверить обновления', click: () => (updateState.state === 'ready' ? installUpdate() : checkForUpdates(true)) },
    { label: 'О программе', click: showAbout },
    { type: 'separator' },
    { label: 'Выход', click: () => win?.close() },
  ];
}

async function clearBrowsingData() {
  if (!(await confirm('Удалить историю, кэш и файлы cookie?', 'На сайтах придётся заново войти в аккаунт. Закладки сохранятся.'))) return;
  history = [];
  saveLater('history.json', history, 0);
  await session.defaultSession.clearStorageData();
  await session.defaultSession.clearCache();
  dialog.showMessageBox(win, { type: 'info', title: APP_NAME, message: 'Данные браузера очищены.' });
}

// ───────────────────────────── Инкогнито ─────────────────────────────

function newIncognitoTab() {
  createTab(START_URL + '#incognito', { incognito: true, title: 'Инкогнито' });
  focusAddress();
}

// ───────────────────────────── Отказ от cookie ─────────────────────────────

const COOKIE_SCRIPT = (() => {
  try { return fs.readFileSync(path.join(__dirname, 'ui', 'cookie-reject.js'), 'utf8'); } catch { return ''; }
})();

// ───────────────────────────── Режим чтения ─────────────────────────────
// Текст статьи без рекламы и лишнего — поверх страницы, в отдельном «мире» скриптов,
// куда у самой страницы нет доступа. Статью находит Readability (Mozilla), оформление —
// reader/reader-view.js (тот же файл, что в версии для Android).

const READER_WORLD = 1002;
const READER_MSG = '__glassreader__';
const READER_SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 32];
const READER_BGS = ['auto', 'light', 'sepia', 'dark'];
// Цвет акцента каждой цветовой темы (светлый и тёмный вариант) — для ссылок и кнопок в режиме чтения
const READER_ACCENTS = {
  default: ['#1a73e8', '#8ab4f8'], emerald: ['#0b8043', '#5ee08c'], ocean: ['#00788a', '#4fdcf2'],
  sunset: ['#c4480a', '#ff9d57'], rose: ['#c8105a', '#ff7fae'], graphite: ['#2a3038', '#d6dce4'],
  aero: ['#1a8fd8', '#5ccbff'],
  newyear: ['#c62828', '#ff7a7a'], miami: ['#d81b78', '#ff4fa3'], summer: ['#e8650a', '#ffb74d'],
  autumn: ['#c4501a', '#ffb26b'], spring: ['#d1477a', '#ff8fb8'], space: ['#5b4cdb', '#a493ff'],
};

const readerSource = name => { try { return fs.readFileSync(path.join(__dirname, 'reader', name), 'utf8'); } catch { return ''; } };
const READERABLE_SRC = readerSource('Readability-readerable.js');
const READER_OPEN_SRC = readerSource('Readability.js') + '\n;\n' + readerSource('reader-view.js');
const isWebPage = url => /^https?:/i.test(url || '');
// Google Документ: текст редактор рисует сам, режим чтения берёт его из простого вида документа
const GOOGLE_DOC_RE = /^https:\/\/docs\.google\.com\/document\/(u\/\d+\/)?d\/[A-Za-z0-9_-]{20,}/;
const isGoogleDoc = url => GOOGLE_DOC_RE.test(url || '');
// «Та же ли это страница» для режима чтения: адрес без части после #. У Google Документа —
// сам документ: редактор сам дописывает в адрес вкладку документа (?tab=…), это не новая страница.
const readerPage = url => {
  const m = String(url || '').match(GOOGLE_DOC_RE);
  return m ? m[0] : String(url || '').split('#')[0];
};

function readerPrefs() {
  const r = settings.reader || {};
  return {
    size: READER_SIZES.includes(r.size) ? r.size : 19,
    font: r.font === 'sans' ? 'sans' : 'serif',
    bg: READER_BGS.includes(r.bg) ? r.bg : 'auto',
  };
}

function readerOptions() {
  const [accent, accentDark] = READER_ACCENTS[palette()] || READER_ACCENTS.default;
  return { ...readerPrefs(), dark: nativeTheme.shouldUseDarkColors, accent, accentDark, mobile: false };
}

const runInReader = (tab, code, userGesture = false) => (tab.wc.isDestroyed()
  ? Promise.resolve(null)
  : tab.wc.executeJavaScriptInIsolatedWorld(READER_WORLD, [{ code }], userGesture).catch(() => null));

// Похожа ли страница на статью — тогда в адресной строке появляется кнопка режима чтения
async function checkReaderable(tab) {
  if (tab.pendingUrl || tab.wc.isDestroyed() || !isWebPage(tab.wc.getURL()) || !READERABLE_SRC) return;
  const url = tab.wc.getURL();
  if (isGoogleDoc(url)) {
    if (!tab.readerable) { tab.readerable = true; if (tab.id === activeId) sendState(); }
    return;
  }
  const code = `(function(){var module;${READERABLE_SRC}\n;return isProbablyReaderable(document,{minContentLength:140,minScore:20});})()`;
  const yes = await runInReader(tab, code);
  if (tab.wc.isDestroyed() || tab.wc.getURL() !== url) return;
  if (tab.readerable !== !!yes) { tab.readerable = !!yes; if (tab.id === activeId) sendState(); }
}

async function openReader(tab, extra = {}) {
  if (!tab || tab.pendingUrl || tab.wc.isDestroyed() || !isWebPage(tab.wc.getURL()) || tab.reader) return;
  const opts = { ...readerOptions(), ...(extra.speakAfter ? { speakAfter: true } : {}) };
  const code = `(function(){var module;${READER_OPEN_SRC}\n;return window.__glassReader.open(${JSON.stringify(opts)});})()`;
  const res = await runInReader(tab, code);
  tab.reader = !!(res && res.ok);
  if (tab.reader) tab.wc.focus();
  sendState();
}

function closeReader(tab) {
  if (!tab || !tab.reader) return;
  tab.reader = false;
  runInReader(tab, 'window.__glassReader ? window.__glassReader.close() : false');
  sendState();
}

function toggleReader(tab = activeTab()) {
  if (!tab) return;
  if (tab.reader) closeReader(tab);
  else openReader(tab);
}

// ───────────────────────────── Снимок страницы ─────────────────────────────
// Видимая часть или вся страница целиком сохраняется в PNG в папку «Загрузки»,
// попадает в список загрузок и копируется в буфер обмена.

const SHOT_MAX_PIXELS = 16000;   // больше этого по высоте Chromium снимок не делает
let shotBusy = false;

const canShoot = tab => !!tab && !tab.pendingUrl && !tab.wc.isDestroyed();

function shotFileName(tab) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  const title = shorten(String(tab.title || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim(), 60);
  return `Снимок ${stamp}${title ? ' — ' + title : ''}.png`;
}

// Вся страница: перед снимком страница прокручивается до конца, чтобы подгрузились
// блоки, которые сайт рисует только при прокрутке (см. fullshot.js)
async function takeScreenshot(fullPage = false, tab = activeTab()) {
  if (!canShoot(tab) || shotBusy) return;
  shotBusy = true;
  try {
    let image = null;
    let cut = false;
    if (fullPage) {
      chromeSend('shot-busy');
      try { ({ image, cut } = await fullshot.captureFullPage(tab.wc, SHOT_MAX_PIXELS)); } catch { image = null; }
      if (tab.wc.isDestroyed()) throw new Error('вкладка закрыта');
    }
    if (!image || image.isEmpty()) image = await tab.wc.capturePage();   // видимая часть или запасной вариант
    if (!image || image.isEmpty()) throw new Error('пустой снимок');

    const file = uniquePath(app.getPath('downloads'), shotFileName(tab));
    await fs.promises.writeFile(file, image.toPNG());
    let copied = false;   // буфер обмена — приятное дополнение, сбой в нём не мешает снимку
    try {
      if (typeof clipboard.writeImage === 'function') clipboard.writeImage(image);
      else clipboard.write({ image });
      copied = true;
    } catch { /* буфер обмена недоступен */ }

    const size = fs.statSync(file).size;
    downloads.unshift({ id: nextDownloadId++, name: path.basename(file), path: file, state: 'completed', received: size, total: size, item: null, time: Date.now() });
    if (downloads.length > MAX_DOWNLOADS) downloads.pop();
    saveDownloads();
    chromeSend('download-started');
    chromeSend('shot-done', { cut, copied });
    sendState();
  } catch (err) {
    chromeSend('shot-failed');
    dialog.showMessageBox(win, {
      type: 'warning', title: APP_NAME, message: 'Не удалось сделать снимок страницы.',
      detail: String(err?.message || err).slice(0, 300),
    });
  } finally {
    shotBusy = false;
  }
}

function screenshotMenuItems() {
  const ok = canShoot(activeTab());
  return [
    { label: 'Видимая часть', accelerator: 'F8', enabled: ok, click: () => takeScreenshot(false) },
    { label: 'Вся страница', accelerator: 'Shift+F8', enabled: ok, click: () => takeScreenshot(true) },
  ];
}

// ───────────────────────────── Видео в маленьком окне ─────────────────────────────
// «Картинка в картинке»: видео со страницы уходит в небольшое плавающее окно поверх
// остальных окон и продолжает играть, пока открыты другие вкладки или программы.
// Ищем видео во всех рамках страницы (встроенные плееры YouTube и других сайтов —
// это отдельные рамки) и выбираем то, что играет, или самое большое на экране.

let pipTabId = null;        // вкладка, чьё видео сейчас в маленьком окне
let pipTimer = null;

// Выполняется внутри страницы. mode: 'probe' — найти видео, 'enter' — открыть окно, 'exit' — закрыть.
const PIP_SCRIPT = mode => `(async () => {
  const mode = ${JSON.stringify(mode)};
  const inPip = !!document.pictureInPictureElement;
  if (mode === 'exit') { if (inPip) { try { await document.exitPictureInPicture(); } catch (e) {} } return { inPip: false }; }
  const vw = innerWidth, vh = innerHeight;
  let best = null, bestScore = 0;
  for (const v of document.querySelectorAll('video')) {
    const r = v.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const playing = !v.paused && !v.ended && v.readyState > 2;
    const ready = v.readyState > 0 || !!(v.currentSrc || v.src);
    if (!ready || (!playing && w * h < 2500)) continue;
    const score = (playing ? 1e8 : 0) + w * h + (v.muted ? 0 : 1);
    if (score > bestScore) { best = v; bestScore = score; }
  }
  if (mode === 'probe') return { inPip, score: document.pictureInPictureEnabled === false ? 0 : bestScore };
  if (!best) return { inPip, error: 'none' };
  try {
    best.removeAttribute('disablepictureinpicture');
    best.disablePictureInPicture = false;
    await best.requestPictureInPicture();
    return { inPip: true };
  } catch (e) { return { inPip, error: String(e && e.message || e) }; }
})()`;

const pipFrames = tab => {
  try { return tab.wc.mainFrame.framesInSubtree.filter(f => !f.isDestroyed?.()); } catch { return []; }
};

async function runPip(frame, mode) {
  try { return (await frame.executeJavaScript(PIP_SCRIPT(mode), true)) || {}; } catch { return {}; }
}

const canPip = tab => !!tab && !tab.pendingUrl && !tab.wc.isDestroyed() && isWebPage(tab.wc.getURL());

async function probePip(tab) {
  const results = await Promise.all(pipFrames(tab).map(async f => ({ f, ...(await runPip(f, 'probe')) })));
  return results;
}

// Есть ли на странице видео — от этого зависит, показывать ли кнопку в адресной строке
async function checkVideo(tab) {
  if (!canPip(tab)) { if (tab && tab.hasVideo) { tab.hasVideo = false; scheduleState(); } return; }
  const results = await probePip(tab);
  const has = results.some(r => r.score > 0 || r.inPip);
  if (has !== !!tab.hasVideo) { tab.hasVideo = has; scheduleState(); }
}

function setPipTab(id) {
  pipTabId = id;
  clearInterval(pipTimer);
  pipTimer = null;
  // Окно закрыли крестиком или кнопкой «Назад во вкладку» — узнаём об этом, проверяя страницу
  if (id != null) {
    pipTimer = setInterval(async () => {
      const t = tabs.find(x => x.id === pipTabId);
      if (!t || t.wc.isDestroyed()) { setPipTab(null); return; }
      const results = await probePip(t);
      if (!results.some(r => r.inPip)) setPipTab(null);
    }, 1500);
  }
  sendState();
}

async function exitPip() {
  const t = tabs.find(x => x.id === pipTabId);
  if (t && !t.wc.isDestroyed()) await Promise.all(pipFrames(t).map(f => runPip(f, 'exit')));
  setPipTab(null);
}

// Кнопка, меню, Ctrl+Shift+P: открыть видео текущей вкладки в маленьком окне или закрыть окно
async function togglePip(tab = activeTab(), frame = null) {
  if (pipTabId != null && pipTabId === tab?.id && !frame) { await exitPip(); return; }
  if (!canPip(tab)) return;
  let target = frame;
  if (!target) {
    const results = await probePip(tab);
    const best = results.filter(r => r.score > 0).sort((a, b) => b.score - a.score)[0];
    target = best?.f;
  }
  const res = target ? await runPip(target, 'enter') : { error: 'none' };
  if (res.inPip) {
    tab.hasVideo = true;
    setPipTab(tab.id);
    return;
  }
  chromeSend('pip-none', res.error === 'none' || !target);
  if (res.error && res.error !== 'none') {
    dialog.showMessageBox(win, {
      type: 'info', title: APP_NAME, message: 'Это видео не удалось открыть в маленьком окне.',
      detail: 'Попробуйте сначала запустить видео, а потом нажать кнопку ещё раз.',
    });
  }
}

const pipMenuLabel = tab => (pipTabId != null && pipTabId === tab?.id ? 'Закрыть маленькое окно с видео' : 'Видео в маленьком окне');

// Тема или цветовая тема поменялись — открытые статьи перекрашиваются сразу
function refreshReaders() {
  const code = `window.__glassReader && window.__glassReader.apply(${JSON.stringify(readerOptions())})`;
  for (const t of tabs) if (t.reader) runInReader(t, code);
  const speak = `window.__glassSpeak && window.__glassSpeak.apply(${JSON.stringify(speakOptions())})`;
  for (const t of tabs) if (t.speaking) runInReader(t, speak);
}

// Кнопки на панели режима чтения (размер, шрифт, фон, «закрыть») сообщают о себе через консоль
function onReaderMessage(tab, text) {
  if (!tab.reader) return;
  let msg;
  try { msg = JSON.parse(text.slice(READER_MSG.length)); } catch { return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'close') { tab.reader = false; sendState(); return; }
  if (msg.type === 'speak') { if (tab.speaking) toggleSpeakPause(tab); else startSpeak(tab); return; }
  if (msg.type !== 'prefs') return;
  const cur = readerPrefs();
  settings.reader = {
    size: READER_SIZES.includes(msg.size) ? msg.size : cur.size,
    font: msg.font === 'sans' || msg.font === 'serif' ? msg.font : cur.font,
    bg: READER_BGS.includes(msg.bg) ? msg.bg : cur.bg,
  };
  saveLater('settings.json', settings);
  // Другие вкладки в режиме чтения получают те же настройки
  const code = `window.__glassReader && window.__glassReader.apply(${JSON.stringify(readerOptions())})`;
  for (const t of tabs) if (t.reader && t !== tab) runInReader(t, code);
}

// ───────────────────────────── Чтение вслух ─────────────────────────────
// Голосом, установленным в Windows (speechSynthesis), в том же «мире» скриптов, что и режим чтения.
// Текст, подсветка абзаца и панель с паузой и скоростью — reader/speak.js (тот же файл, что для Android).
// В режиме чтения читается статья, иначе — основной текст страницы.

const SPEAK_MSG = '__glassspeak__';
const SPEAK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SPEAK_SRC = readerSource('speak.js');

const speakRate = () => (SPEAK_RATES.includes(settings.speakRate) ? settings.speakRate : 1);

function speakOptions() {
  const [accent, accentDark] = READER_ACCENTS[palette()] || READER_ACCENTS.default;
  return { engine: 'web', rate: speakRate(), dark: nativeTheme.shouldUseDarkColors, accent, accentDark, mobile: false };
}

async function startSpeak(tab = activeTab()) {
  if (!tab || tab.pendingUrl || tab.wc.isDestroyed() || !isWebPage(tab.wc.getURL()) || !SPEAK_SRC) return;
  // Google Документ читается вслух из режима чтения: сначала открываем его, он сам попросит начать чтение
  if (isGoogleDoc(tab.wc.getURL()) && !tab.reader) { openReader(tab, { speakAfter: true }); return; }
  // Голос можно включить только «по нажатию» — для страницы это нажатие пользователя
  const code = `(function(){${SPEAK_SRC}\n;return window.__glassSpeak.start(${JSON.stringify(speakOptions())});})()`;
  const res = await runInReader(tab, code, true);
  tab.speaking = !!(res && res.ok);
  if (tab.id === activeId) sendState();
}

function stopSpeak(tab) {
  if (!tab) return;
  tab.speaking = false;
  runInReader(tab, 'window.__glassSpeak ? window.__glassSpeak.stop() : false');
  if (tab.id === activeId) sendState();
}

function toggleSpeakPause(tab) {
  runInReader(tab, 'window.__glassSpeak ? window.__glassSpeak.toggle() : false', true);
}

function toggleSpeak(tab = activeTab()) {
  if (!tab) return;
  if (tab.speaking) stopSpeak(tab);
  else startSpeak(tab);
}

// Панель чтения вслух сообщает о себе через консоль: пауза, остановка, выбранная скорость
function onSpeakMessage(tab, text) {
  let msg;
  try { msg = JSON.parse(text.slice(SPEAK_MSG.length)); } catch { return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'state') {
    const on = msg.state === 'playing' || msg.state === 'paused';
    if (tab.speaking !== on) { tab.speaking = on; if (tab.id === activeId) sendState(); }
  } else if (msg.type === 'rate' && SPEAK_RATES.includes(msg.rate)) {
    settings.speakRate = msg.rate;
    saveLater('settings.json', settings);
  }
}

// ───────────────────────────── Блокировка рекламы ─────────────────────────────
// Списки EasyList, EasyPrivacy и «раздражители» (в том числе баннеры cookie) от Ghostery.
// Скачиваются при первом запуске, хранятся на диске и обновляются раз в неделю.

let blocker = null;
// ───────────────────────────── Тёмные сайты ─────────────────────────────
// Светлые страницы становятся тёмными (уже тёмные не трогаем). Можно выключить для отдельного сайта.

const DARK_SRC = readerSource('dark-sites.js');
const darkSitesOn = () => !!settings.darkSites;
const darkSkipped = host => (settings.darkSitesOff || []).includes(host);

function applyDark(tab, recheck = false) {
  if (!tab || tab.wc.isDestroyed() || !isWebPage(tab.wc.getURL())) return;
  const on = darkSitesOn() && !darkSkipped(hostOf(tab.wc.getURL()));
  if (!on && !tab.darkApplied) return;
  tab.wc.executeJavaScriptInIsolatedWorld(1004, [{ code: `${DARK_SRC}\n;window.__gbDark(${on}, ${recheck});` }])
    .then(r => { tab.darkApplied = r === 'on'; })
    .catch(() => {});
}

function toggleDarkSites() {
  settings.darkSites = !darkSitesOn();
  tabs.forEach(t => applyDark(t));
  webapps.refreshDark();
  notifyStylePages();
  saveAll();
}

function toggleDarkForSite(host) {
  if (!host) return;
  const list = new Set(settings.darkSitesOff || []);
  if (list.has(host)) list.delete(host); else list.add(host);
  settings.darkSitesOff = [...list];
  tabs.filter(t => hostOf(t.wc.isDestroyed() ? '' : t.wc.getURL()) === host).forEach(t => applyDark(t));
  webapps.refreshDark();
  saveAll();
}

// ───────────────────────────── Перевод страницы ─────────────────────────────
// Бесплатно и без ключей: страница открывается через веб-переводчик Google
// (translate.google.com → адрес вида сайт.translate.goog). Ссылки на переведённой
// странице тоже ведут на перевод. Страницы, где нужен вход в аккаунт, так не переводятся:
// переводчик открывает их без ваших cookie.

const TRANSLATE_SUFFIX = '.translate.goog';

function isTranslatedUrl(u) {
  try { return new URL(u).hostname.endsWith(TRANSLATE_SUFFIX); } catch { return false; }
}

// сайт-ru.translate.goog → сайт.ru: в имени точки стали «-», а настоящие дефисы — «--»
function originalUrl(u) {
  try {
    const url = new URL(u);
    if (!url.hostname.endsWith(TRANSLATE_SUFFIX)) return u;
    const host = url.hostname.slice(0, -TRANSLATE_SUFFIX.length)
      .replace(/--/g, '\u0000').replace(/-/g, '.').replace(/\u0000/g, '-');
    const scheme = url.searchParams.get('_x_tr_sch') || 'https';
    for (const k of [...url.searchParams.keys()]) if (k.startsWith('_x_tr_')) url.searchParams.delete(k);
    const q = url.searchParams.toString();
    return `${scheme}://${host}${url.port ? ':' + url.port : ''}${url.pathname}${q ? '?' + q : ''}${url.hash}`;
  } catch { return u; }
}

const translateUrl = u => `https://translate.google.com/translate?sl=auto&tl=ru&hl=ru&u=${encodeURIComponent(u)}`;

function canTranslate(tab) {
  if (!tab || tab.pendingUrl || tab.wc.isDestroyed()) return false;
  const u = tab.wc.getURL();
  if (isTranslatedUrl(u)) return true;
  // Сайты на своих адресах (localhost, сеть дома) переводчик открыть не сможет
  return isWebPage(u) && !/^https?:\/\/(localhost|127\.|10\.|192\.168\.|\[)/i.test(u);
}

function toggleTranslate(tab = activeTab()) {
  if (!canTranslate(tab)) return;
  const u = tab.wc.getURL();
  if (tab.reader) closeReader(tab);
  loadInTab(tab, isTranslatedUrl(u) ? originalUrl(u) : translateUrl(u));
}

// Язык страницы — чтобы показать кнопку перевода только у нерусских страниц
async function checkPageLanguage(tab) {
  tab.pageLang = '';
  if (tab.wc.isDestroyed() || !isWebPage(tab.wc.getURL()) || isTranslatedUrl(tab.wc.getURL())) { sendState(); return; }
  try {
    tab.pageLang = String(await tab.wc.executeJavaScriptInIsolatedWorld(1003, [{
      code: "(document.documentElement.lang || (document.querySelector('meta[http-equiv=\"content-language\" i]') || {}).content || '').trim().toLowerCase()",
    }]) || '').slice(0, 20);
  } catch { tab.pageLang = ''; }
  sendState();
}

const foreignLang = lang => !!lang && !/^(ru|und|x-)/.test(lang);

// ───────────────────────────── QR-код страницы ─────────────────────────────

let qrWin = null;
let qrData = null;

function qrImage(url, scale = 8) {
  const bmp = qr.toBitmap(qr.encode(url), scale);
  return nativeImage.createFromBitmap(bmp.data, { width: bmp.width, height: bmp.height });
}

function showQr(tab = activeTab()) {
  const url = tab && displayUrl(tab);
  if (!isWebPage(url)) return;
  let image;
  try { image = qrImage(url); } catch { dialog.showMessageBox(win, { type: 'info', message: 'Адрес слишком длинный для QR-кода' }); return; }
  qrData = { url, title: tab.title || hostOf(url), host: hostOf(url), image };
  if (qrWin && !qrWin.isDestroyed()) { qrWin.webContents.reload(); qrWin.focus(); return; }
  qrWin = new BrowserWindow({
    parent: win, modal: true, width: 380, height: 540, resizable: false, minimizable: false, maximizable: false,
    title: 'QR-код страницы', icon: path.join(__dirname, 'ui', 'icon.png'), autoHideMenuBar: true, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'qr-preload.js'), contextIsolation: true, sandbox: true },
  });
  qrWin.setMenu(null);
  qrWin.loadFile(path.join(__dirname, 'ui', 'qr.html'));
  qrWin.once('ready-to-show', () => qrWin?.show());
  qrWin.on('closed', () => { qrWin = null; qrData = null; });
  qrWin.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); qrWin?.close(); } });
}

const fromQrWindow = e => !!qrWin && !qrWin.isDestroyed() && e.sender === qrWin.webContents;

ipcMain.handle('qr:get', e => {
  if (!fromQrWindow(e) || !qrData) return null;
  const dark = nativeTheme.shouldUseDarkColors;
  return {
    url: qrData.url, title: qrData.title, image: qrData.image.toDataURL(),
    palette: palette(), dark, accent: (READER_ACCENTS[palette()] || READER_ACCENTS.default)[dark ? 1 : 0],
  };
});

ipcMain.handle('qr:action', async (e, action) => {
  if (!fromQrWindow(e) || !qrData) return false;
  switch (action) {
    case 'copy-link': clipboard.writeText(qrData.url); return true;
    case 'copy-image': clipboard.writeImage(qrData.image); return true;
    case 'save': {
      const name = `qr-${(qrData.host || 'page').replace(/[^\w.-]+/g, '_')}.png`;
      const r = await dialog.showSaveDialog(qrWin, {
        title: 'Сохранить QR-код', defaultPath: path.join(app.getPath('downloads'), name),
        filters: [{ name: 'Картинка PNG', extensions: ['png'] }],
      });
      if (r.canceled || !r.filePath) return false;
      try { fs.writeFileSync(r.filePath, qrImage(qrData.url, 12).toPNG()); return true; } catch { return false; }
    }
    case 'close': qrWin?.close(); return true;
  }
  return false;
});

const blockedOnPage = new Map();       // webContents.id → сколько заблокировано на текущей странице

const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const allowFilter = host => `@@||${host}^$document`;

async function setupAdblock() {
  let ElectronBlocker;
  try { ({ ElectronBlocker } = require('@ghostery/adblocker-electron')); } catch { return; }
  const cache = dataPath('adblock-engine.bin');
  try {
    if (Date.now() - fs.statSync(cache).mtimeMs > 7 * 24 * 60 * 60 * 1000) fs.rmSync(cache);
  } catch { /* кэша ещё нет */ }
  try {
    blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
  } catch {
    return;                                    // нет интернета при первом запуске — попробуем в следующий раз
  }
  const allowed = (settings.adblockAllow || []).map(allowFilter);
  if (allowed.length) blocker.updateFromDiff({ added: allowed });
  blocker.on('request-blocked', request => {
    const id = request.tabId;
    blockedOnPage.set(id, (blockedOnPage.get(id) || 0) + 1);
    settings.adblockTotal = (settings.adblockTotal || 0) + 1;
    scheduleState();
  });
  applyAdblock();
}

function applyAdblock() {
  if (!blocker) return;
  for (const ses of [session.defaultSession, incognitoSession()]) {
    try {
      if (settings.adblock !== false) blocker.enableBlockingInSession(ses);
      else blocker.disableBlockingInSession(ses);
    } catch { /* уже включено или выключено */ }
  }
  sendState();
}

function toggleAdblock() {
  settings.adblock = settings.adblock === false;
  writeJson('settings.json', settings);
  applyAdblock();
  activeTab()?.wc.reload();
}

function shieldState(t) {
  const url = t ? displayUrl(t) : '';
  const host = /^https?:/i.test(url) ? hostOf(url) : '';
  return {
    on: settings.adblock !== false && !!blocker,
    ready: !!blocker,
    host,
    allowed: !!host && (settings.adblockAllow || []).includes(host),
    count: t ? blockedOnPage.get(t.wc.id) || 0 : 0,
  };
}

function toggleSiteAllowed(host) {
  if (!host) return;
  const list = settings.adblockAllow || (settings.adblockAllow = []);
  const i = list.indexOf(host);
  if (i >= 0) { list.splice(i, 1); blocker?.updateFromDiff({ removed: [allowFilter(host)] }); }
  else { list.push(host); blocker?.updateFromDiff({ added: [allowFilter(host)] }); }
  writeJson('settings.json', settings);
  activeTab()?.wc.reload();
}

function showShieldMenu(x, y) {
  const st = shieldState(activeTab());
  const items = [];
  if (!st.ready) items.push({ label: settings.adblock === false ? 'Блокировка выключена' : 'Списки блокировки загружаются…', enabled: false });
  else {
    items.push({ label: `Заблокировано на странице: ${st.count}`, enabled: false });
    items.push({ label: `Всего заблокировано: ${(settings.adblockTotal || 0).toLocaleString('ru-RU')}`, enabled: false });
  }
  items.push({ type: 'separator' });
  if (st.host) items.push({
    label: `Блокировать на ${st.host}`, type: 'checkbox', checked: !st.allowed,
    enabled: settings.adblock !== false, click: () => toggleSiteAllowed(st.host),
  });
  items.push({ label: 'Блокировка рекламы везде', type: 'checkbox', checked: settings.adblock !== false, click: toggleAdblock });
  items.push({
    label: 'Отклонять cookie автоматически', type: 'checkbox', checked: settings.cookieReject !== false,
    click: () => { settings.cookieReject = settings.cookieReject === false; writeJson('settings.json', settings); },
  });
  popup(items, x, y);
}

// ───────────────────────────── Обновления ─────────────────────────────
// Новая версия скачивается в фоне с GitHub. Когда готова — уведомление и кнопка «Обновить».
// Если её не нажать, обновление тихо установится при закрытии браузера.

let updater = null;
let updateState = { state: 'idle' };   // idle | checking | downloading | ready
let manualCheck = false;

function setupUpdater() {
  if (!app.isPackaged) return;            // при разработке не проверяем
  try { ({ autoUpdater: updater } = require('electron-updater')); } catch { return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  // Обновления только из обычных выпусков (latest.yml). Бета-версия обновится сама, когда выйдет обычная, и не откатится назад.
  updater.channel = 'latest';
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.on('update-available', info => { updateState = { state: 'downloading', version: info.version, percent: 0 }; sendState(); });
  updater.on('download-progress', p => { updateState.percent = Math.round(p.percent || 0); scheduleState(); });
  updater.on('update-not-available', () => {
    updateState = { state: 'idle' };
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: APP_NAME, message: `У вас последняя версия: ${app.getVersion()}.` });
    manualCheck = false;
  });
  updater.on('update-downloaded', info => {
    updateState = { state: 'ready', version: info.version };
    sendState();
    try {
      const n = new Notification({ title: APP_NAME, body: `Версия ${info.version} загружена. Нажмите, чтобы перезапустить и обновиться.`, icon: path.join(__dirname, 'ui', 'icon.png') });
      n.on('click', installUpdate);
      n.show();
    } catch { /* уведомления недоступны */ }
    if (win) win.flashFrame(true);
  });
  updater.on('error', err => {
    if (updateState.state !== 'ready') updateState = { state: 'idle' };
    if (manualCheck) dialog.showMessageBox(win, { type: 'warning', title: APP_NAME, message: 'Не удалось проверить обновления.', detail: String(err?.message || err).slice(0, 300) });
    manualCheck = false;
    sendState();
  });
  setTimeout(() => checkForUpdates(false), 15 * 1000);
  setInterval(() => checkForUpdates(false), 4 * 60 * 60 * 1000);
}

function checkForUpdates(manual) {
  if (!updater) {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: APP_NAME, message: 'Проверка обновлений работает только в установленной версии.' });
    return;
  }
  if (updateState.state === 'downloading') {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: APP_NAME, message: `Загружается версия ${updateState.version}: ${updateState.percent || 0}%.` });
    return;
  }
  manualCheck = manual;
  updater.checkForUpdates().catch(() => {});
}

function installUpdate() {
  if (!updater || updateState.state !== 'ready') return;
  saveAll();
  markSelfRelaunch();
  setImmediate(() => updater.quitAndInstall(false, true));   // установить и сразу запустить новую версию
}

function showAbout() {
  dialog.showMessageBox(win, {
    type: 'info', title: APP_NAME, message: `${APP_NAME} ${app.getVersion()}${BETA ? ' — бета (в разработке)' : ''}`,
    detail: `${BETA ? 'Тестовая версия: в ней могут быть ошибки. Когда выйдет обычная версия, она установится сама.\n\n' : ''}Made by Arlan and claude.ai\n\nДвижок: Chromium ${process.versions.chrome}\nДанные хранятся в:\n${app.getPath('userData')}`,
  });
}

function showContextMenu(tab, p) {
  const wc = tab.wc;
  const nextIndex = () => tabs.indexOf(tab) + 1;
  const items = [];
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };
  const selection = (p.selectionText || '').trim();

  if (p.misspelledWord) {
    p.dictionarySuggestions.slice(0, 5).forEach(s => items.push({ label: escMenu(s), click: () => wc.replaceMisspelling(s) }));
    items.push({ label: 'Добавить в словарь', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
    sep();
  }
  if (p.linkURL) {
    items.push(
      { label: 'Открыть ссылку в новой вкладке', click: () => createTab(p.linkURL, { activate: false, index: nextIndex() }) },
      { label: 'Открыть ссылку рядом', click: () => openLinkBeside(tab, p.linkURL) },
      { label: 'Копировать адрес ссылки', click: () => clipboard.writeText(p.linkURL) },
      { label: 'Открыть ссылку в другом браузере', enabled: external.isWeb(p.linkURL), click: () => external.openInOtherBrowser(p.linkURL) },
    );
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push(
      { label: 'Открыть изображение в новой вкладке', click: () => createTab(p.srcURL, { activate: false, index: nextIndex() }) },
      { label: 'Сохранить изображение', click: () => wc.downloadURL(p.srcURL) },
      { label: 'Копировать изображение', click: () => wc.copyImageAt(p.x, p.y) },
      { label: 'Копировать адрес изображения', click: () => clipboard.writeText(p.srcURL) },
    );
    sep();
  }
  if (p.mediaType === 'video') {
    items.push({
      label: pipMenuLabel(tab), enabled: canPip(tab),
      click: () => (pipTabId === tab.id ? exitPip() : togglePip(tab, p.frame && !p.frame.isDestroyed?.() ? p.frame : null)),
    });
    sep();
  }
  if (p.isEditable) {
    const f = p.editFlags;
    items.push(
      { label: 'Отменить', role: 'undo', enabled: f.canUndo },
      { label: 'Повторить', role: 'redo', enabled: f.canRedo },
      { type: 'separator' },
      { label: 'Вырезать', role: 'cut', enabled: f.canCut },
      { label: 'Копировать', role: 'copy', enabled: f.canCopy },
      { label: 'Вставить', role: 'paste', enabled: f.canPaste },
      { label: 'Выделить всё', role: 'selectAll' },
    );
    sep();
  } else if (selection) {
    items.push(
      { label: 'Копировать', role: 'copy' },
      { label: escMenu(`Найти в Google «${shorten(selection.replace(/\s+/g, ' '), 30)}»`), click: () => createTab(SEARCH + encodeURIComponent(selection), { index: nextIndex() }) },
    );
    if (isWebPage(wc.getURL()) && !tab.speaking) items.push({ label: 'Читать вслух отсюда', click: () => startSpeak(tab) });
    sep();
  }
  if (!p.linkURL && p.mediaType === 'none' && !p.isEditable && !selection) {
    items.push(
      { label: 'Назад', enabled: canGoBack(wc), click: () => wc.navigationHistory.goBack() },
      { label: 'Вперёд', enabled: canGoForward(wc), click: () => wc.navigationHistory.goForward() },
      { label: 'Обновить', click: () => wc.reload() },
      { type: 'separator' },
      { label: 'Печать…', click: () => wc.print() },
      { label: 'Снимок страницы', enabled: wc === activeTab()?.wc, submenu: screenshotMenuItems() },
      ...(tab.hasVideo || pipTabId === tab.id ? [{ label: pipMenuLabel(tab), enabled: canPip(tab), click: () => togglePip(tab) }] : []),
      { label: isTranslatedUrl(wc.getURL()) ? 'Показать оригинал' : 'Перевести на русский', enabled: canTranslate(tab), click: () => toggleTranslate(tab) },
      { label: 'QR-код страницы', enabled: isWebPage(displayUrl(tab)), click: () => showQr(tab) },
      { label: tab.speaking ? 'Остановить чтение вслух' : 'Читать вслух', enabled: isWebPage(wc.getURL()), click: () => toggleSpeak(tab) },
      { label: 'Установить как приложение…', enabled: !tab.incognito && isWebPage(wc.getURL()), click: () => installActivePage(tab) },
      { label: 'Открыть в другом браузере', enabled: canOpenElsewhere(tab), click: () => openElsewhere(tab) },
    );
    sep();
  }
  items.push({ label: 'Просмотреть код элемента', click: () => wc.inspectElement(p.x, p.y) });
  popup(items);
}

// ───────────────────────────── Горячие клавиши ─────────────────────────────
// Используем physical-код клавиши, чтобы сочетания работали и в русской раскладке.

function handleShortcut(input) {
  if (input.type !== 'keyDown') return false;
  const t = activeTab();
  const ctrl = input.control || input.meta;
  const { shift, alt, code } = input;

  if (ctrl && !alt) {
    switch (code) {
      case 'KeyT': shift ? reopenClosedTab() : newTabFocused(); return true;
      case 'KeyN': if (shift) { newIncognitoTab(); return true; } return false;
      case 'KeyS': if (shift) { toggleSplit(); return true; } return false;
      case 'KeyU': if (shift) { toggleSpeak(t); return true; } return false;
      case 'KeyY': if (shift) { toggleTranslate(t); return true; } return false;
      case 'KeyW': case 'F4': if (closableByShortcut(t)) closeTab(t.id); return true;
      case 'KeyL': focusAddress(); return true;
      case 'KeyR': if (t) shift ? t.wc.reloadIgnoringCache() : t.wc.reload(); return true;
      case 'F5': t?.wc.reloadIgnoringCache(); return true;
      case 'KeyD': if (shift) toggleDarkSites(); else toggleBookmark(); return true;
      case 'KeyF': openFind(); return true;
      case 'KeyP': if (shift) togglePip(t); else t?.wc.print(); return true;
      case 'KeyH': chromeSend('popup', 'history'); return true;
      case 'KeyJ': openDownloadsPage(); return true;
      case 'KeyI': if (shift) { t?.wc.openDevTools(); return true; } return false;
      case 'Tab': case 'PageDown': if (code === 'Tab' && shift) switchTab(-1); else switchTab(1); return true;
      case 'PageUp': switchTab(-1); return true;
      case 'Equal': case 'NumpadAdd': zoom(t, 1); return true;
      case 'Minus': case 'NumpadSubtract': zoom(t, -1); return true;
      case 'Digit0': case 'Numpad0': zoom(t, 0); return true;
    }
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit && tabs.length) {
      const n = Number(digit[1]);
      activateTab((n === 9 ? tabs[tabs.length - 1] : tabs[Math.min(n, tabs.length) - 1]).id, true);
      return true;
    }
    return false;
  }

  if (alt && !ctrl) {
    switch (code) {
      case 'ArrowLeft': if (t && canGoBack(t.wc)) t.wc.navigationHistory.goBack(); return true;
      case 'ArrowRight': if (t && canGoForward(t.wc)) t.wc.navigationHistory.goForward(); return true;
      case 'Home': navigateActive(HOME); return true;
      case 'KeyD': focusAddress(); return true;
    }
    return false;
  }

  switch (code) {
    case 'F5': t?.wc.reload(); return true;
    case 'F6': focusAddress(); return true;
    case 'F8': takeScreenshot(shift, t); return true;
    case 'F9': toggleReader(t); return true;
    case 'F11': setFullscreen(!fullscreen); return true;
    case 'F12': t?.wc.toggleDevTools(); return true;
    case 'Escape':
      if (findOpen) { closeFind(); return true; }
      if (t?.reader) { closeReader(t); return true; }
      if (fullscreen) setFullscreen(false); // страница тоже получит Esc и выйдет из своего полноэкранного режима
      return false;
  }
  return false;
}

// ───────────────────────────── Команды от панели ─────────────────────────────

const commands = {
  navigate: text => navigateActive(text),
  back: () => { const t = activeTab(); if (t && canGoBack(t.wc)) t.wc.navigationHistory.goBack(); },
  forward: () => { const t = activeTab(); if (t && canGoForward(t.wc)) t.wc.navigationHistory.goForward(); },
  reload: () => activeTab()?.wc.reload(),
  stop: () => activeTab()?.wc.stop(),
  home: () => navigateActive(HOME),
  newTab: newTabFocused,
  closeTab: id => closeTab(id),
  closeTabSoft: id => { const t = tabs.find(x => x.id === id); if (closableByShortcut(t)) closeTab(id); },
  toggleMute: id => toggleMute(tabs.find(x => x.id === id)),
  toggleGroup: gid => toggleGroupCollapsed(gid),
  groupMenu: (gid, x, y) => groupMenu(gid, x, y),
  renameGroup: (gid, name) => { const g = groups.get(gid); if (g) { g.name = String(name || '').trim().slice(0, 40); } sendState(); },
  activate: id => activateTab(id, true),
  focusPage: () => activeTab()?.wc.focus(),
  resetZoom: () => zoom(activeTab(), 0),
  installUpdate: () => installUpdate(),
  shieldMenu: (x, y) => showShieldMenu(x, y),
  toggleBookmark,
  toggleReader: () => toggleReader(),
  toggleSpeak: () => toggleSpeak(),
  toggleSplit,
  toggleTranslate: () => toggleTranslate(),
  screenshotMenu: (x, y) => popup(screenshotMenuItems(), x, y),
  togglePip: () => togglePip(),
  profileMenu: (x, y) => popup(profileMenuItems(), x, y),
  profileIcon: dataUrl => setProfileOverlay(dataUrl),
  toolbarMenu: (x, y) => popup(toolbarMenuItems(), x, y),
  openElsewhere: () => openElsewhere(activeTab()),
  hideGoogleBlock: () => setGoogleBlock(activeTab(), false),
  hideSpoof: () => hideSpoof(),
  leaveSpoof: () => leaveSpoof(),

  openBookmark: (i, inNewTab) => {
    const b = bookmarks[i];
    if (!b) return;
    if (inNewTab) createTab(b.url, { activate: false });
    else navigateActive(b.url);
  },
  bookmarkMenu: (i, x, y) => {
    const b = bookmarks[i];
    if (!b) return;
    popup([
      { label: 'Открыть', click: () => navigateActive(b.url) },
      { label: 'Открыть в новой вкладке', click: () => createTab(b.url) },
      { type: 'separator' },
      { label: 'Переименовать…', click: () => chromeSend('rename-bookmark', i) },
      { label: 'Левее', enabled: i > 0, click: () => { bookmarks.splice(i - 1, 0, ...bookmarks.splice(i, 1)); bookmarksChanged(); } },
      { label: 'Правее', enabled: i < bookmarks.length - 1, click: () => { bookmarks.splice(i + 1, 0, ...bookmarks.splice(i, 1)); bookmarksChanged(); } },
      { type: 'separator' },
      { label: 'Удалить', click: () => { bookmarks.splice(i, 1); bookmarksChanged(); } },
    ], x, y);
  },
  bookmarksOverflow: (start, x, y) => {
    popup(bookmarks.slice(start).map(b => ({ label: escMenu(shorten(b.title, 50)), click: () => navigateActive(b.url) })), x, y);
  },
  renameBookmark: (i, name) => {
    if (!bookmarks[i] || !String(name || '').trim()) { chromeSend('bookmarks', bookmarks); return; }
    bookmarks[i].title = String(name).trim();
    bookmarksChanged();
  },

  tabMenu: (id, x, y) => {
    const tab = tabs.find(t => t.id === id);
    if (!tab) return;
    const i = tabs.indexOf(tab);
    const others = tabs.filter(t => t !== tab && !t.pinned);
    const right = tabs.slice(i + 1).filter(t => !t.pinned);
    const muted = !tab.wc.isDestroyed() && tab.wc.isAudioMuted();
    popup([
      { label: 'Новая вкладка справа', click: () => { createTab(HOME, { index: i + 1 }); focusAddress(); } },
      { label: 'Обновить', click: () => (tab.pendingUrl ? activateTab(tab.id) : tab.wc.reload()) },
      { label: 'Дублировать', click: () => createTab(displayUrl(tab) || HOME, { index: i + 1 }) },
      { label: tab.pinned ? 'Открепить вкладку' : 'Закрепить вкладку', enabled: !tab.incognito, click: () => setPinned(tab, !tab.pinned) },
      { label: 'Добавить в новую группу', enabled: !tab.incognito, click: () => addToNewGroup(tab) },
      ...([...groups.values()].some(g => g.id !== tab.groupId) && !tab.incognito ? [{
        label: 'Добавить в группу',
        submenu: [...groups.values()].filter(g => g.id !== tab.groupId).map(g => ({
          label: escMenu(g.name || `Без названия (${(GROUP_COLORS.find(([id]) => id === g.color) || GROUP_COLORS[0])[1].toLowerCase()})`),
          click: () => addToGroup(tab, g.id),
        })),
      }] : []),
      ...(tab.groupId ? [{ label: 'Убрать из группы', click: () => leaveGroup(tab) }] : []),
      { label: muted ? 'Включить звук вкладки' : 'Выключить звук вкладки', click: () => toggleMute(tab) },
      { label: 'QR-код страницы', enabled: isWebPage(displayUrl(tab)), click: () => showQr(tab) },
      { label: 'Открыть в другом браузере', enabled: canOpenElsewhere(tab), click: () => openElsewhere(tab) },
      { type: 'separator' },
      ...(splitPartner(tab.id) ? [
        { label: 'Поменять страницы местами', click: swapSplit },
        { label: 'Закрыть параллельный просмотр', click: closeSplit },
        { type: 'separator' },
      ] : tab.id !== activeId && activeTab() ? [
        { label: 'Открыть рядом с текущей вкладкой', click: () => openSplit(tab.id) },
        { type: 'separator' },
      ] : [
        { label: 'Открыть рядом новую вкладку', click: () => { activateTab(tab.id); openSplit(); } },
        { type: 'separator' },
      ]),
      { label: 'Закрыть', ...(tab.pinned ? {} : { accelerator: 'Ctrl+W' }), click: () => closeTab(tab.id) },
      { label: 'Закрыть другие вкладки', enabled: others.length > 0, click: () => others.forEach(t => closeTab(t.id)) },
      { label: 'Закрыть вкладки справа', enabled: right.length > 0, click: () => right.forEach(t => closeTab(t.id)) },
      { type: 'separator' },
      { label: 'Восстановить закрытую вкладку', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: reopenClosedTab },
    ], x, y);
  },

  popup: (which, x, y) => {
    if (which === 'history') popup(historyItems(), x, y);
    else if (which === 'downloads') popup(downloadItems(), x, y);
    else popup(mainMenuTemplate(), x, y);
  },

  find: (text, forward = true, isNew = true) => {
    const t = activeTab();
    if (!t) return;
    if (!text) { t.wc.stopFindInPage('clearSelection'); chromeSend('find-result', { active: 0, total: 0 }); return; }
    t.wc.findInPage(text, { forward, findNext: isNew });
  },
  findClose: closeFind,
};

ipcMain.on('cmd', (e, name, ...args) => {
  // Разделитель параллельного просмотра может только двигаться
  if (divider && e.sender === divider.webContents) { if (Object.hasOwn(dividerCommands, name)) dividerCommands[name](); return; }
  if (!chrome || e.sender !== chrome.webContents) return; // принимаем команды только от своей панели
  const fn = commands[name];
  if (fn) fn(...args);
});

// ───────────────────────────── Данные для начальной страницы ─────────────────────────────

const fromStartPage = e => { try { return isStartUrl(e.senderFrame?.url); } catch { return false; } };

// Самые посещаемые сайты по истории браузера
ipcMain.handle('start:top-sites', e => {
  if (!fromStartPage(e)) return [];
  const stats = new Map();
  for (const h of history) {
    let u;
    try { u = new URL(h.url); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const s = stats.get(u.host) || { count: 0, last: 0, origin: u.origin };
    s.count++;
    s.last = Math.max(s.last, h.time || 0);
    stats.set(u.host, s);
  }
  return [...stats.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)
    .slice(0, 12)
    .map(([host, s]) => ({ url: s.origin + '/', title: host.replace(/^www\./, '') }));
});

// Курсы валют: официальные курсы Национального банка РК, запасной вариант — open.er-api.com
let ratesCache = null;
ipcMain.handle('start:rates', async e => {
  if (!fromStartPage(e)) return null;
  if (ratesCache && Date.now() - ratesCache.time < 60 * 60 * 1000) return ratesCache.data;
  const data = (await ratesFromNationalBank().catch(() => null)) || (await ratesFromOpenApi().catch(() => null));
  if (data) ratesCache = { time: Date.now(), data };
  return data;
});

async function fetchText(url) {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function ratesFromNationalBank() {
  const xml = await fetchText('https://nationalbank.kz/rss/rates_all.xml');
  const tag = (s, name) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(s) || [])[1]?.trim();
  const rates = {};
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const code = tag(item, 'title');
    const value = parseFloat((tag(item, 'description') || '').replace(',', '.'));
    const quant = parseFloat(tag(item, 'quant') || '1') || 1;
    const change = parseFloat((tag(item, 'change') || '').replace(',', '.'));
    if (code && Number.isFinite(value)) {
      rates[code] = { value: value / quant, change: Number.isFinite(change) ? change / quant : null };
    }
  }
  if (!rates.USD) throw new Error('no data');
  const date = tag(xml, 'date') || (/<pubDate>([^<]*)<\/pubDate>/.exec(xml) || [])[1];
  return { source: `Нацбанк РК${date ? ', ' + String(date).trim().slice(0, 16) : ''}`, rates };
}

const FALLBACK_CURRENCIES = ['USD', 'EUR', 'RUB', 'CNY', 'KGS', 'UZS', 'TJS', 'TRY', 'GBP', 'AED', 'CHF', 'JPY', 'KRW',
  'BYN', 'UAH', 'AZN', 'AMD', 'GEL', 'MDL', 'INR', 'CAD', 'AUD', 'HKD', 'SGD', 'THB', 'MYR', 'SAR', 'KWD', 'QAR', 'PLN',
  'CZK', 'SEK', 'NOK', 'DKK', 'HUF', 'BRL', 'MXN', 'ZAR', 'IRR'];
async function ratesFromOpenApi() {
  const json = JSON.parse(await fetchText('https://open.er-api.com/v6/latest/KZT'));
  const rates = {};
  // Те же валюты, что публикует Нацбанк, чтобы выбранные на начальной странице не пропадали
  for (const code of FALLBACK_CURRENCIES) {
    if (json.rates?.[code]) rates[code] = { value: 1 / json.rates[code], change: null };
  }
  if (!rates.USD) throw new Error('no data');
  return { source: 'рыночный курс', rates };
}

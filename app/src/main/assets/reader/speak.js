/*
 * Glassbrowser — чтение вслух.
 *
 * Один и тот же файл в версии для Windows (desktop/reader) и для Android (app/src/main/assets/reader).
 * Наружу виден только window.__glassSpeak:
 *
 *   start(opts) — начать читать: статью в режиме чтения или текст обычной страницы; вернёт { ok }
 *   toggle()    — пауза / продолжить
 *   stop()      — остановить и убрать панель
 *   apply(opts) — поменять цвета или скорость, не начиная заново
 *   isActive()
 *   readerChanged() — режим чтения открылся или закрылся (вызывает reader-view.js)
 *   chunks()    — для Android: { session, lang, texts } — куски текста по порядку
 *   onNative(type, session, index) — для Android: события синтезатора речи телефона
 *
 * opts: { engine: 'web'|'native', rate, dark, accent, accentDark, mobile }
 *   web    — голос через speechSynthesis (Windows: голоса, установленные в системе);
 *   native — голос телефона (TextToSpeech); браузер говорит сам, страница только подсвечивает текст.
 *
 * Обратно в браузер сообщения идут через console.log со строкой-меткой (её ловит браузер):
 *   __glassspeak__{"type":"state","state":"playing"|"paused"|"stopped"}
 *   __glassspeak__{"type":"rate","rate":1.25}
 *   __glassspeak__{"type":"speak","session":3,"from":12,"rate":1,"lang":"ru-RU"}   (native)
 *   __glassspeak__{"type":"halt"}                                                 (native)
 * Браузер проверяет значения сам, поэтому страница не может подсунуть ничего опасного.
 */
(function () {
  'use strict';
  if (window.__glassSpeak) return;

  var MSG = '__glassspeak__';
  var report = (function () {
    try { return console.log.bind(console); } catch (e) { return function () {}; }
  })();
  var send = function (obj) { try { report(MSG + JSON.stringify(obj)); } catch (e) { /* нет консоли */ } };

  var RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
  var PIECE = 200;          // примерная длина одного куска речи (одно-два предложения)
  var HL = 'glassbrowser-speak';
  var FONT = '"Segoe UI", Roboto, "Noto Sans", system-ui, -apple-system, Arial, sans-serif';

  var prefs = { engine: 'web', rate: 1, dark: false, accent: '#1a73e8', accentDark: '#8ab4f8', mobile: false };
  var st = null;            // идёт чтение: текст, позиция, панель
  var sessions = 0;

  function setPrefs(o) {
    o = o || {};
    if (o.engine === 'web' || o.engine === 'native') prefs.engine = o.engine;
    if (RATES.indexOf(o.rate) >= 0) prefs.rate = o.rate;
    if (typeof o.dark === 'boolean') prefs.dark = o.dark;
    if (/^#[0-9a-f]{6}$/i.test(o.accent || '')) prefs.accent = o.accent;
    if (/^#[0-9a-f]{6}$/i.test(o.accentDark || '')) prefs.accentDark = o.accentDark;
    if (typeof o.mobile === 'boolean') prefs.mobile = o.mobile;
  }

  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // ───── Какой текст читать ─────

  var BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,figcaption,caption,td,th,summary,div,section,article,main,body';
  var SKIP_ALWAYS = 'script,style,noscript,template,svg,math,pre,code,kbd,samp,button,select,option,textarea,input,label,'
    + 'glassbrowser-reader,glassbrowser-speak,[hidden],[aria-hidden="true"],[data-gb-nospeak]';
  var SKIP_PAGE = 'nav,aside,form,dialog,menu,[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"],'
    + '[role="menu"],[role="menubar"],[role="dialog"],[role="alertdialog"],[role="search"],[role="toolbar"],[role="tablist"]';

  function readerApi() {
    var r = window.__glassReader;
    try { return r && r.isOpen && r.isOpen() && r.content ? r : null; } catch (e) { return null; }
  }

  // Основной текст страницы: самая «текстовая» статья или main, иначе вся страница
  function pageRoot() {
    var best = null, bestLen = 0;
    var cands = document.querySelectorAll('article, main, [role="main"], [itemprop="articleBody"]');
    for (var i = 0; i < cands.length && i < 60; i++) {
      var el = cands[i];
      if (!el.getClientRects().length) continue;
      var len = 0;
      var ps = el.querySelectorAll('p');
      for (var j = 0; j < ps.length; j++) len += (ps[j].textContent || '').length;
      if (len > bestLen) { best = el; bestLen = len; }
    }
    return best && bestLen >= 400 ? best : (document.body || document.documentElement);
  }

  function collect(root, page) {
    var skipCache = new Map();
    var blockCache = new Map();

    function skipped(el) {
      var chain = [];
      var res = false;
      for (var e = el; e; e = e.parentElement) {
        if (skipCache.has(e)) { res = skipCache.get(e); break; }
        chain.push(e);
        var s = false;
        if (e.matches(SKIP_ALWAYS)) s = true;
        else if (page) {
          if (e.matches(SKIP_PAGE)) s = true;
          else if (e.matches('header,footer') && !e.closest('article')) s = true;
          else {
            var cs = getComputedStyle(e);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || cs.position === 'sticky') s = true;
          }
        }
        if (s) { res = true; break; }
        if (e === root) break;
      }
      chain.forEach(function (c) { skipCache.set(c, res); });
      return res;
    }

    // Абзац, к которому относится кусок текста: ближайший «блочный» предок
    function blockOf(el) {
      for (var e = el; e && e !== root; e = e.parentElement) {
        if (blockCache.has(e)) { if (blockCache.get(e)) return e; continue; }
        var b = e.matches(BLOCK);
        if (!b) {
          var d = getComputedStyle(e).display;
          b = !!d && d.indexOf('inline') !== 0 && d !== 'contents' && d !== 'ruby';
        }
        blockCache.set(e, b);
        if (b) return e;
      }
      return root;
    }

    var groups = [];
    var cur = null;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      var t = n.nodeValue;
      if (!t || !/\S/.test(t)) continue;
      var parent = n.parentElement;
      if (!parent || skipped(parent)) continue;
      var key = blockOf(parent);
      if (!cur || cur.key !== key) {
        cur = { key: key, nodes: [], text: '' };
        groups.push(cur);
      }
      cur.nodes.push(n);
      cur.text += t;
    }
    return groups.filter(function (g) {
      g.text = g.text.replace(/\s+/g, ' ').trim();
      return /[\p{L}\p{N}]/u.test(g.text);
    });
  }

  // Абзац режем на куски по одному-два предложения: так паузы и перемотка точнее,
  // а длинная фраза не обрывается на середине
  function splitText(text) {
    var sentences = text.match(/[^.!?…]+(?:[.!?…]+["'»”’)\]]*|$)\s*/g) || [text];
    var out = [];
    var buf = '';
    sentences.forEach(function (s) {
      if (s.length > PIECE * 1.5) {
        if (buf) { out.push(buf); buf = ''; }
        longSplit(s).forEach(function (p) { out.push(p); });
        return;
      }
      if (buf && (buf + s).length > PIECE) { out.push(buf); buf = ''; }
      buf += s;
    });
    if (buf) out.push(buf);
    return out.map(function (p) { return p.trim(); }).filter(Boolean);
  }

  function longSplit(s) {
    var out = [];
    var rest = s;
    while (rest.length > PIECE * 1.5) {
      var cut = -1;
      var m, re = /[,;:—–]\s/g;
      while ((m = re.exec(rest)) && m.index < PIECE * 1.4) cut = m.index + 1;
      if (cut < PIECE * 0.4) cut = rest.lastIndexOf(' ', PIECE * 1.2);
      if (cut < PIECE * 0.4) cut = PIECE;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest.trim()) out.push(rest);
    return out;
  }

  // ───── Язык и голос ─────

  var CYRILLIC_LANGS = ['ru', 'uk', 'be', 'bg', 'sr', 'kk', 'ky', 'mk', 'tg', 'mn', 'tt', 'ba'];

  function detectLang(attr, sample) {
    attr = String(attr || '').trim().replace('_', '-');
    if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(attr)) attr = '';
    var base = attr.toLowerCase().split('-')[0];
    var cyr = (sample.match(/[Ѐ-ӿ]/g) || []).length;
    var lat = (sample.match(/[A-Za-z]/g) || []).length;
    if (cyr > lat) {
      if (base && CYRILLIC_LANGS.indexOf(base) >= 0) return attr;
      if ((sample.match(/[әғқңөұүһіӘҒҚҢӨҰҮҺІ]/g) || []).length > cyr * 0.02) return 'kk-KZ';
      return 'ru-RU';
    }
    if (base && CYRILLIC_LANGS.indexOf(base) < 0) return attr;
    return lat ? 'en-US' : (attr || 'ru-RU');
  }

  var LANG_NAMES = { ru: 'русского', en: 'английского', kk: 'казахского', uk: 'украинского', de: 'немецкого', fr: 'французского', es: 'испанского', tr: 'турецкого' };

  function voices() {
    try { return window.speechSynthesis.getVoices() || []; } catch (e) { return []; }
  }

  function pickVoice(lang) {
    var vs = voices();
    if (!vs.length) return null;
    var want = lang.toLowerCase();
    var base = want.split('-')[0];
    var tries = [want, base];
    if (base === 'kk') tries.push('ru');
    for (var i = 0; i < tries.length; i++) {
      var t = tries[i];
      var found = vs.filter(function (v) {
        var l = String(v.lang || '').toLowerCase().replace('_', '-');
        return l === t || l.indexOf(t + '-') === 0;
      });
      if (found.length) {
        found.sort(function (a, b) { return (b.localService ? 2 : 0) + (b.default ? 1 : 0) - (a.localService ? 2 : 0) - (a.default ? 1 : 0); });
        return found[0];
      }
    }
    return null;
  }

  function whenVoices(cb) {
    if (voices().length) { cb(); return; }
    var done = false;
    var go = function () {
      if (done) return;
      done = true;
      try { window.speechSynthesis.removeEventListener('voiceschanged', go); } catch (e) { /* старый движок */ }
      cb();
    };
    try { window.speechSynthesis.addEventListener('voiceschanged', go); } catch (e) { /* старый движок */ }
    setTimeout(go, 1500);
  }

  // ───── Подсветка читаемого абзаца ─────

  function groupRange(g) {
    try {
      var r = document.createRange();
      var last = g.nodes[g.nodes.length - 1];
      r.setStart(g.nodes[0], 0);
      r.setEnd(last, last.nodeValue.length);
      return r;
    } catch (e) { return null; }
  }

  function unmark() {
    if (!st) return;
    if (st.markedEl) { st.markedEl.classList.remove('gb-speaking'); st.markedEl = null; }
    try { if (window.CSS && CSS.highlights) CSS.highlights.delete(HL); } catch (e) { /* нет Highlight API */ }
    st.marked = -1;
  }

  function mark(i, scroll) {
    if (!st || !st.pieces[i]) return;
    var gi = st.pieces[i].g;
    var g = st.groups[gi];
    if (st.marked !== gi) {
      unmark();
      st.marked = gi;
      if (st.source === 'reader') {
        if (g.key && g.key.classList && g.key !== st.root) { g.key.classList.add('gb-speaking'); st.markedEl = g.key; }
      } else {
        var range = groupRange(g);
        try { if (range && window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set(HL, new Highlight(range)); } catch (e) { /* нет Highlight API */ }
      }
    }
    if (scroll) scrollTo(g);
  }

  // Читаемый абзац не уходит за край экрана и не прячется под панелью
  function scrollTo(g) {
    var range = groupRange(g);
    var rect = range ? range.getBoundingClientRect() : null;
    if (!rect || (!rect.width && !rect.height)) return;
    var h = window.innerHeight || document.documentElement.clientHeight;
    var top = st.source === 'reader' ? 70 : 10;
    if (rect.top >= top && rect.bottom <= h - 100) return;
    var el = g.nodes[0].parentElement;
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); }
  }

  function addHighlightStyle() {
    if (st.source !== 'page') return;
    var style = document.createElement('style');
    style.setAttribute('data-glassbrowser', 'speak');
    style.textContent = '::highlight(' + HL + ') { background-color: ' + rgba(prefs.accent, 0.3) + '; }';
    (document.head || document.documentElement).appendChild(style);
    st.hlStyle = style;
  }

  // ───── Панель управления ─────

  function css() {
    return [
      ':host { all: initial; }',
      '* { box-sizing: border-box; }',
      '.player { display: flex; align-items: center; gap: 2px; padding: 5px; border-radius: 999px;',
      '  background: var(--bg); color: var(--text); border: 1px solid var(--line);',
      '  box-shadow: 0 8px 28px rgba(0,0,0,.22), 0 1px 3px rgba(0,0,0,.12);',
      '  -webkit-backdrop-filter: blur(18px) saturate(1.5); backdrop-filter: blur(18px) saturate(1.5);',
      '  font: 13px/1.2 ' + FONT + '; cursor: var(--gb-arrow, default); user-select: none; -webkit-user-select: none; }',
      'button { font: inherit; color: inherit; background: transparent; border: 0; border-radius: 999px; padding: 0;',
      '  width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center;',
      '  cursor: var(--gb-hand, pointer); -webkit-tap-highlight-color: transparent; }',
      'button:hover { background: var(--hover); }',
      'button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }',
      'button:disabled { opacity: .35; cursor: default; background: transparent; }',
      'button svg { width: 18px; height: 18px; fill: currentColor; }',
      'button.stroke svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }',
      '.play { width: 42px; height: 42px; background: var(--accent); color: var(--on-accent); margin: 0 2px; }',
      '.play:hover { background: var(--accent); filter: brightness(1.08); }',
      '.play svg { width: 20px; height: 20px; }',
      '.rate { width: auto; min-width: 46px; padding: 0 9px; font-weight: 600; font-variant-numeric: tabular-nums; }',
      '.info { padding: 0 8px 0 4px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }',
      '.sep { width: 1px; height: 20px; background: var(--line); margin: 0 3px; }',
      '.mobile button { width: 42px; height: 42px; }',
      '.mobile .play { width: 48px; height: 48px; }',
      '.mobile .rate { min-width: 52px; }',
      '.toast { position: fixed; left: 50%; bottom: 84px; transform: translateX(-50%); width: max-content; max-width: min(520px, calc(100vw - 32px));',
      '  background: rgba(32,33,36,.94); color: #fff; font: 14px/1.4 ' + FONT + '; padding: 10px 16px; border-radius: 10px;',
      '  box-shadow: 0 6px 24px rgba(0,0,0,.25); pointer-events: none; opacity: 0; transition: opacity .2s ease; text-align: center; }',
      '.toast.show { opacity: 1; }',
    ].join('\n');
  }

  function attachCss(shadow) {
    var text = css();
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      shadow.adoptedStyleSheets = [sheet];
      return;
    } catch (e) { /* старый движок — обычный <style> */ }
    var style = document.createElement('style');
    style.textContent = text;
    shadow.appendChild(style);
  }

  function makeHost(bottom) {
    var host = document.createElement('glassbrowser-speak');
    var s = host.style;
    var set = function (k, v) { s.setProperty(k, v, 'important'); };
    set('all', 'initial');
    set('position', 'fixed'); set('inset', 'auto'); set('left', '50%'); set('right', 'auto'); set('top', 'auto');
    set('bottom', bottom); set('transform', 'translateX(-50%)'); set('width', 'max-content'); set('height', 'auto');
    set('max-width', 'calc(100vw - 16px)'); set('margin', '0'); set('padding', '0'); set('border', '0');
    set('overflow', 'visible'); set('z-index', '2147483647'); set('display', 'block'); set('background', 'transparent');
    set('opacity', '1'); set('visibility', 'visible'); set('filter', 'none'); set('pointer-events', 'auto');
    set('color-scheme', 'normal');
    return host;
  }

  function showHost(host) {
    (document.documentElement || document.body).appendChild(host);
    try {
      if (typeof host.showPopover === 'function') {
        host.setAttribute('popover', 'manual');
        host.showPopover();
        return true;
      }
    } catch (e) { /* без верхнего слоя */ }
    return false;
  }

  function hideHost(host, popover) {
    try { if (popover) host.hidePopover(); } catch (e) { /* уже скрыт */ }
    host.remove();
  }

  var ICON = {
    play: 'M8 5.6v12.8c0 .8.9 1.3 1.6.9l10-6.4c.6-.4.6-1.4 0-1.8l-10-6.4C8.9 4.3 8 4.8 8 5.6z',
    pause: 'M7 5h3.4v14H7zM13.6 5H17v14h-3.4z',
    prev: 'M6 5h2.4v14H6zM19 6.2v11.6c0 .8-.9 1.3-1.5.8L9.6 12.8c-.5-.4-.5-1.2 0-1.6l7.9-5.8c.6-.5 1.5 0 1.5.8z',
    next: 'M15.6 5H18v14h-2.4zM5 6.2v11.6c0 .8.9 1.3 1.5.8l7.9-5.8c.5-.4.5-1.2 0-1.6L6.5 5.4C5.9 4.9 5 5.4 5 6.2z',
    close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  };

  function svgIcon(d) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    return svg;
  }

  function button(icon, title, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    if (icon) b.appendChild(svgIcon(ICON[icon]));
    b.title = title;
    b.setAttribute('aria-label', title);
    if (cls) b.className = cls;
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); onClick(); });
    return b;
  }

  function stopEvent(e) { e.stopPropagation(); }

  function buildPlayer() {
    var host = makeHost(prefs.mobile ? '14px' : '20px');
    var shadow = host.attachShadow({ mode: 'closed' });
    attachCss(shadow);
    var bar = document.createElement('div');
    bar.className = 'player';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Чтение вслух');

    var prev = button('prev', 'Предыдущий абзац', '', function () { jump(-1); });
    var play = button('pause', 'Пауза', 'play', function () { toggle(); });
    var next = button('next', 'Следующий абзац', '', function () { jump(1); });
    var rate = button('', 'Скорость чтения', 'rate', function () { stepRate(); });
    var info = document.createElement('span');
    info.className = 'info';
    var sep = document.createElement('span');
    sep.className = 'sep';
    var close = button('close', 'Остановить чтение вслух', 'stroke', function () { stop(); });
    [prev, play, next, rate, info, sep, close].forEach(function (el) { bar.appendChild(el); });
    shadow.appendChild(bar);

    ['keydown', 'keyup', 'keypress', 'wheel', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']
      .forEach(function (type) { host.addEventListener(type, stopEvent, false); });
    host.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); stop(); }
    }, false);

    // На телефоне в «версии для ПК» страница шире экрана — панель увеличиваем, чтобы её было видно
    if (prefs.mobile && window.screen && screen.width) {
      var z = Math.max(1, Math.min(3, (window.innerWidth || screen.width) / screen.width));
      if (z > 1.15) bar.style.zoom = String(z);
    }

    var popover = showHost(host);
    return { host: host, shadow: shadow, bar: bar, prev: prev, play: play, next: next, rate: rate, info: info, popover: popover };
  }

  function paint() {
    if (!st || !st.ui) return;
    var dark = prefs.dark;
    var accent = dark ? prefs.accentDark : prefs.accent;
    var s = st.ui.bar.style;
    s.setProperty('--bg', dark ? 'rgba(36,38,42,.88)' : 'rgba(255,255,255,.9)');
    s.setProperty('--text', dark ? '#e8eaed' : '#202124');
    s.setProperty('--muted', dark ? '#9aa0a6' : '#5f6368');
    s.setProperty('--line', dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.12)');
    s.setProperty('--hover', dark ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.06)');
    s.setProperty('--accent', accent);
    s.setProperty('--on-accent', dark ? '#111' : '#fff');
    s.setProperty('color-scheme', dark ? 'dark' : 'light');
    st.ui.bar.classList.toggle('mobile', !!prefs.mobile);
    if (st.hlStyle) st.hlStyle.textContent = '::highlight(' + HL + ') { background-color: ' + rgba(prefs.accent, 0.3) + '; }';
    refreshUi();
  }

  function rateLabel(r) { return String(r).replace('.', ',') + '×'; }

  function refreshUi() {
    if (!st || !st.ui) return;
    var ui = st.ui;
    var playIcon = st.playing ? 'pause' : 'play';
    if (ui.play.dataset.icon !== playIcon) {
      ui.play.dataset.icon = playIcon;
      ui.play.textContent = '';
      ui.play.appendChild(svgIcon(ICON[playIcon]));
      var t = st.playing ? 'Пауза' : 'Продолжить';
      ui.play.title = t;
      ui.play.setAttribute('aria-label', t);
    }
    ui.rate.textContent = rateLabel(prefs.rate);
    ui.rate.title = 'Скорость чтения: ' + rateLabel(prefs.rate) + ' (нажмите, чтобы сменить)';
    var gi = st.pieces[st.cur] ? st.pieces[st.cur].g : 0;
    ui.info.textContent = (gi + 1) + ' / ' + st.groups.length;
    ui.info.title = 'Абзац ' + (gi + 1) + ' из ' + st.groups.length;
    ui.prev.disabled = st.cur === 0;
    ui.next.disabled = gi >= st.groups.length - 1;
  }

  function toast(text) {
    var host = makeHost(prefs.mobile ? '76px' : '86px');
    host.style.setProperty('pointer-events', 'none', 'important');
    var shadow = host.attachShadow({ mode: 'closed' });
    attachCss(shadow);
    var t = document.createElement('div');
    t.className = 'toast';
    t.style.position = 'static';
    t.style.transform = 'none';
    t.setAttribute('role', 'status');
    t.textContent = text;
    shadow.appendChild(t);
    var popover = showHost(host);
    setTimeout(function () { t.classList.add('show'); }, 10);
    setTimeout(function () { t.classList.remove('show'); }, 4800);
    setTimeout(function () { hideHost(host, popover); }, 5200);
  }

  // ───── Речь ─────

  function playCurrent() {
    if (!st) return;
    st.gen++;
    mark(st.cur, true);
    refreshUi();
    if (prefs.engine === 'native') {
      send({ type: 'speak', session: st.session, from: st.cur, rate: prefs.rate, lang: st.lang });
      return;
    }
    var my = st.gen;
    var s = st;
    try { window.speechSynthesis.cancel(); } catch (e) { /* нечего останавливать */ }
    var u = new SpeechSynthesisUtterance(st.pieces[st.cur].text);
    u.lang = st.voice ? st.voice.lang : st.lang;
    if (st.voice) u.voice = st.voice;
    u.rate = prefs.rate;
    u.onstart = function () { if (st === s && my === s.gen) s.errors = 0; };
    u.onend = function () { if (st === s && my === s.gen && s.playing) advance(); };
    u.onerror = function (e) {
      if (st !== s || my !== s.gen) return;
      var err = e && e.error;
      if (err === 'interrupted' || err === 'canceled') return;
      s.errors++;
      if (err === 'not-allowed' || err === 'synthesis-unavailable' || err === 'audio-hardware' || s.errors >= 3) {
        stop();
        toast('Не получилось прочитать страницу вслух: в системе не сработал синтезатор речи');
        return;
      }
      advance();
    };
    s.utter = u;   // без ссылки Chromium иногда теряет событие окончания
    // Короткая пауза после cancel(): иначе Chromium порой пропускает следующую фразу
    setTimeout(function () {
      if (st === s && my === s.gen && s.playing) {
        try { window.speechSynthesis.speak(u); } catch (e) { stop(); }
      }
    }, 40);
  }

  function advance() {
    if (!st) return;
    if (st.cur + 1 >= st.pieces.length) { stop(); return; }
    st.cur++;
    playCurrent();
  }

  function halt() {
    if (!st) return;
    st.gen++;
    if (prefs.engine === 'native') send({ type: 'halt' });
    else { try { window.speechSynthesis.cancel(); } catch (e) { /* нечего останавливать */ } }
  }

  function pause() {
    if (!st || !st.playing) return;
    st.playing = false;
    halt();
    refreshUi();
    send({ type: 'state', state: 'paused' });
  }

  function resume() {
    if (!st || st.playing) return;
    st.playing = true;
    send({ type: 'state', state: 'playing' });
    playCurrent();
  }

  function toggle() {
    if (!st) return false;
    if (st.playing) pause(); else resume();
    return true;
  }

  // Назад: в начало абзаца, а если уже в начале — к предыдущему. Вперёд: к следующему абзацу.
  function jump(delta) {
    if (!st) return;
    var gi = st.pieces[st.cur].g;
    var first = st.groupStart[gi];
    var target;
    if (delta < 0) target = st.cur > first ? gi : gi - 1;
    else target = gi + 1;
    if (target < 0 || target >= st.groups.length) return;
    st.cur = st.groupStart[target];
    if (st.playing) playCurrent();
    else { mark(st.cur, true); refreshUi(); }
  }

  function stepRate() {
    var i = RATES.indexOf(prefs.rate);
    setRate(RATES[(i + 1) % RATES.length]);
  }

  function setRate(r) {
    if (RATES.indexOf(r) < 0) return;
    prefs.rate = r;
    send({ type: 'rate', rate: r });
    if (st && st.playing) playCurrent();
    else refreshUi();
  }

  // ───── Начать и закончить ─────

  function firstVisible(groups) {
    var h = window.innerHeight || 0;
    for (var i = 0; i < groups.length; i++) {
      var r = groupRange(groups[i]);
      var rect = r ? r.getBoundingClientRect() : null;
      if (!rect || (!rect.width && !rect.height)) continue;
      if (rect.bottom > 60) return rect.top < h ? i : 0;
    }
    return 0;
  }

  function fromSelection(groups) {
    var sel = null;
    try { sel = window.getSelection(); } catch (e) { sel = null; }
    if (!sel || sel.isCollapsed || !sel.anchorNode) return -1;
    var node = sel.anchorNode;
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      for (var j = 0; j < g.nodes.length; j++) {
        if (g.nodes[j] === node || (node.contains && node.contains(g.nodes[j]))) return i;
      }
    }
    return -1;
  }

  function start(opts) {
    setPrefs(opts);
    if (st) { paint(); if (!st.playing) resume(); return { ok: true }; }
    if (!document.documentElement) return { ok: false };
    if (prefs.engine === 'web' && (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function')) {
      toast('Чтение вслух здесь недоступно');
      return { ok: false };
    }

    var reader = readerApi();
    // Google Документ: текст нарисован картинкой — читаем его только в режиме чтения
    if (!reader && location.hostname === 'docs.google.com' && /^\/document\/(u\/\d+\/)?d\/[A-Za-z0-9_-]{20,}/.test(location.pathname)) {
      var gr = window.__glassReader;
      var loading = false;
      try { loading = !!(gr && gr.isPending && gr.isPending()); } catch (e) { loading = false; }
      if (loading) { try { gr.open({ speakAfter: true }); } catch (e) { /* режим чтения закрылся */ } }
      else toast('Чтобы послушать Google Документ, откройте режим чтения');
      return { ok: false };
    }
    var root = null, source = 'page', lang = '';
    if (reader) {
      try { root = reader.content(); lang = reader.lang ? reader.lang() : ''; } catch (e) { root = null; }
      if (root) source = 'reader';
    }
    if (!root) { root = pageRoot(); lang = document.documentElement.lang || ''; }

    var groups = collect(root, source === 'page');
    if (!groups.length) {
      toast('На этой странице нет текста, который можно прочитать вслух');
      return { ok: false };
    }

    var pieces = [];
    var groupStart = [];
    groups.forEach(function (g, gi) {
      groupStart.push(pieces.length);
      splitText(g.text).forEach(function (text) { pieces.push({ g: gi, text: text }); });
    });
    var sample = groups.map(function (g) { return g.text; }).join(' ').slice(0, 4000);

    var startGroup = fromSelection(groups);
    if (startGroup < 0) startGroup = firstVisible(groups);

    st = {
      root: root, source: source, groups: groups, pieces: pieces, groupStart: groupStart,
      cur: groupStart[startGroup] || 0, playing: true, gen: 0, errors: 0, marked: -1, markedEl: null,
      lang: detectLang(lang, sample), session: ++sessions, voice: null, ui: null, hlStyle: null,
    };
    addHighlightStyle();
    st.ui = buildPlayer();
    paint();
    send({ type: 'state', state: 'playing' });

    if (prefs.engine === 'web') {
      var s = st;
      mark(st.cur, true);
      whenVoices(function () {
        if (st !== s) return;
        if (!voices().length) {
          stop();
          toast('В системе не установлено ни одного голоса для чтения вслух');
          return;
        }
        s.voice = pickVoice(s.lang);
        var base = s.lang.toLowerCase().split('-')[0];
        var vbase = s.voice ? String(s.voice.lang || '').toLowerCase().split(/[-_]/)[0] : '';
        if (vbase !== base) {
          var name = LANG_NAMES[base] ? LANG_NAMES[base] + ' языка' : 'языка этой страницы';
          toast('В Windows нет голоса для ' + name + (s.voice ? ' — читаю голосом «' + s.voice.name + '»' : '')
            + '. Голоса добавляются в «Параметры → Время и язык → Речь».');
        }
        if (s.playing) playCurrent();
      });
    } else {
      playCurrent();
    }
    return { ok: true };
  }

  function stop() {
    if (!st) return false;
    halt();
    unmark();
    var s = st;
    st = null;
    if (s.ui) hideHost(s.ui.host, s.ui.popover);
    if (s.hlStyle) s.hlStyle.remove();
    send({ type: 'state', state: 'stopped' });
    return true;
  }

  function apply(opts) {
    var oldRate = prefs.rate;
    setPrefs(opts);
    paint();
    if (st && st.playing && prefs.rate !== oldRate) playCurrent();
    return !!st;
  }

  // Режим чтения открылся или закрылся — прежний текст больше не на экране
  function readerChanged() {
    if (!st) return;
    var open = !!readerApi();
    if ((st.source === 'reader') !== open || (st.source === 'reader' && !st.root.isConnected)) stop();
  }

  function chunks() {
    if (!st) return null;
    return { session: st.session, lang: st.lang, texts: st.pieces.map(function (p) { return p.text; }) };
  }

  // События синтезатора речи телефона (Android)
  function onNative(type, session, index) {
    if (!st || session !== st.session || prefs.engine !== 'native') return;
    if (type === 'start') {
      if (!st.playing || !st.pieces[index]) return;
      st.cur = index;
      mark(index, true);
      refreshUi();
    } else if (type === 'end') {
      if (st.playing) stop();
    } else if (type === 'error') {
      stop();
    }
  }

  Object.defineProperty(window, '__glassSpeak', {
    value: Object.freeze({
      start: start, toggle: toggle, stop: stop, apply: apply, readerChanged: readerChanged,
      chunks: chunks, onNative: onNative,
      isActive: function () { return !!st; },
      isPlaying: function () { return !!(st && st.playing); },
    }),
    configurable: false, enumerable: false, writable: false,
  });
})();

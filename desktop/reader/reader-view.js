/*
 * Glassbrowser — режим чтения.
 *
 * Один и тот же файл в версии для Windows (desktop/reader) и для Android (app/src/main/assets/reader).
 * Браузер выполняет его вместе с Readability.js внутри одной функции, поэтому имена не попадают
 * в глобальную область страницы. Наружу виден только window.__glassReader:
 *
 *   open(opts)  — найти текст статьи и показать его поверх страницы; вернёт { ok, title }.
 *                 На Google Документе текст загружается из простого вида документа — тогда
 *                 вернёт { ok: true, pending: true } сразу, а если не получится, пришлёт { type: 'close' }.
 *   apply(opts) — поменять размер, шрифт и фон, не перестраивая статью
 *   close()     — убрать режим чтения и вернуть страницу как была
 *   isOpen(), isPending() — открыт ли / загружается ли ещё текст Google Документа
 *   content(), lang() — текст статьи и её язык (для чтения вслух, reader/speak.js)
 *
 * opts: { size, font: 'serif'|'sans', bg: 'auto'|'light'|'sepia'|'dark', dark, accent, accentDark, mobile,
 *         speakAfter: true — как только статья появится, прислать { type: 'speak' } (чтение вслух Google Документа) }
 *
 * Обратно в браузер сообщения идут через console.log со строкой-меткой (её ловит браузер):
 *   __glassreader__{"type":"prefs","size":19,"font":"serif","bg":"auto"}
 *   __glassreader__{"type":"close"}
 *   __glassreader__{"type":"speak"}   — кнопка «Читать вслух» на панели
 * Браузер проверяет значения сам, поэтому страница не может подсунуть ничего опасного.
 */
/* global Readability */
(function () {
  'use strict';
  if (window.__glassReader) return;

  var MSG = '__glassreader__';
  var report = (function () {
    try { return console.log.bind(console); } catch (e) { return function () {}; }
  })();
  var send = function (obj) { try { report(MSG + JSON.stringify(obj)); } catch (e) { /* нет консоли */ } };

  var SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 32];
  var FONTS = {
    serif: 'Georgia, Cambria, "Noto Serif", "Droid Serif", "Times New Roman", serif',
    sans: '"Segoe UI", Roboto, "Noto Sans", system-ui, -apple-system, Arial, sans-serif',
  };
  var THEMES = {
    light: { bg: '#faf9f6', text: '#1f1f22', muted: '#6a6a72', line: 'rgba(0,0,0,.10)', bar: 'rgba(250,249,246,.86)', code: 'rgba(0,0,0,.05)' },
    sepia: { bg: '#f4ecd8', text: '#4b3a26', muted: '#7d6a50', line: 'rgba(91,70,54,.18)', bar: 'rgba(244,236,216,.88)', code: 'rgba(91,70,54,.08)' },
    dark: { bg: '#1c1d20', text: '#e3e3e6', muted: '#9a9ca4', line: 'rgba(255,255,255,.12)', bar: 'rgba(28,29,32,.86)', code: 'rgba(255,255,255,.07)' },
  };
  var BG_CHOICES = [
    ['auto', 'Как в браузере'], ['light', 'Светлый фон'], ['sepia', 'Сепия'], ['dark', 'Тёмный фон'],
  ];

  var state = null;      // открытый режим чтения: элементы и сохранённое состояние страницы
  var prefs = { size: 19, font: 'serif', bg: 'auto', dark: false, accent: '#1a73e8', accentDark: '#8ab4f8', mobile: false };

  function setPrefs(o) {
    o = o || {};
    if (SIZES.indexOf(o.size) >= 0) prefs.size = o.size;
    if (o.font === 'serif' || o.font === 'sans') prefs.font = o.font;
    if (o.bg === 'auto' || THEMES[o.bg]) prefs.bg = o.bg;
    if (typeof o.dark === 'boolean') prefs.dark = o.dark;
    if (/^#[0-9a-f]{6}$/i.test(o.accent || '')) prefs.accent = o.accent;
    if (/^#[0-9a-f]{6}$/i.test(o.accentDark || '')) prefs.accentDark = o.accentDark;
    if (typeof o.mobile === 'boolean') prefs.mobile = o.mobile;
  }

  function scheme() {
    var name = prefs.bg === 'auto' ? (prefs.dark ? 'dark' : 'light') : prefs.bg;
    var t = THEMES[name];
    return { name: name, t: t, accent: name === 'dark' ? prefs.accentDark : prefs.accent };
  }

  // ───── Поиск статьи ─────

  function extract() {
    var clone = document.cloneNode(true);
    var article = null;
    try {
      article = new Readability(clone, { serializer: function (el) { return el; } }).parse();
    } catch (e) { article = null; }
    // Короткие заметки: пробуем ещё раз с меньшим порогом длины
    if (!article || !article.content || (article.textContent || '').trim().length < 250) {
      try {
        var again = new Readability(document.cloneNode(true), { charThreshold: 120, serializer: function (el) { return el; } }).parse();
        if (again && again.content && (!article || (again.textContent || '').length > (article.textContent || '').length)) article = again;
      } catch (e) { /* остаётся прежний результат */ }
    }
    if (!article || !article.content || (article.textContent || '').trim().length < 140) return null;
    return article;
  }

  // Чистим то, что не нужно в тексте: обработчики событий, javascript:-ссылки, скрипты
  function sanitize(root) {
    var drop = root.querySelectorAll('script, style, link, meta, noscript, form, input, button, select, textarea, object, embed:not([src])');
    for (var i = 0; i < drop.length; i++) drop[i].remove();
    var all = root.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) {
      var el = all[j];
      for (var k = el.attributes.length - 1; k >= 0; k--) {
        var name = el.attributes[k].name.toLowerCase();
        var value = el.attributes[k].value;
        if (name.indexOf('on') === 0 || name === 'style' || name === 'srcdoc' || name === 'formaction' ||
            ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') && /^\s*(javascript|vbscript):/i.test(value))) {
          el.removeAttribute(el.attributes[k].name);
        }
      }
      if (el.tagName === 'A') { el.removeAttribute('target'); el.setAttribute('rel', 'noopener noreferrer'); }
      if (el.tagName === 'IMG') { el.setAttribute('loading', 'lazy'); el.removeAttribute('width'); el.removeAttribute('height'); }
      if (el.tagName === 'IFRAME') el.setAttribute('allowfullscreen', '');
    }
  }

  // ───── Google Документы ─────
  // Редактор Google Документов рисует текст сам (на canvas), поэтому в странице нет обычного текста.
  // Тот же документ Google отдаёт в «простом виде» (/mobilebasic) — обычной HTML-страницей.
  // Её забираем запросом с той же страницы docs.google.com: со входом, который уже есть в браузере,
  // и никуда больше текст не уходит. XMLHttpRequest с responseType 'document' разбирает HTML сам,
  // без innerHTML — на Google Документах innerHTML запрещён правилами страницы (Trusted Types).

  var GDOC_PATH = /^\/document\/(u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})(\/|$)/;

  function gdocUrl() {
    if (location.protocol !== 'https:' || location.hostname !== 'docs.google.com') return null;
    var m = location.pathname.match(GDOC_PATH);
    if (!m) return null;
    var url = '/document/' + (m[1] || '') + 'd/' + m[2] + '/mobilebasic';
    // Документы «по ссылке» иногда открываются только с ключом из адреса
    var key = null;
    try { key = new URLSearchParams(location.search).get('resourcekey'); } catch (e) { key = null; }
    if (key && /^[A-Za-z0-9_-]{1,200}$/.test(key)) url += '?resourcekey=' + key;
    return url;
  }

  function loadGdoc(url, done) {
    var finished = false;
    var finish = function (article, why) { if (!finished) { finished = true; done(article, why); } };
    var xhr;
    try {
      xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'document';
      xhr.timeout = 25000;
    } catch (e) { finish(null, 'error'); return null; }
    xhr.onload = function () {
      var doc = xhr.responseXML;
      var at = '';
      try { at = new URL(xhr.responseURL || url, location.href).hostname; } catch (e) { at = ''; }
      if (xhr.status !== 200 || !doc || (at && at !== 'docs.google.com')) { finish(null, 'access'); return; }
      var article = null;
      try { article = gdocArticle(doc); } catch (e) { article = null; }
      finish(article, article ? '' : 'empty');
    };
    // Нет доступа или нужно войти: Google уводит на страницу входа другого сайта — запрос не проходит
    xhr.onerror = function () { finish(null, 'access'); };
    xhr.ontimeout = function () { finish(null, 'error'); };
    try { xhr.send(); } catch (e) { finish(null, 'error'); }
    return xhr;
  }

  // Классы Google вида .c3{font-weight:700} → какие из них жирные, курсивные и т. д.
  function gdocClassStyles(doc) {
    var map = {};
    var sheets = doc.querySelectorAll('style');
    var re = /\.([A-Za-z][\w-]*)\s*\{([^}]*)\}/g;
    for (var i = 0; i < sheets.length; i++) {
      var text = sheets[i].textContent || '';
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        var rule = m[2].toLowerCase();
        var s = map[m[1]] || (map[m[1]] = {});
        if (/font-weight:\s*(700|800|900|bold)/.test(rule)) s.b = true;
        if (/font-style:\s*italic/.test(rule)) s.i = true;
        if (/text-decoration:[^;]*underline/.test(rule)) s.u = true;
        if (/text-decoration:[^;]*line-through/.test(rule)) s.s = true;
        if (/vertical-align:\s*super/.test(rule)) s.sup = true;
        if (/vertical-align:\s*sub/.test(rule)) s.sub = true;
      }
    }
    return map;
  }

  function gdocWrap(span, styles) {
    var cls = (span.getAttribute('class') || '').split(/\s+/);
    var f = {};
    cls.forEach(function (c) {
      var s = styles[c];
      if (s) Object.keys(s).forEach(function (k) { f[k] = true; });
    });
    var inLink = !!(span.closest('a') || span.querySelector('a'));
    var tags = [];
    if (f.b) tags.push('strong');
    if (f.i) tags.push('em');
    if (f.u && !inLink) tags.push('u');
    if (f.s) tags.push('s');
    if (f.sup) tags.push('sup'); else if (f.sub) tags.push('sub');
    if (!tags.length) return;
    var outer = document.createElement(tags[0]);
    var inner = outer;
    for (var i = 1; i < tags.length; i++) { var t = document.createElement(tags[i]); inner.appendChild(t); inner = t; }
    while (span.firstChild) inner.appendChild(span.firstChild);
    span.appendChild(outer);
  }

  // Ссылки Google ведут через google.com/url?q=… — оставляем сам адрес
  function gdocLink(a) {
    var href = a.getAttribute('href') || '';
    var u;
    try { u = new URL(href, location.href); } catch (e) { return; }
    if (/^(www\.)?google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') {
      var q = u.searchParams.get('q');
      if (q && /^https?:\/\//i.test(q)) a.setAttribute('href', q);
    }
  }

  function gdocTitle(doc) {
    var t = (document.title || doc.title || '').replace(/\s+[-–—]\s+Google[^-–—]*$/, '').trim();
    return t || 'Документ';
  }

  function gdocArticle(doc) {
    var styles = gdocClassStyles(doc);
    var root = doc.getElementById('contents') || doc.querySelector('.doc-content') || doc.body;
    if (!root) return null;
    var box = document.createElement('div');
    for (var n = root.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && /^(SCRIPT|STYLE|NOSCRIPT|LINK|META)$/.test(n.tagName)) continue;
      box.appendChild(document.importNode(n, true));
    }
    var drop = box.querySelectorAll('script, style, noscript, link, meta');
    for (var d = 0; d < drop.length; d++) drop[d].remove();

    // «Название» и «Подзаголовок» Google — обычные абзацы с особым классом
    box.querySelectorAll('p.title, p.subtitle').forEach(function (p) {
      var h = document.createElement(p.classList.contains('title') ? 'h2' : 'h3');
      while (p.firstChild) h.appendChild(p.firstChild);
      if (p.id) h.id = p.id;
      p.replaceWith(h);
    });
    box.querySelectorAll('span[class]').forEach(function (s) { gdocWrap(s, styles); });
    box.querySelectorAll('a[href]').forEach(gdocLink);
    // Пустые строки между абзацами
    box.querySelectorAll('p, h1, h2, h3, h4, h5, h6').forEach(function (p) {
      if (!(p.textContent || '').trim() && !p.querySelector('img, svg, iframe, video')) p.remove();
    });
    box.querySelectorAll('[class]').forEach(function (el) { el.removeAttribute('class'); });

    var text = (box.textContent || '').trim();
    if (text.length < 1 && !box.querySelector('img')) return null;
    return {
      title: gdocTitle(doc),
      content: box,
      textContent: text,
      byline: '',
      siteName: 'Google Документы',
      lang: '',   // язык определит чтение вслух по самому тексту
      dir: '',
    };
  }

  var GDOC_FAIL = {
    access: 'Не получилось открыть текст документа: похоже, нет доступа к нему или нужно войти в аккаунт Google',
    empty: 'В этом документе не нашлось текста для режима чтения',
    error: 'Не получилось загрузить текст документа. Проверьте интернет и попробуйте ещё раз',
  };

  function readingMinutes(text) {
    var words = (text || '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 190));
  }

  function siteName(article) {
    if (article.siteName && article.siteName.length < 60) return article.siteName;
    return location.hostname.replace(/^www\./, '');
  }

  // ───── Оформление ─────

  function css() {
    return [
      ':host { all: initial; }',
      '* { box-sizing: border-box; }',
      '.scroller { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; outline: none;',
      '  background: var(--bg); color: var(--text); cursor: var(--gb-arrow, default);',
      '  -webkit-text-size-adjust: 100%; text-size-adjust: 100%; overscroll-behavior: contain; scroll-behavior: auto; }',
      '.bar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;',
      '  padding: 8px 14px; background: var(--bar); border-bottom: 1px solid var(--line);',
      '  -webkit-backdrop-filter: blur(14px) saturate(1.4); backdrop-filter: blur(14px) saturate(1.4);',
      '  font: 14px/1.2 ' + FONTS.sans + '; transition: transform .22s ease; }',
      '.bar.hidden { transform: translateY(-110%); }',
      '.bar .grow { flex: 1 1 auto; min-width: 4px; }',
      '.bar .site { color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }',
      'button { font: inherit; color: var(--text); background: transparent; border: 1px solid transparent; border-radius: 999px;',
      '  min-width: 34px; height: 34px; padding: 0 10px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;',
      '  cursor: var(--gb-hand, pointer); -webkit-tap-highlight-color: transparent; }',
      'button:hover { background: var(--line); }',
      'button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }',
      'button.on { border-color: var(--accent); color: var(--accent); }',
      'button svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }',
      '.group { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 999px; background: var(--code); }',
      '.font-serif { font-family: ' + FONTS.serif + '; font-size: 16px; }',
      '.font-sans { font-family: ' + FONTS.sans + '; font-size: 15px; }',
      '.dot { width: 26px; min-width: 26px; height: 26px; padding: 0; border: 2px solid var(--line); }',
      '.dot.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--bg) inset; }',
      '.dot-auto { background: linear-gradient(135deg, #faf9f6 50%, #1c1d20 50%); }',
      '.dot-light { background: #faf9f6; } .dot-sepia { background: #f4ecd8; } .dot-dark { background: #1c1d20; }',
      '.size-label { min-width: 28px; text-align: center; color: var(--muted); font-size: 12px; }',
      'article { max-width: 680px; margin: 0 auto; padding: 34px 24px 90px; font-family: var(--font); font-size: var(--size);',
      '  line-height: 1.65; color: var(--text); overflow-wrap: break-word; word-wrap: break-word; hyphens: auto; }',
      '.mobile article { padding: 22px 18px 70px; line-height: 1.6; }',
      '.kicker { font: 600 13px/1.3 ' + FONTS.sans + '; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); margin: 0 0 12px; }',
      'h1.title { font-family: var(--font); font-size: 1.75em; line-height: 1.22; margin: 0 0 14px; font-weight: 700; }',
      '.meta { font: 14px/1.4 ' + FONTS.sans + '; color: var(--muted); margin: 0 0 26px; padding-bottom: 20px; border-bottom: 1px solid var(--line); }',
      '.content p, .content blockquote, .content figure, .content pre, .content table, .content ul, .content ol { cursor: var(--gb-text, text); }',
      '.content p { margin: 0 0 1em; }',
      '.content h1, .content h2, .content h3, .content h4, .content h5, .content h6 { line-height: 1.3; margin: 1.6em 0 .6em; font-weight: 700; cursor: var(--gb-text, text); }',
      '.content h1 { font-size: 1.45em; } .content h2 { font-size: 1.3em; } .content h3 { font-size: 1.15em; } .content h4, .content h5, .content h6 { font-size: 1em; }',
      '.content a { color: var(--accent); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; cursor: var(--gb-hand, pointer); }',
      '.content img, .content video, .content svg, .content picture, .content canvas { max-width: 100%; height: auto; }',
      '.content img { display: block; margin: 1.2em auto; border-radius: 6px; }',
      '.content p img, .content li img { display: inline-block; margin: 0; vertical-align: middle; }',
      '.content figure { margin: 1.4em 0; }',
      '.content figcaption, .content .caption { font: 14px/1.45 ' + FONTS.sans + '; color: var(--muted); margin-top: .5em; text-align: center; }',
      '.content iframe { display: block; width: 100%; aspect-ratio: 16 / 9; height: auto; border: 0; margin: 1.2em 0; border-radius: 6px; }',
      '.content blockquote { margin: 1.2em 0; padding: .2em 0 .2em 1em; border-left: 3px solid var(--accent); color: var(--muted); }',
      '.content ul, .content ol { padding-left: 1.4em; margin: 0 0 1em; }',
      '.content li { margin: .3em 0; cursor: var(--gb-text, text); }',
      '.content pre { background: var(--code); padding: 12px 14px; border-radius: 8px; overflow-x: auto; white-space: pre; font-size: .82em; line-height: 1.5; }',
      '.content code { font-family: Consolas, "Cascadia Mono", "Roboto Mono", monospace; font-size: .9em; background: var(--code); padding: .1em .3em; border-radius: 4px; }',
      '.content pre code { background: none; padding: 0; font-size: 1em; }',
      '.content table { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: .9em; margin: 1.2em 0; }',
      '.content td, .content th { border: 1px solid var(--line); padding: 6px 10px; text-align: left; vertical-align: top; }',
      '.content hr { border: 0; border-top: 1px solid var(--line); margin: 2em 0; }',
      '.content sup, .content sub { line-height: 0; }',
      '.gb-speaking { background: var(--hl); border-radius: 4px; box-shadow: 0 0 0 .25em var(--hl); transition: background .2s ease; }',
      '.toast { position: fixed; left: 50%; top: 18px; transform: translateX(-50%); max-width: calc(100% - 32px);',
      '  background: rgba(32,33,36,.94); color: #fff; font: 14px/1.4 ' + FONTS.sans + '; padding: 10px 16px; border-radius: 10px;',
      '  box-shadow: 0 6px 24px rgba(0,0,0,.25); pointer-events: none; opacity: 0; transition: opacity .2s ease; }',
      '.toast.show { opacity: 1; }',
      '@media (prefers-reduced-motion: reduce) { .bar { transition: none; } }',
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

  // Слой поверх страницы: верхний слой (popover), иначе — fixed с максимальным z-index
  function makeHost() {
    var host = document.createElement('glassbrowser-reader');
    var s = host.style;
    var set = function (k, v) { s.setProperty(k, v, 'important'); };
    set('all', 'initial');
    set('position', 'fixed'); set('inset', '0'); set('top', '0'); set('left', '0');
    set('width', '100vw'); set('height', '100vh'); set('max-width', 'none'); set('max-height', 'none');
    set('margin', '0'); set('padding', '0'); set('border', '0'); set('overflow', 'hidden');
    set('z-index', '2147483647'); set('display', 'block'); set('background', 'transparent');
    set('color-scheme', 'normal'); set('opacity', '1'); set('visibility', 'visible'); set('transform', 'none');
    set('filter', 'none'); set('pointer-events', 'auto');
    return host;
  }

  function svgIcon(paths) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  function button(label, title, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    if (label) b.textContent = label;
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    if (cls) b.className = cls;
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); onClick(); });
    return b;
  }

  function buildBar(article) {
    var bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Режим чтения');

    var exit = button('', 'Выйти из режима чтения', 'exit', function () { close(); send({ type: 'close' }); });
    exit.appendChild(svgIcon(['M6 6l12 12M18 6L6 18']));
    bar.appendChild(exit);

    var site = document.createElement('span');
    site.className = 'site';
    site.textContent = siteName(article);
    bar.appendChild(site);

    var grow = document.createElement('span');
    grow.className = 'grow';
    bar.appendChild(grow);

    var speak = button('', 'Читать вслух', 'speak', function () { send({ type: 'speak' }); });
    speak.appendChild(svgIcon(['M4 9.5h3.5L12 5.8v12.4l-4.5-3.7H4z', 'M15.5 9.2a4 4 0 0 1 0 5.6', 'M18.2 6.6a7.6 7.6 0 0 1 0 10.8']));
    bar.appendChild(speak);

    var sizes = document.createElement('span');
    sizes.className = 'group';
    var smaller = button('A−', 'Мельче', 'font-sans', function () { stepSize(-1); });
    var sizeLabel = document.createElement('span');
    sizeLabel.className = 'size-label';
    var bigger = button('A+', 'Крупнее', 'font-sans', function () { stepSize(1); });
    sizes.appendChild(smaller); sizes.appendChild(sizeLabel); sizes.appendChild(bigger);
    bar.appendChild(sizes);

    var fonts = document.createElement('span');
    fonts.className = 'group';
    var serif = button('Аа', 'Шрифт с засечками', 'font-serif', function () { change({ font: 'serif' }); });
    var sans = button('Аа', 'Шрифт без засечек', 'font-sans', function () { change({ font: 'sans' }); });
    fonts.appendChild(serif); fonts.appendChild(sans);
    bar.appendChild(fonts);

    var bgs = document.createElement('span');
    bgs.className = 'group';
    var dots = {};
    BG_CHOICES.forEach(function (c) {
      var d = button('', c[1], 'dot dot-' + c[0], function () { change({ bg: c[0] }); });
      dots[c[0]] = d;
      bgs.appendChild(d);
    });
    bar.appendChild(bgs);

    return { bar: bar, sizeLabel: sizeLabel, smaller: smaller, bigger: bigger, serif: serif, sans: sans, dots: dots };
  }

  function stepSize(delta) {
    var i = SIZES.indexOf(prefs.size);
    var next = SIZES[Math.max(0, Math.min(SIZES.length - 1, i + delta))];
    if (next !== prefs.size) change({ size: next });
  }

  function change(o) {
    setPrefs(o);
    paint();
    send({ type: 'prefs', size: prefs.size, font: prefs.font, bg: prefs.bg });
  }

  function paint() {
    if (!state) return;
    var sc = scheme();
    var s = state.scroller.style;
    s.setProperty('--bg', sc.t.bg);
    s.setProperty('--text', sc.t.text);
    s.setProperty('--muted', sc.t.muted);
    s.setProperty('--line', sc.t.line);
    s.setProperty('--bar', sc.t.bar);
    s.setProperty('--code', sc.t.code);
    s.setProperty('--accent', sc.accent);
    s.setProperty('--hl', hexAlpha(sc.accent, sc.name === 'dark' ? 0.28 : 0.2));
    s.setProperty('--font', FONTS[prefs.font]);
    s.setProperty('--size', prefs.size + 'px');
    s.setProperty('color-scheme', sc.name === 'dark' ? 'dark' : 'light');
    state.scroller.classList.toggle('mobile', !!prefs.mobile);
    var ui = state.ui;
    ui.sizeLabel.textContent = String(prefs.size);
    ui.smaller.disabled = prefs.size === SIZES[0];
    ui.bigger.disabled = prefs.size === SIZES[SIZES.length - 1];
    ui.serif.classList.toggle('on', prefs.font === 'serif');
    ui.sans.classList.toggle('on', prefs.font === 'sans');
    Object.keys(ui.dots).forEach(function (k) { ui.dots[k].classList.toggle('on', prefs.bg === k); });
  }

  function hexAlpha(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // Чтение вслух (reader/speak.js) узнаёт, что режим чтения открылся или закрылся
  function speakHook() {
    try { if (window.__glassSpeak) window.__glassSpeak.readerChanged(); } catch (e) { /* чтение вслух не запущено */ }
  }

  // На телефоне сайты в «версии для ПК» шириной 980px — без этого текст был бы мелким
  function fixViewport() {
    if (!prefs.mobile) return null;
    var meta = document.querySelector('meta[name="viewport"]');
    var saved = { meta: meta, content: meta ? meta.getAttribute('content') : null, added: false };
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'viewport');
      (document.head || document.documentElement).appendChild(meta);
      saved.meta = meta;
      saved.added = true;
    }
    meta.setAttribute('content', 'width=device-width, initial-scale=1');
    return saved;
  }

  function restoreViewport(saved) {
    if (!saved || !saved.meta) return;
    if (saved.added) saved.meta.remove();
    else if (saved.content == null) saved.meta.removeAttribute('content');
    else saved.meta.setAttribute('content', saved.content);
  }

  // Короткое сообщение поверх страницы (например, «статья не найдена»).
  // ms = 0 — висит, пока не убрать; возвращает функцию, которая его убирает.
  function toast(text, ms) {
    var host = makeHost();
    host.style.setProperty('pointer-events', 'none', 'important');
    host.style.setProperty('background', 'transparent', 'important');
    var shadow = host.attachShadow({ mode: 'closed' });
    attachCss(shadow);
    var t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = text;
    shadow.appendChild(t);
    (document.documentElement || document.body).appendChild(host);
    setTimeout(function () { t.classList.add('show'); }, 10);
    var gone = false;
    var hide = function () {
      if (gone) return;
      gone = true;
      t.classList.remove('show');
      setTimeout(function () { host.remove(); }, 400);
    };
    if (ms !== 0) setTimeout(hide, ms || 2600);
    return hide;
  }

  function stop(e) { e.stopPropagation(); }

  var pending = null;    // текст Google Документа ещё загружается

  function open(opts) {
    setPrefs(opts);
    var speakAfter = !!(opts && opts.speakAfter === true);   // сразу после открытия — читать вслух
    if (state) { paint(); return { ok: true, title: state.title }; }
    if (pending) { if (speakAfter) pending.speak = true; return { ok: true, pending: true }; }
    if (!document.documentElement) return { ok: false };

    var gdoc = gdocUrl();
    if (gdoc) {
      var p = pending = { speak: speakAfter, hide: null, xhr: null };
      p.hide = toast('Загружаю текст документа…', 0);
      p.xhr = loadGdoc(gdoc, function (article, why) {
        if (pending !== p) return;   // режим чтения уже закрыли
        pending = null;
        p.hide();
        if (!article) {
          toast(GDOC_FAIL[why] || GDOC_FAIL.error, 4500);
          send({ type: 'close' });
          return;
        }
        show(article);
        if (p.speak) send({ type: 'speak' });
      });
      return { ok: true, pending: true, title: document.title };
    }

    var article = extract();
    if (!article) {
      toast('На этой странице не нашлось текста статьи для режима чтения');
      return { ok: false };
    }
    show(article);
    return { ok: true, title: state.title };
  }

  function show(article) {
    var host = makeHost();
    var shadow = host.attachShadow({ mode: 'closed' });
    attachCss(shadow);

    var scroller = document.createElement('div');
    scroller.className = 'scroller';
    scroller.tabIndex = -1;
    if (article.lang) scroller.setAttribute('lang', article.lang);
    if (article.dir) scroller.setAttribute('dir', article.dir);

    var ui = buildBar(article);
    scroller.appendChild(ui.bar);

    var art = document.createElement('article');
    var kicker = document.createElement('p');
    kicker.className = 'kicker';
    kicker.setAttribute('data-gb-nospeak', '');   // чтение вслух начинает с заголовка
    kicker.textContent = siteName(article);
    art.appendChild(kicker);

    var h1 = document.createElement('h1');
    h1.className = 'title';
    h1.textContent = article.title || document.title || '';
    art.appendChild(h1);

    var meta = document.createElement('p');
    meta.className = 'meta';
    meta.setAttribute('data-gb-nospeak', '');
    var bits = [];
    if (article.byline && article.byline.length < 120) bits.push(article.byline.trim());
    bits.push(readingMinutes(article.textContent) + ' мин чтения');
    meta.textContent = bits.join(' · ');
    art.appendChild(meta);

    var content = document.importNode(article.content, true);
    sanitize(content);
    // Заголовок статьи часто повторяется в начале текста — второй раз его не показываем
    var firstHeading = content.querySelector('h1, h2');
    if (firstHeading && h1.textContent && firstHeading.textContent.trim() === h1.textContent.trim()) firstHeading.remove();
    var body = document.createElement('div');
    body.className = 'content';
    body.appendChild(content);
    art.appendChild(body);
    scroller.appendChild(art);
    shadow.appendChild(scroller);

    // Ссылки на сноски внутри статьи (#…) — прокручиваем к ним, а не уходим со страницы
    body.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var url;
      try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
      if (url.hash && url.href.split('#')[0] === location.href.split('#')[0]) {
        var id = decodeURIComponent(url.hash.slice(1));
        var target = null;
        try { target = body.querySelector('[id="' + id.replace(/["\\]/g, '\\$&') + '"], [name="' + id.replace(/["\\]/g, '\\$&') + '"]'); } catch (err2) { target = null; }
        e.preventDefault();
        if (target) target.scrollIntoView({ block: 'start' });
      }
    });

    // Клавиши, колесо и касания не уходят к скриптам страницы
    ['keydown', 'keyup', 'keypress', 'wheel', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu']
      .forEach(function (type) { host.addEventListener(type, stop, false); });
    host.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); send({ type: 'close' }); }
    }, false);

    // Панель прячется при прокрутке вниз и появляется при прокрутке вверх
    var last = 0;
    scroller.addEventListener('scroll', function () {
      var y = scroller.scrollTop;
      if (y > last + 6 && y > 80) ui.bar.classList.add('hidden');
      else if (y < last - 6 || y <= 80) ui.bar.classList.remove('hidden');
      last = y;
    }, { passive: true });

    var root = document.documentElement;
    var saved = {
      overflow: root.style.getPropertyValue('overflow'),
      priority: root.style.getPropertyPriority('overflow'),
      viewport: fixViewport(),
      focus: document.activeElement,
    };
    root.style.setProperty('overflow', 'hidden', 'important');
    root.appendChild(host);
    var popover = false;
    try {
      if (typeof host.showPopover === 'function') {
        host.setAttribute('popover', 'manual');
        host.showPopover();
        popover = true;
      }
    } catch (e) { popover = false; }

    state = { host: host, scroller: scroller, ui: ui, saved: saved, popover: popover, title: h1.textContent, article: art, lang: article.lang || '' };
    paint();
    speakHook();
    try { scroller.focus({ preventScroll: true }); } catch (e) { scroller.focus(); }
  }

  function close() {
    if (pending) {
      var p = pending;
      pending = null;
      p.hide();
      try { if (p.xhr) p.xhr.abort(); } catch (e) { /* запрос уже закончился */ }
      return true;
    }
    if (!state) return false;
    var st = state;
    state = null;
    try { if (st.popover) st.host.hidePopover(); } catch (e) { /* уже скрыт */ }
    st.host.remove();
    var root = document.documentElement;
    if (st.saved.overflow) root.style.setProperty('overflow', st.saved.overflow, st.saved.priority);
    else root.style.removeProperty('overflow');
    restoreViewport(st.saved.viewport);
    try { if (st.saved.focus && st.saved.focus.focus) st.saved.focus.focus({ preventScroll: true }); } catch (e) { /* нет фокуса */ }
    speakHook();
    return true;
  }

  function apply(opts) {
    setPrefs(opts);
    paint();
    return !!state;
  }

  Object.defineProperty(window, '__glassReader', {
    value: Object.freeze({
      open: open, close: close, apply: apply,
      isOpen: function () { return !!state; },
      isPending: function () { return !!pending; },
      content: function () { return state ? state.article : null; },
      lang: function () { return state ? state.lang : ''; },
    }),
    configurable: false, enumerable: false, writable: false,
  });
})();

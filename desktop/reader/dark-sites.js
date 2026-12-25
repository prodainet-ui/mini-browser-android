// Тёмные сайты: светлая страница становится тёмной (цвета инвертируются, картинки и видео — нет).
// Уже тёмные страницы не трогаем. Таблица стилей создаётся через CSSStyleSheet,
// поэтому её не блокирует политика безопасности сайта (CSP). Такой же код есть
// на Android: app/src/main/assets/start/dark-sites.js. Вызов: __gbDark(вкл, перепроверить).
(function () {
  if (window.__gbDark) return;
  var sheet = null;
  var CSS = 'html{filter:invert(.9) hue-rotate(180deg)!important;background:#fff!important}'
    + 'img,video,picture,canvas,iframe,embed,object,svg image,[style*="background-image"],[style*="background: url"]'
    + '{filter:invert(1) hue-rotate(180deg)!important}';

  function lum(c) {
    var m = String(c || '').match(/[\d.]+/g);
    if (!m || m.length < 3) return null;
    if (m.length > 3 && +m[3] < 0.1) return null;          // прозрачный фон — смотрим дальше
    return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
  }
  function pageIsLight() {
    var l = document.body ? lum(getComputedStyle(document.body).backgroundColor) : null;
    if (l == null) l = lum(getComputedStyle(document.documentElement).backgroundColor);
    return l == null || l > 0.45;
  }
  function remove() {
    if (!sheet) return;
    var s = sheet;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (x) { return x !== s; });
    sheet = null;
  }
  // recheck: после загрузки стилей сайта проверяем ещё раз (без нашей таблицы), светлая ли страница
  window.__gbDark = function (on, recheck) {
    if (!on) { remove(); return 'off'; }
    if (sheet && !recheck) return 'on';
    remove();
    if (!pageIsLight()) return 'dark-already';
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
      return 'on';
    } catch (e) { sheet = null; return 'error'; }
  };
})();

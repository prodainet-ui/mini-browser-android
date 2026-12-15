'use strict';
// Глянцевые курсоры в стиле Frutiger Aero. Нарисованы вручную в SVG, без сторонних картинок.
// Каждый курсор 32×32, точка нажатия — [x, y].

const svgUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

const AERO = {
  arrow: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="f" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#d9f3ff"/><stop offset=".45" stop-color="#4fb8ef"/><stop offset="1" stop-color="#0d6fb8"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".15"/></linearGradient><clipPath id="c"><path d="M2 2V24.5L7.3 19.4 11 27.6 14.6 26 11 18H18.2Z"/></clipPath></defs><path d="M3 3.2V25.7L8.3 20.6 12 28.8 15.6 27.2 12 19.2H19.2Z" fill="#00304f" opacity=".28"/><path d="M2 2V24.5L7.3 19.4 11 27.6 14.6 26 11 18H18.2Z" fill="url(#f)" stroke="#073f66" stroke-width="2.6" stroke-linejoin="round"/><path d="M2 2V24.5L7.3 19.4 11 27.6 14.6 26 11 18H18.2Z" fill="url(#f)" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/><g clip-path="url(#c)"><path d="M0 0H20L2.6 17.5 0 19Z" fill="url(#g)" opacity=".75"/></g></svg>', hot: [2, 2], fallback: 'default' },
  hand: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="f" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#d9f3ff"/><stop offset=".45" stop-color="#4fb8ef"/><stop offset="1" stop-color="#0d6fb8"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient><g id="h"><rect x="10" y="1.5" width="5" height="16" rx="2.5"/><rect x="14.6" y="9.5" width="4.6" height="9" rx="2.3"/><rect x="18.8" y="10.5" width="4.4" height="9" rx="2.2"/><rect x="22.8" y="12" width="4.2" height="9" rx="2.1"/><path d="M10 15H27V22.5C27 26.8 24.4 29.5 20.2 29.5H16.4C13.4 29.5 11.6 28 10 25.6Z"/><rect x="5" y="13.5" width="5" height="12.5" rx="2.5" transform="rotate(-36 7.5 19.75)"/></g><clipPath id="c"><use href="#h"/></clipPath></defs><use href="#h" transform="translate(1 1.2)" fill="#00304f" opacity=".28"/><use href="#h" fill="#073f66" stroke="#073f66" stroke-width="2.6" stroke-linejoin="round"/><use href="#h" fill="#fff" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/><use href="#h" fill="url(#f)"/><g fill="none" stroke="#0a5b94" stroke-width=".8" stroke-linecap="round" opacity=".7"><path d="M15 15.6V18M19.1 15.6V19M23.1 16.6V20"/></g><g clip-path="url(#c)"><rect x="0" y="0" width="32" height="15" fill="url(#g)" opacity=".7"/></g></svg>', hot: [12, 2], fallback: 'pointer' },
  text: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfeaff"/><stop offset=".5" stop-color="#3aa9e8"/><stop offset="1" stop-color="#0d6fb8"/></linearGradient></defs><path d="M12 5.5H14.6C15.3 5.5 15.8 5.9 16 6.4C16.2 5.9 16.7 5.5 17.4 5.5H20M16 7V25M12 26.5H14.6C15.3 26.5 15.8 26.1 16 25.6C16.2 26.1 16.7 26.5 17.4 26.5H20M13.5 16H18.5" fill="none" stroke="#073f66" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 5.5H14.6C15.3 5.5 15.8 5.9 16 6.4C16.2 5.9 16.7 5.5 17.4 5.5H20M16 7V25M12 26.5H14.6C15.3 26.5 15.8 26.1 16 25.6C16.2 26.1 16.7 26.5 17.4 26.5H20M13.5 16H18.5" fill="none" stroke="url(#f)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', hot: [16, 16], fallback: 'text' },
};

const cursorValue = c => `url("${svgUrl(c.svg)}") ${c.hot[0]} ${c.hot[1]}, ${c.fallback}`;

// Таблица стилей «пользователя»: собственные курсоры сайтов (перетаскивание, изменение размера,
// игры и т. п.) остаются как есть, меняются только обычная стрелка, рука над ссылками и текстовый курсор.
// Переменные --gb-* читают страницы самого браузера (панель, начальная страница, «Стиль»).
function aeroCss() {
  const arrow = cursorValue(AERO.arrow), hand = cursorValue(AERO.hand), text = cursorValue(AERO.text);
  return `
:root { --gb-arrow: ${arrow}; --gb-hand: ${hand}; --gb-text: ${text}; }
html { cursor: ${arrow}; }
p, li, dd, dt, td, th, pre, code, blockquote, figcaption, caption, label, legend,
h1, h2, h3, h4, h5, h6, span, em, strong, b, i, small, mark, q, cite, time, abbr { cursor: ${text}; }
input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"],
input[type="tel"], input[type="password"], input[type="number"], textarea, [contenteditable=""],
[contenteditable="true"] { cursor: ${text}; }
a:any-link, a:any-link *, button, button *, summary, select, [role="button"], [role="button"] *,
[role="link"], [role="link"] *, [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"],
[role="radio"], [role="switch"], input[type="button"], input[type="submit"], input[type="reset"],
input[type="checkbox"], input[type="radio"], input[type="file"], input[type="range"],
input[type="color"], label[for] { cursor: ${hand}; }
:disabled, :disabled * { cursor: ${arrow}; }
`;
}

const previews = () => ({ arrow: svgUrl(AERO.arrow.svg), hand: svgUrl(AERO.hand.svg), text: svgUrl(AERO.text.svg) });

module.exports = { aeroCss, previews };

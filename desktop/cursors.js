'use strict';
// Наборы курсоров для вкладки «Стиль». Все нарисованы вручную в SVG, без сторонних картинок.
// Форма у наборов общая (стрелка, рука, курсор для текста), отличаются цвет, блик и размер.
// Курсор рисуется в сетке 32×32; size — итоговый размер в пикселях, hot — точка нажатия в сетке.

const ARROW = 'M2 2V24.5L7.3 19.4 11 27.6 14.6 26 11 18H18.2Z';
const HAND = '<rect x="10" y="1.5" width="5" height="16" rx="2.5"/>'
  + '<rect x="14.6" y="9.5" width="4.6" height="9" rx="2.3"/>'
  + '<rect x="18.8" y="10.5" width="4.4" height="9" rx="2.2"/>'
  + '<rect x="22.8" y="12" width="4.2" height="9" rx="2.1"/>'
  + '<path d="M10 15H27V22.5C27 26.8 24.4 29.5 20.2 29.5H16.4C13.4 29.5 11.6 28 10 25.6Z"/>'
  + '<rect x="5" y="13.5" width="5" height="12.5" rx="2.5" transform="rotate(-36 7.5 19.75)"/>';
const IBEAM = 'M12 5.5H14.6C15.3 5.5 15.8 5.9 16 6.4C16.2 5.9 16.7 5.5 17.4 5.5H20M16 7V25'
  + 'M12 26.5H14.6C15.3 26.5 15.8 26.1 16 25.6C16.2 26.1 16.7 26.5 17.4 26.5H20';

// Наборы: [id, название, описание, параметры]
// fill — три цвета заливки сверху вниз, edge — внешняя обводка, rim — внутренний ободок,
// gloss — сила глянцевого блика, line — линии между пальцами, glow — свечение вместо тени,
// beam — цвет середины текстового курсора, если градиент на нём плохо виден.
const SETS = [
  ['aero', 'Frutiger Aero', 'Глянцевый голубой, как небо и вода',
    { fill: ['#d9f3ff', '#4fb8ef', '#0d6fb8'], edge: '#073f66', rim: '#ffffff', gloss: 0.75, line: '#0a5b94' }],
  ['aero-big', 'Frutiger Aero, крупный', 'Тот же голубой, в полтора раза больше',
    { fill: ['#d9f3ff', '#4fb8ef', '#0d6fb8'], edge: '#073f66', rim: '#ffffff', gloss: 0.75, line: '#0a5b94', size: 48 }],
  ['leaf', 'Зелёный лист', 'Сочная глянцевая зелень',
    { fill: ['#e6ffd4', '#6fd35a', '#1f8f3a'], edge: '#0c4a1c', rim: '#ffffff', gloss: 0.75, line: '#1a6e2c' }],
  ['sunset', 'Закат', 'Тёплый оранжевый с золотым бликом',
    { fill: ['#fff1c9', '#ffa25c', '#d9480f'], edge: '#6b2106', rim: '#ffffff', gloss: 0.7, line: '#a8380c' }],
  ['rose', 'Розовый кварц', 'Нежный розовый глянец',
    { fill: ['#ffe6f1', '#f48fb8', '#c2185b'], edge: '#5e0d2e', rim: '#ffffff', gloss: 0.7, line: '#9c1449' }],
  ['snow', 'Снежный', 'Белый матовый, спокойный',
    { fill: ['#ffffff', '#f4f7fa', '#d3dbe4'], edge: '#3a4450', rim: '#ffffff', gloss: 0.4, line: '#8a96a3' }],
  ['obsidian', 'Обсидиан', 'Чёрное стекло с белым ободком',
    { fill: ['#7a8190', '#2b2f36', '#0b0c0f'], edge: '#000000', rim: '#ffffff', gloss: 0.45, line: '#000000', beam: '#ffffff' }],
  ['neon', 'Неон', 'Тёмный с голубым свечением',
    { fill: ['#1b2a4a', '#0d1630', '#060a18'], edge: '#04121a', rim: '#3cf0ff', gloss: 0.3, line: '#3cf0ff', glow: '#3cf0ff' }],
];

// «Игроки 1–4»: указывающая рука с номером игрока на тыльной стороне ладони.
// Обычный курсор — белая стрелка с цветной обводкой и номером, над ссылками — белая рука с номером.
const PLAYERS = [
  ['player1', 'Игрок 1', 'Белые стрелка и рука с номером 1, обводка синяя', { n: 1, color: '#1e88e5', deep: '#0b4f9c', light: '#bfe1ff', ink: '#ffffff' }],
  ['player2', 'Игрок 2', 'Белые стрелка и рука с номером 2, обводка красная', { n: 2, color: '#e53935', deep: '#8e1414', light: '#ffd0cf', ink: '#ffffff' }],
  ['player3', 'Игрок 3', 'Белые стрелка и рука с номером 3, обводка зелёная', { n: 3, color: '#43a047', deep: '#1b5e20', light: '#cdf0c9', ink: '#ffffff' }],
  ['player4', 'Игрок 4', 'Белые стрелка и рука с номером 4, обводка жёлтая', { n: 4, color: '#fbc02d', deep: '#8a5a00', light: '#fff1b8', ink: '#5d3f00' }],
];

// Цифры нарисованы линиями в рамке 5×9
const DIGITS = {
  1: 'M1 2L3 0V9',
  2: 'M0 2.2C0 .8 1.1 0 2.5 0S5 .9 5 2.3C5 4.4 0 6 0 9H5',
  3: 'M0 0H5L2.2 3.6C4 3.6 5 4.8 5 6.3 5 7.9 3.8 9 2.4 9 1.3 9 .4 8.5 0 7.6',
  4: 'M3.8 9V0L0 6.2H5.2',
};

function badge(p, fill, ink, cx = 18.6, cy = 22.4) {
  return `<circle cx="${cx}" cy="${cy}" r="5.6" fill="${fill}" stroke="#fff" stroke-width="1.1"/>`
    + `<path d="${DIGITS[p.n]}" transform="translate(${cx - 2.2} ${cy - 3.9}) scale(.86)" fill="none" stroke="${ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function playerHand(p, filled) {
  const grad = filled ? [p.light, p.color, p.deep] : ['#ffffff', '#f3f6f9', '#d5dde6'];
  const fill = '<defs>'
    + `<linearGradient id="f" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${grad[0]}"/><stop offset=".5" stop-color="${grad[1]}"/><stop offset="1" stop-color="${grad[2]}"/></linearGradient>`
    + '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
    + `<clipPath id="c">${HAND}</clipPath></defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${fill}`
    + `<g transform="translate(1 1.2)" fill="#000" opacity=".25">${HAND}</g>`
    + `<g fill="${p.deep}" stroke="${filled ? p.deep : p.color}" stroke-width="3" stroke-linejoin="round">${HAND}</g>`
    + `<g fill="url(#f)">${HAND}</g>`
    + `<path d="M15 15.6V18M19.1 15.6V18.5M23.1 16.6V19.5" fill="none" stroke="${filled ? p.deep : '#9aa7b4'}" stroke-width=".8" stroke-linecap="round" opacity=".7"/>`
    + `<g clip-path="url(#c)"><rect width="32" height="12" fill="url(#g)" opacity="${filled ? 0.55 : 0.8}"/></g>`
    + (filled ? badge(p, '#ffffff', p.deep) : badge(p, p.color, p.ink))
    + '</svg>';
}

function playerText(p) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">`
    + `<path d="${IBEAM}" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${IBEAM}" fill="none" stroke="${p.color === '#fbc02d' ? p.deep : p.color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
    + '</svg>';
}

function playerArrow(p) {
  const shape = `<path d="${ARROW}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs>`
    + '<linearGradient id="f" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f3f6f9"/><stop offset="1" stop-color="#d5dde6"/></linearGradient>'
    + `<clipPath id="c">${shape}</clipPath></defs>`
    + `<g transform="translate(1 1.2)" fill="#000" opacity=".25">${shape}</g>`
    + `<g fill="${p.deep}" stroke="${p.color}" stroke-width="3" stroke-linejoin="round">${shape}</g>`
    + `<g fill="url(#f)">${shape}</g>`
    + `<g clip-path="url(#c)"><rect width="32" height="11" fill="#fff" opacity=".6"/></g>`
    + badge(p, p.color, p.ink, 23.2, 24.6)
    + '</svg>';
}

const buildPlayer = ([id, label, hint, p]) => ({
  id, label, hint,
  arrow: { svg: playerArrow(p), hot: [2, 2], fallback: 'default' },
  hand: { svg: playerHand(p, false), hot: [12, 2], fallback: 'pointer' },
  text: { svg: playerText(p), hot: [16, 16], fallback: 'text' },
});

const svgUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

function defs(p, clip) {
  const [a, b, c] = p.fill;
  return '<defs>'
    + `<linearGradient id="f" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".45" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`
    + '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>'
    + (p.glow ? '<filter id="b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.3"/></filter>' : '')
    + (clip ? `<clipPath id="c">${clip}</clipPath>` : '')
    + '</defs>';
}

const wrap = (p, body) => {
  const s = p.size || 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 32 32">${body}</svg>`;
};

// Тень (или свечение у неона) под фигурой
const under = (p, shape) => (p.glow
  ? `<g fill="${p.glow}" stroke="${p.glow}" stroke-width="2" opacity=".85" filter="url(#b)">${shape}</g>`
  : `<g transform="translate(1 1.2)" fill="#00304f" opacity=".28">${shape}</g>`);

function arrowSvg(p) {
  const shape = `<path d="${ARROW}"/>`;
  return wrap(p, defs(p, shape)
    + under(p, shape)
    + `<path d="${ARROW}" fill="url(#f)" stroke="${p.edge}" stroke-width="2.6" stroke-linejoin="round"/>`
    + `<path d="${ARROW}" fill="url(#f)" stroke="${p.rim}" stroke-width="1.1" stroke-linejoin="round"/>`
    + `<g clip-path="url(#c)"><path d="M0 0H20L2.6 17.5 0 19Z" fill="url(#g)" opacity="${p.gloss}"/></g>`);
}

function handSvg(p) {
  return wrap(p, defs(p, HAND)
    + under(p, HAND)
    + `<g fill="${p.edge}" stroke="${p.edge}" stroke-width="2.6" stroke-linejoin="round">${HAND}</g>`
    + `<g fill="${p.rim}" stroke="${p.rim}" stroke-width="1.1" stroke-linejoin="round">${HAND}</g>`
    + `<g fill="url(#f)">${HAND}</g>`
    + `<path d="M15 15.6V18M19.1 15.6V19M23.1 16.6V20" fill="none" stroke="${p.line}" stroke-width=".8" stroke-linecap="round" opacity=".7"/>`
    + `<g clip-path="url(#c)"><rect width="32" height="15" fill="url(#g)" opacity="${p.gloss}"/></g>`);
}

function textSvg(p) {
  const glow = p.glow
    ? `<path d="${IBEAM}" fill="none" stroke="${p.glow}" stroke-width="3.4" stroke-linecap="round" opacity=".85" filter="url(#b)"/>`
    : '';
  return wrap(p, defs(p)
    + glow
    + `<path d="${IBEAM}" fill="none" stroke="${p.edge}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${IBEAM}" fill="none" stroke="${p.beam || (p.glow ? p.rim : 'url(#f)')}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
}

function build([id, label, hint, p]) {
  const k = (p.size || 32) / 32;
  const hot = ([x, y]) => [Math.round(x * k), Math.round(y * k)];
  return {
    id, label, hint,
    arrow: { svg: arrowSvg(p), hot: hot([2, 2]), fallback: 'default' },
    hand: { svg: handSvg(p), hot: hot([12, 2]), fallback: 'pointer' },
    text: { svg: textSvg(p), hot: hot([16, 16]), fallback: 'text' },
  };
}

const BUILT = new Map([...SETS.map(s => [s[0], build(s)]), ...PLAYERS.map(s => [s[0], buildPlayer(s)])]);
const cursorValue = c => `url("${svgUrl(c.svg)}") ${c.hot[0]} ${c.hot[1]}, ${c.fallback}`;

// Таблица стилей «пользователя» (её перебивают стили самой страницы).
// Собственные курсоры сайтов (перетаскивание, изменение размера, игры и т. п.) остаются как есть,
// меняются только обычная стрелка, рука над ссылками и кнопками и текстовый курсор.
//
// Стрелка задаётся всему документу, поэтому текстовый курсор ставим только там, где точно текст:
// в полях ввода и в блоках сплошного текста. Строчные элементы (span, label, small и т. п.) свой
// курсор не задают, а берут его у родителя: в абзаце — текстовый, в кнопке — руку, в панели — стрелку.
// Иначе над значками и подписями оставался текстовый курсор там, где Windows показывает стрелку.
//
// ui = true — для страниц самого браузера (панель с адресной строкой, начальная страница, «Стиль»):
// там только стрелка, рука над ссылками и текстовый курсор в полях; кнопки берут --gb-* из своих стилей.
function css(id, { ui = false } = {}) {
  const set = BUILT.get(id);
  if (!set) return '';
  const arrow = cursorValue(set.arrow), hand = cursorValue(set.hand), text = cursorValue(set.text);
  const fields = `input:not([type]), input[type="text"], input[type="search"], input[type="email"], input[type="url"],
input[type="tel"], input[type="password"], input[type="number"], textarea, [contenteditable=""],
[contenteditable="true"] { cursor: ${text}; }`;
  if (ui) {
    return `
:root { --gb-arrow: ${arrow}; --gb-hand: ${hand}; --gb-text: ${text}; }
html { cursor: ${arrow}; }
a:any-link { cursor: ${hand}; }
${fields}
`;
  }
  return `
:root { --gb-arrow: ${arrow}; --gb-hand: ${hand}; --gb-text: ${text}; }
html { cursor: ${arrow}; }
p, pre, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th,
article li, main li, [role="main"] li { cursor: ${text}; }
${fields}
a:any-link, a:any-link *, button, button *, summary, select, [role="button"], [role="button"] *,
[role="link"], [role="link"] *, [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"],
[role="radio"], [role="switch"], input[type="button"], input[type="submit"], input[type="reset"],
input[type="checkbox"], input[type="radio"], input[type="file"], input[type="range"],
input[type="color"], label[for] { cursor: ${hand}; }
:disabled, :disabled * { cursor: ${arrow}; }
[data-gb-cur="hand"] { cursor: ${hand} !important; }
[data-gb-cur="arrow"] { cursor: ${arrow} !important; }
[data-gb-cur="text"] { cursor: ${text} !important; }
`;
}

// Для вкладки «Стиль»: список наборов с картинками для превью
const list = () => [...BUILT.values()].map(s => ({
  id: s.id, label: s.label, hint: s.hint,
  preview: { arrow: svgUrl(s.arrow.svg), hand: svgUrl(s.hand.svg), text: svgUrl(s.text.svg) },
}));

const ids = () => [...BUILT.keys()];

module.exports = { css, list, ids, _svg: BUILT };

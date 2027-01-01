'use strict';
// Защита от адресов с буквами-двойниками: «gооgle.com», где «о» русская, выглядит как google.com.
// Адрес переводим из вида xn--… в обычные буквы, делим по точкам и смотрим каждую часть отдельно:
//   • в одной части смешаны разные алфавиты (кириллица и латиница, греческий и латиница…) — подозрительно;
//   • часть целиком из русских букв, похожих на латинские («сор» = «cop»), в зоне вроде .com — подозрительно.
// «пример.com» — нормальный адрес: кириллица и латиница в разных частях.
// Те же правила на Android: app/src/main/java/kz/marzhan/browser/Homoglyph.java.

const { domainToUnicode } = require('url');

// Письменности, которые различаем. Цифры, дефис и прочие общие знаки ни к одной не относятся.
const SCRIPTS = ['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Georgian', 'Cherokee', 'Arabic', 'Hebrew', 'Thai',
  'Devanagari', 'Bengali', 'Tamil', 'Ethiopic', 'Coptic', 'Canadian_Aboriginal', 'Han', 'Hiragana', 'Katakana',
  'Hangul', 'Bopomofo'].map(name => [name, new RegExp(`\\p{Script=${name}}`, 'u')]);
const LETTER = /\p{L}|\p{M}/u;

// Смесь с латиницей, обычная для китайского, японского и корейского: её не считаем подозрительной
const CJK_MIXES = [
  ['Latin', 'Han', 'Hiragana', 'Katakana'],
  ['Latin', 'Han', 'Hangul'],
  ['Latin', 'Han', 'Bopomofo'],
];

// Буквы, которые выглядят как латинские
const LOOKALIKE = {
  а: 'a', с: 'c', ԁ: 'd', е: 'e', ԍ: 'g', һ: 'h', і: 'i', ј: 'j', ӏ: 'l', о: 'o', р: 'p', ԛ: 'q', ѕ: 's',
  ԝ: 'w', х: 'x', у: 'y', ү: 'y', п: 'n', г: 'r',
  α: 'a', ο: 'o', ρ: 'p', ν: 'v', ι: 'i', κ: 'k', υ: 'u', χ: 'x',
};

// Зоны, где адрес целиком на кириллице — обычное дело
const CYRILLIC_TLDS = new Set(['ru', 'su', 'by', 'ua', 'kz', 'bg', 'rs', 'mk', 'kg', 'tj', 'mn', 'uz', 'moscow']);

// Известные сайты: имя из одних двойников, похожее на них, подозрительно в любой зоне
const KNOWN = new Set(['google', 'gmail', 'youtube', 'apple', 'icloud', 'paypal', 'facebook', 'instagram', 'whatsapp',
  'telegram', 'microsoft', 'outlook', 'live', 'office', 'amazon', 'netflix', 'github', 'twitter', 'tiktok', 'discord',
  'steam', 'steampowered', 'roblox', 'epicgames', 'yandex', 'mail', 'vk', 'kaspi', 'halykbank', 'homebank', 'egov',
  'sber', 'sberbank', 'tinkoff', 'binance', 'wildberries', 'ozon', 'olx', 'avito', 'openai', 'chatgpt', 'claude']);

const SCRIPT_NAMES = {
  Latin: 'латиница', Cyrillic: 'кириллица', Greek: 'греческие буквы', Armenian: 'армянские буквы',
  Georgian: 'грузинские буквы', Cherokee: 'буквы чероки', Arabic: 'арабские буквы', Hebrew: 'буквы иврита',
};

function scriptOf(ch) {
  for (const [name, re] of SCRIPTS) if (re.test(ch)) return name;
  return LETTER.test(ch) ? 'Other' : null;
}

function isIp(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

/** Похожий адрес латиницей, если каждую не латинскую букву можно заменить двойником; иначе null. */
function skeleton(label) {
  let out = '';
  for (const ch of label) {
    const s = scriptOf(ch);
    if (s === null || s === 'Latin') out += ch;
    else if (LOOKALIKE[ch]) out += LOOKALIKE[ch];
    else return null;
  }
  return out;
}

/**
 * Проверка имени сайта. Возвращает null, если всё в порядке, иначе
 * { reason: 'mixed' | 'lookalike', host, unicode, label, scripts, looksLike, marks }.
 * marks — номера символов в unicode, которые стоит выделить (буквы «чужого» алфавита).
 */
function checkHost(host) {
  if (typeof host !== 'string') return null;
  host = host.trim().toLowerCase().replace(/\.$/, '');
  if (!host || isIp(host) || !host.includes('.')) return null;
  let unicode = host.split('.').some(l => l.startsWith('xn--')) ? domainToUnicode(host) : host;
  if (!unicode) unicode = host;          // адрес не разобрать — оставляем как есть
  const labels = unicode.split('.');
  const tld = labels[labels.length - 1];
  const tldCyrillic = CYRILLIC_TLDS.has(tld) || [...tld].some(ch => scriptOf(ch) === 'Cyrillic');
  const tldGreek = tld === 'gr' || [...tld].some(ch => scriptOf(ch) === 'Greek');

  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    const counts = new Map();
    for (const ch of label) {
      const s = scriptOf(ch);
      if (s) counts.set(s, (counts.get(s) || 0) + 1);
    }
    const scripts = [...counts.keys()];
    let reason = null;
    if (scripts.length > 1 && !CJK_MIXES.some(mix => scripts.every(s => mix.includes(s)))) reason = 'mixed';
    else if (i < labels.length - 1 && scripts.length === 1 && (scripts[0] === 'Cyrillic' || scripts[0] === 'Greek')) {
      const sk = skeleton(label);
      if (sk && /[a-z]/.test(sk) && (KNOWN.has(sk) || (scripts[0] === 'Cyrillic' ? !tldCyrillic : !tldGreek))) reason = 'lookalike';
    }
    if (!reason) continue;

    // Похожий адрес латиницей, если все буквы заменяются двойниками
    const alike = labels.map(skeleton);
    const looksLike = alike.every(Boolean) && alike.join('.') !== unicode ? alike.join('.') : null;

    // Выделяем буквы алфавита, которого в этой части меньше (или все не латинские)
    const main = reason === 'lookalike' ? 'Latin'
      : scripts.includes('Latin') ? 'Latin' : [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const marks = [];
    let pos = labels.slice(0, i).reduce((n, l) => n + [...l].length + 1, 0);
    for (const ch of label) {
      const s = scriptOf(ch);
      if (s && s !== main) marks.push(pos);
      pos++;
    }
    return { reason, host, unicode, label, scripts, looksLike, marks };
  }
  return null;
}

/** Проверка адреса страницы: только http и https. */
function checkUrl(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  let host;
  try { host = new URL(url).hostname; } catch { return null; }
  return checkHost(host);
}

/** Текст предупреждения по-русски. */
function describe(w) {
  if (!w) return '';
  if (w.reason === 'lookalike') {
    return `Адрес написан русскими буквами, похожими на латинские${w.looksLike ? `, и выглядит как ${w.looksLike}` : ''}.`;
  }
  const names = w.scripts.map(s => SCRIPT_NAMES[s] || 'другие буквы');
  return `В одной части адреса смешаны ${[...new Set(names)].join(' и ')}${w.looksLike ? `: он выглядит как ${w.looksLike}` : ''}.`;
}

module.exports = { checkHost, checkUrl, describe };

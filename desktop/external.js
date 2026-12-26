'use strict';
// «Открыть в другом браузере»: страница уходит в браузер, который выбран в Windows по умолчанию.
// Google не пускает в аккаунт из встроенных браузеров (страница «Не удалось войти в аккаунт —
// возможно, этот браузер или приложение небезопасны»). Обходить эту проверку мы не пытаемся:
// Glassbrowser только замечает такую страницу и предлагает продолжить в обычном браузере.

const { shell } = require('electron');

const ACCOUNTS_HOST = 'accounts.google.com';

const parse = u => { try { return new URL(String(u || '')); } catch { return null; } };
const isWeb = u => { const p = parse(u); return !!p && (p.protocol === 'https:' || p.protocol === 'http:'); };
const isAccounts = u => parse(u)?.hostname === ACCOUNTS_HOST;

/** Адрес самой страницы отказа Google: accounts.google.com/…/rejected… */
function isGoogleBlockUrl(url) {
  const p = parse(url);
  return !!p && p.protocol === 'https:' && p.hostname === ACCOUNTS_HOST && /rejected/i.test(p.pathname);
}

// Запасная проверка по тексту — на случай, если Google сменит адрес страницы. Только на accounts.google.com.
const BLOCK_TEXT_CHECK = `(() => {
  const t = (document.body && document.body.innerText || '').slice(0, 4000);
  return /Возможно, этот браузер или приложение небезопасны|This browser or app may not be secure|Couldn['’]t sign you in/i.test(t);
})()`;

/** Проверяет, показывает ли вкладка страницу отказа Google. */
async function detectGoogleBlock(wc) {
  if (!wc || wc.isDestroyed()) return false;
  const url = wc.getURL();
  if (isGoogleBlockUrl(url)) return true;
  if (!isAccounts(url)) return false;
  try { return !!(await wc.executeJavaScriptInIsolatedWorld(1002, [{ code: BLOCK_TEXT_CHECK }])); } catch { return false; }
}

/**
 * Куда вести пользователя со страницы отказа: туда, куда он шёл.
 * 1) параметр continue, если он ведёт на сам сайт (не на accounts.google.com);
 * 2) последняя страница этой вкладки до входа в Google — с неё можно снова нажать «Войти через Google»;
 * 3) обычная страница входа Google.
 */
function blockTarget(wc, extraBack) {
  const cont = parse(wc.getURL())?.searchParams.get('continue');
  if (cont && isWeb(cont) && !isAccounts(cont)) return cont;
  const back = [];
  try {
    const h = wc.navigationHistory;
    for (let i = h.getActiveIndex() - 1; i >= 0; i--) back.push(h.getEntryAtIndex(i)?.url);
  } catch { /* старая история недоступна */ }
  if (extraBack) back.push(extraBack);
  const prev = back.find(u => isWeb(u) && !isAccounts(u));
  return prev || `https://${ACCOUNTS_HOST}/`;
}

/** Открывает адрес в браузере по умолчанию. Только http(s) — никаких file:, javascript: и прочего. */
function openInOtherBrowser(url) {
  if (!isWeb(url)) return false;
  shell.openExternal(url).catch(() => {});
  return true;
}

module.exports = { isWeb, isGoogleBlockUrl, detectGoogleBlock, blockTarget, openInOtherBrowser };

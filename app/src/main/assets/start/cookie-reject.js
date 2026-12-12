// Автоматический отказ от необязательных cookie. Скрипт ищет баннер согласия и нажимает
// «Отклонить все» / «Только необходимые». Работает с популярными системами согласия
// (OneTrust, Cookiebot, Didomi, Usercentrics, Quantcast, Google и др.) и с обычными баннерами,
// где кнопка подписана понятным текстом. Ничего не нажимает вне баннеров про cookie.
(function () {
  'use strict';
  if (window.__glassCookie) return;
  window.__glassCookie = true;

  // Известные кнопки отказа в системах согласия
  const SELECTORS = [
    '#onetrust-reject-all-handler', '.ot-pc-refuse-all-handler', '#onetrust-pc-btn-handler + #onetrust-reject-all-handler',
    '#CybotCookiebotDialogBodyButtonDecline', '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
    '#didomi-notice-disagree-button', '.didomi-continue-without-agreeing',
    'button[data-testid="uc-deny-all-button"]',
    '.qc-cmp2-summary-buttons button[mode="secondary"]',
    '.fc-cta-do-not-consent',
    '#truste-consent-required', '.truste-consent-required',
    '.cky-btn-reject', '#cookiescript_reject', '.cmplz-deny', '.cc-deny', '.cc-btn.cc-deny',
    '[data-cookiefirst-action="reject"]', '#sp-cc-rejectall-link', '.osano-cm-denyAll',
    '.iubenda-cs-reject-btn', '#axeptio_btn_dismiss', '.cookie-notice__reject', '#tarteaucitronAllDenied2',
    'button[data-cookiebanner="accept_only_essential_button"]', '[data-testid="cookie-policy-manage-dialog-decline-button"]',
  ];

  // Подписи кнопок отказа на разных языках (сравниваются целиком, без регистра)
  const REJECT_TEXT = new RegExp('^(' + [
    'reject all', 'reject all cookies', 'reject', 'reject cookies', 'decline all', 'decline', 'deny all', 'deny',
    'refuse all', 'refuse', 'only necessary', 'necessary only', 'only essential', 'essential only',
    'only necessary cookies', 'use necessary cookies only', 'accept only necessary', 'accept necessary',
    'accept only essential', 'allow essential cookies', 'allow necessary cookies', 'continue without accepting',
    'отклонить все', 'отклонить всё', 'отклонить', 'отказаться', 'отказаться от всех', 'запретить все',
    'только необходимые', 'только обязательные', 'разрешить только необходимые', 'принять только необходимые',
    'использовать только необходимые', 'продолжить без принятия', 'не принимать', 'не соглашаться',
    'барлығын қабылдамау', 'бас тарту',
    'alle ablehnen', 'ablehnen', 'nur notwendige', 'tout refuser', 'refuser', 'continuer sans accepter',
    'rechazar todo', 'rechazar todas', 'rechazar', 'rifiuta tutto', 'rifiuta', 'odrzuć wszystkie', 'reddet', 'tümünü reddet',
  ].join('|') + ')$', 'i');

  const CONTEXT = /cookie|consent|gdpr|privacy|tracking|куки|файл(ы|ов) cookie|согласи|конфиденциальн|datenschutz|confidentialité/i;

  const visible = el => {
    if (!el || !el.getClientRects().length) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };

  // Ищем и в обычном документе, и внутри открытых shadow root (например, Usercentrics)
  function roots() {
    const out = [document];
    for (const host of document.querySelectorAll('#usercentrics-root, #usercentrics-cmp-ui, aside[id*="usercentrics"], div[id*="consent"]')) {
      if (host.shadowRoot) out.push(host.shadowRoot);
    }
    return out;
  }

  function inCookieContext(el) {
    let node = el;
    for (let i = 0; i < 8 && node; i++) {
      const sig = ((node.id || '') + ' ' + (typeof node.className === 'string' ? node.className : '') + ' ' +
        (node.getAttribute && (node.getAttribute('aria-label') || '') || ''));
      if (CONTEXT.test(sig)) return true;
      if (i >= 2 && node.innerText && node.innerText.length < 3000 && CONTEXT.test(node.innerText)) return true;
      node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
    }
    return false;
  }

  function findButton() {
    for (const root of roots()) {
      for (const sel of SELECTORS) {
        const el = root.querySelector(sel);
        if (visible(el)) return el;
      }
    }
    for (const root of roots()) {
      const candidates = root.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]');
      for (const el of candidates) {
        const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 60 || !REJECT_TEXT.test(text)) continue;
        if (visible(el) && inCookieContext(el)) return el;
      }
    }
    return null;
  }

  let clicks = 0;
  function attempt() {
    if (clicks >= 3) return;
    const btn = findButton();
    if (!btn) return;
    clicks++;
    try { btn.click(); } catch { /* кнопка исчезла */ }
    window.__glassCookieClicks = clicks;
  }

  attempt();
  // Баннеры часто появляются с задержкой — следим за страницей 20 секунд
  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; attempt(); }, 400);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 20000);
})();

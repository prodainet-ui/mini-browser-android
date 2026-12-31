'use strict';
// Снимок всей страницы.
// Многие сайты рисуют блоки ниже экрана только когда до них доходит прокрутка:
// картинки с loading="lazy", карусели и карточки, которые появляются при показе.
// Если снять страницу сразу, на их месте остаются пустые места. Поэтому сначала
// быстро прокручиваем страницу до конца (по экрану за шаг), ждём картинки, потом
// возвращаемся наверх, снимаем документ во всю высоту и ставим прокрутку на место.

const { nativeImage } = require('electron');

// Выполняется внутри страницы. Возвращает исходную прокрутку.
const prepareScript = limit => `(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const se = document.scrollingElement || document.documentElement;
  const start = { x: window.scrollX, y: window.scrollY };
  const go = y => { try { window.scrollTo({ left: 0, top: y, behavior: 'instant' }); } catch { window.scrollTo(0, y); } };
  const began = Date.now();
  const timeLeft = () => Date.now() - began < 10000;
  // Ждём, пока страница перестанет меняться: многие блоки появляются не сразу,
  // а через долю секунды после показа (текст «печатается», карточки проявляются)
  const settle = (min, max, quiet) => new Promise(done => {
    const t0 = Date.now();
    let last = t0;
    const mo = new MutationObserver(() => { last = Date.now(); });
    try { mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true }); } catch {}
    const tick = () => {
      const now = Date.now();
      if (now - t0 >= max || (now - t0 >= min && now - last >= quiet)) { mo.disconnect(); done(); }
      else setTimeout(tick, 40);
    };
    tick();
  });

  // content-visibility: auto — браузер вообще не рисует такие блоки вдали от экрана,
  // и на снимке на их месте пусто. На время снимка рисуем всё.
  if (!document.getElementById('__glass-shot-style')) {
    const st = document.createElement('style');
    st.id = '__glass-shot-style';
    st.textContent = '*, *::before, *::after { content-visibility: visible !important; }';
    (document.head || document.documentElement).appendChild(st);
  }

  // Отложенные картинки и рамки — грузим сразу
  for (const el of document.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]')) {
    try { el.loading = 'eager'; } catch {}
  }

  // Проходим страницу сверху вниз, чтобы сработали обработчики показа и прокрутки
  const step = Math.max(200, Math.floor(window.innerHeight * 0.85));
  let y = 0;
  while (timeLeft() && y < Math.min(se.scrollHeight, ${Number(limit) || 16000})) {
    go(y);
    await frame();
    await settle(120, 600, 200);
    y += step;
  }
  go(se.scrollHeight);
  await frame();
  await settle(250, 1000, 300);

  // Ждём картинки, которые ещё грузятся (не дольше нескольких секунд)
  const pending = [...document.images].filter(img => !img.complete && img.getAttribute('src'));
  if (pending.length) {
    await Promise.race([
      Promise.all(pending.map(img => new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }))),
      sleep(Math.max(500, 10000 - (Date.now() - began))),
    ]);
  }

  // Наверх: шапки и закреплённые панели окажутся на своём месте
  go(0);
  await frame();
  await sleep(200);
  // Конечные анимации и переходы (шапка, проявление блоков) — даём доиграть
  const finite = (document.getAnimations ? document.getAnimations() : [])
    .filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime));
  if (finite.length) await Promise.race([Promise.all(finite.map(a => a.finished.catch(() => {}))), sleep(1200)]);
  await Promise.race([Promise.all([...document.images].filter(i => i.complete && i.naturalWidth).map(i => i.decode().catch(() => {}))), sleep(1500)]);
  await frame();
  return start;
})()`;

const restoreScript = s => `(() => {
  document.getElementById('__glass-shot-style')?.remove();
  ${s ? `try { window.scrollTo({ left: ${Number(s.x) || 0}, top: ${Number(s.y) || 0}, behavior: 'instant' }); }
  catch { window.scrollTo(${Number(s.x) || 0}, ${Number(s.y) || 0}); }` : ''}
})()`;

async function captureFullPage(wc, maxPixels = 16000) {
  const dpr = await wc.executeJavaScript('window.devicePixelRatio || 1', true).catch(() => 1);
  const limit = Math.floor(maxPixels / (dpr || 1));

  let start = null;
  try {
    start = await wc.executeJavaScript(prepareScript(limit), true);
  } catch { /* страница не дала прокрутить — снимаем как есть */ }

  const dbg = wc.debugger;
  const attachedHere = !dbg.isAttached();
  if (attachedHere) dbg.attach('1.3');
  try {
    const m = await dbg.sendCommand('Page.getLayoutMetrics');
    const size = m.cssContentSize || m.contentSize;
    const view = m.cssLayoutViewport || m.layoutViewport;
    const width = Math.max(1, Math.ceil(Math.max(size.width, view.clientWidth)));
    const full = Math.max(1, Math.ceil(Math.max(size.height, view.clientHeight)));
    const height = Math.min(full, limit);
    const { data } = await dbg.sendCommand('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, fromSurface: true,
      clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    return { image: nativeImage.createFromBuffer(Buffer.from(data, 'base64')), cut: height < full };
  } finally {
    if (attachedHere) { try { dbg.detach(); } catch { /* уже отключён */ } }
    wc.executeJavaScript(restoreScript(start), true).catch(() => {});
  }
}

module.exports = { captureFullPage };

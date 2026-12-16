'use strict';
// Дождь на стекле для начальной страницы: капли стекают, оставляют след из мелких капель,
// сливаются друг с другом и преломляют фон (тему или фото). WebGL, один проход на кадр.
//
// Как устроено: каждая капля рисуется в небольшую «карту капель» (canvas 2D) спрайтом,
// где в цветах закодирована нормаль поверхности воды. Шейдер читает эту карту и сдвигает
// выборку фона по нормали — так получается линза. Вне капель фон слегка запотевший.

(function () {
  const SCALE = 0.75;                // карта капель в 3/4 разрешения, чтобы мелкие капли сохраняли форму
  const MAX_DPR = 1.5;
  const SIZE = 0.6;                  // общий размер капель: 1 — прежний, меньше — мельче
  const PAD = 1.3;                   // спрайт шире радиуса: неровный край капли выходит за круг
  const SHAPES = 12;                 // сколько разных форм капель заготовить

  const VERT = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FRAG = `
    precision mediump float;
    uniform sampler2D uBg, uBlur, uDrops;
    uniform vec2 uRes;
    uniform float uFog;
    varying vec2 vUv;
    void main() {
      vec3 sharp = texture2D(uBg, vUv).rgb;
      vec3 glass = mix(sharp, texture2D(uBlur, vUv).rgb, uFog);   // запотевшее стекло
      vec4 d = texture2D(uDrops, vUv);
      if (d.a < 0.02) { gl_FragColor = vec4(glass, 1.0); return; }
      vec2 n = vec2(d.r * 2.0 - 1.0, -(d.g * 2.0 - 1.0));         // нормаль капли (y вверх)
      float h = d.b;                                               // высота капли: 1 в центре, 0 у края
      vec2 px = 1.0 / uRes;
      vec2 off = -n * ${(26 * SIZE).toFixed(1)} * px * (1.0 + h);                       // капля-линза переворачивает картинку
      vec3 refr = texture2D(uBg, vUv + off).rgb;
      refr *= 1.0 - smoothstep(0.55, 0.0, h) * 0.38;               // тёмная кромка
      vec3 nn = normalize(vec3(n, max(h, 0.05)));
      float spec = pow(max(dot(nn, normalize(vec3(-0.45, 0.55, 0.7))), 0.0), 28.0);
      float rimLight = smoothstep(0.25, 0.0, h) * max(-n.y, 0.0) * 0.35; // отблеск снизу
      vec3 col = refr + spec * 0.85 + rimLight;
      gl_FragColor = vec4(mix(glass, col, d.a), 1.0);
    }`;

  // Спрайт капли: RG — нормаль, B — высота, A — маска с мягким краем.
  // У каждого спрайта своя форма: низ тяжелее и круглее, верх чуть сужен, а край
  // неровный (несколько случайных гармоник), как у настоящей капли на стекле.
  function makeSprite(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);

    // контур: радиус в зависимости от угла (угол 90° — низ капли)
    const waves = [2, 3, 4, 5].map(k => ({ k, a: rand(0.015, 0.075) / (k - 1), p: rand(0, Math.PI * 2) }));
    const heavy = rand(0.07, 0.14);       // насколько низ тяжелее верха
    const lean = rand(-0.05, 0.05);       // лёгкий наклон в сторону
    const edge = a => {
      const sn = Math.sin(a), cs = Math.cos(a);
      let r = 1 + heavy * sn + lean * cs - 0.05 * Math.max(0, -sn) ** 3;  // верх слегка вытянут и сужен
      for (const w of waves) r += w.a * Math.cos(w.k * a + w.p);
      return r;
    };
    let maxR = 0;
    for (let i = 0; i < 360; i++) maxR = Math.max(maxR, edge(i * Math.PI / 180));
    const fit = (PAD - 0.05) / maxR;      // чтобы край не упирался в границу спрайта

    // высота: купол, сплющенный под форму контура
    const step = 2 * PAD / size;
    const hgt = new Float32Array(size * size);
    const q = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5) * step - PAD;
        const dy = (y + 0.5) * step - PAD;
        const qq = Math.hypot(dx, dy) / (edge(Math.atan2(dy, dx)) * fit);
        q[y * size + x] = qq;
        hgt[y * size + x] = qq < 1 ? Math.sqrt(1 - qq * qq) : 0;
      }
    }
    const H = (x, y) => hgt[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x, o = i * 4;
        if (q[i] >= 1) { img.data[o + 3] = 0; continue; }
        // нормаль из наклона купола (для круга совпадает с прежней формулой)
        let nx = -(H(x + 1, y) - H(x - 1, y)) / (2 * step);
        let ny = -(H(x, y + 1) - H(x, y - 1)) / (2 * step);
        const len = Math.hypot(nx, ny, 1);
        nx /= len; ny /= len;
        img.data[o] = (nx * 0.5 + 0.5) * 255;
        img.data[o + 1] = (ny * 0.5 + 0.5) * 255;
        img.data[o + 2] = hgt[i] * 255;
        img.data[o + 3] = Math.min(1, (1 - q[i]) / 0.12) * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // ───── Фон: рисуем тему (CSS-градиенты) или фото на обычный canvas ─────

  function splitTop(str) {          // делит по запятым верхнего уровня
    const out = []; let depth = 0, cur = '';
    for (const ch of str) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  const clearOf = color => (/^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) + '00' : 'rgba(0,0,0,0)');

  function paintLayer(ctx, layer, w, h) {
    let m = /^radial-gradient\((circle|ellipse) at ([\d.]+)% ([\d.]+)%,\s*(#[0-9a-f]+) 0,\s*transparent ([\d.]+)%\)$/i.exec(layer);
    if (m) {
      const cx = w * m[2] / 100, cy = h * m[3] / 100;
      const fx = Math.max(cx, w - cx), fy = Math.max(cy, h - cy);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, m[4]);
      g.addColorStop(Math.min(1, m[5] / 100), clearOf(m[4]));
      g.addColorStop(1, clearOf(m[4]));
      ctx.save();
      ctx.translate(cx, cy);
      if (m[1] === 'circle') { const r = Math.hypot(fx, fy); ctx.scale(r, r); }
      else ctx.scale(fx * Math.SQRT2, fy * Math.SQRT2);
      ctx.fillStyle = g;
      ctx.fillRect(-2, -2, 4, 4);
      ctx.restore();
      return;
    }
    m = /^linear-gradient\(([\d.]+)deg,(.*)\)$/i.exec(layer);
    if (m) {
      const a = m[1] * Math.PI / 180;
      const dx = Math.sin(a), dy = -Math.cos(a);
      const len = Math.abs(w * dx) + Math.abs(h * dy);
      const g = ctx.createLinearGradient(w / 2 - dx * len / 2, h / 2 - dy * len / 2, w / 2 + dx * len / 2, h / 2 + dy * len / 2);
      for (const stop of splitTop(m[2])) {
        const s = /^(#[0-9a-f]+)\s+([\d.]+)%$/i.exec(stop.trim());
        if (s) g.addColorStop(Math.min(1, s[2] / 100), s[1]);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function paintOverlay(ctx, w, h) {   // то же лёгкое затемнение, что у #bg::after
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,.18)');
    g.addColorStop(0.4, 'rgba(0,0,0,.05)');
    g.addColorStop(1, 'rgba(0,0,0,.28)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // ───── Сам дождь ─────

  const rain = {
    enabled: false,
    intensity: 0.5,
    ok: false,
    drops: [],        // крупные капли
    beads: [],        // мелкие неподвижные капельки
    source: null,     // { css } или { photo }
  };

  let canvas, gl, prog, tex = {}, sprites = [], dropCanvas, dropCtx, bgCanvas, blurCanvas;
  let cssW = 0, cssH = 0, dpr = 1, raf = 0, last = 0, spawnTimer = 0, dragged = null, bgVersion = 0;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function makeTexture(unit) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function upload(unit, t, source) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  function init(el) {
    canvas = el;
    try {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
      if (!gl) return false;
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      tex.bg = makeTexture(0); tex.blur = makeTexture(1); tex.drops = makeTexture(2);
      gl.uniform1i(gl.getUniformLocation(prog, 'uBg'), 0);
      gl.uniform1i(gl.getUniformLocation(prog, 'uBlur'), 1);
      gl.uniform1i(gl.getUniformLocation(prog, 'uDrops'), 2);
      gl.uniform1f(gl.getUniformLocation(prog, 'uFog'), 0.45);
      sprites = Array.from({ length: SHAPES }, () => makeSprite(128));
      dropCanvas = document.createElement('canvas');
      dropCtx = dropCanvas.getContext('2d');
      bgCanvas = document.createElement('canvas');
      blurCanvas = document.createElement('canvas');
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); rain.ok = false; canvas.hidden = true; });
      rain.ok = true;
    } catch {
      rain.ok = false;
    }
    window.addEventListener('resize', () => { if (rain.enabled) { resize(); repaintBackground(); } });
    setupPointer();
    return rain.ok;
  }

  function resize() {
    cssW = window.innerWidth; cssH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), canvas.width, canvas.height);
    dropCanvas.width = Math.max(1, Math.round(cssW * SCALE));
    dropCanvas.height = Math.max(1, Math.round(cssH * SCALE));
  }

  function repaintBackground() {
    if (!rain.ok || !rain.source || !cssW) return;
    const version = ++bgVersion;
    const w = canvas.width, h = canvas.height;
    bgCanvas.width = blurCanvas.width = w;
    bgCanvas.height = blurCanvas.height = h;
    const ctx = bgCanvas.getContext('2d');
    const finish = () => {
      if (version !== bgVersion) return;
      paintOverlay(ctx, w, h);
      const b = blurCanvas.getContext('2d');
      b.filter = `blur(${Math.round(10 * dpr)}px)`;
      b.drawImage(bgCanvas, 0, 0);
      b.filter = 'none';
      upload(0, tex.bg, bgCanvas);
      upload(1, tex.blur, blurCanvas);
    };
    ctx.clearRect(0, 0, w, h);
    if (rain.source.photo) {
      const img = new Image();
      img.onload = () => {
        const s = Math.max(w / img.width, h / img.height);
        ctx.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
        finish();
      };
      img.src = rain.source.photo;
    } else {
      ctx.fillStyle = '#1d2433';
      ctx.fillRect(0, 0, w, h);
      for (const layer of splitTop(rain.source.css).reverse()) paintLayer(ctx, layer, w, h);
      finish();
    }
  }

  // ───── Физика ─────

  const rand = (a, b) => a + Math.random() * (b - a);

  function spawnDrop(x, y, r) {
    rain.drops.push({ x, y, r, vy: 0, vx: 0, trail: 0, sticky: rand(0, 1), ...look() });
    if (rain.drops.length > 60) rain.drops.shift();
  }

  // своя форма и пропорции у каждой капли
  const look = () => ({ s: Math.floor(Math.random() * SHAPES), w: rand(0.88, 1.12) });

  function spawnBead() {
    rain.beads.push({ x: rand(0, cssW), y: rand(0, cssH), r: rand(0.9, 2.6), ...look() });
  }

  function merge(a, b) {            // капля a поглощает b
    a.r = Math.min(34 * SIZE, Math.sqrt(a.r * a.r + b.r * b.r * 0.8));
  }

  function step(dt) {
    const k = rain.intensity;
    // новые капли
    if (k > 0) {
      spawnTimer -= dt * 16.67;
      if (spawnTimer <= 0) {
        spawnDrop(rand(0, cssW), rand(-20, cssH * 0.85), rand(5, 9 + 13 * k) * SIZE);
        spawnTimer = 1300 - 1150 * k + rand(0, 300);
      }
      const maxBeads = Math.round(60 + 260 * k);
      for (let i = 0; i < 3 && rain.beads.length < maxBeads; i++) if (Math.random() < 0.35) spawnBead();
    }
    for (const d of rain.drops) {
      if (d === dragged) continue;
      // крупные капли срываются вниз, мелкие висят
      if (d.r > 10 * SIZE && d.vy === 0 && Math.random() < 0.004 * dt * (d.r / (10 * SIZE)) * (1.2 - d.sticky)) d.vy = 0.4;
      if (d.vy > 0) {
        d.vy = Math.min(d.vy + 0.045 * dt * (d.r / (14 * SIZE)), 1.6 + d.r / (9 * SIZE));
        if (Math.random() < 0.02 * dt) d.vy *= 0.35;                  // цепляется за стекло
        d.vx += (Math.random() - 0.5) * 0.12 * dt;
        d.vx *= 0.9;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.trail += d.vy * dt;
        if (d.trail > d.r * 0.75) {                                    // след из мелких капель
          d.trail = 0;
          if (Math.random() < 0.8) rain.beads.push({ x: d.x + rand(-1, 1), y: d.y - d.r * 0.9, r: rand(0.2, 0.32) * d.r, ...look() });
          d.r = Math.max(4 * SIZE, d.r - 0.12 * SIZE);
        }
      }
    }
    // слияния: движущиеся и перетаскиваемые капли собирают всё на пути
    for (const d of rain.drops) {
      if (d.vy === 0 && d !== dragged) continue;
      for (let i = rain.beads.length - 1; i >= 0; i--) {
        const b = rain.beads[i];
        if (Math.abs(b.x - d.x) < d.r && Math.abs(b.y - d.y) < d.r && Math.hypot(b.x - d.x, b.y - d.y) < d.r * 0.95) {
          merge(d, b); rain.beads.splice(i, 1);
        }
      }
      for (const o of rain.drops) {
        if (o === d || o.dead || d.dead) continue;
        if (Math.hypot(o.x - d.x, o.y - d.y) < (o.r + d.r) * 0.7) {
          if (o === dragged) continue;
          merge(d, o); o.dead = true;
        }
      }
    }
    rain.drops = rain.drops.filter(d => !d.dead && d.y - d.r < cssH + 10);
    if (rain.beads.length > 500) rain.beads.splice(0, rain.beads.length - 500);
  }

  function drawDrops() {
    const ctx = dropCtx;
    ctx.clearRect(0, 0, dropCanvas.width, dropCanvas.height);
    const put = (o, cy, rx, ry) =>
      ctx.drawImage(sprites[o.s], (o.x - rx * PAD) * SCALE, (cy - ry * PAD) * SCALE, rx * 2 * PAD * SCALE, ry * 2 * PAD * SCALE);
    for (const b of rain.beads) put(b, b.y, b.r * b.w, b.r);
    for (const d of rain.drops) {
      const ry = d.r * (1 + Math.min(d.vy * 0.12, 0.45));            // в движении капля вытягивается
      put(d, d.y - (ry - d.r) * 0.1, d.r * d.w, ry);
    }
    upload(2, tex.drops, dropCanvas);
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(3, (t - (last || t)) / 16.67 || 1);
    last = t;
    step(dt);
    drawDrops();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function start() {
    if (raf || !rain.ok) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }

  // ───── Капли можно таскать, щелчок по пустому месту добавляет каплю ─────

  const INTERACTIVE = 'a, button, input, label, form, output, .card, #theme-panel, #dialog, #fact, #tiles';

  function dropAt(x, y) {
    let best = null, bestD = 1e9;
    for (const d of rain.drops) {
      const dist = Math.hypot(d.x - x, d.y - y);
      if (dist < d.r + 10 && dist < bestD) { best = d; bestD = dist; }
    }
    return best;
  }

  function setupPointer() {
    let ox = 0, oy = 0;
    document.addEventListener('pointerdown', e => {
      if (!rain.enabled || !rain.ok || e.button !== 0 || e.target.closest(INTERACTIVE)) return;
      let d = dropAt(e.clientX, e.clientY);
      if (!d) { spawnDrop(e.clientX, e.clientY, rand(10, 16) * SIZE); d = rain.drops[rain.drops.length - 1]; }
      dragged = d; d.vy = 0; d.vx = 0;
      ox = d.x - e.clientX; oy = d.y - e.clientY;
      document.documentElement.classList.add('rain-drag');
    });
    document.addEventListener('pointermove', e => {
      if (dragged) { dragged.x = e.clientX + ox; dragged.y = e.clientY + oy; return; }
      if (!rain.enabled || e.target.closest(INTERACTIVE)) { document.documentElement.classList.remove('rain-hover'); return; }
      document.documentElement.classList.toggle('rain-hover', !!dropAt(e.clientX, e.clientY));
    });
    const release = () => {
      if (!dragged) return;
      if (dragged.r > 10 * SIZE) dragged.vy = 0.3;   // отпущенная крупная капля стекает дальше
      dragged = null;
      document.documentElement.classList.remove('rain-drag');
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
  }

  // ───── Внешний интерфейс для start.js ─────

  window.rain = {
    init,
    setEnabled(on) {
      rain.enabled = !!on && rain.ok;
      canvas.hidden = !rain.enabled;
      if (rain.enabled) { resize(); repaintBackground(); start(); }
      else { stop(); rain.drops = []; rain.beads = []; }
    },
    setIntensity(v) { rain.intensity = Math.min(1, Math.max(0, v)); },
    setBackground(source) { rain.source = source; if (rain.enabled) repaintBackground(); },
    get supported() { return rain.ok; },
  };
})();

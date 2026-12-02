// Animated wallpapers: a canvas over the wallpaper's base gradient, drawn in the wallpaper's own colours
// (--w1…--w4), so every effect works with every wallpaper, light or dark.
//
// Kept light on purpose: at most 30 frames a second, small canvases that the browser scales up (which also
// softens them), nothing drawn while the tab is hidden, and a single still frame for people who ask their
// system for reduced motion. `setEffect('none' | 'glow')` removes the canvas: those are plain CSS.

// The names are in WALL_EFFECTS in theme.js.
const CANVAS_EFFECTS = new Set(['aurora', 'stars', 'waves', 'bokeh']);
const FRAME_MS = 1000 / 30;

let current = { name: 'none', stop: null };

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : !window.matchMedia?.('(prefers-color-scheme: light)').matches;
};

// The wallpaper's glow colours as [r, g, b]. They can be written as color-mix(), which a canvas can't read,
// so the browser resolves them through a hidden element.
function palette() {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  document.body.append(probe);
  const root = getComputedStyle(document.documentElement);
  const out = ['--w1', '--w2', '--w3', '--w4'].map((v) => {
    probe.style.color = root.getPropertyValue(v).trim() || '#888';
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [136, 136, 136];
    return m.slice(0, 3).map(Number);
  });
  probe.remove();
  return out;
}
const rgba = ([r, g, b], a) => `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a})`;

/** Shows `name` on the page's wallpaper (the .wall element), replacing what was there. */
export function setEffect(name) {
  const wall = document.querySelector('.wall');
  const want = CANVAS_EFFECTS.has(name) && wall ? name : 'none';
  if (want === current.name && current.stop) { current.refresh?.(); return; }
  current.stop?.();
  current = { name: want, stop: null };
  if (want === 'none') return;

  const canvas = document.createElement('canvas');
  canvas.className = 'wall-fx';
  canvas.setAttribute('aria-hidden', 'true');
  wall.querySelector('.grain') ? wall.querySelector('.grain').before(canvas) : wall.append(canvas);
  const ctx = canvas.getContext('2d');
  const scene = SCENES[want]();
  let colors = palette();
  let dark = isDark();
  let w = 0, h = 0, raf = 0, last = 0, t0 = performance.now();

  const size = () => {
    const scale = scene.scale * Math.min(window.devicePixelRatio || 1, 1.5);
    w = Math.max(1, Math.round(window.innerWidth * scale));
    h = Math.max(1, Math.round(window.innerHeight * scale));
    canvas.width = w; canvas.height = h;
    scene.resize?.(w, h);
  };
  const draw = (now) => scene.draw(ctx, w, h, (now - t0) / 1000, colors, dark);
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (now - last < FRAME_MS) return;
    last = now;
    draw(now);
  };
  const start = () => { if (!raf && !reducedMotion() && !document.hidden) raf = requestAnimationFrame(frame); };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVisibility = () => (document.hidden ? pause() : start());
  const onResize = () => { size(); draw(performance.now()); };

  size();
  draw(t0 + 4000); // a full first frame, also the still one for reduced motion
  start();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', onResize);
  // light/dark following the system: new colours when it switches
  const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
  const onScheme = () => current.refresh?.();
  scheme?.addEventListener?.('change', onScheme);
  current.refresh = () => { colors = palette(); dark = isDark(); draw(performance.now()); };
  current.stop = () => {
    pause();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', onResize);
    scheme?.removeEventListener?.('change', onScheme);
    canvas.remove();
  };
}

// ---------- scenes ----------
// Each: { scale: canvas resolution relative to the window, resize?(w, h), draw(ctx, w, h, seconds, colors, dark) }

const SCENES = {
  // Curtains of light that sway and ripple, like the northern lights. Tiny canvas: the upscale blurs it.
  aurora: () => ({
    scale: 0.18,
    draw(ctx, w, h, t, colors, dark) {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      const bands = 4;
      for (let b = 0; b < bands; b++) {
        const c = colors[b % colors.length];
        const baseY = h * (0.22 + b * 0.12);
        const amp = h * (0.08 + 0.03 * Math.sin(t * 0.13 + b));
        const len = 1.6 + b * 0.35;
        for (let x = 0; x <= w; x += 4) { // 4-px columns: the upscale blurs them into smooth curtains
          const y = baseY + Math.sin(x / w * Math.PI * len + t * (0.18 + b * 0.05) + b * 1.7) * amp
            + Math.sin(x / w * Math.PI * 5.3 - t * 0.31 + b) * amp * 0.25;
          const height = h * (0.18 + 0.1 * Math.sin(x / w * 7 + t * 0.4 + b * 2));
          const a = (dark ? 0.32 : 0.22) * (0.6 + 0.4 * Math.sin(x / w * 9 - t * 0.5 + b));
          const g = ctx.createLinearGradient(0, y - height, 0, y + height * 0.3);
          g.addColorStop(0, rgba(c, 0));
          g.addColorStop(0.75, rgba(c, a));
          g.addColorStop(1, rgba(c, 0));
          ctx.fillStyle = g;
          ctx.fillRect(x, y - height, 4, height * 1.3);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  }),

  // Stars that twinkle and drift very slowly, and now and then a shooting star.
  stars: () => {
    let stars = [];
    let shooting = null;
    let nextShot = 4;
    return {
      scale: 1,
      resize(w, h) {
        const n = Math.min(500, Math.round((w * h) / 5200));
        stars = Array.from({ length: n }, () => ({
          x: Math.random() * w, y: Math.random() * h, r: Math.random() ** 3 * 1.6 + 0.35,
          tw: 0.6 + Math.random() * 2.2, ph: Math.random() * 6.3, tint: Math.random() < 0.18 ? (Math.random() * 4) | 0 : -1,
        }));
      },
      draw(ctx, w, h, t, colors, dark) {
        ctx.clearRect(0, 0, w, h);
        const white = dark ? [255, 255, 255] : [40, 44, 70];
        const drift = t * 2;
        for (const s of stars) {
          const a = (dark ? 0.55 : 0.35) + (dark ? 0.45 : 0.25) * Math.sin(t * s.tw + s.ph);
          ctx.fillStyle = rgba(s.tint >= 0 ? colors[s.tint] : white, Math.max(0, a));
          const x = (s.x + drift * s.r) % w;
          ctx.beginPath();
          ctx.arc(x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        if (!shooting && t > nextShot) {
          shooting = { x: Math.random() * w * 0.7 + w * 0.15, y: Math.random() * h * 0.35, born: t, angle: Math.PI * (0.15 + Math.random() * 0.15) };
          nextShot = t + 6 + Math.random() * 10;
        }
        if (shooting) {
          const age = t - shooting.born;
          if (age > 1.1) shooting = null;
          else {
            const dist = age * Math.max(w, h) * 0.55;
            const x = shooting.x + Math.cos(shooting.angle) * dist;
            const y = shooting.y + Math.sin(shooting.angle) * dist;
            const tail = 140;
            const g = ctx.createLinearGradient(x, y, x - Math.cos(shooting.angle) * tail, y - Math.sin(shooting.angle) * tail);
            g.addColorStop(0, rgba(white, (dark ? 0.9 : 0.6) * (1 - age / 1.1)));
            g.addColorStop(1, rgba(white, 0));
            ctx.strokeStyle = g;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - Math.cos(shooting.angle) * tail, y - Math.sin(shooting.angle) * tail);
            ctx.stroke();
          }
        }
      },
    };
  },

  // Layers of slow, overlapping waves along the bottom of the screen.
  waves: () => ({
    scale: 0.5,
    draw(ctx, w, h, t, colors, dark) {
      ctx.clearRect(0, 0, w, h);
      const layers = 4;
      for (let i = 0; i < layers; i++) {
        const c = colors[i % colors.length];
        const base = h * (0.58 + i * 0.1);
        const amp = h * (0.035 + i * 0.008);
        const speed = 0.12 + i * 0.05;
        const g = ctx.createLinearGradient(0, base - amp * 2, 0, h);
        g.addColorStop(0, rgba(c, dark ? 0.34 : 0.3));
        g.addColorStop(1, rgba(c, dark ? 0.08 : 0.1));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 8; x += 8) {
          const y = base + Math.sin(x / w * Math.PI * (2 + i * 0.6) + t * speed + i * 1.3) * amp
            + Math.sin(x / w * Math.PI * (5 + i) - t * speed * 1.6) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
    },
  }),

  // Soft round lights that float upward and fade in and out, like out-of-focus city lights.
  bokeh: () => {
    let lights = [];
    return {
      scale: 0.5,
      resize(w, h) {
        const n = Math.max(14, Math.min(34, Math.round((w * h) / 26000)));
        lights = Array.from({ length: n }, (_, i) => ({
          x: Math.random() * w, y: Math.random() * h, r: (0.03 + Math.random() * 0.07) * Math.max(w, h),
          vy: 4 + Math.random() * 10, vx: (Math.random() - 0.5) * 4, c: i % 4, ph: Math.random() * 6.3, pulse: 0.15 + Math.random() * 0.3,
        }));
      },
      draw(ctx, w, h, t, colors, dark) {
        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
        for (const l of lights) {
          const y = ((l.y - t * l.vy) % (h + l.r * 2) + h + l.r * 2) % (h + l.r * 2) - l.r;
          const x = l.x + Math.sin(t * 0.2 + l.ph) * 20 + t * l.vx % w;
          const a = (dark ? 0.2 : 0.16) * (0.55 + 0.45 * Math.sin(t * l.pulse + l.ph));
          const g = ctx.createRadialGradient(x, y, 0, x, y, l.r);
          g.addColorStop(0, rgba(colors[l.c], a));
          g.addColorStop(0.65, rgba(colors[l.c], a * 0.6));
          g.addColorStop(1, rgba(colors[l.c], 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, l.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
    };
  },
};

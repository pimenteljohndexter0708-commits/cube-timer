/* Landing page background: a network of drifting dots across the whole page. Dots near each other link
   with lines, and the lines pulse in slow waves rolling out from the center. Dots near the cursor link to it.
   Public site only, and only while the landing page shows. */
(function () {
  'use strict';
  // ---------- Settings ----------
  const TEAL = [79, 210, 220];          // line and dot color (the site's teal, lifted)
  const ROSE = [226, 112, 123];         // rare accent
  const ROSE_SHARE = 0.08;              // share of dots drawn rose
  const DENSITY = 1 / 9000;             // dots per square pixel (capped below)
  const MAX_DOTS = 170;
  const LINK = 150;                     // px: dots closer than this link up
  const CURSOR_LINK = 190;              // px: dots this close to the cursor link to it
  const SPEED = 14;                     // px per second drift
  const WAVE_SPEED = 0.9;               // pulse waves per second-ish
  const WAVE_LENGTH = 260;              // px between pulse crests
  const LINE_ALPHA = 0.32;              // strongest line opacity

  const view = document.getElementById('view-home');
  if (!view || !window.SITE_MODE) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.className = 'bg-net'; cv.setAttribute('aria-hidden', 'true');
  view.prepend(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, dots = [], raf = 0, active = false, last = 0, t = 0;
  const mouse = { x: -1e4, y: -1e4, on: false };

  function seed() {
    const n = Math.min(MAX_DOTS, Math.round(W * H * DENSITY));
    dots = Array.from({ length: n }, () => {
      const a = Math.random() * Math.PI * 2, v = SPEED * (0.4 + Math.random() * 0.8);
      return { x: Math.random() * W, y: Math.random() * H, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0.8 + Math.random() * 1.2, rose: Math.random() < ROSE_SHARE };
    });
  }
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  // brightness of the pulse wave at a point: crests roll outward from the page center
  const pulse = (x, y) => {
    const d = Math.hypot(x - W / 2, y - H / 2);
    return 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(t * WAVE_SPEED * Math.PI * 2 - d / WAVE_LENGTH * Math.PI * 2), 2);
  };

  function draw(now) {
    raf = active ? requestAnimationFrame(draw) : 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!reduce) t += dt;
    ctx.clearRect(0, 0, W, H);
    for (const p of dots) {
      if (!reduce) { p.x += p.vx * dt; p.y += p.vy * dt; }
      if (p.x < -20) p.x = W + 20; else if (p.x > W + 20) p.x = -20;
      if (p.y < -20) p.y = H + 20; else if (p.y > H + 20) p.y = -20;
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 > LINK * LINK) continue;
        const k = (1 - Math.sqrt(d2) / LINK) * LINE_ALPHA * pulse((a.x + b.x) / 2, (a.y + b.y) / 2);
        ctx.strokeStyle = rgba(a.rose && b.rose ? ROSE : TEAL, k.toFixed(3));
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      if (mouse.on) {
        const dx = a.x - mouse.x, dy = a.y - mouse.y, d = Math.hypot(dx, dy);
        if (d < CURSOR_LINK) {
          ctx.strokeStyle = rgba(TEAL, ((1 - d / CURSOR_LINK) * 0.55).toFixed(3));
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
        }
      }
    }
    for (const p of dots) {
      ctx.fillStyle = rgba(p.rose ? ROSE : TEAL, (0.35 + 0.5 * pulse(p.x, p.y)).toFixed(3));
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
  }

  function setActive(on) {
    on = on && !document.hidden;
    if (on && !W) size();
    active = on;
    if (on && !raf) { last = 0; raf = requestAnimationFrame(draw); }
  }
  window.addEventListener('resize', () => { if (W) size(); });
  window.addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.on = e.pointerType === 'mouse'; }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.on = false; });
  window.addEventListener('blur', () => { mouse.on = false; });
  const isHome = () => document.body.dataset.view === 'home';
  window.addEventListener('viewchange', e => setActive(e.detail === 'home'));
  document.addEventListener('visibilitychange', () => setActive(isHome()));
  setActive(isHome());
})();

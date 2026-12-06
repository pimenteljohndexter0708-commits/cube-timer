/* Landing page cube: a wireframe cube built from 4x4x4 smaller cubes, thin teal edges with a soft glow,
   slowly turning. Click it (or Start timing) to open the timer.
   Runs only on the public site while the home view is showing. */
(function () {
  'use strict';
  const host = document.getElementById('heroCube');
  if (!host || !window.SITE_MODE || !window.THREE) return;
  const T = window.THREE;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const N = 4, STEP = 1, SIZE = 0.82, HALF = (N - 1) / 2;

  let renderer = null, scene, camera, cube, raf = 0, active = false, last = 0;

  function build() {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(28, 1, 0.1, 200);

    cube = new T.Group();
    cube.rotation.set(0.6, -0.78, 0);
    scene.add(cube);

    // Small cubes: a near-black fill hides the edges behind them, so only the front lines show
    const box = new T.BoxGeometry(SIZE, SIZE, SIZE);
    const edges = new T.EdgesGeometry(box);
    const fill = new T.MeshBasicMaterial({ color: 0x0c1213, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const line = new T.LineBasicMaterial({ color: 0x5fc4d0, transparent: true, opacity: 0.9 });
    const glow = new T.LineBasicMaterial({ color: 0x3A8B96, transparent: true, opacity: 0.22, blending: T.AdditiveBlending, depthWrite: false });
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) {
      if (x && y && z && x < N - 1 && y < N - 1 && z < N - 1) continue;
      const g = new T.Group();
      g.position.set((x - HALF) * STEP, (y - HALF) * STEP, (z - HALF) * STEP);
      g.add(new T.Mesh(box, fill));
      g.add(new T.LineSegments(edges, line));
      for (const k of [1.035, 1.07]) { const h = new T.LineSegments(edges, glow); h.scale.setScalar(k); g.add(h); }
      cube.add(g);
    }
    // Outer frame around the whole cube, a touch brighter
    const outer = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(N * STEP + 0.3, N * STEP + 0.3, N * STEP + 0.3)), new T.LineBasicMaterial({ color: 0xF0F2F0, transparent: true, opacity: 0.35 }));
    cube.add(outer);
    window.addEventListener('resize', size);
    size();
  }

  function size() {
    if (!renderer) return;
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.set(0, 0, 17 * (w / h < 1 ? 1 / (w / h) : 1));
    camera.updateProjectionMatrix();
  }

  function frame(now) {
    raf = active ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!reduce) {
      cube.rotation.y += dt * 0.22;
      cube.rotation.x = 0.6 + Math.sin(now / 5000) * 0.08;
    }
    renderer.render(scene, camera);
  }

  host.addEventListener('click', () => { location.hash = '#timer'; });

  function setActive(on) {
    on = on && !document.hidden;
    if (on && !renderer) { try { build(); } catch (e) { host.classList.add('no-gl'); return; } }
    active = on;
    if (on && !raf) { last = 0; size(); raf = requestAnimationFrame(frame); }
  }
  const isHome = () => document.body.dataset.view === 'home';
  window.addEventListener('viewchange', e => setActive(e.detail === 'home'));
  document.addEventListener('visibilitychange', () => setActive(isHome()));
  setActive(isHome());
})();

/* Landing page cube: one big cube built from 8x8x8 tiny cubes in the site's teal, rose and greys.
   It spins slowly, and now and then a ripple runs through the tiny cubes.
   Runs only on the public site while the home view is showing. */
(function () {
  'use strict';
  const host = document.getElementById('heroCube');
  if (!host || !window.SITE_MODE || !window.THREE) return;
  const T = window.THREE;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const N = 8, GAP = 1.08, HALF = (N - 1) / 2;

  let renderer = null, scene, camera, cube, mesh, cells = [], raf = 0, active = false, last = 0;
  let wave = null, nextWave = 1.2;
  const m4 = new T.Matrix4(), pos = new T.Vector3(), quat = new T.Quaternion(), scl = new T.Vector3();

  function palette() {
    const teal = new T.Color('#3A8B96'), rose = new T.Color('#C45A64');
    const greys = ['#2a3233', '#3a4344', '#4d5758', '#667173'].map(c => new T.Color(c));
    return { teal, rose, greys };
  }

  function build() {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(30, 1, 0.1, 200);
    scene.add(new T.AmbientLight(0xffffff, 0.5));
    const key = new T.DirectionalLight(0xffffff, 0.8); key.position.set(5, 8, 10); scene.add(key);
    const rim = new T.DirectionalLight(0xffffff, 0.25); rim.position.set(-8, -4, -6); scene.add(rim);

    cube = new T.Group();
    cube.rotation.set(0.55, -0.75, 0);
    scene.add(cube);

    // Only the outer shell is visible, so only those tiny cubes are drawn
    const { teal, rose, greys } = palette();
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) {
      if (x && y && z && x < N - 1 && y < N - 1 && z < N - 1) continue;
      const p = new T.Vector3(x - HALF, y - HALF, z - HALF);
      // teal drifts into rose across the diagonal, broken up by greys
      const k = (x + y + (N - 1 - z)) / (3 * (N - 1));
      const r = Math.random();
      let col;
      if (r < 0.42) col = greys[Math.floor(Math.random() * greys.length)].clone();
      else col = teal.clone().lerp(rose, Math.min(1, Math.max(0, k + (Math.random() - .5) * .35)));
      col.offsetHSL(0, 0, (Math.random() - .5) * .06);
      cells.push({ p, col, d: 0 });
    }
    const geo = new T.BoxGeometry(0.9, 0.9, 0.9);
    const mat = new T.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
    mesh = new T.InstancedMesh(geo, mat, cells.length);
    cells.forEach((c, i) => { mesh.setColorAt(i, c.col); });
    mesh.instanceColor.needsUpdate = true;
    cube.add(mesh);
    place(0);
    window.addEventListener('resize', size);
    size();
  }

  function size() {
    if (!renderer) return;
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.set(0, 0, 32 * (w / h < 1 ? 1 / (w / h) * 0.85 : 1));
    camera.updateProjectionMatrix();
  }

  // Each tiny cube sits at its grid spot, pushed outward and scaled while the ripple passes it
  function place(t) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      let lift = 0;
      if (wave) {
        const dist = c.p.distanceTo(wave.from);
        const x = dist - wave.r;
        lift = Math.exp(-(x * x) / 2.2) * wave.amp;
      }
      pos.copy(c.p).multiplyScalar(GAP);
      if (lift) pos.addScaledVector(c.p.clone().normalize(), lift * 0.9);
      const s = 1 - lift * 0.18;
      scl.set(s, s, s);
      m4.compose(pos, quat, scl);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  function startWave() {
    const corners = [-1, 1];
    const from = new T.Vector3(corners[Math.random() < .5 ? 0 : 1], corners[Math.random() < .5 ? 0 : 1], corners[Math.random() < .5 ? 0 : 1]).multiplyScalar(HALF);
    if (Math.random() < .35) from.set(0, 0, 0);
    wave = { from, r: -2, amp: 1, speed: 9, end: Math.sqrt(3) * (N - 1) + 4 };
  }

  function frame(now) {
    raf = active ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!reduce) {
      cube.rotation.y += dt * 0.3;
      cube.rotation.x = 0.55 + Math.sin(now / 4500) * 0.1;
      if (wave) {
        wave.r += dt * wave.speed;
        if (wave.r > wave.end) { wave = null; nextWave = 1.6 + Math.random() * 1.6; }
        place(now);
      } else if ((nextWave -= dt) <= 0) startWave();
    }
    renderer.render(scene, camera);
  }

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

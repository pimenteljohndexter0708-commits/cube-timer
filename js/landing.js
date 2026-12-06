/* Landing page cube: 27 small cubes in cube colors, slowly spinning, turning a layer now and then.
   Runs only on the public site while the home view is showing. */
(function () {
  'use strict';
  const host = document.getElementById('heroCube');
  if (!host || !window.SITE_MODE || !window.THREE) return;
  const T = window.THREE;
  const C = window.FaceletColors || { U: '#F0F2F0', R: '#C83C3C', F: '#2E9E5B', D: '#F2C94C', L: '#E8833A', B: '#3A6FD8' };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer = null, scene, camera, cube, cubies = [], raf = 0, active = false, last = 0;
  let turn = null, nextTurn = 1.2;

  function roundedBox(size, r) {
    // A box with softened edges, built from a rounded square extruded with a bevel
    const s = size / 2 - r, shape = new T.Shape();
    shape.moveTo(-s, -s - r); shape.lineTo(s, -s - r); shape.quadraticCurveTo(s + r, -s - r, s + r, -s);
    shape.lineTo(s + r, s); shape.quadraticCurveTo(s + r, s + r, s, s + r); shape.lineTo(-s, s + r);
    shape.quadraticCurveTo(-s - r, s + r, -s - r, s); shape.lineTo(-s - r, -s); shape.quadraticCurveTo(-s - r, -s - r, -s, -s - r);
    const g = new T.ExtrudeGeometry(shape, { depth: size - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: 0, bevelSegments: 3, curveSegments: 4 });
    g.translate(0, 0, -(size - 2 * r) / 2);
    return g;
  }
  function stickerGeo(size, r) {
    const s = size / 2 - r, shape = new T.Shape();
    shape.moveTo(-s, -s - r); shape.lineTo(s, -s - r); shape.quadraticCurveTo(s + r, -s - r, s + r, -s);
    shape.lineTo(s + r, s); shape.quadraticCurveTo(s + r, s + r, s, s + r); shape.lineTo(-s, s + r);
    shape.quadraticCurveTo(-s - r, s + r, -s - r, s); shape.lineTo(-s - r, -s); shape.quadraticCurveTo(-s - r, -s - r, -s, -s - r);
    return new T.ShapeGeometry(shape, 4);
  }

  function build() {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0, 11.5);
    scene.add(new T.AmbientLight(0xffffff, 0.55));
    const key = new T.DirectionalLight(0xffffff, 0.75); key.position.set(4, 6, 8); scene.add(key);
    const rim = new T.DirectionalLight(0xffffff, 0.25); rim.position.set(-6, -3, -4); scene.add(rim);

    cube = new T.Group();
    cube.rotation.set(0.5, -0.7, 0);
    scene.add(cube);

    const body = roundedBox(0.96, 0.1);
    const bodyMat = new T.MeshStandardMaterial({ color: 0x15191a, roughness: 0.55, metalness: 0.1 });
    const sGeo = stickerGeo(0.8, 0.12);
    const mats = {};
    for (const f of 'URFDLB') mats[f] = new T.MeshStandardMaterial({ color: new T.Color(C[f]), roughness: 0.6, metalness: 0 });
    const faces = [
      { f: 'R', ax: 'x', v: 1, rot: [0, Math.PI / 2, 0] }, { f: 'L', ax: 'x', v: -1, rot: [0, -Math.PI / 2, 0] },
      { f: 'U', ax: 'y', v: 1, rot: [-Math.PI / 2, 0, 0] }, { f: 'D', ax: 'y', v: -1, rot: [Math.PI / 2, 0, 0] },
      { f: 'F', ax: 'z', v: 1, rot: [0, 0, 0] }, { f: 'B', ax: 'z', v: -1, rot: [0, Math.PI, 0] }
    ];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const g = new T.Group();
      g.add(new T.Mesh(body, bodyMat));
      const p = { x, y, z };
      for (const fc of faces) {
        if (p[fc.ax] !== fc.v) continue;
        const m = new T.Mesh(sGeo, mats[fc.f]);
        m.rotation.set(fc.rot[0], fc.rot[1], fc.rot[2]);
        m.position[fc.ax] = fc.v * 0.485;
        g.add(m);
      }
      g.position.set(x * 1.02, y * 1.02, z * 1.02);
      cube.add(g); cubies.push(g);
    }
    window.addEventListener('resize', size);
    size();
  }

  function size() {
    if (!renderer) return;
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = w / h < 1 ? 11.5 / (w / h) * 0.85 : 11.5;
    camera.updateProjectionMatrix();
  }

  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  function startTurn() {
    const axes = ['x', 'y', 'z'], ax = axes[Math.floor(Math.random() * 3)];
    const layer = [-1, 1][Math.floor(Math.random() * 2)] * (Math.random() < .2 ? 0 : 1);
    const pivot = new T.Group(); cube.add(pivot);
    const members = cubies.filter(c => Math.round(c.position[ax] / 1.02) === layer);
    for (const m of members) pivot.attach(m);
    turn = { pivot, members, ax, dir: Math.random() < .5 ? 1 : -1, t: 0, dur: 0.55 };
  }
  function endTurn() {
    const { pivot, members } = turn;
    pivot.rotation[turn.ax] = turn.dir * Math.PI / 2;
    pivot.updateMatrixWorld(true);
    for (const m of members) {
      cube.attach(m);
      m.position.set(Math.round(m.position.x / 1.02) * 1.02, Math.round(m.position.y / 1.02) * 1.02, Math.round(m.position.z / 1.02) * 1.02);
      const e = m.rotation; e.set(Math.round(e.x / (Math.PI / 2)) * Math.PI / 2, Math.round(e.y / (Math.PI / 2)) * Math.PI / 2, Math.round(e.z / (Math.PI / 2)) * Math.PI / 2);
    }
    cube.remove(pivot);
    turn = null;
  }

  function frame(now) {
    raf = active ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!reduce) {
      cube.rotation.y += dt * 0.35;
      cube.rotation.x = 0.5 + Math.sin(now / 4000) * 0.12;
      if (turn) {
        turn.t += dt;
        const k = Math.min(1, turn.t / turn.dur);
        turn.pivot.rotation[turn.ax] = turn.dir * ease(k) * Math.PI / 2;
        if (k >= 1) { endTurn(); nextTurn = 1.4 + Math.random() * 1.2; }
      } else if ((nextTurn -= dt) <= 0) startTurn();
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

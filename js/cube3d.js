/* Facelet: interactive 3D cube, colour input and animated solution playback. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const M = CubeModel, COLORS = window.FaceletColors, Solver = window.FaceletSolver;
  const CENTERS = [4, 13, 22, 31, 40, 49];
  const NAMES = { U: 'White', R: 'Red', F: 'Green', D: 'Yellow', L: 'Orange', B: 'Blue' };

  let state = M.SOLVED, paint = 'U';
  let solution = [], step = 0, startState = null, playing = false;
  let three = null, started = false;
  const queue = []; let anim = null;

  // ---------- Palette and flat net ----------
  $('palette').innerHTML = 'URFDLB'.split('').map(f => `<button class="swatch${f === paint ? ' on' : ''}" role="radio" aria-checked="${f === paint}" data-f="${f}" title="${NAMES[f]}" aria-label="${NAMES[f]}" style="background:${COLORS[f]}"></button>`).join('');
  $('palette').addEventListener('click', e => {
    const b = e.target.closest('.swatch'); if (!b) return;
    paint = b.dataset.f;
    $('palette').querySelectorAll('.swatch').forEach(s => { s.classList.toggle('on', s === b); s.setAttribute('aria-checked', s === b); });
  });

  function paintSticker(i) {
    if (CENTERS.includes(i)) { msg('Centers are fixed, white on top and green in front', 'err'); return; }
    if (anim || queue.length) return;
    clearSolution();
    state = state.slice(0, i) + paint + state.slice(i + 1);
    refresh(); checkLive();
  }

  function msg(text, kind) { const m = $('solverMsg'); m.textContent = text; m.className = 'msg' + (kind ? ' ' + kind : ''); }
  function checkLive() {
    const blanks = state.split('.').length - 1;
    if (blanks) { msg(`${blanks} sticker${blanks === 1 ? '' : 's'} left to paint`); return; }
    const v = M.validate(state);
    v.ok ? msg(state === M.SOLVED ? 'Solved cube. Paint your own cube’s colors or scramble it' : 'Valid cube, ready to solve', 'good') : msg(v.error, 'err');
  }

  function refresh() {
    window.FaceletDrawNet($('netEdit'), state, 19.3, 2, paintSticker);
    if (three) three.recolor(state);
  }

  // ---------- Solution UI ----------
  function clearSolution() {
    playing = false; solution = []; step = 0; startState = null;
    $('solCard').hidden = true; $('btnPlay').textContent = 'Play';
  }
  function renderMoves() {
    $('moves').innerHTML = solution.map((m, k) => `<li class="${k < step - 1 ? 'done' : k === step - 1 ? 'cur' : ''}" data-k="${k}"><small>${k + 1}</small>${m}</li>`).join('');
    $('solMeta').textContent = solution.length ? `${step === 0 ? 'Ready' : 'Move ' + step} of ${solution.length}` : '';
    $('btnPrev').disabled = step === 0; $('btnFirst').disabled = step === 0;
    $('btnNext').disabled = step >= solution.length;
    $('btnPlay').disabled = step >= solution.length && !playing;
    if (step >= solution.length && solution.length) msg('Solved. Step back with Previous move or Start', 'good');
  }
  $('moves').addEventListener('click', e => {
    const li = e.target.closest('li'); if (!li || anim || queue.length) return;
    playing = false; $('btnPlay').textContent = 'Play';
    step = +li.dataset.k + 1;
    state = M.applyAlg(startState, solution.slice(0, step));
    refresh(); renderMoves();
  });
  const busy = () => !!anim || queue.length > 0;
  function next(cb) {
    if (busy() || step >= solution.length) return;
    const m = solution[step++]; renderMoves();
    enqueue(m, cb);
  }
  $('btnNext').onclick = () => { playing = false; $('btnPlay').textContent = 'Play'; next(); };
  $('btnPrev').onclick = () => {
    playing = false; $('btnPlay').textContent = 'Play';
    if (busy() || step === 0) return;
    const m = M.invertMove(solution[--step]); renderMoves(); enqueue(m);
  };
  $('btnFirst').onclick = () => {
    if (busy()) return;
    playing = false; $('btnPlay').textContent = 'Play';
    step = 0; state = startState; refresh(); renderMoves(); msg('Back at the starting position');
  };
  $('btnPlay').onclick = () => {
    if (playing) { playing = false; $('btnPlay').textContent = 'Play'; return; }
    if (step >= solution.length) return;
    playing = true; $('btnPlay').textContent = 'Pause';
    const go = () => { if (!playing) return; if (step >= solution.length) { playing = false; $('btnPlay').textContent = 'Play'; renderMoves(); return; } next(() => setTimeout(go, 90)); };
    go();
  };

  // ---------- Editor buttons ----------
  $('btnBlank').onclick = () => {
    if (busy()) return;
    clearSolution();
    state = state.split('').map((c, i) => (CENTERS.includes(i) ? c : '.')).join('');
    refresh(); msg('Pick a color, then click stickers on the 3D cube or the flat map');
  };
  $('btnResetCube').onclick = () => { if (busy()) return; clearSolution(); state = M.SOLVED; refresh(); msg('Cube reset to solved'); };
  $('btnRandom').onclick = async () => {
    if (busy()) return;
    clearSolution();
    let alg;
    try { alg = Solver.isReady() ? await Solver.scramble() : M.randomMoveScramble(25); } catch (e) { alg = M.randomMoveScramble(25); }
    state = M.applyAlg(M.SOLVED, alg); refresh();
    msg('Scrambled with: ' + alg.join(' '));
  };
  $('algForm').addEventListener('submit', e => {
    e.preventDefault();
    if (busy()) return;
    const raw = $('algInput').value.replace(/[’‘`]/g, "'").trim();
    if (!raw) return;
    let moves;
    try { moves = M.splitAlg(raw).map(m => { const p = M.parseMove(m.replace("2'", '2')); return p.face + (p.q === 1 ? '' : p.q === 2 ? '2' : "'"); }); }
    catch (err) { msg('Use face moves only: U D R L F B, with \' or 2. For example R U R\' U\'.', 'err'); return; }
    if (state.includes('.')) { msg('Finish painting the cube before applying moves', 'err'); return; }
    clearSolution();
    moves.forEach((m, k) => enqueue(m, k === moves.length - 1 ? checkLive : null, 0.4));
    msg('Applying ' + moves.length + ' moves…');
  });
  $('btnSolve').onclick = async () => {
    if (busy()) { msg('Wait for the cube to finish turning, then press Solve'); return; }
    if (startState && solution.length) { /* re-solve from the current position */ }
    const v = M.validate(state);
    if (!v.ok) { msg(v.error, 'err'); return; }
    if (state === M.SOLVED) { msg('The cube is already solved', 'good'); return; }
    const b = $('btnSolve'); b.disabled = true; b.textContent = 'Solving…';
    const t0 = performance.now();
    try {
      const moves = await Solver.solve(state);
      if (M.applyAlg(state, moves) !== M.SOLVED) throw new Error('Solver returned an invalid solution.');
      solution = moves; step = 0; startState = state; playing = false;
      $('solCard').hidden = false; $('btnPlay').textContent = 'Play';
      renderMoves();
      msg(`Found a ${moves.length}-move solution in ${Math.round(performance.now() - t0)} ms`, 'good');
      if (matchMedia('(max-width: 900px)').matches) $('solCard').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) { msg(err.message || 'The solver failed.', 'err'); }
    finally { b.disabled = false; b.textContent = 'Solve'; }
  };

  // ---------- Animation queue ----------
  const duration = () => +$('speed').max + +$('speed').min - +$('speed').value; // slider right = faster
  function enqueue(move, cb, f) { queue.push({ move, cb, f: f || 1 }); if (!anim) pump(); }
  function pump() {
    const job = queue.shift();
    if (!job) { anim = null; return; }
    const finish = () => { state = M.applyMove(state, job.move); refresh(); anim = null; job.cb && job.cb(); pump(); };
    if (three && !document.hidden) { anim = three.animate(job.move, duration() * job.f, finish); }
    else { anim = { manual: true }; setTimeout(finish, 0); }
  }

  // ---------- Three.js scene ----------
  function buildThree() {
    if (!window.THREE) return null;
    const THREE = window.THREE, canvas = $('cubeCanvas'), fig = $('cubeFig');
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (e) { return null; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0, 11.5);
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const key = new THREE.DirectionalLight(0xffffff, 0.55); key.position.set(4, 7, 9); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.22); rim.position.set(-6, -3, -4); scene.add(rim);
    const root = new THREE.Group(); scene.add(root);
    const HOME = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.52, -0.68, 0, 'XYZ'));
    root.quaternion.copy(HOME);

    // rounded sticker shape
    const shape = new THREE.Shape(), s = 0.41, r = 0.11;
    shape.moveTo(-s + r, -s); shape.lineTo(s - r, -s); shape.quadraticCurveTo(s, -s, s, -s + r);
    shape.lineTo(s, s - r); shape.quadraticCurveTo(s, s, s - r, s); shape.lineTo(-s + r, s);
    shape.quadraticCurveTo(-s, s, -s, s - r); shape.lineTo(-s, -s + r); shape.quadraticCurveTo(-s, -s, -s + r, -s);
    const stickerGeo = new THREE.ShapeGeometry(shape, 6);
    const bodyGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.6, metalness: 0.1 });
    const mats = {};
    for (const f of 'URFDLB.') mats[f] = new THREE.MeshStandardMaterial({ color: new THREE.Color(COLORS[f]), roughness: 0.38, metalness: 0.02 });

    const cubies = [], stickers = new Array(54);
    const idxOf = new Map(M.GEOM.map((g, i) => [g.p.join() + '|' + g.n.join(), i]));
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      if (!x && !y && !z) continue;
      const c = new THREE.Group(); c.position.set(x, y, z); c.userData.home = [x, y, z];
      c.add(new THREE.Mesh(bodyGeo, bodyMat));
      const normals = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      for (const n of normals) {
        const i = idxOf.get([x, y, z].join() + '|' + n.join());
        if (i === undefined) continue;
        const m = new THREE.Mesh(stickerGeo, mats['.']);
        m.position.set(n[0] * 0.492, n[1] * 0.492, n[2] * 0.492);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n[0], n[1], n[2]));
        m.userData.i = i; stickers[i] = m; c.add(m);
      }
      root.add(c); cubies.push(c);
    }
    function recolor(st) { for (let i = 0; i < 54; i++) stickers[i].material = mats[st[i]] || mats['.']; }

    // render loop
    let dirty = true, running = false, spin = { x: 0, y: 0 };
    function frame(t) {
      if (!running) return;
      if (anim && anim.tick) anim.tick(t);
      if (Math.abs(spin.x) > 1e-4 || Math.abs(spin.y) > 1e-4) { rotateBy(spin.x, spin.y); spin.x *= 0.92; spin.y *= 0.92; }
      if (dirty || anim) { renderer.render(scene, camera); dirty = false; }
      requestAnimationFrame(frame);
    }
    function start() { if (!running) { running = true; dirty = true; requestAnimationFrame(frame); } }
    function stop() { running = false; }
    const ro = new ResizeObserver(() => {
      const w = fig.clientWidth, h = fig.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h;
      camera.fov = w < h ? 30 * (h / w) ** 0.8 : 30; camera.updateProjectionMatrix(); dirty = true;
    });
    ro.observe(fig);

    // drag to rotate, click to paint
    const qa = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
    function rotateBy(dx, dy) {
      qa.setFromAxisAngle(Y, dx); root.quaternion.premultiply(qa);
      qa.setFromAxisAngle(X, dy); root.quaternion.premultiply(qa);
      dirty = true;
    }
    let drag = null;
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }; spin.x = spin.y = 0; });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = (e.clientX - drag.x) * 0.0095, dy = (e.clientY - drag.y) * 0.0095;
      rotateBy(dx, dy); spin.x = dx; spin.y = dy; drag.x = e.clientX; drag.y = e.clientY;
    });
    const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
    canvas.addEventListener('pointerup', e => {
      if (!drag) return;
      const moved = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy);
      if (performance.now() - drag.t > 60 && moved > 4) { /* keep inertia */ } else spin.x = spin.y = 0;
      drag = null;
      if (moved > 6) return;
      const rect = canvas.getBoundingClientRect();
      v2.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(v2, camera);
      const hit = ray.intersectObjects(stickers, false)[0];
      if (hit) paintSticker(hit.object.userData.i);
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    $('btnView').onclick = () => { root.quaternion.copy(HOME); spin.x = spin.y = 0; dirty = true; };

    // animate one face turn, then snap back and recolor from the model
    const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    function animateMove(move, ms, done) {
      const { face, q } = M.parseMove(move);
      const [a, sg] = M.faceAxis[face];
      const angle = (q === 1 ? -Math.PI / 2 : q === 3 ? Math.PI / 2 : -Math.PI) * sg;
      const axis = new THREE.Vector3(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0);
      const pivot = new THREE.Group(); root.add(pivot);
      const layer = cubies.filter(c => c.userData.home[a] === sg);
      layer.forEach(c => pivot.attach(c));
      const dur = q === 2 ? ms * 1.35 : ms;
      let t0 = null;
      const job = {
        tick(t) {
          if (t0 === null) t0 = t;
          const p = Math.min(1, (t - t0) / dur);
          pivot.quaternion.setFromAxisAngle(axis, angle * ease(p));
          if (p >= 1) {
            job.tick = null;
            layer.forEach(c => { root.attach(c); const h = c.userData.home; c.position.set(h[0], h[1], h[2]); c.quaternion.identity(); });
            root.remove(pivot); dirty = true;
            done();
          }
        }
      };
      if (!running) { setTimeout(() => { while (job.tick) job.tick((t0 || 0) + dur + 1); }, 0); }
      return job;
    }
    return { recolor, start, stop, animate: animateMove };
  }

  // ---------- Lifecycle ----------
  function show() {
    if (!started) {
      started = true;
      three = buildThree();
      $('cubeLoad').hidden = !!three;
      if (!three) $('cubeLoad').textContent = 'The 3D view could not load here. The flat map below still works for entering colors and stepping through solutions.';
      refresh(); checkLive();
      Solver.start();
      Solver.onReady(() => { const b = $('btnSolve'); b.disabled = false; b.textContent = 'Solve'; });
    }
    if (three) three.start();
  }
  window.addEventListener('hashchange', () => { if (three && location.hash !== '#solver') three.stop(); });
  window.Cube3D = { show };
  if (location.hash === '#solver') show();
})();

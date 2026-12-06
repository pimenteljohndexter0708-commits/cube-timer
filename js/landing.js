/* Landing page cube: a 3x3 drawn as a dense point cloud.
   - 27 cubies, each one THREE.Points object (dense dotted faces, brighter dotted edges) around a dark core
   - drag to rotate 1:1 (quaternions, no gimbal lock), inertia on release, slow auto-rotation after idling
   - hover parallax, wheel / pinch zoom, a random face turn every few seconds, shader twinkle, drifting dust
   Runs only on the public site while the home view is showing. A tap without dragging opens the timer. */
(function () {
  'use strict';

  // ---------- Settings ----------
  const DOT_COLOR_A = '#4fd2dc';        // main dot color (the site's teal, lifted to glow on dark)
  const DOT_COLOR_B = '#8ff2f6';        // teal highlight (mixed in per dot)
  const ROSE_A = '#e2707b';             // rose accent (the site's rose, lifted)
  const ROSE_B = '#ffa2ab';             // rose highlight
  const ROSE_FACE = ['y', 1];           // the layer whose 9 cubies are rose, so a solved cube shows a rose top
  const DOTS_DESKTOP = 600;             // dots per cubie on desktop
  const DOTS_MOBILE = 300;              // dots per cubie on phones
  const DOT_SIZE = 4.4;                 // base dot size in px at the default camera distance
  const DUST_COUNT = 90;               // background dust dots around the cube (halved on phones)
  const LINK_DIST = 1.5;                // dust dots closer than this get a faint line between them
  const LINK_OPACITY = 0.7;             // strongest line brightness (lines fade with distance)
  const GLOW_PERIOD = 6;                // seconds per glow breath
  const GLOW_STRENGTH = 0.32;           // peak glow brightness behind the cube
  const DRAG_SENSITIVITY = 0.0085;      // radians per pixel dragged
  const INERTIA_DAMPING = 0.92;         // velocity kept per 60fps frame after release (lower stops sooner)
  const AUTO_SPEED = 0.6;               // auto-rotation in radians per second (never stops, except while dragging)
  const SOLVE_TIME = 4000;              // ms for the whole self-solve, however many turns it has to undo
  const SOLVED_PAUSE = 3000;            // ms the cube stays solved before it starts scrambling again
  const PARALLAX = 0.18;                // max hover tilt in radians
  const MOVE_INTERVAL = [2000, 3000];   // ms between automatic face turns
  const MOVE_DURATION = 600;            // ms per face turn
  const ZOOM_RANGE = [9.5, 15];         // camera distance limits
  const CUBIE = 0.92, GAP = 1.06;       // cubie size and grid spacing (the difference is the visible gap)

  const host = document.getElementById('heroCube');
  if (!host || !window.SITE_MODE || !window.THREE) return;
  const T = window.THREE;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = () => Math.min(window.innerWidth, window.innerHeight) < 700;

  let renderer = null, scene, camera, tilt, spin, cubies = [], dust, dotMat, roseMat, dustMat;
  let dustPos, dustVel, links, linkPos, linkCol, linkHue, glow, glow2;
  let raf = 0, active = false, last = 0, time = 0;
  let camDist = 11, camTarget = 11;

  // ---------- Dots ----------
  const VERT = `
    uniform float uTime, uSize, uPR, uTwinkle;
    uniform float uRose;
    attribute float aSize, aBright, aSeed, aRose;
    varying float vAlpha, vMix, vRose;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float dist = -mv.z;
      // depth fade: near dots brighter and larger, far dots dimmer and smaller
      float fade = clamp(1.0 - (dist - 10.0) / 8.0, 0.3, 1.0);
      float tw = 1.0 - uTwinkle * 0.35 * (0.5 + 0.5 * sin(uTime * (1.5 + aSeed * 2.5) + aSeed * 40.0));
      vAlpha = aBright * fade * tw;
      vMix = fract(aSeed * 7.13);
      vRose = max(uRose, aRose);
      gl_PointSize = uSize * aSize * uPR * (12.0 / dist) * (0.75 + 0.25 * fade);
      gl_Position = projectionMatrix * mv;
    }`;
  const FRAG = `
    uniform vec3 uColorA, uColorB, uRoseA, uRoseB;
    varying float vAlpha, vMix, vRose;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      // bright round core with a soft glow falloff
      float a = smoothstep(0.5, 0.0, d);
      a = a * a * 0.85 + smoothstep(0.22, 0.0, d) * 0.6;
      vec3 teal = mix(uColorA, uColorB, vMix * 0.6), rose = mix(uRoseA, uRoseB, vMix * 0.6);
      gl_FragColor = vec4(mix(teal, rose, vRose), a * vAlpha);
    }`;
  function dotMaterial(size, twinkle, isRose) {
    return new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uSize: { value: size }, uPR: { value: 1 }, uTwinkle: { value: twinkle },
        uColorA: { value: new T.Color(DOT_COLOR_A) }, uColorB: { value: new T.Color(DOT_COLOR_B) },
        uRoseA: { value: new T.Color(ROSE_A) }, uRoseB: { value: new T.Color(ROSE_B) }, uRose: { value: isRose ? 1 : 0 }
      },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
  }

  // Dot positions for one cubie: a dense grid on each face, extra-bright dense dots on the 12 edges
  function cubieGeometry(total) {
    const h = CUBIE / 2, pts = [], size = [], bright = [], seed = [];
    const push = (x, y, z, s, b) => { pts.push(x, y, z); size.push(s); bright.push(b); seed.push(Math.random()); };
    const edgeN = Math.max(6, Math.round(Math.sqrt(total) * 0.62));        // dots per edge
    const faceBudget = total - edgeN * 12;
    const g = Math.max(4, Math.floor(Math.sqrt(faceBudget / 6)));          // face grid size
    const corners = [-h, h];
    // edges
    for (const a of corners) for (const b of corners) for (let i = 0; i < edgeN; i++) {
      const t = -h + (i + 0.5) * (CUBIE / edgeN);
      push(t, a, b, 1.2, 1.25); push(a, t, b, 1.2, 1.25); push(a, b, t, 1.2, 1.25);
    }
    // faces (inset so face dots don't pile onto the edges)
    const inset = CUBIE * 0.06, span = CUBIE - 2 * inset;
    for (const s of corners) for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      const u = -h + inset + (i + 0.5) * (span / g) + (Math.random() - .5) * 0.01;
      const v = -h + inset + (j + 0.5) * (span / g) + (Math.random() - .5) * 0.01;
      const sz = 1.15 + Math.random() * 0.35;
      push(s, u, v, sz, 0.8); push(u, s, v, sz, 0.8); push(u, v, s, sz, 0.8);
    }
    // top up to the requested count with scattered face dots
    while (size.length < total) {
      const ax = Math.floor(Math.random() * 3), s = corners[Math.random() < .5 ? 0 : 1];
      const p = [(Math.random() - .5) * span, (Math.random() - .5) * span, (Math.random() - .5) * span]; p[ax] = s;
      push(p[0], p[1], p[2], 0.6 + Math.random() * 0.3, 0.55);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
    geo.setAttribute('aSize', new T.Float32BufferAttribute(size, 1));
    geo.setAttribute('aBright', new T.Float32BufferAttribute(bright, 1));
    geo.setAttribute('aSeed', new T.Float32BufferAttribute(seed, 1));
    geo.setAttribute('aRose', new T.Float32BufferAttribute(new Float32Array(seed.length), 1));
    return geo;
  }

  // Rebuild the faint lines between dust dots that are near each other (brighter when closer)
  function updateLinks() {
    const n = dustPos.length / 3, max = linkPos.length / 6, d2max = LINK_DIST * LINK_DIST;
    let k = 0;
    for (let i = 0; i < n && k < max; i++) for (let j = i + 1; j < n && k < max; j++) {
      const dx = dustPos[i * 3] - dustPos[j * 3], dy = dustPos[i * 3 + 1] - dustPos[j * 3 + 1], dz = dustPos[i * 3 + 2] - dustPos[j * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > d2max) continue;
      const a = (1 - Math.sqrt(d2) / LINK_DIST) * LINK_OPACITY;
      linkPos.set([dustPos[i * 3], dustPos[i * 3 + 1], dustPos[i * 3 + 2], dustPos[j * 3], dustPos[j * 3 + 1], dustPos[j * 3 + 2]], k * 6);
      linkCol[k * 2] = linkCol[k * 2 + 1] = a;
      linkHue[k * 2] = linkHue[k * 2 + 1] = (i + j) % 3 === 0 ? 1 : 0;   // every third line is rose
      k++;
    }
    links.geometry.setDrawRange(0, k * 2);
    links.geometry.attributes.position.needsUpdate = true;
    links.geometry.attributes.aAlpha.needsUpdate = true;
    links.geometry.attributes.aHue.needsUpdate = true;
  }

  // ---------- Scene ----------
  function build() {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(renderer.domElement);
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(32, 1, 0.1, 100);

    tilt = new T.Group();          // hover parallax
    spin = new T.Group();          // user and auto rotation (quaternion)
    tilt.add(spin); scene.add(tilt);
    spin.quaternion.setFromEuler(new T.Euler(0.5, -0.7, 0));

    dotMat = dotMaterial(DOT_SIZE, reduce ? 0 : 1, false);
    roseMat = dotMaterial(DOT_SIZE, reduce ? 0 : 1, true);
    const geo = cubieGeometry(small() ? DOTS_MOBILE : DOTS_DESKTOP);
    // dark core: writes depth so dots behind it are hidden and the cube reads as solid
    const core = new T.BoxGeometry(CUBIE * 0.97, CUBIE * 0.97, CUBIE * 0.97);
    const coreMat = new T.MeshBasicMaterial({ color: 0x050a0b });
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      // the top layer's cubies glow rose: scattered while scrambled, a full rose top when solved
      const c = new T.Points(geo, (ROSE_FACE[0] === 'y' ? y : ROSE_FACE[0] === 'x' ? x : z) === ROSE_FACE[1] ? roseMat : dotMat);
      c.add(new T.Mesh(core, coreMat));
      c.position.set(x * GAP, y * GAP, z * GAP);
      c.userData.grid = new T.Vector3(x, y, z);
      c.userData.home = new T.Vector3(x, y, z);
      spin.add(c); cubies.push(c);
    }

    // dust: faint dots drifting in a shell around the cube; nearby dots link up with faint lines
    const n = Math.round(small() ? DUST_COUNT / 2 : DUST_COUNT), s = [], b = [], sd = [];
    dustPos = new Float32Array(n * 3); dustVel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new T.Vector3().randomDirection ? new T.Vector3().randomDirection() : new T.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();
      v.multiplyScalar(2.7 + Math.random() * 1.6);
      dustPos.set([v.x, v.y, v.z * 0.8 - 1], i * 3);
      dustVel.set([(Math.random() - .5) * 0.12, (Math.random() - .5) * 0.12, (Math.random() - .5) * 0.06], i * 3);
      s.push(0.6 + Math.random() * 0.8); b.push(0.35 + Math.random() * 0.4); sd.push(Math.random());
    }
    const dg = new T.BufferGeometry();
    dg.setAttribute('position', new T.BufferAttribute(dustPos, 3));
    dg.setAttribute('aSize', new T.Float32BufferAttribute(s, 1));
    dg.setAttribute('aBright', new T.Float32BufferAttribute(b, 1));
    dg.setAttribute('aSeed', new T.Float32BufferAttribute(sd, 1));
    dg.setAttribute('aRose', new T.Float32BufferAttribute(sd.map(v => v < 0.35 ? 1 : 0), 1));   // about a third of the dust is rose
    dustMat = dotMaterial(DOT_SIZE * 1.1, reduce ? 0 : 1, false);
    dust = new T.Points(dg, dustMat);
    const maxLinks = n * 6;
    linkPos = new Float32Array(maxLinks * 6); linkCol = new Float32Array(maxLinks * 2); linkHue = new Float32Array(maxLinks * 2);
    const lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.BufferAttribute(linkPos, 3));
    lg.setAttribute('aAlpha', new T.BufferAttribute(linkCol, 1));
    lg.setAttribute('aHue', new T.BufferAttribute(linkHue, 1));
    // lines carry their own alpha so faint ones fade into the page instead of drawing dark strokes
    links = new T.LineSegments(lg, new T.ShaderMaterial({
      uniforms: { uColor: { value: new T.Color(DOT_COLOR_A) }, uRose: { value: new T.Color(ROSE_A) } },
      vertexShader: 'attribute float aAlpha, aHue; varying float vA, vH; void main(){ vA = aAlpha; vH = aHue; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor, uRose; varying float vA, vH; void main(){ gl_FragColor = vec4(mix(uColor, uRose, vH), vA); }',
      transparent: true, blending: T.AdditiveBlending, depthWrite: false
    }));
    scene.add(links); scene.add(dust);
    updateLinks();

    // soft glow behind the cube that slowly breathes outward
    glow = new T.Mesh(new T.PlaneGeometry(11, 11), new T.ShaderMaterial({
      uniforms: { uColor: { value: new T.Color(DOT_COLOR_A) }, uR: { value: 0.35 }, uA: { value: GLOW_STRENGTH } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uR, uA; varying vec2 vUv; void main(){ float d = length(vUv - 0.5); float a = pow(1.0 - smoothstep(0.0, uR, d), 2.2) * uA; gl_FragColor = vec4(uColor * a, a); }',
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    }));
    glow.position.z = -3;
    scene.add(glow);
    // a rose glow that breathes out of step with the teal one
    glow2 = new T.Mesh(glow.geometry, glow.material.clone());
    glow2.material.uniforms.uColor.value = new T.Color(ROSE_A);
    glow2.position.set(0.6, -0.4, -3.2);
    scene.add(glow2);

    bindInput();
    window.addEventListener('resize', size);
    size();
  }

  function size() {
    if (!renderer) return;
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dotMat.uniforms.uPR.value = roseMat.uniforms.uPR.value = dustMat.uniforms.uPR.value = renderer.getPixelRatio() * Math.min(1.4, Math.max(0.7, h / 560));
  }

  // ---------- Input ----------
  const vel = new T.Vector2();             // angular velocity (rad per 60fps frame) around screen Y (x) and X (y)
  const pointers = new Map();
  let dragging = false, moved = 0, lastInput = -1e9, pinch0 = 0, pinchDist0 = 0;
  const hover = new T.Vector2(), hoverNow = new T.Vector2(), ZERO = new T.Vector2();
  const qTmp = new T.Quaternion(), AX_X = new T.Vector3(1, 0, 0), AX_Y = new T.Vector3(0, 1, 0);

  // rotate around the screen's axes: premultiply so the axes stay fixed to the viewer
  function rotateBy(dx, dy) {
    if (dx) { qTmp.setFromAxisAngle(AX_Y, dx); spin.quaternion.premultiply(qTmp); }
    if (dy) { qTmp.setFromAxisAngle(AX_X, dy); spin.quaternion.premultiply(qTmp); }
    spin.quaternion.normalize();
  }
  const clampZoom = d => Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], d));

  function bindInput() {
    const el = host;
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchDist0 = Math.hypot(a.x - b.x, a.y - b.y); pinch0 = camTarget; }
      dragging = true; moved = pointers.size > 1 ? 99 : 0; vel.set(0, 0); lastInput = performance.now();
      el.classList.add('grabbing');
    });
    el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      hover.set(((e.clientX - r.left) / r.width - .5) * 2, ((e.clientY - r.top) / r.height - .5) * 2);
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        if (pinchDist0) camTarget = clampZoom(pinch0 * pinchDist0 / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      rotateBy(dx * DRAG_SENSITIVITY, dy * DRAG_SENSITIVITY);
      vel.set(dx * DRAG_SENSITIVITY, dy * DRAG_SENSITIVITY);
      lastInput = performance.now();
    });
    const up = e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size) { pinchDist0 = 0; return; }
      dragging = false; lastInput = performance.now();
      el.classList.remove('grabbing');
      // a tap (no real drag) solves the cube
      if (e.type === 'pointerup' && moved < 6) solve();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (!dragging) hover.set(0, 0); });
    el.addEventListener('wheel', e => { e.preventDefault(); camTarget = clampZoom(camTarget + Math.sign(e.deltaY) * 0.6); }, { passive: false });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); solve(); } });
    el.addEventListener('click', e => e.preventDefault());
  }

  // ---------- Face turns ----------
  const FACES = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]];   // R L U D F B
  let turn = null, nextMove = MOVE_INTERVAL[0];
  const history = [];          // every scramble turn made, so the cube can undo them to solve itself
  let solveQueue = null;       // turns still to play while solving
  let holdUntil = 0;           // after solving, no new scramble turns until this time
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;      // easeInOutCubic

  function startTurn(move, duration) {
    const [ax, layer, dir] = move || [...FACES[Math.floor(Math.random() * 6)], Math.random() < .5 ? 1 : -1];
    if (!move) history.push([ax, layer, dir]);
    const pivot = new T.Object3D(); spin.add(pivot);
    const members = cubies.filter(c => c.userData.grid[ax] === layer);   // always the 9 cubies of that face
    for (const m of members) pivot.attach(m);
    turn = { pivot, members, ax, angle: dir * Math.PI / 2, t: 0, dur: duration || MOVE_DURATION };
  }
  // Undo the scramble: cancel turns that undo each other, then play the rest backwards, fast
  function solve() {
    if (solveQueue) return;
    const moves = [];
    for (const m of history) {
      const top = moves[moves.length - 1];
      if (top && top[0] === m[0] && top[1] === m[1]) {
        const q = ((top[2] + m[2]) % 4 + 4) % 4;      // quarter turns on the same face add up
        if (q === 0) moves.pop(); else top[2] = q === 3 ? -1 : q;
      } else moves.push(m.slice());
    }
    history.length = 0;
    const back = [];
    for (let i = moves.length - 1; i >= 0; i--) {
      const [ax, layer, d] = moves[i];
      if (d === 2) back.push([ax, layer, -1], [ax, layer, -1]); else back.push([ax, layer, -d]);
    }
    solveQueue = back.filter(Boolean);
    solveDur = Math.max(110, Math.min(320, SOLVE_TIME / Math.max(1, solveQueue.length)));
    if (!solveQueue.length && !turn) finishSolve();
  }
  let solveDur = 300;
  function finishSolve() {
    solveQueue = null; holdUntil = performance.now() + SOLVED_PAUSE; nextMove = 0;
    // mark the element so the state can be checked (every cubie home and unrotated)
    host.dataset.solved = cubies.every(c => c.userData.grid.equals(c.userData.home) && Math.abs(c.quaternion.w) > 0.999) ? 'yes' : 'no';
  }
  // round a rotation to the nearest quarter turn so errors never build up
  const RQ = Math.PI / 2, eTmp = new T.Euler();
  function snapQuat(q) {
    eTmp.setFromQuaternion(q);
    eTmp.set(Math.round(eTmp.x / RQ) * RQ, Math.round(eTmp.y / RQ) * RQ, Math.round(eTmp.z / RQ) * RQ);
    q.setFromEuler(eTmp);
  }
  function endTurn() {
    turn.pivot.rotation[turn.ax] = turn.angle;
    turn.pivot.updateMatrixWorld(true);
    for (const m of turn.members) {
      spin.attach(m);
      const g = m.userData.grid.set(Math.round(m.position.x / GAP), Math.round(m.position.y / GAP), Math.round(m.position.z / GAP));
      m.position.copy(g).multiplyScalar(GAP);
      snapQuat(m.quaternion);
    }
    spin.remove(turn.pivot);
    turn = null;
  }

  // ---------- Loop ----------
  function frame(now) {
    raf = active ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    time += dt;
    const k = dt * 60;   // frames elapsed at 60fps, for frame-rate independent inertia

    if (!dragging) {
      // inertia from the last drag, plus the steady auto-rotation
      if (vel.lengthSq() > 1e-8) { rotateBy(vel.x * k, vel.y * k); vel.multiplyScalar(Math.pow(INERTIA_DAMPING, k)); }
      if (!reduce) rotateBy(AUTO_SPEED * dt, 0);      // keeps spinning, on top of any inertia from a drag
      hoverNow.lerp(hover, Math.min(1, dt * 4));       // hover parallax toward the pointer
    } else hoverNow.lerp(ZERO, Math.min(1, dt * 6));
    tilt.rotation.set(hoverNow.y * PARALLAX, hoverNow.x * PARALLAX, 0);

    // zoom (pulled back a little on tall, narrow screens so the cube fits)
    camDist += (camTarget - camDist) * Math.min(1, dt * 8);
    camera.position.set(0, 0, camDist * (camera.aspect < 1 ? 0.8 / Math.max(0.6, camera.aspect) : 1));

    if (!reduce) {
      // face turns: solve moves first; random scramble turns pause while dragging and for a moment after a solve
      if (turn) {
        turn.t += dt * 1000 / turn.dur;
        turn.pivot.rotation[turn.ax] = turn.angle * ease(Math.min(1, turn.t));
        if (turn.t >= 1) { endTurn(); nextMove = MOVE_INTERVAL[0] + Math.random() * (MOVE_INTERVAL[1] - MOVE_INTERVAL[0]); }
      } else if (solveQueue) {
        if (solveQueue.length) startTurn(solveQueue.shift(), solveDur); else finishSolve();
      } else if (!dragging && now > holdUntil && (nextMove -= dt * 1000) <= 0) startTurn();
      // dust drift: each dot wanders slowly and is pulled back if it strays too far from the cube
      for (let i = 0; i < dustPos.length; i += 3) {
        for (let a = 0; a < 3; a++) dustPos[i + a] += dustVel[i + a] * dt;
        const r = Math.hypot(dustPos[i], dustPos[i + 1], dustPos[i + 2] + 1);
        if (r > 4.4 || r < 2.5) for (let a = 0; a < 3; a++) dustVel[i + a] *= -1;
      }
      dust.geometry.attributes.position.needsUpdate = true;
      updateLinks();
    }
    // glow breathes: grows outward and fades, then gathers again
    const br = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(time * Math.PI * 2 / GLOW_PERIOD);
    glow.material.uniforms.uR.value = 0.24 + br * 0.16;
    glow.material.uniforms.uA.value = GLOW_STRENGTH * (0.55 + 0.45 * br);
    const br2 = 1 - br;
    glow2.material.uniforms.uR.value = 0.2 + br2 * 0.14;
    glow2.material.uniforms.uA.value = GLOW_STRENGTH * 0.7 * (0.4 + 0.6 * br2);
    dotMat.uniforms.uTime.value = roseMat.uniforms.uTime.value = dustMat.uniforms.uTime.value = time;
    renderer.render(scene, camera);
  }

  // ---------- Run only while visible ----------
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

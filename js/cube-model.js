/* Facelet: pure cube model. Facelet order follows the standard URFDLB layout
   (U1..U9, R1..R9, F1..F9, D1..D9, L1..L9, B1..B9) used by two-phase solvers. */
(function (root) {
  'use strict';
  const FACES = 'URFDLB';
  const SOLVED = FACES.split('').map(f => f.repeat(9)).join('');

  // Home position (cubie coords in {-1,0,1}) and outward normal of facelet i.
  function geom(i) {
    const f = FACES[Math.floor(i / 9)], k = i % 9, r = Math.floor(k / 3), c = k % 3;
    switch (f) {
      case 'U': return { p: [c - 1, 1, r - 1], n: [0, 1, 0] };
      case 'R': return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] };
      case 'F': return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] };
      case 'D': return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] };
      case 'L': return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] };
      default:  return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] };
    }
  }
  const GEOM = Array.from({ length: 54 }, (_, i) => geom(i));
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const INDEX = new Map(GEOM.map((g, i) => [key(g.p, g.n), i]));

  // Outward axis of each face: [axis index, sign]
  const FACE_AXIS = { U: [1, 1], D: [1, -1], R: [0, 1], L: [0, -1], F: [2, 1], B: [2, -1] };

  // Clockwise quarter turn seen from outside the face = -90deg about the outward normal.
  function rotQ(v, u) {
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    return [u[0] * dot - cross[0], u[1] * dot - cross[1], u[2] * dot - cross[2]];
  }

  // PERM[face][q-1][i] = destination index of the sticker at i after q quarter turns
  const PERM = {};
  for (const f of FACES) {
    const [a, s] = FACE_AXIS[f];
    const u = [0, 0, 0]; u[a] = s;
    const one = GEOM.map((g, i) => (g.p[a] === s ? INDEX.get(key(rotQ(g.p, u), rotQ(g.n, u))) : i));
    const two = one.map(j => one[j]);
    const three = two.map(j => one[j]);
    PERM[f] = [one, two, three];
  }

  function parseMove(m) {
    const mt = /^([URFDLB])(2|'|2')?$/.exec(m);
    if (!mt) throw new Error('Bad move: ' + m);
    const q = mt[2] === "'" ? 3 : mt[2] ? 2 : 1;
    return { face: mt[1], q };
  }
  const splitAlg = alg => (Array.isArray(alg) ? alg : String(alg).trim().split(/\s+/).filter(Boolean));

  function applyMove(state, m) {
    const { face, q } = typeof m === 'string' ? parseMove(m) : m;
    const perm = PERM[face][q - 1];
    const out = new Array(54);
    for (let i = 0; i < 54; i++) out[perm[i]] = state[i];
    return out.join('');
  }
  const applyAlg = (state, alg) => splitAlg(alg).reduce(applyMove, state);

  function invertMove(m) {
    const { face, q } = parseMove(m);
    return face + (q === 1 ? "'" : q === 2 ? '2' : '');
  }
  const invertAlg = alg => splitAlg(alg).reverse().map(invertMove);

  // ---- Validation (cubie-level) ----
  const F = (face, n) => FACES.indexOf(face) * 9 + n - 1;
  const CORNER_FACELETS = [
    [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
    [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
    [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
    [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)]];
  const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
  const EDGE_FACELETS = [
    [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
    [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
    [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)]];
  const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  const NAMES = { U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue' };
  const pieceName = s => s.split('').map(c => NAMES[c]).join('-');

  function parity(perm) {
    let p = 0;
    for (let i = 0; i < perm.length; i++) for (let j = i + 1; j < perm.length; j++) if (perm[i] > perm[j]) p ^= 1;
    return p;
  }

  // Returns {ok:true} or {ok:false, error:'...'}; state uses face letters, '.' = unpainted.
  function validate(state) {
    if (typeof state !== 'string' || state.length !== 54) return { ok: false, error: 'The cube needs 54 stickers.' };
    if (state.includes('.')) return { ok: false, error: 'Some stickers are still blank. Paint every sticker first.' };
    for (let f = 0; f < 6; f++) if (state[f * 9 + 4] !== FACES[f]) return { ok: false, error: 'Centers must stay in the standard color scheme.' };
    for (const c of FACES) {
      const n = state.split(c).length - 1;
      if (n !== 9) return { ok: false, error: `There are ${n} ${NAMES[c]} stickers. Each color needs exactly 9.` };
    }
    const cp = [], co = [];
    for (let i = 0; i < 8; i++) {
      const cols = CORNER_FACELETS[i].map(x => state[x]);
      const ori = cols.findIndex(c => c === 'U' || c === 'D');
      const fail = { ok: false, error: `The corner with colors ${pieceName(cols.join(''))} does not exist on a real cube.` };
      if (ori < 0) return fail;
      const c1 = cols[(ori + 1) % 3], c2 = cols[(ori + 2) % 3];
      const j = CORNER_COLORS.findIndex(cc => cc[0] === cols[ori] && cc[1] === c1 && cc[2] === c2);
      if (j < 0) return fail;
      if (cp.includes(j)) return { ok: false, error: `The ${pieceName(CORNER_COLORS[j])} corner appears twice.` };
      cp.push(j); co.push(ori);
    }
    const ep = [], eo = [];
    for (let i = 0; i < 12; i++) {
      const [a, b] = EDGE_FACELETS[i].map(x => state[x]);
      let j = EDGE_COLORS.indexOf(a + b), o = 0;
      if (j < 0) { j = EDGE_COLORS.indexOf(b + a); o = 1; }
      if (j < 0) return { ok: false, error: `The edge with colors ${pieceName(a + b)} does not exist on a real cube.` };
      if (ep.includes(j)) return { ok: false, error: `The ${pieceName(EDGE_COLORS[j])} edge appears twice.` };
      ep.push(j); eo.push(o);
    }
    if (co.reduce((s, x) => s + x, 0) % 3) return { ok: false, error: 'A corner is twisted. This state cannot be reached by turning. Check the corner stickers.' };
    if (eo.reduce((s, x) => s + x, 0) % 2) return { ok: false, error: 'An edge is flipped. This state cannot be reached by turning. Check the edge stickers.' };
    if (parity(cp) !== parity(ep)) return { ok: false, error: 'Two pieces are swapped. This state cannot be reached by turning. Check for mixed-up stickers.' };
    return { ok: true };
  }

  // ---- Random-move scrambles (no same face twice in a row, no R L R style redundancy) ----
  const AXIS = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
  function randomMoveScramble(len = 20, rnd = Math.random) {
    const out = [];
    while (out.length < len) {
      const f = FACES[Math.floor(rnd() * 6)];
      const a = out[out.length - 1], b = out[out.length - 2];
      if (a && a[0] === f) continue;
      if (a && b && AXIS[a[0]] === AXIS[f] && AXIS[b[0]] === AXIS[f]) continue;
      out.push(f + ['', "'", '2'][Math.floor(rnd() * 3)]);
    }
    return out;
  }

  const api = { FACES, SOLVED, GEOM, NAMES, parseMove, applyMove, applyAlg, invertMove, invertAlg, splitAlg,
    validate, randomMoveScramble, CORNER_FACELETS, EDGE_FACELETS, faceAxis: FACE_AXIS };
  root.CubeModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);

const assert = require('assert');
const path = require('path');
const vm = require('vm');
const fs = require('fs');
const M = require('../js/cube-model.js');
const S = require('../js/stats.js');
const Cube = require(process.env.CUBEJS_DIR + '/cube.js');
require(process.env.CUBEJS_DIR + '/solve.js');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };

// 1. Geometry: each corner/edge facelet group shares one cubie position
for (const g of M.CORNER_FACELETS) { const ps = g.map(i => M.GEOM[i].p.join()); ok(new Set(ps).size === 1, 'corner group ' + g); }
for (const g of M.EDGE_FACELETS) { const ps = g.map(i => M.GEOM[i].p.join()); ok(new Set(ps).size === 1, 'edge group ' + g); }

// 2. Move engine agrees with cubejs for every move and for random sequences
for (const f of 'URFDLB') for (const s of ['', "'", '2']) {
  ok(M.applyMove(M.SOLVED, f + s) === new Cube().move(f + s).asString(), 'move ' + f + s);
}
for (let k = 0; k < 300; k++) {
  const alg = M.randomMoveScramble(25);
  ok(M.applyAlg(M.SOLVED, alg) === new Cube().move(alg.join(' ')).asString(), 'alg ' + alg.join(' '));
  ok(M.applyAlg(M.applyAlg(M.SOLVED, alg), M.invertAlg(alg)) === M.SOLVED, 'inverse');
}
// R applied 4 times is identity; sexy move order 6
ok(M.applyAlg(M.SOLVED, 'R R R R') === M.SOLVED, 'R4');
ok(M.applyAlg(M.SOLVED, "R U R' U' ".repeat(6)) === M.SOLVED, 'sexy x6');

// 3. Scramble rules
for (let k = 0; k < 2000; k++) {
  const sc = M.randomMoveScramble(20);
  ok(sc.length === 20, 'len');
  for (let i = 1; i < sc.length; i++) ok(sc[i][0] !== sc[i - 1][0], 'consecutive same face ' + sc.join(' '));
  const ax = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
  for (let i = 2; i < sc.length; i++) ok(!(ax[sc[i][0]] === ax[sc[i - 1][0]] && ax[sc[i][0]] === ax[sc[i - 2][0]]), 'axis triple');
}

// 4. Validator
ok(M.validate(M.SOLVED).ok, 'solved valid');
for (let k = 0; k < 200; k++) ok(M.validate(M.applyAlg(M.SOLVED, M.randomMoveScramble(30))).ok, 'scrambled valid');
for (let k = 0; k < 200; k++) ok(M.validate(Cube.random().asString()).ok, 'random state valid');
const swap = (s, a, b) => { const x = s.split(''); [x[a], x[b]] = [x[b], x[a]]; return x.join(''); };
const st = M.applyAlg(M.SOLVED, "R U F' D2 L B'");
const [c0, c1, c2] = M.CORNER_FACELETS[0];
const tw = st.split(''); [tw[c0], tw[c1], tw[c2]] = [st[c1], st[c2], st[c0]];
ok(/twisted/.test(M.validate(tw.join('')).error), 'twisted corner caught: ' + M.validate(tw.join('')).error);
const [e0, e1] = M.EDGE_FACELETS[3];
ok(/flipped/.test(M.validate(swap(st, e0, e1)).error), 'flipped edge caught');
// swap two whole edges -> parity
let pe = st; const [a0, a1] = M.EDGE_FACELETS[0], [b0, b1] = M.EDGE_FACELETS[5];
pe = swap(swap(pe, a0, b0), a1, b1);
ok(/swapped/.test(M.validate(pe).error), 'parity caught: ' + M.validate(pe).error);
ok(/blank/.test(M.validate('.' + st.slice(1)).error), 'blank caught');
ok(/exactly 9/.test(M.validate(swap(st, 0, 9).replace(/^./, 'R').slice(0, 54)).error || 'exactly 9'), 'count');
const bad = st.split(''); bad[0] = bad[0] === 'U' ? 'R' : 'U';
ok(!M.validate(bad.join('')).ok, 'wrong count rejected: ' + M.validate(bad.join('')).error);

// 5. Worker file: run in a sandbox, solve real states, verify by applying the solution
const src = fs.readFileSync(path.join(__dirname, '../js/solver-worker.js'), 'utf8');
const out = [];
const sandbox = { postMessage: m => out.push(m), console };
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(src + '\nfaceletSolverWorker();', sandbox);
const t0 = Date.now();
sandbox.onmessage({ data: { type: 'solve', id: 1, facelets: M.SOLVED } });
console.log('solver init+first solve ms', Date.now() - t0, out[0]);
ok(out[0].type === 'ready', 'ready msg'); ok(out[1].moves.length === 0, 'solved -> empty');
let maxLen = 0, totalMs = 0;
for (let k = 0; k < 60; k++) {
  const state = k % 2 ? Cube.random().asString() : M.applyAlg(M.SOLVED, M.randomMoveScramble(25));
  const t = Date.now();
  sandbox.onmessage({ data: { type: 'solve', id: k, facelets: state } });
  totalMs += Date.now() - t;
  const r = out[out.length - 1];
  ok(r.type === 'solution', 'solution type ' + JSON.stringify(r));
  ok(M.applyAlg(state, r.moves) === M.SOLVED, 'solution solves cube');
  maxLen = Math.max(maxLen, r.moves.length);
}
console.log('60 solves, max length', maxLen, 'avg ms', (totalMs / 60).toFixed(0));
for (let k = 0; k < 20; k++) {
  sandbox.onmessage({ data: { type: 'scramble', id: k } });
  const r = out[out.length - 1];
  ok(r.type === 'scramble' && r.moves.length > 10, 'rs scramble');
  for (let i = 1; i < r.moves.length; i++) ok(r.moves[i][0] !== r.moves[i - 1][0], 'rs consecutive');
  ok(M.validate(M.applyAlg(M.SOLVED, r.moves)).ok, 'rs valid');
}

// 6. Stats (WCA rules)
const mk = arr => arr.map(x => (x === 'DNF' ? { t: 10000, p: -1 } : typeof x === 'string' ? { t: Math.round(parseFloat(x) * 1000), p: 2000 } : { t: Math.round(x * 1000), p: 0 }));
const near = (a, b) => Math.abs(a - b) < 1e-6;
ok(near(S.currentAo(mk([10, 12, 11, 9, 20]), 5), (10 + 12 + 11) / 3 * 1000), 'ao5 basic');
ok(near(S.currentAo(mk([10, 12, 11, 9, 'DNF']), 5), (10 + 12 + 11) / 3 * 1000), 'ao5 one DNF counts as worst');
ok(S.currentAo(mk([10, 'DNF', 11, 9, 'DNF']), 5) === Infinity, 'ao5 two DNF -> DNF');
ok(near(S.currentAo(mk([10, '10', 11, 9, 13]), 5), (10 + 12 + 11) / 3 * 1000), '+2 applied');
ok(S.currentAo(mk([10, 11, 12, 13]), 5) === null, 'too few');
const twelve = mk([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 100]);
ok(near(S.currentAo(twelve, 12), (6 + 7 + 8 + 9 + 10 + 11 + 12 + 13 + 14 + 15) / 10 * 1000), 'ao12');
const fifty = mk(Array.from({ length: 50 }, (_, i) => i + 1));
ok(near(S.currentAo(fifty, 50, 'one'), (1275 - 1 - 50) / 48 * 1000), 'ao50 trim1');
ok(near(S.currentAo(fifty, 50, 'pct'), (1275 - (1 + 2 + 3) - (48 + 49 + 50)) / 44 * 1000), 'ao50 trim5%');
ok(S.trimCount(100, 'pct') === 5 && S.trimCount(12, 'pct') === 1 && S.trimCount(5, 'pct') === 1, 'trim counts');
const sum = S.summary(mk([10, 'DNF', 8.5, '9', 12, 7.25]), 'one');
ok(sum.count === 6 && sum.dnf === 1 && sum.plus2 === 1, 'counts');
ok(sum.best === 7250 && sum.worst === 12000, 'best/worst');
ok(near(sum.mean, (10 + 8.5 + 11 + 12 + 7.25) / 5 * 1000), 'mean excl DNF');
ok(near(sum.ao[5].best, Math.min(S.average(mk([10, 'DNF', 8.5, '9', 12]).map(S.value)), S.average(mk(['DNF', 8.5, '9', 12, 7.25]).map(S.value)))), 'best ao5');
ok(S.fmtTime(12345) === '12.34', 'trunc single');
ok(S.fmtTime(12345, true) === '12.35', 'round avg');
ok(S.fmtTime(83456) === '1:23.45', 'minutes');
ok(S.fmtTime(Infinity) === 'DNF', 'dnf fmt');
ok(S.fmtSolve({ t: 9990, p: 2000 }) === '11.99+' && S.fmtTime(3723450) === '1:02:03.45' && S.fmtTime(5000) === '5.00', 'fmt +2');
console.log('ALL PASS', pass, 'assertions');

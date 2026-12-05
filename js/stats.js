/* Facelet: solve statistics following WCA rules. Times are integer milliseconds.
   A solve is {t, p} where p is 0 (OK), 2000 (+2) or -1 (DNF). */
(function (root) {
  'use strict';
  const DNF = Infinity;
  const value = s => (s.p < 0 ? DNF : s.t + s.p);

  // How many results to drop from each end of an average of n.
  function trimCount(n, mode) {
    if (n < 5) return 0;
    return mode === 'pct' ? Math.ceil(n * 0.05) : 1;
  }

  // Average of the values (array of ms or Infinity). Returns ms (unrounded), DNF, or null if too few.
  function average(vals, mode) {
    const n = vals.length;
    if (!n) return null;
    const k = trimCount(n, mode);
    const dnfs = vals.filter(v => v === DNF).length;
    if (dnfs > k) return DNF;
    const sorted = vals.slice().sort((a, b) => a - b);
    const kept = sorted.slice(k, n - k);
    return kept.reduce((s, v) => s + v, 0) / kept.length;
  }

  // Current average of the last n solves (solves in chronological order).
  function currentAo(solves, n, mode) {
    if (solves.length < n) return null;
    return average(solves.slice(-n).map(value), mode);
  }

  // Rolling averages: array (same length as solves) of aoN ending at each index, or null.
  function rollingAo(solves, n, mode) {
    const vals = solves.map(value);
    return vals.map((_, i) => (i + 1 < n ? null : average(vals.slice(i + 1 - n, i + 1), mode)));
  }

  function bestOf(arr) {
    let best = null;
    for (const v of arr) if (v !== null && (best === null || v < best)) best = v;
    return best;
  }

  function summary(solves, mode) {
    const vals = solves.map(value);
    const ok = vals.filter(v => v !== DNF);
    const out = {
      count: solves.length,
      dnf: vals.length - ok.length,
      plus2: solves.filter(s => s.p === 2000).length,
      best: ok.length ? Math.min(...ok) : null,
      worst: ok.length ? Math.max(...ok) : null,
      mean: ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : null,
      sd: null,
      ao: {}
    };
    if (ok.length > 1) out.sd = Math.sqrt(ok.reduce((s, v) => s + (v - out.mean) ** 2, 0) / (ok.length - 1));
    for (const n of [5, 12, 50, 100]) {
      out.ao[n] = { current: currentAo(solves, n, mode), best: solves.length >= n ? bestOf(rollingAo(solves, n, mode)) : null };
    }
    return out;
  }

  // WCA: singles are truncated to hundredths, averages rounded to hundredths.
  const truncCs = ms => Math.floor(ms / 10);
  const roundCs = ms => Math.round(ms / 10);
  // 12.34 under a minute, 1:15.23 past a minute, 1:02:03.45 past an hour
  function fmtCs(cs) {
    const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
    const p2 = x => String(x).padStart(2, '0');
    if (h) return h + ':' + p2(m) + ':' + p2(s) + '.' + p2(c);
    if (m) return m + ':' + p2(s) + '.' + p2(c);
    return s + '.' + p2(c);
  }
  function fmtTime(ms, isAverage) {
    if (ms === null || ms === undefined) return '–';
    if (ms === DNF) return 'DNF';
    return fmtCs(isAverage ? roundCs(ms) : truncCs(ms));
  }
  function fmtSolve(s) {
    if (s.p < 0) return 'DNF(' + fmtTime(s.t) + ')';
    return fmtTime(s.t + s.p) + (s.p ? '+' : '');
  }

  const api = { DNF, value, trimCount, average, currentAo, rollingAo, bestOf, summary, fmtTime, fmtSolve, fmtCs };
  root.Stats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);

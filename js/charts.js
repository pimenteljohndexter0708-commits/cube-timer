/* Facelet: small SVG charts drawn at real pixel size, redrawn on resize. */
(function (root) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function niceTicks(min, max, count) {
    const span = max - min || 1, step0 = span / count, mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || step0;
    const ticks = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
    return ticks;
  }
  const secLabel = ms => { const s = ms / 1000; return s >= 60 ? Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0') : (s % 1 ? s.toFixed(1) : s.toFixed(0)) + 's'; };

  // series: {x:[n], single:[ms|null], ao5:[ms|null], ao12:[ms|null], labels:[str]}
  function progression(svg, tip, data, fmt) {
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W || !H) return;
      const n = data.x.length;
      if (!n) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Your progress chart appears after your first solve</text>`; return; }
      const narrow = W < 520;
      const m = { l: narrow ? 40 : 52, r: 14, t: 12, b: 28 };
      const vals = [...data.single, ...data.ao5, ...data.ao12].filter(v => v !== null && isFinite(v));
      let lo = Math.min(...vals), hi = Math.max(...vals);
      const pad = (hi - lo) * 0.08 || 1000; lo = Math.max(0, lo - pad); hi += pad;
      const X = i => m.l + (n === 1 ? (W - m.l - m.r) / 2 : (i / (n - 1)) * (W - m.l - m.r));
      const Y = v => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
      const yt = niceTicks(lo, hi, narrow ? 4 : 6);
      let g = yt.map(v => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${secLabel(v)}</text>`).join('');
      const xt = niceTicks(data.x[0], data.x[n - 1], narrow ? 3 : 6).filter(v => Number.isInteger(v));
      g += xt.map(v => { const i = data.x.indexOf(v); return i < 0 ? '' : `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">#${v}</text>`; }).join('');
      const line = (arr, color) => {
        let d = '', pen = false;
        arr.forEach((v, i) => { if (v === null || !isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); pen = true; });
        return d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '';
      };
      const r = n > 400 ? 1.6 : n > 120 ? 2.4 : 3.5;
      const dots = data.single.map((v, i) => (v === null || !isFinite(v) ? '' : `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${r}" fill="var(--single)" opacity=".75"/>`)).join('');
      svg.innerHTML = g + dots + line(data.ao12, 'var(--blue)') + line(data.ao5, 'var(--accent)') +
        `<line id="xh" class="grid" y1="${m.t}" y2="${H - m.b}" stroke-dasharray="3 3" visibility="hidden"/><circle id="xd" r="5" fill="var(--ink)" stroke="var(--bg)" stroke-width="2" visibility="hidden"/>`;
      svg.onpointermove = e => {
        const rect = svg.getBoundingClientRect(), px = e.clientX - rect.left;
        const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (n - 1)) || 0));
        const xh = svg.querySelector('#xh'), xd = svg.querySelector('#xd');
        xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.setAttribute('visibility', 'visible');
        const v = data.single[i];
        if (v !== null && isFinite(v)) { xd.setAttribute('cx', X(i)); xd.setAttribute('cy', Y(v)); xd.setAttribute('visibility', 'visible'); } else xd.setAttribute('visibility', 'hidden');
        tip.innerHTML = `<b>Solve #${data.x[i]}</b> · ${esc(data.labels[i])}<br>Single ${esc(fmt(data.raw[i]))}<br>Ao5 ${esc(fmt(data.ao5[i], true))} · Ao12 ${esc(fmt(data.ao12[i], true))}`;
        tip.hidden = false;
        const tw = tip.offsetWidth;
        tip.style.left = Math.min(Math.max(0, X(i) + 12), W - tw) + 'px';
        tip.style.top = (narrow ? 0 : 8) + 'px';
      };
      svg.onpointerleave = () => { tip.hidden = true; svg.querySelectorAll('#xh,#xd').forEach(el => el.setAttribute('visibility', 'hidden')); };
    };
    if (svg._ro) svg._ro.disconnect();
    const ro = new ResizeObserver(draw); ro.observe(svg); svg._ro = ro;
    draw();
  }

  function histogram(svg, tip, values, fmtRange) {
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W || !H) return;
      if (values.length < 2) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Needs at least two finished solves</text>`; return; }
      const narrow = W < 520, m = { l: 34, r: 8, t: 10, b: 26 };
      const lo0 = Math.min(...values), hi0 = Math.max(...values);
      const span = hi0 - lo0 || 1000;
      const width = [100, 200, 250, 500, 1000, 2000, 5000, 10000, 30000, 60000].find(w => span / w <= (narrow ? 12 : 22)) || 60000;
      const lo = Math.floor(lo0 / width) * width, nb = Math.max(1, Math.floor((hi0 - lo) / width) + 1);
      const bins = new Array(nb).fill(0);
      for (const v of values) bins[Math.min(nb - 1, Math.floor((v - lo) / width))]++;
      const maxC = Math.max(...bins);
      const bw = (W - m.l - m.r) / nb, Y = c => m.t + (1 - c / maxC) * (H - m.t - m.b);
      const yt = niceTicks(0, maxC, 4).filter(Number.isInteger);
      let out = yt.map(c => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(c)}" y2="${Y(c)}"/><text x="${m.l - 6}" y="${Y(c) + 4}" text-anchor="end">${c}</text>`).join('');
      const every = Math.ceil(nb / (narrow ? 4 : 8));
      bins.forEach((c, i) => {
        const x = m.l + i * bw + 1, w = Math.max(1, bw - 2), y = Y(c), h = H - m.b - y;
        out += `<rect data-i="${i}" x="${x}" y="${y}" width="${w}" height="${Math.max(0, h)}" rx="${Math.min(4, w / 3)}" fill="var(--accent)" opacity=".8"/>`;
        out += `<rect data-i="${i}" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}" fill="transparent"/>`;
        if (i % every === 0) out += `<text x="${m.l + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${secLabel(lo + i * width)}</text>`;
      });
      svg.innerHTML = out;
      svg.onpointermove = e => {
        const i = e.target.getAttribute && e.target.getAttribute('data-i');
        if (i === null || i === undefined) { tip.hidden = true; return; }
        const k = +i;
        tip.innerHTML = `<b>${bins[k]}</b> solve${bins[k] === 1 ? '' : 's'} · ${esc(fmtRange(lo + k * width, lo + (k + 1) * width))}`;
        tip.hidden = false;
        tip.style.left = Math.min(m.l + k * bw, W - tip.offsetWidth) + 'px';
        tip.style.top = '0px';
      };
      svg.onpointerleave = () => { tip.hidden = true; };
    };
    if (svg._ro) svg._ro.disconnect();
    const ro = new ResizeObserver(draw); ro.observe(svg); svg._ro = ro;
    draw();
  }

  root.Charts = { progression, histogram, esc };
})(window);

/* Facelet: app shell, timer, scrambles, history, statistics, settings. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const { fmtTime, fmtSolve } = Stats;
  const esc = Charts.esc;
  let prefs = Store.prefs.get();

  // ---------- Two-phase solver service (Web Worker built from embedded source) ----------
  const Solver = (() => {
    let worker = null, seq = 0, readyFlag = false;
    const pending = new Map(), readyCbs = [];
    function start() {
      if (worker) return;
      try {
        const blob = new Blob(['(' + faceletSolverWorker.toString() + ')();'], { type: 'text/javascript' });
        worker = new Worker(URL.createObjectURL(blob));
      } catch (e) { worker = null; return; }
      worker.onmessage = e => {
        const m = e.data;
        if (m.type === 'ready') { readyFlag = true; readyCbs.splice(0).forEach(f => f()); return; }
        const p = pending.get(m.id); if (!p) return;
        pending.delete(m.id);
        m.type === 'error' ? p.reject(new Error(m.message)) : p.resolve(m.moves);
      };
      worker.onerror = () => { pending.forEach(p => p.reject(new Error('Solver crashed'))); pending.clear(); };
      worker.postMessage({ type: 'init' });
    }
    function call(type, extra) {
      start();
      if (!worker) return Promise.reject(new Error('This browser cannot run the solver.'));
      const id = ++seq;
      return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ type, id, ...extra }); });
    }
    return {
      start,
      isReady: () => readyFlag,
      onReady(f) { readyFlag ? f() : readyCbs.push(f); },
      solve: facelets => call('solve', { facelets }),
      scramble: () => call('scramble')
    };
  })();
  window.FaceletSolver = Solver;

  // ---------- Small UI helpers ----------
  let toastTimer = null;
  function toast(text, actLabel, act) {
    $('toastText').textContent = text;
    const b = $('toastAct');
    b.hidden = !act; b.textContent = actLabel || '';
    b.onclick = () => { $('toast').hidden = true; act && act(); };
    $('toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, act ? 6000 : 2600);
  }
  let modalResolve = null;
  function modal({ title, text, ok = 'Confirm', cancel = 'Cancel', danger = true, area = null }) {
    $('modalTitle').textContent = title; $('modalText').textContent = text;
    $('modalOk').textContent = ok; $('modalOk').className = 'btn ' + (danger ? 'danger' : 'primary');
    $('modalCancel').textContent = cancel; $('modalCancel').hidden = !cancel;
    $('modalArea').hidden = area === null; if (area !== null) $('modalArea').value = area;
    $('modal').hidden = false;
    setTimeout(() => (cancel ? $('modalCancel') : $('modalOk')).focus(), 0);
    return new Promise(res => { modalResolve = res; });
  }
  function closeModal(v) { $('modal').hidden = true; if (modalResolve) { modalResolve(v); modalResolve = null; } }
  $('modalOk').onclick = () => closeModal(true);
  $('modalCancel').onclick = () => closeModal(false);
  $('modal').addEventListener('pointerdown', e => { if (e.target === $('modal')) closeModal(false); });
  const modalOpen = () => !$('modal').hidden || !$('sesModal').hidden;

  // ---------- Routing ----------
  // The public site (top-level page) gets a landing page; the Claude artifact (in a frame) opens on the timer
  const SITE = (() => { try { return window.self === window.top; } catch (e) { return false; } })();
  window.SITE_MODE = SITE;
  document.body.classList.toggle('site', SITE);
  const HOME = SITE ? 'home' : 'timer';
  const VIEWS = ['timer', 'solver', 'stats', 'history', 'prefs'].concat(SITE ? ['home'] : []);
  document.querySelector('.brand').setAttribute('href', '#' + HOME);
  let view = HOME;
  // Opening the public site always starts on the landing page
  if (SITE && location.hash !== '#home') history.replaceState(null, '', '#home');
  function route() {
    const h = location.hash.replace('#', '');
    view = VIEWS.includes(h) ? h : HOME;
    // On the public site the tools need an account: send signed-out visitors to the landing page and ask them to log in
    if (SITE && view !== 'home' && window.Auth && window.Auth.gated() && !window.Auth.signedIn()) {
      history.replaceState(null, '', '#home');
      view = 'home';
      window.Auth.ask(h);
    }
    if (T.state !== 'idle' && view !== 'timer') resetTimer();
    if (view !== 'timer' && typeof setDrawer === 'function') setDrawer(false);
    for (const v of VIEWS) $('view-' + v).hidden = v !== view;
    document.querySelectorAll('[data-nav]').forEach(a => { a.classList.toggle('on', a.dataset.nav === view); a.setAttribute('aria-current', a.dataset.nav === view ? 'page' : 'false'); });
    document.body.dataset.view = view;
    if (view === 'stats') renderStats();
    if (view === 'history') renderHistory();
    if (view === 'solver' && window.Cube3D) window.Cube3D.show();
    window.scrollTo(0, 0);
    window.dispatchEvent(new CustomEvent('viewchange', { detail: view }));
  }
  window.addEventListener('hashchange', route);

  // ---------- Scrambles ----------
  const STICKER = { U: '#f4f5f7', R: '#e3342f', F: '#25a95b', D: '#f6c945', L: '#f7852b', B: '#2f6fe0', '.': '#4a505b' };
  window.FaceletColors = STICKER;
  let scramble = [], prevScramble = null, nextState = null, scrBusy = false;
  function drawNet(svg, state, size, gap, onCell) {
    const pos = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] };
    const fs = size * 3 + gap;
    let out = '';
    'URFDLB'.split('').forEach((f, fi) => {
      const [px, py] = pos[f];
      for (let k = 0; k < 9; k++) {
        const x = px * fs + (k % 3) * size, y = py * fs + Math.floor(k / 3) * size, i = fi * 9 + k;
        out += `<rect class="st${k === 4 ? ' center' : ''}" data-i="${i}" x="${x + 0.6}" y="${y + 0.6}" width="${size - 1.2}" height="${size - 1.2}" rx="${size * 0.18}" fill="${STICKER[state[i]] || STICKER['.']}"/>`;
      }
    });
    svg.innerHTML = out;
    if (onCell) svg.onclick = e => { const i = e.target.getAttribute('data-i'); if (i !== null) onCell(+i); };
  }
  window.FaceletDrawNet = drawNet;
  function drawFace(svg, state, f) {
    let out = '';
    for (let k = 0; k < 9; k++) out += `<rect x="${(k % 3) * 10 + 0.6}" y="${Math.floor(k / 3) * 10 + 0.6}" width="8.8" height="8.8" rx="1.8" fill="${STICKER[state[f * 9 + k]]}"/>`;
    svg.innerHTML = out;
  }
  function setNetPop(open) {
    $('netPop').hidden = !open; $('facePrev').setAttribute('aria-expanded', String(open));
  }
  $('facePrev').addEventListener('click', e => { setNetPop($('netPop').hidden); e.currentTarget.blur(); });
  document.addEventListener('pointerdown', e => { if (!$('netPop').hidden && !e.target.closest('.face-wrap')) setNetPop(false); });
  function showScramble() {
    $('scramble').textContent = scramble.join(' ');
    const st = CubeModel.applyAlg(CubeModel.SOLVED, scramble);
    drawNet($('scrNet'), st, 9.6, 1.6);
    drawFace($('scrFace'), st, 2);
    $('btnScrPrev').disabled = !prevScramble;
    const rs = prefs.scr === 'state';
    $('scramble').title = rs ? (scramble._rs ? 'Random-state scramble' : 'Random-move scramble while random state loads') : 'Random-move scramble';
  }
  function prefetchState() {
    if (prefs.scr !== 'state' || nextState || scrBusy) return;
    scrBusy = true;
    Solver.scramble().then(m => { nextState = m; }).catch(() => {}).finally(() => { scrBusy = false; });
  }
  function newScramble(keepPrev = true) {
    if (keepPrev && scramble.length) prevScramble = scramble;
    if (prefs.scr === 'state' && nextState) { scramble = nextState; scramble._rs = true; nextState = null; }
    else scramble = CubeModel.randomMoveScramble(20);
    showScramble();
    prefetchState();
  }
  $('btnScrNew').onclick = () => newScramble();
  $('btnScrPrev').onclick = () => { if (prevScramble) { const c = scramble; scramble = prevScramble; prevScramble = c; showScramble(); } };
  $('btnScrCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(scramble.join(' ')); toast('Scramble copied'); }
    catch (e) { modal({ title: 'Copy scramble', text: 'Select and copy the scramble below.', ok: 'Done', cancel: '', danger: false, area: scramble.join(' ') }); }
  };

  // ---------- Timer ----------
  const T = { state: 'idle', t0: 0, hold: null, armInspect: false, inspectStart: 0, holdFrom: 'idle', justStopped: false, raf: 0, penalty: 0 };
  const timerEl = $('clock');
  const now = e => { const p = performance.now(); return e && e.timeStamp > 0 && Math.abs(e.timeStamp - p) < 1000 ? e.timeStamp : p; };
  function setClass(c) { timerEl.className = 'timer' + (c ? ' ' + c : ''); }
  function setDisplay(ms) { timerEl.textContent = Stats.fmtCs(Math.floor(ms / 10)); }
  function setButton() {
    $('btnReset').textContent = T.state === 'idle' ? 'Reset' : 'Cancel';
  }
  function loopRunning() {
    if (T.state !== 'running') return;
    const el = performance.now() - T.t0;
    if (prefs.show === 'full') setDisplay(el);
    else if (prefs.show === 'sec') timerEl.textContent = Math.floor(el / 1000) + 's';
    else timerEl.textContent = 'solve';
    T.raf = requestAnimationFrame(loopRunning);
  }
  function loopInspect() {
    if (T.state !== 'inspect' && !(T.holdFrom === 'inspect' && (T.state === 'holding' || T.state === 'ready'))) return;
    const s = (performance.now() - T.inspectStart) / 1000;
    if (T.state === 'inspect') timerEl.textContent = s < 15 ? String(Math.ceil(15 - s)) : s < 17 ? '+2' : 'DNF';
    T.raf = requestAnimationFrame(loopInspect);
  }
  function startInspection(ts) {
    T.state = 'inspect'; T.inspectStart = ts; setClass('inspect');
    $('hint').textContent = 'Inspecting. Hold Space or touch to get ready, release to start';
    cancelAnimationFrame(T.raf); loopInspect(); setButton();
  }
  function startHold() {
    T.holdFrom = T.state === 'inspect' ? 'inspect' : 'idle';
    T.state = 'holding'; setClass('holding');
    if (T.holdFrom === 'idle') setDisplay(0);
    clearTimeout(T.hold);
    const go = () => { if (T.state === 'holding') { T.state = 'ready'; setClass('ready'); } };
    prefs.hold > 0 ? (T.hold = setTimeout(go, prefs.hold)) : go();
  }
  function startTimer(ts) {
    T.penalty = 0;
    if (T.holdFrom === 'inspect' || T.state === 'inspect') {
      const s = (ts - T.inspectStart) / 1000;
      T.penalty = s > 17 ? -1 : s > 15 ? 2000 : 0;
    }
    cancelAnimationFrame(T.raf);
    T.state = 'running'; T.t0 = ts; setClass('');
    document.body.classList.add('running');
    setButton(); loopRunning();
  }
  function stopTimer(ts) {
    const elapsed = ts - T.t0;
    cancelAnimationFrame(T.raf);
    T.state = 'idle'; setClass('');
    document.body.classList.remove('running');
    setDisplay(elapsed);
    lastId = null; selId = null; // the newest solve becomes the selected one
    $('swList').scrollLeft = 0;
    Store.add(elapsed, T.penalty, scramble.join(' '));
    if (T.penalty) toast(T.penalty < 0 ? 'Inspection ran past 17 s, so this solve is a DNF' : 'Inspection ran past 15 s, so +2 was added');
    hintIdle(); setButton();
    newScramble();
  }
  function hintIdle() {
    $('hint').innerHTML = prefs.inspect
      ? 'Press and release <kbd>Space</kbd> (or tap) to start inspection'
      : (matchMedia('(pointer: coarse)').matches ? 'Touch and hold anywhere around the timer until it turns teal, then let go to start. Tap again to stop' : 'Hold <kbd>Space</kbd> until the timer turns teal, then release to start');
  }
  function resetTimer() {
    clearTimeout(T.hold); cancelAnimationFrame(T.raf);
    T.state = 'idle'; T.armInspect = false; T.justStopped = false;
    document.body.classList.remove('running');
    setClass(''); setDisplay(0); hintIdle(); setButton();
  }
  function press(e) {
    const ts = now(e);
    if (T.state === 'running') { stopTimer(ts); T.justStopped = true; return; }
    if (T.state === 'idle') { prefs.inspect ? (T.armInspect = true) : startHold(); return; }
    if (T.state === 'inspect') startHold();
  }
  function release(e) {
    const ts = now(e);
    if (T.justStopped) { T.justStopped = false; return; }
    if (T.armInspect) { T.armInspect = false; startInspection(ts); return; }
    if (T.state === 'holding') {
      clearTimeout(T.hold);
      if (T.holdFrom === 'inspect') { T.state = 'inspect'; setClass('inspect'); } else { T.state = 'idle'; setClass(''); }
      return;
    }
    if (T.state === 'ready') startTimer(ts);
  }
  const isField = el => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  window.addEventListener('keydown', e => {
    if (modalOpen()) { if (e.key === 'Escape') closeModal(false); return; }
    if (view !== 'timer' || isField(e.target)) return;
    if (drawerOpen() && T.state === 'idle' && !['Escape', 's', 'S'].includes(e.key)) return;
    if (T.state === 'running') {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Escape') { resetTimer(); toast('Timer reset. That attempt was not saved.'); return; }
      press(e); return;
    }
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      if (!e.repeat) press(e);
      return;
    }
    if (e.key === 'Escape') { if (drawerOpen()) setDrawer(false); else resetTimer(); return; }
    if (T.state !== 'idle' || e.ctrlKey || e.metaKey) return;
    if (!e.altKey && (e.key === 'n' || e.key === 'N')) { newScramble(); return; }
    if (!e.altKey && (e.key === 's' || e.key === 'S')) { setDrawer(!drawerOpen()); return; }
    if (!e.altKey && (e.key === 'e' || e.key === 'E')) { openSessions(); return; }
    if (e.altKey && lastId) {
      const r = Store.get(lastId); if (!r) return;
      if (e.code === 'Digit2') { e.preventDefault(); Store.update(lastId, { p: r.p === 2000 ? 0 : 2000 }); }
      else if (e.code === 'KeyD') { e.preventDefault(); Store.update(lastId, { p: r.p === -1 ? 0 : -1 }); }
      else if (e.code === 'KeyZ') { e.preventDefault(); deleteSolve(lastId); }
    }
  });
  window.addEventListener('keyup', e => {
    if (modalOpen() || view !== 'timer' || isField(e.target) || drawerOpen()) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); release(e); }
    else if (T.justStopped) T.justStopped = false;
  });
  // Touch / mouse on the timer stage. Controls inside the stage are excluded.
  const stage = $('stage');
  let activePointer = null;
  stage.addEventListener('pointerdown', e => {
    if (e.button > 0 || e.target.closest('button, a, .net-preview')) return;
    activePointer = e.pointerId;
    e.preventDefault(); press(e);
  });
  window.addEventListener('pointerup', e => { if (activePointer === e.pointerId) { activePointer = null; if (view === 'timer') release(e); } });
  window.addEventListener('pointercancel', e => {
    if (activePointer !== e.pointerId) return;
    activePointer = null; T.armInspect = false; clearTimeout(T.hold);
    if (T.state === 'holding' || T.state === 'ready') {
      if (T.holdFrom === 'inspect') { T.state = 'inspect'; setClass('inspect'); } else { T.state = 'idle'; setClass(''); }
    }
  });
  // While running, a tap anywhere stops the clock
  document.addEventListener('pointerdown', e => {
    if (T.state === 'running' && !stage.contains(e.target)) { stopTimer(now(e)); }
  }, true);
  stage.addEventListener('contextmenu', e => e.preventDefault());
  $('btnReset').addEventListener('click', e => { resetTimer(); e.currentTarget.blur(); });
  document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && view === 'timer') b.blur(); });

  // ---------- Solve actions ----------
  let lastId = null;
  function deleteSolve(id) {
    const copy = Store.remove(id);
    if (copy) toast('Solve deleted', 'Undo', () => Store.restore(copy));
  }
  function setPenalty(id, p) { const y = window.scrollY; Store.update(id, { p }); window.scrollTo(0, y); }
  let selId = null;
  $('lastPen').addEventListener('click', e => {
    const b = e.target.closest('button'); const id = selId || lastId; if (!b || !id) return;
    if (b.hasAttribute('data-del')) { deleteSolve(id); selId = null; } else setPenalty(id, +b.dataset.pen);
  });
  $('swList').addEventListener('click', e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    selId = b.dataset.id; renderAll(); b.blur();
  });
  const swScroll = dir => { const l = $('swList'); l.scrollBy({ left: dir * l.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  $('swPrev').addEventListener('click', e => { swScroll(-1); e.currentTarget.blur(); });
  $('swNext').addEventListener('click', e => { swScroll(1); e.currentTarget.blur(); });
  $('swList').addEventListener('scroll', () => updateSwNav(), { passive: true });
  function updateSwNav() {
    const l = $('swList');
    $('swPrev').disabled = l.scrollLeft <= 2;
    $('swNext').disabled = l.scrollLeft + l.clientWidth >= l.scrollWidth - 2;
  }

  // ---------- Timer page summary ----------
  function renderTimerPage(all, sum) {
    const newest = all[all.length - 1] || null;
    lastId = newest ? newest.id : null;
    if (selId && !Store.get(selId)) selId = null;
    const sel = selId ? Store.get(selId) : newest;
    const idxOf = new Map(all.map((r, i) => [r.id, i]));
    const l = $('swList'), keep = l.scrollLeft;
    const items = [];
    for (let i = all.length - 1; i >= Math.max(0, all.length - 50); i--) {
      const r = all[i];
      const cls = ['sw-item', sel && r.id === sel.id ? 'on' : '', r.p >= 0 && r.t + r.p === sum.best ? 'pb' : '', r.p < 0 ? 'dnf' : ''].filter(Boolean).join(' ');
      items.push(`<li><button class="${cls}" data-id="${esc(r.id)}" aria-pressed="${!!(sel && r.id === sel.id)}"><small>${i + 1}</small><span>${esc(fmtSolve(r))}</span></button></li>`);
    }
    l.innerHTML = items.length ? items.join('') : '<li class="sw-empty">Your solves will line up here</li>';
    l.scrollLeft = keep;
    updateSwNav();
    $('lastPen').style.visibility = sel ? 'visible' : 'hidden';
    $('selLabel').textContent = sel ? 'Solve ' + (idxOf.get(sel.id) + 1) : '';
    if (sel) $('lastPen').querySelectorAll('[data-pen]').forEach(b => b.classList.toggle('on', +b.dataset.pen === sel.p));
    $('tPB').textContent = fmtTime(sum.best);
    $('tAo5').textContent = fmtTime(sum.ao[5].current, true);
    $('tAo12').textContent = fmtTime(sum.ao[12].current, true);
    $('tAo5b').textContent = sum.ao[5].best !== null ? 'Best ' + fmtTime(sum.ao[5].best, true) : 'After 5 solves';
    $('tAo12b').textContent = sum.ao[12].best !== null ? 'Best ' + fmtTime(sum.ao[12].best, true) : 'After 12 solves';
    $('tCount').textContent = sum.count;
    // phone text line: last solve with quick penalty buttons, then the averages
    $('msLastT').textContent = newest ? fmtSolve(newest) : '–';
    $('msPen').hidden = !newest;
    if (newest) $('msPen').querySelectorAll('[data-pen]').forEach(b => b.classList.toggle('on', +b.dataset.pen === newest.p));
    $('msAo5').textContent = fmtTime(sum.ao[5].current, true);
    $('msAo12').textContent = fmtTime(sum.ao[12].current, true);
    $('msBest').textContent = fmtTime(sum.best);
  }
  $('msPen').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !lastId) return;
    b.blur();
    if (b.hasAttribute('data-del')) { deleteSolve(lastId); selId = null; return; }
    const r = Store.get(lastId); if (!r) return;
    setPenalty(lastId, r.p === +b.dataset.pen ? 0 : +b.dataset.pen);   // tap again to undo
  });

  // ---------- Solves panel on the timer page ----------
  const drawer = $('drawer');
  const drawerOpen = () => drawer.classList.contains('open');
  function setDrawer(open) {
    if (open === drawerOpen()) return;
    drawer.classList.toggle('open', open);
    drawer.toggleAttribute('inert', !open);
    drawer.setAttribute('aria-hidden', String(!open));
    $('drawerScrim').hidden = !open;
    $('btnSolves').setAttribute('aria-expanded', String(open));
    if (open) { renderDrawer(); setTimeout(() => drawer.focus({ preventScroll: true }), 0); } else if (document.activeElement && drawer.contains(document.activeElement)) document.activeElement.blur();
  }
  function renderDrawer() {
    if (!drawerOpen()) return;
    const all = Store.all();
    const sum = Stats.summary(all, prefs.trim);
    const ao5 = Stats.rollingAo(all, 5, prefs.trim);
    $('drCount').textContent = (Store.sessions.current() ? 'Session ' + Store.sessions.current().n + ' · ' : '') + `${all.length} solve${all.length === 1 ? '' : 's'}`;
    $('drSum').innerHTML = [['Best', fmtTime(sum.best)], ['Ao5', fmtTime(sum.ao[5].current, true)], ['Ao12', fmtTime(sum.ao[12].current, true)], ['Mean', fmtTime(sum.mean, true)]]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('drEmpty').hidden = all.length > 0;
    const rows = [];
    for (let i = all.length - 1; i >= Math.max(0, all.length - 50); i--) {
      const r = all[i];
      rows.push(`<li${r.p >= 0 && r.t + r.p === sum.best ? ' class="pb"' : ''}><span class="n">${i + 1}</span><strong${r.p < 0 ? ' class="dnf"' : ''}>${esc(fmtSolve(r))}</strong><span class="a">${esc(fmtTime(ao5[i], true))}</span><span class="t">${esc(new Date(r.c).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))}</span></li>`);
    }
    $('drList').innerHTML = rows.join('');
  }
  $('btnSolves').addEventListener('click', e => { setDrawer(!drawerOpen()); e.currentTarget.blur(); });
  $('drClose').onclick = () => setDrawer(false);
  $('drawerScrim').addEventListener('pointerdown', () => setDrawer(false));
  $('drAll').addEventListener('click', () => setDrawer(false));
  window.FaceletDrawer = { open: drawerOpen, set: setDrawer };

  // ---------- Sessions ----------
  const sesModal = $('sesModal');
  const fmtDay = c => new Date(c).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  function renderSessions() {
    const cur = Store.sessions.current();
    $('btnSessionName').textContent = $('sesLineName').textContent = cur ? 'Session ' + cur.n : 'Session';
    if (sesModal.hidden) return;
    const list = Store.sessions.list().slice().reverse();
    $('sesList').innerHTML = list.map(x => `<li class="${x.current ? 'on' : ''}">
      <button class="ses-pick" type="button" data-id="${esc(x.id)}" aria-pressed="${x.current}">
        <strong>Session ${x.n}</strong><span>${esc(fmtDay(x.c))} · ${x.count} solve${x.count === 1 ? '' : 's'}</span>
      </button>
      <button class="icon-btn ses-del" type="button" data-del="${esc(x.id)}" aria-label="Delete session ${x.n}" title="Delete session"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
    </li>`).join('');
  }
  function openSessions() { if (T.state !== 'idle') return; setDrawer(false); sesModal.hidden = false; renderSessions(); setTimeout(() => { const b = sesModal.querySelector('.ses-pick[aria-pressed="true"]'); b && b.focus({ preventScroll: true }); }, 0); }
  function closeSessions() { sesModal.hidden = true; }
  $('btnSession').addEventListener('click', e => { e.currentTarget.blur(); openSessions(); });
  $('sesLine').addEventListener('click', e => { e.currentTarget.blur(); openSessions(); });
  $('sesClose').onclick = closeSessions;
  sesModal.addEventListener('pointerdown', e => { if (e.target === sesModal) closeSessions(); });
  $('sesNew').onclick = () => { const x = Store.sessions.create(); closeSessions(); toast('Started Session ' + x.n); };
  $('sesList').addEventListener('click', async e => {
    const pick = e.target.closest('.ses-pick'), del = e.target.closest('.ses-del');
    if (pick) { Store.sessions.select(pick.dataset.id); closeSessions(); return; }
    if (del) {
      const x = Store.sessions.list().find(y => y.id === del.dataset.del); if (!x) return;
      sesModal.hidden = true;
      const ok = await modal({ title: `Delete Session ${x.n}?`, text: x.count ? `This deletes the session and its ${x.count} solve${x.count === 1 ? '' : 's'}. This can't be undone.` : 'This deletes the empty session.', ok: 'Delete session' });
      if (ok) { Store.sessions.remove(x.id); toast(`Session ${x.n} deleted`); }
      sesModal.hidden = false; renderSessions();
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sesModal.hidden) { closeSessions(); e.stopPropagation(); } }, true);

  // ---------- Statistics ----------
  // Statistics and History can show this session or every session
  let scopeAll = false;
  const scoped = () => Store.all(scopeAll ? 'all' : undefined);
  document.querySelectorAll('.scope-seg').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    scopeAll = b.dataset.scope === 'all';
    document.querySelectorAll('.scope-seg button').forEach(x => x.classList.toggle('on', (x.dataset.scope === 'all') === scopeAll));
    b.blur();
    if (view === 'stats') renderStats(); else renderHistory();
  }));
  let range = 0;
  function renderStats() {
    const all = scoped();
    const s = Stats.summary(all, prefs.trim);
    const pbIdx = s.best === null ? -1 : all.findIndex(r => r.p >= 0 && r.t + r.p === s.best);
    const pbWhen = pbIdx < 0 ? 'No solves yet' : `Solve ${pbIdx + 1} · ${new Date(all[pbIdx].c).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    const avgRow = n => `<tr><td>Ao${n}</td><td class="num">${esc(fmtTime(s.ao[n].current, true))}</td><td class="num muted">${esc(s.ao[n].best !== null ? fmtTime(s.ao[n].best, true) : 'after ' + n)}</td></tr>`;
    const fact = (k, v) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`;
    $('statTiles').innerHTML = `
      <div class="stat-top">
        <div class="pb-block"><span class="label">Personal best</span><strong>${esc(fmtTime(s.best))}</strong><span class="muted">${esc(pbWhen)}</span></div>
        <table class="avg-table"><thead><tr><th>Average</th><th class="num">Current</th><th class="num">Best</th></tr></thead>
          <tbody>${avgRow(5)}${avgRow(12)}${avgRow(50)}${avgRow(100)}</tbody></table>
      </div>
      <dl class="facts">
        ${fact('Mean', fmtTime(s.mean, true))}
        ${fact('Std. dev.', s.sd !== null ? (s.sd / 1000).toFixed(2) + ' s' : '–')}
        ${fact('Worst', fmtTime(s.worst))}
        ${fact('Solves', String(s.count))}
        ${fact('+2 / DNF', s.plus2 + ' / ' + s.dnf)}
        ${fact('No DNF', s.count ? Math.round(((s.count - s.dnf) / s.count) * 100) + '%' : '–')}
      </dl>`;
    $('statsNote').textContent = prefs.trim === 'pct'
      ? 'Averages drop the best and worst results, 5% each side for Ao50 and Ao100. A DNF counts as the worst'
      : 'Averages drop the single best and worst result. A DNF counts as the worst';
    const ao5 = Stats.rollingAo(all, 5, prefs.trim), ao12 = Stats.rollingAo(all, 12, prefs.trim);
    const from = range ? Math.max(0, all.length - range) : 0;
    const sl = all.slice(from);
    const data = {
      x: sl.map((_, i) => from + i + 1),
      single: sl.map(r => (r.p < 0 ? null : r.t + r.p)),
      raw: sl.map(r => r),
      ao5: ao5.slice(from), ao12: ao12.slice(from),
      labels: sl.map(r => new Date(r.c).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))
    };
    Charts.progression($('progSvg'), $('progTip'), data, (v, avg) => (v && typeof v === 'object' ? fmtSolve(v) : fmtTime(v, avg)));
    Charts.histogram($('histSvg'), $('histTip'), all.filter(r => r.p >= 0).map(r => r.t + r.p), (a, b) => (a / 1000).toFixed(2) + '–' + (b / 1000).toFixed(2) + ' s');
  }
  $('rangeSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    range = +b.dataset.range;
    $('rangeSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    renderStats();
  });

  // ---------- History ----------
  let histLimit = 100;
  const fmtDate = c => new Date(c).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  function renderHistory() {
    const all = scoped();
    const ao5 = Stats.rollingAo(all, 5, prefs.trim);
    const best = Stats.summary(all, prefs.trim).best;
    const q = $('search').value.trim().toLowerCase();
    const fp = $('filterPen').value, fd = +$('filterDate').value || 0;
    let since = 0;
    if (fd) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (fd - 1)); since = d.getTime(); }
    const rows = [];
    for (let i = all.length - 1; i >= 0; i--) {
      const r = all[i];
      if (fp === 'ok' && r.p !== 0) continue;
      if (fp === 'p2' && r.p !== 2000) continue;
      if (fp === 'dnf' && r.p !== -1) continue;
      if (since && r.c < since) continue;
      const date = fmtDate(r.c), time = fmtSolve(r);
      if (q && !(time.toLowerCase().includes(q) || (r.s || '').toLowerCase().includes(q) || date.toLowerCase().includes(q) || ('#' + (i + 1)) === q || String(i + 1) === q || (r.t / 1000).toFixed(2).includes(q))) continue;
      rows.push({ r, i, date, time });
    }
    $('histCount').textContent = all.length ? `${rows.length} of ${all.length} solves shown` : '';
    $('histEmpty').hidden = rows.length > 0;
    if (!rows.length && all.length) $('histEmpty').textContent = 'No solves match these filters';
    else $('histEmpty').textContent = 'No solves yet. Your first timed solve shows up here';
    $('histTable').hidden = !rows.length;
    $('btnMore').hidden = rows.length <= histLimit;
    const dayKey = c => new Date(c).toDateString();
    const counts = new Map();
    for (const { r } of rows) counts.set(dayKey(r.c), (counts.get(dayKey(r.c)) || 0) + 1);
    const today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
    const dayLabel = c => { const k = dayKey(c); return k === today ? 'Today' : k === yest ? 'Yesterday' : new Date(c).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); };
    let lastDay = '';
    const pen = (r, v, t) => `<button class="${r.p === v ? 'on' : ''}" data-pen="${v}" aria-pressed="${r.p === v}">${t}</button>`;
    $('histBody').innerHTML = rows.slice(0, histLimit).map(({ r, i, time }) => {
      const k = dayKey(r.c);
      const head = k !== lastDay ? `<tr class="day"><td colspan="7"><span>${esc(dayLabel(r.c))}</span><span class="muted">${counts.get(k)} solve${counts.get(k) === 1 ? '' : 's'}</span></td></tr>` : '';
      lastDay = k;
      return head + `
      <tr data-id="${esc(r.id)}">
        <td data-l="Solve" class="num idx">${i + 1}</td>
        <td data-l="Time" class="num time${r.p >= 0 && r.t + r.p === best ? ' pb' : ''}">${esc(time)}</td>
        <td data-l="Ao5" class="num muted">${esc(fmtTime(ao5[i], true))}</td>
        <td data-l="At" class="date">${esc(new Date(r.c).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))}</td>
        <td data-l="Scramble" class="scr" title="${esc(r.s || '')}">${esc(r.s || '')}</td>
        <td data-l="Penalty"><div class="pseg" role="group" aria-label="Penalty for solve ${i + 1}">${pen(r, 0, 'OK')}${pen(r, 2000, '+2')}${pen(r, -1, 'DNF')}</div></td>
        <td class="act"><button class="del" data-del aria-label="Delete solve ${i + 1}" title="Delete solve">×</button></td>
      </tr>`;
    }).join('');
  }
  $('histBody').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const tr = b.closest('tr[data-id]'); if (!tr) return;
    const id = tr.dataset.id;
    if (b.hasAttribute('data-del')) deleteSolve(id); else setPenalty(id, +b.dataset.pen);
  });
  let searchT = null;
  $('search').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(() => { histLimit = 100; renderHistory(); }, 120); });
  $('filterPen').onchange = $('filterDate').onchange = () => { histLimit = 100; renderHistory(); };
  $('btnMore').onclick = () => { histLimit += 100; renderHistory(); };

  // ---------- CSV export / import ----------
  function toCSV() {
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    const lines = ['No,Time (s),Penalty,Result,Date,Scramble'];
    Store.all('all').forEach((r, i) => lines.push([i + 1, (r.t / 1000).toFixed(3), r.p < 0 ? 'DNF' : r.p ? '+2' : '', q(fmtSolve(r)), new Date(r.c).toISOString(), q(r.s || '')].join(',')));
    return lines.join('\r\n') + '\r\n';
  }
  async function exportCSV() {
    if (!Store.all('all').length) { toast('There are no solves to export yet'); return; }
    const csv = toCSV(), d = new Date();
    const name = `cube-solves-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`;
    try {
      const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (dl) { await dl.save({ filename: name, data: csv }); toast('CSV saved'); return; }
    } catch (e) { if (e && e.code === 'declined') return; }
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      if (!window.claude) return;
    } catch (e) { /* fall through to copy */ }
    const okCopy = await modal({ title: 'Export CSV', text: 'If no download started, copy this CSV and paste it into a file or spreadsheet.', ok: 'Copy CSV', cancel: 'Close', danger: false, area: csv });
    if (okCopy) { try { await navigator.clipboard.writeText(csv); toast('CSV copied'); } catch (e) { $('modalArea').select(); } }
  }
  $('btnExport').onclick = $('btnExport2').onclick = exportCSV;
  function parseCSV(text) {
    const rows = []; let row = [], f = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c; }
      else if (c === '"') inQ = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  $('importFile').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const msg = $('importMsg');
    try {
      const rows = parseCSV(await file.text());
      const head = (rows.shift() || []).map(h => h.toLowerCase());
      const ti = head.findIndex(h => h.startsWith('time')), pi = head.indexOf('penalty'), di = head.indexOf('date'), si = head.indexOf('scramble');
      if (ti < 0 || di < 0) throw new Error('This file is missing the Time or Date column. Use a CSV exported from this timer.');
      const list = [];
      for (const r of rows) {
        const t = Math.round(parseFloat(r[ti]) * 1000), c = Date.parse(r[di]);
        if (!Number.isFinite(t) || !Number.isFinite(c)) continue;
        const pen = (r[pi] || '').trim().toUpperCase();
        list.push({ t, c, p: pen === 'DNF' ? -1 : pen === '+2' ? 2000 : 0, s: (r[si] || '').slice(0, 200) });
      }
      const n = Store.importMany(list);
      msg.className = 'msg good'; msg.textContent = `Imported ${n} solve${n === 1 ? '' : 's'}` + (list.length - n ? ` (${list.length - n} already here were skipped).` : '.');
    } catch (err) { msg.className = 'msg err'; msg.textContent = err.message || 'Could not read that file.'; }
  });
  async function clearAll() {
    const all = Store.all('all');
    if (!all.length) { toast('There are no records to clear'); return; }
    const ok = await modal({ title: 'Clear all records?', text: `This removes all ${all.length} solves and resets your statistics. Export a CSV first if you want a copy.`, ok: 'Clear everything' });
    if (!ok) return;
    const copies = all.map(r => ({ ...r }));
    Store.clear(); lastId = null;
    toast('All records cleared', 'Undo', () => copies.forEach(c => Store.restore(c)));
  }
  $('btnClear').onclick = $('btnClear2').onclick = clearAll;

  // ---------- Settings ----------
  const bind = (id, key, num) => {
    const el = $(id); el.value = String(prefs[key]);
    el.onchange = () => {
      prefs[key] = num ? +el.value : el.value; Store.prefs.set(prefs);
      applyPrefs(key);
    };
  };
  function applyPrefs(key) {
    document.body.dataset.theme = prefs.theme;
    if (key === 'scr') { if (prefs.scr === 'state') Solver.start(); nextState = null; prefetchState(); Solver.onReady(() => { if (prefs.scr === 'state' && !scramble._rs && T.state === 'idle') { prefetchState(); } }); newScramble(); }
    if (key === 'inspect' || key === 'hold') resetTimer();
    if (key === 'trim') renderAll();
  }
  bind('setHold', 'hold', true); bind('setInspect', 'inspect', true); bind('setShow', 'show'); bind('setScr', 'scr'); bind('setTrim', 'trim'); bind('setTheme', 'theme');

  // ---------- Render on every data change ----------
  function renderAll() {
    const all = Store.all();
    const sum = Stats.summary(all, prefs.trim);
    renderTimerPage(all, sum);
    renderDrawer();
    renderSessions();
    if (view === 'stats') renderStats();
    if (view === 'history') renderHistory();
    $('storeStatus').textContent = Store.status();
  }
  Store.onChange(renderAll);

  // ---------- Keyboard focus ----------
  // Inside an embedded frame the page only hears the Spacebar after it has focus.
  function focusCheck() { $('focusNote').hidden = document.hasFocus() || T.state !== 'idle'; }
  window.addEventListener('focus', focusCheck);
  window.addEventListener('blur', focusCheck);
  document.addEventListener('pointerdown', () => { try { window.focus(); } catch (e) {} setTimeout(focusCheck, 0); }, true);
  $('focusNote').addEventListener('pointerdown', e => { e.stopPropagation(); try { window.focus(); } catch (er) {} setTimeout(focusCheck, 0); });
  setInterval(focusCheck, 1000);

  // ---------- Boot ----------
  applyPrefs();
  resetTimer();
  newScramble(false);
  route();
  renderAll();
  try { window.focus(); } catch (e) {}
  focusCheck();
  // Build the solver tables in the background so Solve and random-state scrambles are ready
  setTimeout(() => Solver.start(), prefs.scr === 'state' ? 0 : 1200);
  Solver.onReady(() => {
    if (prefs.scr === 'state') { prefetchState(); if (!scramble._rs && T.state === 'idle') setTimeout(() => { if (nextState && !scramble._rs) newScramble(false); }, 600); }
  });
  window.UI = { toast, modal };
  // Cloud backup when running as a Claude artifact
  let tries = 0;
  (function waitClaude() {
    if (window.claude && typeof window.claude.use === 'function') { Store.connectCloud(); return; }
    if (++tries < 20) setTimeout(waitClaude, 250);
  })();
})();

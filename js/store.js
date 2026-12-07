/* Facelet: solve storage. Every change is written to localStorage at once.
   When the page runs as a Claude artifact, solves are also backed up to the
   viewer's private cloud store (one document per day of practice) and merged
   back on load, so they survive a cleared browser and follow the same account.
   Records: {id, c: created ms, m: modified ms, t: raw ms, p: 0 | 2000 | -1, s: scramble, g: session id, x?: 1 deleted}
   Sessions: every solve belongs to one session ({id, n: number, c: created ms}); the timer always works in the
   current session. Solves from before sessions existed (no g) were removed when sessions arrived. */
(function (root) {
  'use strict';
  const KEY = 'facelet.solves.v1', PREF_KEY = 'facelet.prefs.v1', SES_KEY = 'facelet.sessions.v1', MIGRATED = 'facelet.sessions.migrated';
  const DEFAULT_PREFS = { hold: 300, inspect: 0, show: 'full', scr: 'move', trim: 'pct', theme: 'dark' };
  let recs = new Map();
  let localOk = true, cloud = null, cloudState = 'off';
  const listeners = new Set();
  const dirtyDays = new Set();

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { localOk = false; return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); localOk = true; } catch (e) { localOk = false; } }

  function load() {
    recs = new Map();
    try {
      const arr = JSON.parse(lsGet(KEY) || '[]');
      if (Array.isArray(arr)) for (const r of arr) if (r && r.id && Number.isFinite(r.t)) recs.set(r.id, r);
    } catch (e) { /* corrupted entry: start empty but keep the raw copy */ lsSet(KEY + '.corrupt', lsGet(KEY) || ''); }
  }
  function persist() { lsSet(KEY, JSON.stringify([...recs.values()])); }

  // ---------- Sessions ----------
  let ses = { list: [], cur: null };
  function loadSessions() {
    try { const v = JSON.parse(lsGet(SES_KEY) || 'null'); if (v && Array.isArray(v.list)) ses = v; } catch (e) {}
    reconcileSessions();
  }
  function saveSessions() { lsSet(SES_KEY, JSON.stringify(ses)); }
  // Any session that solves point to (for example from another device) gets listed; there is always at least one
  function reconcileSessions() {
    const known = new Set(ses.list.map(x => x.id));
    for (const r of recs.values()) if (!r.x && r.g && !known.has(r.g)) {
      known.add(r.g);
      const c = parseInt(String(r.g).slice(1), 36);
      ses.list.push({ id: r.g, n: 0, c: Number.isFinite(c) ? c : r.c });
    }
    ses.list.sort((a, b) => a.c - b.c);
    let next = 1;
    for (const x of ses.list) { if (!x.n) x.n = next; next = Math.max(next, x.n + 1); }
    if (!ses.list.length) ses.list.push(newSession(1));
    if (!ses.list.some(x => x.id === ses.cur)) ses.cur = ses.list[ses.list.length - 1].id;
    saveSessions();
  }
  function newSession(n) { const c = Date.now(); return { id: 's' + c.toString(36) + Math.random().toString(36).slice(2, 5), n, c }; }
  // One time: solves made before sessions existed are removed (kept as deleted records so the removal syncs)
  function migrate() {
    if (lsGet(MIGRATED)) return;
    let changed = false;
    for (const r of recs.values()) if (!r.x && !r.g) { r.x = 1; touch(r); changed = true; }
    lsSet(MIGRATED, '1');
    if (changed) persist();
  }
  function emit(src) { for (const fn of listeners) fn(src); }

  const dayKey = c => { const d = new Date(c); return 'd' + d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0'); };
  function touch(r) { r.m = Date.now(); dirtyDays.add(dayKey(r.c)); }
  function commit() { persist(); emit('local'); scheduleCloud(); requestKeep(); }
  // Ask the browser to keep this site's storage when space runs low (asked once, after the first saved change)
  let keepAsked = false;
  function requestKeep() {
    if (keepAsked) return; keepAsked = true;
    try {
      const sm = root.navigator && root.navigator.storage;
      if (!sm || typeof sm.persist !== 'function') return;
      Promise.resolve(sm.persisted ? sm.persisted() : false)
        .then(already => already || sm.persist())
        .catch(() => {});
    } catch (e) { /* not supported here */ }
  }

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const Store = {
    load,
    // the current session's solves; pass 'all' for every session
    all(scope) { const g = scope === 'all' ? null : ses.cur; return [...recs.values()].filter(r => !r.x && r.g && (!g || r.g === g)).sort((a, b) => a.c - b.c || (a.id < b.id ? -1 : 1)); },
    get(id) { const r = recs.get(id); return r && !r.x ? r : null; },
    add(t, p, s) {
      const r = { id: newId(), c: Date.now(), m: 0, t: Math.max(0, Math.round(t)), p, s, g: ses.cur };
      touch(r); recs.set(r.id, r); commit(); return r;
    },
    update(id, patch) { const r = recs.get(id); if (!r) return; Object.assign(r, patch); touch(r); commit(); },
    remove(id) { const r = recs.get(id); if (!r || r.x) return null; const copy = { ...r }; r.x = 1; touch(r); commit(); return copy; },
    restore(copy) { const r = recs.get(copy.id); if (!r) return; delete r.x; Object.assign(r, { t: copy.t, p: copy.p }); touch(r); commit(); },
    clear() { for (const r of recs.values()) if (!r.x) { r.x = 1; touch(r); } commit(); },
    importMany(list) {
      const seen = new Set(Store.all('all').map(r => r.c + ':' + r.t));
      let n = 0;
      for (const it of list) {
        if (seen.has(it.c + ':' + it.t)) continue;
        const r = { id: newId(), c: it.c, m: 0, t: it.t, p: it.p, s: it.s || '', g: ses.cur };
        touch(r); recs.set(r.id, r); n++;
      }
      if (n) commit();
      return n;
    },
    onChange(fn) { listeners.add(fn); },
    sessions: {
      list() { return ses.list.map(x => ({ ...x, count: [...recs.values()].filter(r => !r.x && r.g === x.id).length, current: x.id === ses.cur })); },
      current() { return ses.list.find(x => x.id === ses.cur); },
      select(id) { if (!ses.list.some(x => x.id === id) || id === ses.cur) return; ses.cur = id; saveSessions(); emit('session'); },
      create() { const x = newSession(Math.max(0, ...ses.list.map(y => y.n)) + 1); ses.list.push(x); ses.cur = x.id; saveSessions(); emit('session'); return x; },
      // deletes the session and its solves; the newest remaining session (or a fresh one) becomes current
      remove(id) {
        if (!ses.list.some(x => x.id === id)) return;
        for (const r of recs.values()) if (!r.x && r.g === id) { r.x = 1; touch(r); }
        ses.list = ses.list.filter(x => x.id !== id);
        if (ses.cur === id) ses.cur = null;
        reconcileSessions(); persist(); scheduleCloud(); emit('session');
      }
    },
    status() {
      if (!localOk) return 'This browser is blocking local storage, so solves only last until the page closes' + (cloudState === 'on' ? ', except for the cloud backup.' : '.');
      if (cloudState === 'on') return 'Saved in this browser and backed up to ' + ((cloud && cloud.label) || 'the cloud') + '.';
      if (cloudState === 'error') return 'Saved in this browser. The cloud backup could not be reached.';
      return 'Saved in this browser (local storage).';
    },
    prefs: {
      get() { try { return { ...DEFAULT_PREFS, ...JSON.parse(lsGet(PREF_KEY) || '{}') }; } catch (e) { return { ...DEFAULT_PREFS }; } },
      set(p) { lsSet(PREF_KEY, JSON.stringify(p)); }
    },
    connectCloud,
    connectRemote,
    disconnectRemote
  };

  // Other tabs of the same browser
  root.addEventListener && root.addEventListener('storage', e => { if (e.key === KEY || e.key === SES_KEY) { load(); loadSessions(); emit('tab'); } });

  // ---- Cloud backup (artifact db capability), optional ----
  let cloudTimer = null, cloudBusy = false;
  function scheduleCloud() {
    if (!cloud) return;
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(flushCloud, 1500);
  }
  async function flushCloud() {
    if (!cloud || cloudBusy) { if (cloud) scheduleCloud(); return; }
    cloudBusy = true;
    try {
      const days = [...dirtyDays]; dirtyDays.clear();
      for (const d of days) {
        const rows = [...recs.values()].filter(r => dayKey(r.c) === d);
        try { await cloud.write(d, { v: 1, rows }); cloudState = 'on'; }
        catch (e) { dirtyDays.add(d); cloudState = 'error'; if (e && (e.code === 'revoked' || e.code === 'not_granted')) { cloud = null; break; } }
      }
    } finally { cloudBusy = false; emit('status'); }
  }
  // Merge every row from a remote store, then upload whatever the remote lacks or has older.
  // adapter: { label, readAll(): Promise<Array<{rows}>>, write(dayKey, data): Promise }
  async function attachRemote(adapter) {
    const docs = await Promise.race([adapter.readAll(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
    let changed = false;
    const cloudIds = new Map();
    for (const data of docs) {
      const rows = (data || {}).rows;
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        if (!r || typeof r.id !== 'string' || !Number.isFinite(r.t) || !Number.isFinite(r.c)) continue;
        const clean = { id: r.id, c: r.c, m: +r.m || 0, t: r.t, p: r.p === 2000 || r.p === -1 ? r.p : 0, s: String(r.s || '').slice(0, 200) };
        if (typeof r.g === 'string') clean.g = r.g.slice(0, 40);
        if (r.x) clean.x = 1;
        cloudIds.set(clean.id, clean.m);
        const mine = recs.get(clean.id);
        if (!mine || clean.m > mine.m) { recs.set(clean.id, clean); changed = true; }
      }
    }
    for (const r of recs.values()) if (!cloudIds.has(r.id) || cloudIds.get(r.id) < r.m) dirtyDays.add(dayKey(r.c));
    cloud = adapter;
    cloudState = 'on';
    if (changed) { persist(); reconcileSessions(); emit('cloud'); }
    emit('status');
    if (dirtyDays.size) scheduleCloud();
  }
  async function connectRemote(adapter) {
    try { await attachRemote(adapter); return true; }
    catch (e) { cloudState = 'error'; emit('status'); return false; }
  }
  function disconnectRemote() { cloud = null; cloudState = 'off'; clearTimeout(cloudTimer); emit('status'); }
  async function connectCloud() {
    try {
      if (!root.claude || typeof root.claude.use !== 'function') return;
      const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
      if (!db || !user) return;
      const uid = await user.id();
      if (!uid) return;
      const col = db.collection('data/users/' + uid);
      await attachRemote({
        label: 'your Claude account',
        async readAll() { const snap = await col.limit(1000).get(); return snap.docs.map(d => d.data()); },
        write(d, data) { return col.doc(d).set(data); }
      });
    } catch (e) {
      cloudState = 'error'; emit('status');
    }
  }

  load();
  migrate();
  loadSessions();
  if (recs.size) requestKeep();
  root.Store = Store;
})(typeof window !== 'undefined' ? window : this);

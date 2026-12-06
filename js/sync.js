/* Google sign-in and solve sync through Firebase, for the public site.
   Inside a Claude artifact the page backs up to the Claude account instead, so this stays off.
   Solves live at users/{uid}/days/{dYYYYMMDD} as { v, rows } (same shape as the Claude backup). */
(function () {
  'use strict';
  const cfg = window.FIREBASE_CONFIG;
  const inClaude = !!(window.claude || /claude\.ai|claudeusercontent/.test(location.hostname));
  const wrap = document.getElementById('auth');
  if (!cfg || !cfg.apiKey || inClaude || !wrap || !window.Store) return;

  const $ = id => document.getElementById(id);
  const btn = $('btnAuth'), label = $('authLabel'), avatar = $('authAvatar'), pop = $('authPop');
  const HINT = 'facelet.fb.signedin';
  const toast = (...a) => window.UI && window.UI.toast(...a);
  let fb = null, auth = null, db = null, user = null, busy = false;

  wrap.hidden = false;

  function loadSdk() {
    if (window.FB) return Promise.resolve(window.FB);
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'js/vendor/firebase.js'; s.async = true;
      s.onload = () => window.FB ? res(window.FB) : rej(new Error('sdk'));
      s.onerror = () => rej(new Error('sdk'));
      document.head.appendChild(s);
    });
  }
  async function init() {
    if (auth) return;
    fb = await loadSdk();
    const app = fb.initializeApp(cfg);
    auth = fb.getAuth(app);
    db = fb.getFirestore(app);
    try { await fb.getRedirectResult(auth); } catch (e) { report(e); }
    fb.onAuthStateChanged(auth, onUser);
  }

  function render() {
    btn.classList.toggle('in', !!user);
    btn.querySelector('.g-ic').hidden = !!user;
    if (user) {
      const name = user.displayName || user.email || 'Signed in';
      label.textContent = name.split(' ')[0];
      if (user.photoURL) { avatar.src = user.photoURL; avatar.hidden = false; } else avatar.hidden = true;
      btn.setAttribute('aria-label', 'Account: ' + name);
      $('authWho').textContent = user.email || name;
    } else {
      label.textContent = busy ? 'Signing in' : 'Sign in';
      avatar.hidden = true;
      btn.setAttribute('aria-label', 'Sign in with Google to sync your solves');
      closePop();
    }
    renderSync();
  }
  function renderSync() { $('authSync').textContent = user ? Store.status() : ''; }

  async function onUser(u) {
    user = u; busy = false;
    try { u ? localStorage.setItem(HINT, '1') : localStorage.removeItem(HINT); } catch (e) {}
    render();
    if (!u) { Store.disconnectRemote(); return; }
    const col = fb.collection(db, 'users', u.uid, 'days');
    const ok = await Store.connectRemote({
      label: 'your Google account',
      async readAll() { const snap = await fb.getDocs(col); return snap.docs.map(d => d.data()); },
      write(d, data) { return fb.setDoc(fb.doc(col, d), data); }
    });
    renderSync();
    if (!ok) toast('Signed in, but your solves could not sync yet');
  }

  function report(e) {
    const code = (e && e.code) || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
    if (code === 'auth/unauthorized-domain') toast('Sign-in is not allowed on this address yet');
    else if (code === 'auth/network-request-failed') toast('No connection. Sign in again when you are online');
    else toast('Sign-in did not work. Try again');
  }

  async function signIn() {
    if (busy) return;
    busy = true; render();
    try {
      await init();
      const provider = new fb.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try { await fb.signInWithPopup(auth, provider); }
      catch (e) {
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) await fb.signInWithRedirect(auth, provider);
        else throw e;
      }
    } catch (e) { report(e); }
    finally { busy = false; render(); }
  }
  async function signOutNow() {
    closePop();
    try { await fb.signOut(auth); toast('Signed out. Your solves stay in this browser'); } catch (e) { toast('Could not sign out. Try again'); }
  }

  function openPop() { renderSync(); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
  function closePop() { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }

  btn.addEventListener('click', e => { e.currentTarget.blur(); if (!user) signIn(); else pop.hidden ? openPop() : closePop(); });
  $('btnSignOut').addEventListener('click', signOutNow);
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !wrap.contains(e.target)) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) closePop(); });
  Store.onChange(src => { if (src === 'status') renderSync(); });

  render();
  // Restore a previous session without loading the SDK for people who never signed in
  let had = false; try { had = localStorage.getItem(HINT) === '1'; } catch (e) {}
  if (had) init().catch(() => {});
})();

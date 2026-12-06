/* Google sign-in and solve sync through Firebase, for the public site.
   Inside a Claude artifact the page backs up to the Claude account instead, so this stays off.
   Solves live at users/{uid}/days/{dYYYYMMDD} as { v, rows } (same shape as the Claude backup). */
(function () {
  'use strict';
  const cfg = window.FIREBASE_CONFIG;
  const wrap = document.getElementById('auth');
  if (!window.SITE_MODE || !wrap || !window.Store) return;
  const ready = !!(cfg && cfg.apiKey);

  const $ = id => document.getElementById(id);
  const btn = $('btnAuth'), label = $('authLabel'), avatar = $('authAvatar'), pop = $('authPop');
  const dlg = $('authModal'), form = $('authForm'), err = $('authErr');
  const HINT = 'facelet.fb.signedin';
  const toast = (...a) => window.UI && window.UI.toast(...a);
  let fb = null, auth = null, db = null, user = null, busy = false, mode = 'login', lastFocus = null, pending = null;

  wrap.hidden = false;

  // Used by the router: with accounts switched on, the tools are for signed-in people only
  window.Auth = {
    gated: () => ready,
    signedIn: () => !!user,
    ask(target) { pending = target || 'timer'; openDialog('login', 'Log in to use the timer, solver and stats'); }
  };

  function loadSdk() {
    if (window.FB) return Promise.resolve(window.FB);
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'js/vendor/firebase.js'; s.async = true;
      s.onload = () => window.FB ? res(window.FB) : rej(new Error('sdk'));
      s.onerror = () => rej(Object.assign(new Error('sdk'), { code: 'auth/network-request-failed' }));
      document.head.appendChild(s);
    });
  }
  async function init() {
    if (auth) return;
    if (!ready) throw Object.assign(new Error('off'), { code: 'app/not-configured' });
    fb = await loadSdk();
    const app = fb.initializeApp(cfg);
    auth = fb.getAuth(app);
    db = fb.getFirestore(app);
    try { await fb.getRedirectResult(auth); } catch (e) { toast(message(e)); }
    fb.onAuthStateChanged(auth, onUser);
  }

  // ---------- top bar ----------
  function render() {
    $('authOut').hidden = !!user;
    btn.hidden = !user;
    if (user) {
      const name = user.displayName || user.email || 'Account';
      label.textContent = name.split(/[ @]/)[0];
      if (user.photoURL) { avatar.src = user.photoURL; avatar.hidden = false; } else avatar.hidden = true;
      btn.setAttribute('aria-label', 'Account: ' + name);
      $('authWho').textContent = user.email || name;
    } else closePop();
    renderSync();
  }
  function renderSync() { $('authSync').textContent = user ? Store.status() : ''; }
  function openPop() { renderSync(); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
  function closePop() { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }

  async function onUser(u) {
    user = u;
    try { u ? localStorage.setItem(HINT, '1') : localStorage.removeItem(HINT); } catch (e) {}
    render();
    if (!u) { Store.disconnectRemote(); pending = null; if (location.hash !== '#home') location.hash = '#home'; return; }
    closeDialog();
    if (pending) { const to = pending; pending = null; location.hash = '#' + to; }
    const col = fb.collection(db, 'users', u.uid, 'days');
    const ok = await Store.connectRemote({
      label: 'your account',
      async readAll() { const snap = await fb.getDocs(col); return snap.docs.map(d => d.data()); },
      write(d, data) { return fb.setDoc(fb.doc(col, d), data); }
    });
    renderSync();
    if (!ok) toast('Signed in, but your solves could not sync yet');
  }

  // ---------- dialog ----------
  function message(e) {
    const c = (e && e.code) || '';
    const map = {
      'app/not-configured': 'Accounts are not switched on yet',
      'auth/invalid-email': 'That email address does not look right',
      'auth/missing-password': 'Enter your password',
      'auth/weak-password': 'Use at least 6 characters for the password',
      'auth/email-already-in-use': 'There is already an account with this email. Log in instead',
      'auth/invalid-credential': 'Email or password is wrong',
      'auth/wrong-password': 'Email or password is wrong',
      'auth/user-not-found': 'No account with this email. Sign up instead',
      'auth/too-many-requests': 'Too many tries. Wait a minute and try again',
      'auth/unauthorized-domain': 'Sign-in is not allowed on this address yet',
      'auth/network-request-failed': 'No connection. Try again when you are online',
      'auth/popup-blocked': 'The Google window was blocked. Allow pop-ups and try again'
    };
    return map[c] || 'That did not work. Try again';
  }
  function setMode(m) {
    mode = m;
    const up = m === 'signup';
    $('authTitle').textContent = up ? 'Create your account' : 'Log in';
    $('authSub').textContent = up ? 'Keep your solves on every device' : 'Sync your solves across devices';
    $('fName').hidden = !up;
    $('authSubmit').textContent = up ? 'Sign up' : 'Log in';
    $('authPass').setAttribute('autocomplete', up ? 'new-password' : 'current-password');
    $('btnForgot').hidden = up;
    $('authSwitchText').textContent = up ? 'Have an account?' : 'New here?';
    $('authSwitch').textContent = up ? 'Log in' : 'Sign up';
    err.textContent = ''; err.className = 'auth-err';
  }
  function openDialog(m, sub) {
    lastFocus = document.activeElement;
    setMode(m);
    if (sub) $('authSub').textContent = sub;
    dlg.hidden = false;
    setTimeout(() => (m === 'signup' ? $('authName') : $('authEmail')).focus(), 0);
    if (ready) loadSdk().catch(() => {});
  }
  function closeDialog() {
    if (dlg.hidden) return;
    if (!user) pending = null;
    dlg.hidden = true;
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  function setBusy(on) {
    busy = on;
    for (const id of ['authSubmit', 'btnGoogle']) $(id).disabled = on;
    $('authSubmit').textContent = on ? (mode === 'signup' ? 'Creating account' : 'Logging in') : (mode === 'signup' ? 'Sign up' : 'Log in');
  }
  function fail(e) { err.className = 'auth-err'; err.textContent = message(e); }

  async function google() {
    if (busy) return;
    setBusy(true); err.textContent = '';
    try {
      await init();
      const provider = new fb.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try { await fb.signInWithPopup(auth, provider); }
      catch (e) {
        if (e && e.code === 'auth/popup-closed-by-user') return;
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) await fb.signInWithRedirect(auth, provider);
        else throw e;
      }
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const email = $('authEmail').value.trim(), pass = $('authPass').value, name = $('authName').value.trim();
    if (!email) { fail({ code: 'auth/invalid-email' }); $('authEmail').focus(); return; }
    if (!pass) { fail({ code: 'auth/missing-password' }); $('authPass').focus(); return; }
    if (mode === 'signup' && pass.length < 6) { fail({ code: 'auth/weak-password' }); $('authPass').focus(); return; }
    setBusy(true); err.textContent = '';
    try {
      await init();
      if (mode === 'signup') {
        const cred = await fb.createUserWithEmailAndPassword(auth, email, pass);
        if (name) { await fb.updateProfile(cred.user, { displayName: name }); onUser(cred.user); }
      } else await fb.signInWithEmailAndPassword(auth, email, pass);
    } catch (er) { fail(er); }
    finally { setBusy(false); }
  }
  async function forgot() {
    const email = $('authEmail').value.trim();
    if (!email) { fail({ code: 'auth/invalid-email' }); $('authEmail').focus(); return; }
    try {
      await init();
      await fb.sendPasswordResetEmail(auth, email);
      err.className = 'auth-err ok'; err.textContent = 'If there is an account for ' + email + ', a reset link is on its way';
    } catch (e) { fail(e); }
  }

  $('btnLogin').addEventListener('click', () => openDialog('login'));
  $('btnSignup').addEventListener('click', () => openDialog('signup'));
  $('authSwitch').addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'));
  $('btnGoogle').addEventListener('click', google);
  $('btnForgot').addEventListener('click', forgot);
  $('authClose').addEventListener('click', closeDialog);
  form.addEventListener('submit', submit);
  dlg.addEventListener('pointerdown', e => { if (e.target === dlg) closeDialog(); });

  btn.addEventListener('click', e => { e.currentTarget.blur(); pop.hidden ? openPop() : closePop(); });
  $('btnSignOut').addEventListener('click', async () => {
    closePop();
    try { await fb.signOut(auth); toast('Logged out. Your solves stay in this browser'); } catch (e) { toast('Could not log out. Try again'); }
  });
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !wrap.contains(e.target)) closePop(); });
  // Keys inside the dialog must not reach the timer
  document.addEventListener('keydown', e => {
    if (!dlg.hidden) { if (e.key === 'Escape') closeDialog(); e.stopImmediatePropagation(); return; }
    if (e.key === 'Escape' && !pop.hidden) closePop();
  }, true);
  document.addEventListener('keyup', e => { if (!dlg.hidden) e.stopImmediatePropagation(); }, true);
  Store.onChange(src => { if (src === 'status') renderSync(); });

  render();
  // Restore a previous session without loading the SDK for people who never signed in
  let had = false; try { had = localStorage.getItem(HINT) === '1'; } catch (e) {}
  if (had && ready) init().catch(() => {});
})();

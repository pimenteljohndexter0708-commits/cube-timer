# Cube timer

A 3x3 cube timer and solver that runs entirely in the browser.

- Timer: hold Space (or touch) to arm, release to start, press any key to stop
- Scrambles with a cube preview, solve history with +2, DNF and delete
- WCA-style Ao5, Ao12, Ao50 and Ao100, personal bests and charts
- Solver: enter a cube's colors and step through a two-phase solution in 3D
- Landing page with a draggable point-cloud 3x3 on the public site; the tools need an account once Firebase is set up
- Solves are saved in the browser and survive restarts; export and import as CSV

Plain HTML, CSS and JavaScript with no build step. Open `index.html` through any static server.

## Google sign-in and sync

On the public site, people can log in or sign up (Google, or email and password) so their solves sync across devices through Firebase (free Spark plan). Put the web app config in `js/firebase-config.js`; with `null` there the Sign in button stays hidden. Inside a Claude artifact the page uses the Claude account backup instead.

Firestore security rules, so each person can only read and write their own solves:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/days/{day} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

## Tests

```
CUBEJS_DIR=<path to cubejs/lib> node test/run.js
```

## Credits

- [three.js](https://threejs.org) r128, MIT License
- [Firebase JS SDK](https://github.com/firebase/firebase-js-sdk) 13.4.0, Apache License 2.0, bundled in `js/vendor/firebase.js`
- [cubejs](https://github.com/ldez/cubejs) 1.3.2 two-phase solver, MIT License, Copyright (c) 2013-2017 Petri Lehtinen, (c) 2018 Ludovic Fernandez

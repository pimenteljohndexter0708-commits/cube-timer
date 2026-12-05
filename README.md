# Cube timer

A 3x3 cube timer and solver that runs entirely in the browser.

- Timer: hold Space (or touch) to arm, release to start, press any key to stop
- Scrambles with a cube preview, solve history with +2, DNF and delete
- WCA-style Ao5, Ao12, Ao50 and Ao100, personal bests and charts
- Solver: enter a cube's colors and step through a two-phase solution in 3D
- Solves are saved in the browser and survive restarts; export and import as CSV

Plain HTML, CSS and JavaScript with no build step. Open `index.html` through any static server.

## Tests

```
CUBEJS_DIR=<path to cubejs/lib> node test/run.js
```

## Credits

- [three.js](https://threejs.org) r128, MIT License
- [cubejs](https://github.com/ldez/cubejs) 1.3.2 two-phase solver, MIT License, Copyright (c) 2013-2017 Petri Lehtinen, (c) 2018 Ludovic Fernandez

/* ============================================================
 * Tectonic Colony - main.js
 * Boot, fixed-timestep game loop (200ms sim ticks decoupled
 * from 60fps rendering), new-game flow.
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;

  const TICK_MS = 200;
  let lastTime = 0;
  let accumulator = 0;
  let hudTimer = 0;

  function resizeCanvas() {
    const map = document.getElementById('map');
    const wrap = map.parentElement;
    map.width = wrap.clientWidth;
    map.height = wrap.clientHeight;
    TC.render.clampCam();
  }

  // ---- One simulation step -----------------------------------
  function step() {
    TC.simTick();
  }

  // ---- Frame -------------------------------------------------
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    const s = TC.state;
    if (s) {
      // Keyboard panning.
      const pan = 420 * dt / TC.render.cam.zoom;
      const k = ui_keys();
      if (k.left) TC.render.cam.x -= pan;
      if (k.right) TC.render.cam.x += pan;
      if (k.up) TC.render.cam.y -= pan;
      if (k.down) TC.render.cam.y += pan;
      TC.render.clampCam();

      // Fixed-timestep accumulator with speed multiplier.
      if (s.speed > 0 && !s.lost && !(s.won && !s.endless)) {
        accumulator += dt * 1000 * s.speed;
        let steps = 0;
        while (accumulator >= TICK_MS && steps < 30) {
          accumulator -= TICK_MS;
          step();
          steps++;
        }
        if (steps >= 30) accumulator = 0; // avoid runaway catch-up
      }

      TC.fx.update(dt);
      TC.render.tickOverlay(dt);
      TC.render.draw(dt);

      hudTimer += dt;
      if (hudTimer > 0.15) { hudTimer = 0; TC.ui.updateHUD(); TC.ui.showEndScreens(); }

      // Audio ambience follows the phase machine.
      if (s.phase === TC.PHASE.TREMOR && s.speed > 0) TC.audio.rumble(true);
    }
  }

  function ui_keys() {
    // ui.js records pressed keys; read via a shared object.
    return window.TC._keys || {};
  }

  // ---- New game ----------------------------------------------
  TC.newGame = function (seed) {
    TC.simRng = TC.mulberry32(((seed ^ 0x9E3779B9) >>> 0) || 1);
    TC.world = TC.genWorld(seed >>> 0);
    TC.state = TC.createState(seed >>> 0);
    // Active lava set used by the renderer + sim.
    TC.state._lava = new Set();
    TC.state.wonShown = false;
    TC.state.lostShown = false;
    TC.fx.clear();
    TC.render.onWorldChanged();
    TC.render.centerOn(TC.world.startX, TC.world.startY);
    TC.render.setOverlay(0);
    TC.ui.setOverlayBtn(0);
    TC.ui.selectTool(null);
    TC.ui.updateHUD();
    TC.audio.rumble(false);
    accumulator = 0;
  };

  // ---- Boot ---------------------------------------------------
  function boot() {
    const canvas = document.getElementById('map');
    TC.render.init(canvas);
    TC.ui.init();

    // Expose pressed-key state to the loop.
    const keys = {};
    window.TC._keys = keys;
    window.addEventListener('keydown', (ev) => {
      const k = ev.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') keys.up = true;
      if (k === 's' || k === 'arrowdown') keys.down = true;
      if (k === 'a' || k === 'arrowleft') keys.left = true;
      if (k === 'd' || k === 'arrowright') keys.right = true;
    });
    window.addEventListener('keyup', (ev) => {
      const k = ev.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') keys.up = false;
      if (k === 's' || k === 'arrowdown') keys.down = false;
      if (k === 'a' || k === 'arrowleft') keys.left = false;
      if (k === 'd' || k === 'arrowright') keys.right = false;
    });

    window.addEventListener('resize', resizeCanvas);

    const params = new URLSearchParams(location.search);
    const seed = Number(params.get('seed')) || ((Math.random() * 1e9) | 0);
    document.getElementById('seed-input').value = seed;
    TC.newGame(seed);
    resizeCanvas();
    requestAnimationFrame((t) => { lastTime = t; requestAnimationFrame(frame); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

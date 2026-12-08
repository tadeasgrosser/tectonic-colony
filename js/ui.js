/* ============================================================
 * Tectonic Colony - ui.js
 * HUD, bottom action dock, input handling, tooltips, modals,
 * tutorial, save/load, toasts.
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;
  const T = TC.T;
  const $ = (id) => document.getElementById(id);

  const ui = {
    hoverTile: null,
    tool: null,        // selected building key | 'channel' | 'clearash' | 'salvage' | null
    keys: {},
    dragging: false,
    lastPointer: null,
    pinchDist: 0,
  };

  let els = {};
  let toastTimer = null;

  // ---- Toasts -------------------------------------------------
  ui.toast = function (msg, kind) {
    const el = els.toast;
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 4000);
  };

  // ---- HUD ----------------------------------------------------
  function fmtRate(v) {
    const s = v >= 0 ? '+' : '\u2212';
    return s + Math.abs(v).toFixed(1) + '/s';
  }

  function updateHUD() {
    const s = TC.state;
    if (!s) return;
    const cap = TC.housingCap();
    els.pop.textContent = s.pop + ' / ' + cap;
    els.food.textContent = Math.floor(s.food) + ' (' + fmtRate(s.foodRate) + ')';
    els.stone.textContent = Math.floor(s.stone) + ' (' + fmtRate(s.stoneRate) + ')';
    els.energy.textContent = Math.floor(s.energy) + ' / ' + s.energyCap;
    els.science.textContent = Math.floor(s.science);
    els.cycle.textContent = 'Cycle ' + Math.min(s.eruptionCount + 1, TC.WIN_CYCLES) + ' / ' + TC.WIN_CYCLES +
      (s.endless ? ' \u221E' : '');
    els.pressureFill.style.width = s.pressure.toFixed(0) + '%';
    const p = s.pressure;
    els.pressureFill.className =
      p >= 100 ? 'critical' : (s.phase === TC.PHASE.TREMOR || p >= 70 ? 'warning' : '');
    els.phaseLabel.textContent = TC.PHASE_NAMES[s.phase];

    // Wind compass: rotate arrow toward wind direction (0 = up/north).
    const deg = (s.windAngle * 180 / Math.PI + 90) * -1;
    els.windArrow.style.transform = 'rotate(' + deg.toFixed(0) + 'deg)';

    // Speed buttons.
    for (const key of ['pause', 's1', 's2', 's3']) els[key].classList.remove('active');
    const active = s.speed === 0 ? 'pause' : 's' + s.speed;
    els[active].classList.add('active');
  }

  // ---- Bottom dock -------------------------------------------
  function buildDock() {
    const dock = $('dock-buildings');
    dock.innerHTML = '';
    for (const key of Object.keys(TC.BUILDINGS)) {
      const def = TC.BUILDINGS[key];
      const card = document.createElement('button');
      card.className = 'card';
      card.dataset.type = key;
      const cost = def.cost.stone + ' stone' + (def.cost.energy ? ' + ' + def.cost.energy + ' energy' : '');
      card.innerHTML =
        '<span class="glyph">' + def.glyph + '</span>' +
        '<span class="name">' + def.name + '</span>' +
        '<span class="cost">' + cost + '</span>';
      card.title = def.desc;
      card.addEventListener('click', () => {
        selectTool(ui.tool === key ? null : key);
        TC.audio.resume();
        TC.audio.click();
      });
      dock.appendChild(card);
    }

    const tools = $('dock-tools');
    tools.innerHTML = '';
    const toolDefs = [
      { key: 'channel', glyph: '\u{1F573}\uFE0F', name: 'Dig Channel', cost: TC.DIG_CHANNEL_COST + ' stone',
        tip: 'Lowers tile elevation by 0.08 to guide lava toward the ocean.' },
      { key: 'clearash', glyph: '\u{1F9F9}', name: 'Clear Ash', cost: 'free',
        tip: 'Clears ash in a 3x3 area and converts it into fertility.' },
      { key: 'salvage', glyph: '\u{1F6E0}\uFE0F', name: 'Salvage', cost: '60% refund',
        tip: 'Demolish a building and refund 60% of its stone cost.' },
    ];
    for (const td of toolDefs) {
      const card = document.createElement('button');
      card.className = 'card tool';
      card.dataset.type = td.key;
      card.innerHTML =
        '<span class="glyph">' + td.glyph + '</span>' +
        '<span class="name">' + td.name + '</span>' +
        '<span class="cost">' + td.cost + '</span>';
      card.title = td.tip;
      card.addEventListener('click', () => {
        selectTool(ui.tool === td.key ? null : td.key);
        TC.audio.resume();
        TC.audio.click();
      });
      tools.appendChild(card);
    }
  }

  function selectTool(tool) {
    ui.tool = tool;
    document.querySelectorAll('#dock-buildings .card, #dock-tools .card').forEach((c) => {
      c.classList.toggle('selected', c.dataset.type === tool);
    });
    const map = document.getElementById('map');
    map.style.cursor = tool ? 'crosshair' : 'default';
  }

  // ---- Overlay + modals --------------------------------------
  function setOverlayBtn(kind) {
    TC.render.setOverlay(kind);
    document.querySelectorAll('.overlay-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.overlay) === kind);
    });
  }

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModal(id) { $(id).classList.add('hidden'); }

  function refreshTechModal() {
    const list = $('tech-list');
    list.innerHTML = '';
    for (const tech of TC.TECHS) {
      const owned = TC.state.techs[tech.key];
      const row = document.createElement('div');
      row.className = 'tech-row' + (owned ? ' owned' : '');
      row.innerHTML =
        '<div class="tech-info"><strong>' + tech.name + '</strong>' +
        '<span>' + tech.desc + '</span></div>';
      const btn = document.createElement('button');
      btn.textContent = owned ? 'Unlocked' : tech.cost + ' sci';
      btn.disabled = owned || TC.state.science < tech.cost;
      btn.addEventListener('click', () => {
        if (TC.unlockTech(tech.key)) {
          TC.audio.chime('good');
          ui.toast('Research complete: ' + tech.name, 'good');
          refreshTechModal();
          updateHUD();
        }
      });
      row.appendChild(btn);
      list.appendChild(row);
    }
  }

  // ---- Tutorial ----------------------------------------------
  const TUTORIAL_STEPS = [
    '<strong>1. House your colonists.</strong> Select the <em>Habitat</em> card and place it on soil or rock nearby. You start with enough stone for a Habitat, a Farm, a Quarry and 2 Diversion Walls.',
    '<strong>2. Build your economy.</strong> Place a <em>Farm</em> on green fertile soil for food, and a <em>Quarry</em> on rock for stone. A <em>Geothermal Tap</em> on hot ground near the vents powers advanced buildings.',
    '<strong>3. Survive the mountain.</strong> Watch the seismic gauge. During a <em>Tremor Warning</em>, pulsing fissures mark where lava will erupt \u2014 build <em>Diversion Walls</em> or <em>Dig Channels</em> to steer it away, and salvage anything in its path.',
    '<strong>4. Win.</strong> Research technologies, grow to <strong>250 colonists</strong> and survive <strong>6 eruption cycles</strong>. Ash enriches the soil \u2014 volcanic slopes become the best farmland.',
  ];

  function setupTutorial() {
    let step = 0;
    const banner = $('tutorial');
    const body = $('tutorial-body');
    const show = () => { body.innerHTML = TUTORIAL_STEPS[step]; };

    $('tutorial-next').addEventListener('click', () => {
      step = Math.min(step + 1, TUTORIAL_STEPS.length - 1);
      show();
      if (step === TUTORIAL_STEPS.length - 1) $('tutorial-next').textContent = 'Got it!';
      TC.audio.click();
    });
    $('tutorial-close').addEventListener('click', () => {
      banner.classList.add('hidden');
      try { localStorage.setItem(TC.TUTORIAL_KEY, '1'); } catch (e) { /* private mode */ }
      TC.audio.click();
    });
    $('btn-help').addEventListener('click', () => {
      step = 0;
      $('tutorial-next').textContent = 'Next';
      show();
      banner.classList.remove('hidden');
      TC.audio.resume();
      TC.audio.click();
    });

    let seen = false;
    try { seen = !!localStorage.getItem(TC.TUTORIAL_KEY); } catch (e) { /* private mode */ }
    if (!seen) banner.classList.remove('hidden');
    show();
  }

  // ---- Save / Load -------------------------------------------
  ui.saveGame = function () {
    try {
      localStorage.setItem(TC.SAVE_KEY, JSON.stringify(TC.serialize()));
      ui.toast('Game saved.', 'good');
      TC.audio.click();
    } catch (e) {
      ui.toast('Save failed: ' + e.message, 'bad');
    }
  };

  ui.loadGame = function () {
    try {
      const raw = localStorage.getItem(TC.SAVE_KEY);
      if (!raw) { ui.toast('No saved game found.', 'warn'); return; }
      TC.deserialize(JSON.parse(raw));
      TC.fx.clear();
      TC.render.onWorldChanged();
      TC.render.centerOn(TC.world.startX, TC.world.startY);
      hideEndScreens();
      ui.toast('Game loaded.', 'good');
      TC.audio.click();
    } catch (e) {
      ui.toast('Load failed: ' + e.message, 'bad');
    }
  };

  // ---- End screens -------------------------------------------
  function hideEndScreens() {
    $('victory').classList.add('hidden');
    $('gameover').classList.add('hidden');
  }

  function showEndScreens() {
    const s = TC.state;
    if (s.won && s.wonShown !== true) {
      s.wonShown = true;
      $('victory-stats').textContent =
        'Survived ' + s.eruptionCount + ' eruption cycles with ' + s.pop + ' colonists.';
      $('victory').classList.remove('hidden');
      TC.audio.chime('good');
    }
    if (s.lost && s.lostShown !== true) {
      s.lostShown = true;
      $('gameover').classList.remove('hidden');
      TC.audio.chime('bad');
    }
  }

  // ---- Input -------------------------------------------------
  function tileFromEvent(ev) {
    const rect = els.map.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    const w = TC.render.screenToWorld(sx, sy);
    return {
      x: Math.floor(w.x / TC.TILE),
      y: Math.floor(w.y / TC.TILE),
    };
  }

  function applyTool(x, y) {
    const s = TC.state;
    if (!ui.tool || !TC.inBounds(x, y)) return;
    let ok = false;
    if (ui.tool === 'channel') {
      ok = TC.digChannel(x, y);
      if (!ok) ui.toast('Need ' + TC.DIG_CHANNEL_COST + ' stone to dig here.', 'warn');
    } else if (ui.tool === 'clearash') {
      ok = TC.clearAsh(x, y);
      if (!ok) ui.toast('No ash to clear there.', 'warn');
    } else if (ui.tool === 'salvage') {
      ok = TC.salvage(x, y);
      if (!ok) ui.toast('Nothing to salvage there.', 'warn');
    } else {
      const check = TC.canPlace(ui.tool, x, y);
      if (check.ok) {
        TC.place(ui.tool, x, y);
        ok = true;
      } else {
        ui.toast(check.reason, 'warn');
      }
    }
    if (ok) TC.audio.click();
    updateHUD();
  }

  function setupInput() {
    const map = els.map;

    map.addEventListener('pointerdown', (ev) => {
      TC.audio.resume();
      map.setPointerCapture(ev.pointerId);
      if (ev.button === 1 || ev.button === 2) {
        ui.dragging = true;
        ui.lastPointer = { x: ev.clientX, y: ev.clientY };
        ev.preventDefault();
        return;
      }
      if (ev.button === 0) {
        if (ui.tool) {
          const t = tileFromEvent(ev);
          applyTool(t.x, t.y);
        } else {
          ui.dragging = true; // left-drag pans when no tool selected
          ui.lastPointer = { x: ev.clientX, y: ev.clientY };
        }
      }
    });

    map.addEventListener('pointermove', (ev) => {
      const t = tileFromEvent(ev);
      ui.hoverTile = TC.inBounds(t.x, t.y) ? t : null;
      updateTooltip(ev);
      if (ui.dragging && ui.lastPointer) {
        const dx = (ev.clientX - ui.lastPointer.x) / TC.render.cam.zoom;
        const dy = (ev.clientY - ui.lastPointer.y) / TC.render.cam.zoom;
        TC.render.cam.x -= dx;
        TC.render.cam.y -= dy;
        TC.render.clampCam();
        ui.lastPointer = { x: ev.clientX, y: ev.clientY };
      }
    });

    map.addEventListener('pointerup', () => { ui.dragging = false; });
    map.addEventListener('pointerleave', () => {
      ui.dragging = false;
      ui.hoverTile = null;
      els.tooltip.classList.add('hidden');
    });
    map.addEventListener('contextmenu', (ev) => ev.preventDefault());

    map.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const rect = map.getBoundingClientRect();
      TC.render.zoomAt(ev.clientX - rect.left, ev.clientY - rect.top, ev.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });

    // Touch pinch zoom.
    map.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 2) {
        ui.pinchDist = Math.hypot(
          ev.touches[0].clientX - ev.touches[1].clientX,
          ev.touches[0].clientY - ev.touches[1].clientY
        );
      }
    }, { passive: true });
    map.addEventListener('touchmove', (ev) => {
      if (ev.touches.length === 2 && ui.pinchDist > 0) {
        const d = Math.hypot(
          ev.touches[0].clientX - ev.touches[1].clientX,
          ev.touches[0].clientY - ev.touches[1].clientY
        );
        const rect = map.getBoundingClientRect();
        const cx = (ev.touches[0].clientX + ev.touches[1].clientX) / 2 - rect.left;
        const cy = (ev.touches[0].clientY + ev.touches[1].clientY) / 2 - rect.top;
        TC.render.zoomAt(cx, cy, d / ui.pinchDist);
        ui.pinchDist = d;
        ev.preventDefault();
      }
    }, { passive: false });
    map.addEventListener('touchend', () => { ui.pinchDist = 0; });

    window.addEventListener('keydown', (ev) => {
      if (ev.target.tagName === 'INPUT') return;
      ui.keys[ev.key.toLowerCase()] = true;
      const k = ev.key.toLowerCase();
      if (k === 'escape') selectTool(null);
      if (k === ' ') {
        TC.state.speed = TC.state.speed === 0 ? 1 : 0;
        updateHUD();
        ev.preventDefault();
      }
      if (k >= '1' && k <= '4') setOverlayBtn(Number(k) - 1);
      if (k === 't') { refreshTechModal(); openModal('tech-modal'); }
    });
    window.addEventListener('keyup', (ev) => { ui.keys[ev.key.toLowerCase()] = false; });

    // Top bar buttons.
    $('btn-pause').addEventListener('click', () => { TC.state.speed = 0; updateHUD(); });
    $('btn-s1').addEventListener('click', () => { TC.state.speed = 1; updateHUD(); });
    $('btn-s2').addEventListener('click', () => { TC.state.speed = 2; updateHUD(); });
    $('btn-s3').addEventListener('click', () => { TC.state.speed = 3; updateHUD(); });
    $('btn-mute').addEventListener('click', () => {
      const m = TC.audio.toggleMute();
      $('btn-mute').textContent = m ? '\u{1F507} Muted' : '\u{1F50A} Sound';
    });
    $('btn-save').addEventListener('click', ui.saveGame);
    $('btn-load').addEventListener('click', ui.loadGame);

    // Dock buttons.
    $('btn-tech').addEventListener('click', () => { refreshTechModal(); openModal('tech-modal'); });
    $('tech-close').addEventListener('click', () => closeModal('tech-modal'));

    document.querySelectorAll('.overlay-btn').forEach((b) => {
      b.addEventListener('click', () => setOverlayBtn(Number(b.dataset.overlay)));
    });

    $('btn-zoom-in').addEventListener('click', () => {
      TC.render.zoomAt(els.map.width / 2, els.map.height / 2, 1.2);
    });
    $('btn-zoom-out').addEventListener('click', () => {
      TC.render.zoomAt(els.map.width / 2, els.map.height / 2, 1 / 1.2);
    });

    // New island.
    $('btn-new').addEventListener('click', () => {
      const seed = (Math.random() * 1e9) | 0;
      TC.newGame(seed);
      $('seed-input').value = seed;
      ui.toast('New island generated. Seed: ' + seed, 'good');
    });
    $('btn-seed').addEventListener('click', () => {
      const raw = $('seed-input').value.trim();
      let seed;
      if (raw === '') seed = (Math.random() * 1e9) | 0;
      else if (/^-?\d+$/.test(raw)) seed = Number(raw) | 0;
      else {
        seed = 0;
        for (let i = 0; i < raw.length; i++) seed = (seed * 31 + raw.charCodeAt(i)) | 0;
      }
      TC.newGame(seed);
      $('seed-input').value = seed;
      ui.toast('Island generated. Seed: ' + seed, 'good');
    });

    // End screens.
    $('victory-endless').addEventListener('click', () => {
      TC.state.endless = true;
      hideEndScreens();
      ui.toast('Endless Mode engaged. The mountain never rests.', 'warn');
    });
    $('victory-close').addEventListener('click', () => {
      TC.state.endless = true;
      hideEndScreens();
    });
    $('gameover-restart').addEventListener('click', () => {
      const seed = (Math.random() * 1e9) | 0;
      TC.newGame(seed);
      $('seed-input').value = seed;
    });
  }

  // ---- Tooltip ------------------------------------------------
  function updateTooltip(ev) {
    const t = ui.hoverTile;
    const tip = els.tooltip;
    if (!t) { tip.classList.add('hidden'); return; }
    const i = TC.idx(t.x, t.y);
    const w = TC.world;
    const s = TC.state;
    const tt = TC.TERRAIN_NAMES[w.terrain[i]];
    let building = '\u2014';
    const b = TC.buildingAt(t.x, t.y);
    if (b) {
      const def = TC.BUILDINGS[b.type];
      building = def.name + ' (HP ' + Math.ceil(b.hp) + '/' + b.maxHp + ')';
    } else if (w.terrain[i] === T.LAVA) {
      building = 'Molten lava (temp ' + Math.round(w.lavaT[i] * 100) + '%)';
    }
    tip.innerHTML =
      '<strong>(' + t.x + ', ' + t.y + ')</strong> ' + tt + '<br>' +
      'Elevation: ' + (w.elev[i] * 100).toFixed(0) + '%<br>' +
      'Fertility: ' + (w.fert[i] * 100).toFixed(0) + '%<br>' +
      'Temperature: ' + (w.temp[i] * 100).toFixed(0) + '%<br>' +
      'Ash: ' + (w.ash[i] * 100).toFixed(0) + '%<br>' +
      'Building: ' + building;
    tip.classList.remove('hidden');
    const rect = els.map.getBoundingClientRect();
    let px = ev.clientX - rect.left + 16;
    let py = ev.clientY - rect.top + 16;
    if (px > rect.width - 190) px -= 210;
    if (py > rect.height - 130) py -= 140;
    tip.style.left = px + 'px';
    tip.style.top = py + 'px';
  }

  // ---- Init ---------------------------------------------------
  ui.init = function () {
    els = {
      map: $('map'),
      tooltip: $('tooltip'),
      toast: $('toast'),
      pop: $('hud-pop'), food: $('hud-food'), stone: $('hud-stone'),
      energy: $('hud-energy'), science: $('hud-science'), cycle: $('hud-cycle'),
      pressureFill: $('pressure-fill'), phaseLabel: $('phase-label'),
      windArrow: $('wind-arrow'),
      pause: $('btn-pause'), s1: $('btn-s1'), s2: $('btn-s2'), s3: $('btn-s3'),
    };
    buildDock();
    setupInput();
    setupTutorial();
    updateHUD();
  };

  ui.selectTool = selectTool;
  ui.updateHUD = updateHUD;
  ui.showEndScreens = showEndScreens;
  ui.setOverlayBtn = setOverlayBtn;
})();

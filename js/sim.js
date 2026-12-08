/* ============================================================
 * Tectonic Colony - sim.js
 * Fixed-timestep simulation: eruption cycles, lava cellular
 * automaton, ash/fertility, economy, population, win/loss.
 * Pure data + logic: no DOM access (safe to unit-test in Node).
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;
  const W = TC.W, H = TC.H, N = TC.N, T = TC.T;
  const clamp = TC.clamp;

  const NEIGH = [-1, 1, -W, W]; // index offsets for 4-cardinal neighbors

  // ---- State -------------------------------------------------
  function createState(seed) {
    return {
      seed,
      tick: 0,
      phase: TC.PHASE.CALM,
      phaseTick: 0,
      pressure: 0,
      windAngle: -Math.PI / 3,
      eruptionCount: 0,
      speed: 1,
      endless: false,
      won: false,
      lost: false,
      // Resources
      pop: 6,
      food: 45,
      stone: 60,
      energy: 0,
      energyCap: 0,
      science: 0,
      // Rates (per second, refreshed every 40 ticks for the HUD)
      foodRate: 0, stoneRate: 0, _lastFood: 0, _lastStone: 0,
      // Techs
      techs: { seismic: false, shield: false, condenser: false, coastal: false },
      // Buildings: array of {id,type,x,y,hp,maxHp,alive}
      buildings: [],
      // Fissures for the current tremor/eruption
      fissures: [],
      noHabitatTicks: 0,
      starveTicks: 0,
      _lava: new Set(),
    };
  }

  // ---- Building helpers --------------------------------------
  function addBuilding(type, x, y) {
    const def = TC.BUILDINGS[type];
    const b = {
      id: TC.state.buildings.length, type, x, y,
      hp: def.hp, maxHp: def.hp, alive: true,
    };
    TC.state.buildings.push(b);
    TC.world.bid[TC.idx(x, y)] = b.id;
    TC.markDirty(x, y);
    return b;
  }

  function removeBuilding(b, refundRatio) {
    if (!b.alive) return;
    b.alive = false;
    const i = TC.idx(b.x, b.y);
    if (TC.world.bid[i] === b.id) TC.world.bid[i] = -1;
    if (refundRatio > 0) {
      const def = TC.BUILDINGS[b.type];
      TC.state.stone += Math.floor((def.cost.stone || 0) * refundRatio);
    }
    TC.markDirty(b.x, b.y);
    if (TC.fx) TC.fx.sparks(b.x * TC.TILE + 12, b.y * TC.TILE + 12, 6);
  }

  function buildingAt(x, y) {
    const id = TC.world.bid[TC.idx(x, y)];
    if (id < 0) return null;
    const b = TC.state.buildings[id];
    return b && b.alive ? b : null;
  }

  function wallAt(i) {
    const id = TC.world.bid[i];
    if (id < 0) return null;
    const b = TC.state.buildings[id];
    return b && b.alive && b.type === 'wall' ? b : null;
  }

  function countType(type) {
    let n = 0;
    for (const b of TC.state.buildings) if (b.alive && b.type === type) n++;
    return n;
  }

  function housingCap() { return countType('habitat') * 10; }

  // ---- Placement rules ---------------------------------------
  function canPlace(type, x, y) {
    const def = TC.BUILDINGS[type];
    if (!def) return { ok: false, reason: 'Unknown structure' };
    if (!TC.inBounds(x, y)) return { ok: false, reason: 'Out of bounds' };
    const i = TC.idx(x, y);
    const t = TC.world.terrain[i];
    if (buildingAt(x, y)) return { ok: false, reason: 'Tile occupied' };
    if (t === T.LAVA || t === T.VENT) return { ok: false, reason: 'Cannot build on ' + TC.TERRAIN_NAMES[t] };
    if (t === T.DEEP) return { ok: false, reason: 'Water is too deep here' };
    if (t === T.SHALLOW) {
      if (!TC.state.techs.coastal) return { ok: false, reason: 'Needs Coastal Land Reclamation' };
      if (type === 'farm' || type === 'tap' || type === 'quarry')
        return { ok: false, reason: TC.BUILDINGS[type].name + ' cannot float' };
    } else if (Array.isArray(def.terrain)) {
      if (!def.terrain.includes(t))
        return { ok: false, reason: def.name + ' needs ' + def.terrain.map((tt) => TC.TERRAIN_NAMES[tt]).join('/') };
    } else if (def.terrain === 'hot') {
      if (TC.world.temp[i] < 0.4) return { ok: false, reason: 'Ground temperature must be \u2265 40%' };
    } else if (def.terrain === 'land') {
      if (!TC.isLand(t)) return { ok: false, reason: 'Must be built on land' };
    }
    const cost = def.cost;
    if ((cost.stone || 0) > TC.state.stone) return { ok: false, reason: 'Not enough Stone' };
    if ((cost.energy || 0) > TC.state.energy) return { ok: false, reason: 'Not enough Energy' };
    return { ok: true, reason: '' };
  }

  function place(type, x, y) {
    const check = canPlace(type, x, y);
    if (!check.ok) return null;
    const def = TC.BUILDINGS[type];
    TC.state.stone -= def.cost.stone || 0;
    TC.state.energy -= def.cost.energy || 0;
    return addBuilding(type, x, y);
  }

  // ---- Techs -------------------------------------------------
  function unlockTech(key) {
    const tech = TC.TECHS.find((t) => t.key === key);
    if (!tech || TC.state.techs[key]) return false;
    if (TC.state.science < tech.cost) return false;
    TC.state.science -= tech.cost;
    TC.state.techs[key] = true;
    return true;
  }

  // ---- Terrain tools -----------------------------------------
  function digChannel(x, y) {
    if (!TC.inBounds(x, y)) return false;
    const i = TC.idx(x, y);
    const t = TC.world.terrain[i];
    if (!TC.isLand(t) && t !== T.SHALLOW) return false;
    if (buildingAt(x, y) || t === T.VENT) return false;
    if (TC.state.stone < TC.DIG_CHANNEL_COST) return false;
    TC.state.stone -= TC.DIG_CHANNEL_COST;
    TC.world.elev[i] = Math.max(0, TC.world.elev[i] - 0.08);
    if (TC.world.elev[i] < 0.25) { TC.world.terrain[i] = T.DEEP; TC.world.fert[i] = 0; }
    else if (TC.world.elev[i] < 0.32) TC.world.terrain[i] = T.SHALLOW;
    TC.markDirty(x, y);
    return true;
  }

  function clearAsh(x, y) {
    let cleared = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!TC.inBounds(x + dx, y + dy)) continue;
        const i = TC.idx(x + dx, y + dy);
        if (TC.world.ash[i] > 0.01) {
          cleared += TC.world.ash[i];
          TC.world.ash[i] = 0;
          const t = TC.world.terrain[i];
          if (t === T.SOIL || t === T.BASALT)
            TC.world.fert[i] = clamp(TC.world.fert[i] + 0.08, 0, 1);
          TC.markDirty(x + dx, y + dy);
        }
      }
    }
    return cleared > 0;
  }

  function salvage(x, y) {
    const b = buildingAt(x, y);
    if (!b) return false;
    removeBuilding(b, TC.SALVAGE_REFUND);
    return true;
  }

  // ---- Fissure selection -------------------------------------
  function pickFissures(rng) {
    const candidates = [];
    for (let i = 0; i < N; i++) {
      const t = TC.world.terrain[i];
      if (t === T.DEEP || t === T.SHALLOW) continue;
      if (TC.world.temp[i] > 0.25) candidates.push(i);
    }
    if (candidates.length === 0) return [];
    const count = 1 + ((rng() * 3) | 0); // 1-3 fissures
    const picked = [];
    for (let k = 0; k < count && candidates.length > 0; k++) {
      const c = candidates[((rng() * candidates.length) | 0)];
      if (!picked.includes(c)) picked.push(c);
    }
    return picked.map((i) => ({ i, x: i % W, y: (i / W) | 0 }));
  }

  function fissuresVisible() {
    const s = TC.state;
    if (s.phase === TC.PHASE.TREMOR || s.phase === TC.PHASE.ERUPTION || s.phase === TC.PHASE.COOLING) return true;
    // Seismic Sensors: reveal 15s (75 ticks) before the tremor phase begins.
    if (s.techs.seismic && s.phase === TC.PHASE.CALM) {
      const remaining = TC.PHASE_TICKS[TC.PHASE.CALM] - s.phaseTick;
      return remaining <= 75;
    }
    return false;
  }

  // ---- Lava helpers ------------------------------------------
  function igniteLava(i, temperature) {
    if (TC.world.terrain[i] === T.VENT) return;
    const wasWater = TC.isWater(TC.world.terrain[i]);
    TC.world.terrain[i] = T.LAVA;
    TC.world.lavaT[i] = temperature;
    TC.world.lavaH[i] = Math.max(TC.world.lavaH[i], 0.02);
    TC.markDirty(i % W, (i / W) | 0);
    if (wasWater && TC.fx) TC.fx.steam((i % W) * TC.TILE + 12, ((i / W) | 0) * TC.TILE + 12);
    TC.state._lava.add(i);
  }

  function solidifyLava(i) {
    const isVent = TC.world.terrain[i] === T.VENT;
    const wasWater = TC.isWater(TC.world.terrain[i]);
    if (!isVent) TC.world.terrain[i] = T.BASALT;
    TC.world.lavaT[i] = 0;
    TC.world.lavaH[i] = 0;
    TC.world.elev[i] = Math.min(1, TC.world.elev[i] + 0.06);
    if (wasWater) TC.world.fert[i] = 0.08;
    TC.markDirty(i % W, (i / W) | 0);
    TC.state._lava.delete(i);
  }

  function damageBuildingAt(i, lavaHeat) {
    const id = TC.world.bid[i];
    if (id < 0) return;
    const b = TC.state.buildings[id];
    if (!b || !b.alive) return;
    if (b.type === 'wall') {
      b.hp -= TC.state.techs.shield ? 1 : 4;
    } else {
      b.hp -= TC.state.techs.shield ? 7.5 : 30;
    }
    if (b.hp <= 0) {
      removeBuilding(b, 0);
      if (TC.audio) TC.audio.chime('warn');
    }
  }

  // ---- Lava cellular automaton -------------------------------
  function lavaTick(intensity) {
    const s = TC.state;
    // Snapshot: new lava ignited this tick only flows on the next tick.
    const lava = Array.from(s._lava);
    for (const i of lava) {
      let t = TC.world.lavaT[i];
      if (t <= 0) continue;

      // Cooling (faster next to water)
      const x = i % W, y = (i / W) | 0;
      let waterAdj = false;
      if (x > 0 && TC.isWater(TC.world.terrain[i - 1])) waterAdj = true;
      else if (x < W - 1 && TC.isWater(TC.world.terrain[i + 1])) waterAdj = true;
      else if (y > 0 && TC.isWater(TC.world.terrain[i - W])) waterAdj = true;
      else if (y < H - 1 && TC.isWater(TC.world.terrain[i + W])) waterAdj = true;

      t -= 0.0045 + (waterAdj ? 0.010 : 0);
      if (waterAdj && TC.fx && Math.random() < 0.15)
        TC.fx.steam(x * TC.TILE + 12, y * TC.TILE + 12);

      if (t < 0.25) { TC.world.lavaT[i] = t; solidifyLava(i); continue; }
      TC.world.lavaT[i] = t;

      // Buildings standing in lava keep burning.
      if (TC.world.bid[i] >= 0) damageBuildingAt(i, 1);

      // Pressure accumulates a little surface height so lava overflows.
      TC.world.lavaH[i] = Math.min(0.15, TC.world.lavaH[i] + 0.012);

      // Flow: find the lowest (elevation + lavaHeight) neighbor.
      if (lava.size < 520 && Math.random() < intensity) {
        let bestI = -1, bestV = Infinity;
        for (let n = 0; n < 4; n++) {
          const nx = x + (n === 0 ? -1 : n === 1 ? 1 : 0);
          const ny = y + (n === 2 ? -1 : n === 3 ? 1 : 0);
          if (!TC.inBounds(nx, ny)) continue;
          const j = TC.idx(nx, ny);
          const jt = TC.world.terrain[j];
          if (jt === T.VENT) continue;
          const v = TC.world.elev[j] + TC.world.lavaH[j];
          if (v < bestV) { bestV = v; bestI = j; }
        }
        if (bestI >= 0 && bestV < TC.world.elev[i] + TC.world.lavaH[i] - 0.015) {
          if (wallAt(bestI)) {
            damageBuildingAt(bestI, 1); // lava batters the wall
          } else {
            if (TC.world.bid[bestI] >= 0) damageBuildingAt(bestI, 1);
            TC.world.lavaH[i] = Math.max(0, TC.world.lavaH[i] - 0.02);
            if (TC.world.terrain[bestI] !== T.LAVA) {
              igniteLava(bestI, Math.max(0.5, TC.world.lavaT[i] * 0.9));
            }
          }
        }
      }
    }
  }

  // ---- Volcanic activity -------------------------------------
  function eruptSources(rng, intensity) {
    const s = TC.state;
    const sources = [];
    for (const v of TC.world.vents) sources.push(v);
    if (fissuresVisible()) for (const f of s.fissures) sources.push(f);
    for (const src of sources) {
      if (Math.random() > intensity) continue;
      const candidates = [];
      for (let n = 0; n < 4; n++) {
        const nx = src.x + (n === 0 ? -1 : n === 1 ? 1 : 0);
        const ny = src.y + (n === 2 ? -1 : n === 3 ? 1 : 0);
        if (!TC.inBounds(nx, ny)) continue;
        const j = TC.idx(nx, ny);
        if (TC.world.terrain[j] === T.VENT || TC.world.terrain[j] === T.LAVA) continue;
        if (wallAt(j)) continue;
        candidates.push(j);
      }
      if (candidates.length > 0) {
        igniteLava(candidates[((Math.random() * candidates.length) | 0)], 1.0);
      }
      // Ash clouds drift downwind.
      if (TC.fx) {
        TC.fx.ashCloud(src.x * TC.TILE + 12, src.y * TC.TILE + 12, s.windAngle, 2);
      } else {
        // Headless fallback: deposit ash directly downwind.
        const d = 3 + ((Math.random() * 8) | 0);
        const ax = Math.round(src.x + Math.cos(s.windAngle) * d);
        const ay = Math.round(src.y + Math.sin(s.windAngle) * d);
        if (TC.inBounds(ax, ay)) depositAsh(TC.idx(ax, ay), 0.04);
      }
    }
  }

  // ---- Ash ---------------------------------------------------
  function depositAsh(i, amount) {
    const t = TC.world.terrain[i];
    if (t === T.DEEP || t === T.SHALLOW) return;
    TC.world.ash[i] = Math.min(1, TC.world.ash[i] + amount);
    TC.markDirty(i % W, (i / W) | 0);
  }

  function ashTick() {
    const s = TC.state;
    // Weathering: ash decays into fertility on Soil/Basalt.
    if (s.tick % 5 === 0) {
      for (let i = 0; i < N; i++) {
        const a = TC.world.ash[i];
        if (a <= 0.002) {
          if (a > 0) { TC.world.ash[i] = 0; TC.markDirty(i % W, (i / W) | 0); }
          continue;
        }
        const decay = 0.004;
        TC.world.ash[i] = a - decay;
        const t = TC.world.terrain[i];
        if (t === T.SOIL || t === T.BASALT)
          TC.world.fert[i] = clamp(TC.world.fert[i] + decay * 0.6, 0, 1);
        TC.markDirty(i % W, (i / W) | 0);
      }
    }
    // Ash buries and abrades unshielded buildings.
    if (s.tick % 10 === 0) {
      for (const b of s.buildings) {
        if (!b.alive) continue;
        const i = TC.idx(b.x, b.y);
        if (TC.world.ash[i] > 0.7) {
          b.hp -= s.techs.shield ? 0.125 : 0.5;
          if (b.hp <= 0) removeBuilding(b, 0);
        }
      }
    }
  }

  // ---- Economy ------------------------------------------------
  function economyTick() {
    const s = TC.state;
    const tick = s.tick;

    let taps = 0;
    for (const b of s.buildings) {
      if (!b.alive) continue;
      const i = TC.idx(b.x, b.y);
      switch (b.type) {
        case 'farm': {
          if (tick % 5 !== 0) break;
          const fert = TC.world.fert[i];
          let out = 1 + fert * 5;
          const a = TC.world.ash[i];
          if (a > 0.3) out *= 0.5;             // buried crops struggle
          else if (a > 0 && a <= 0.3) out *= 1.5; // ash-enriched bonus
          s.food += out;
          break;
        }
        case 'quarry':
          if (tick % 4 === 0) s.stone += 1;
          break;
        case 'tap': {
          taps++;
          if (tick % 4 === 0) s.energy = Math.min(s.energyCap, s.energy + 2);
          if (s.techs.condenser && tick % 8 === 0) s.stone += 1;
          break;
        }
        case 'research':
          if (tick % 6 === 0) s.science += 1;
          break;
        case 'scrubber': {
          if (tick % 5 !== 0) break;
          for (let dy = -6; dy <= 6; dy++) {
            for (let dx = -6; dx <= 6; dx++) {
              if (dx * dx + dy * dy > 36) continue;
              const nx = b.x + dx, ny = b.y + dy;
              if (!TC.inBounds(nx, ny)) continue;
              const j = TC.idx(nx, ny);
              if (TC.world.ash[j] > 0.01) {
                TC.world.ash[j] = Math.max(0, TC.world.ash[j] - 0.15);
                const t = TC.world.terrain[j];
                if (t === T.SOIL || t === T.BASALT)
                  TC.world.fert[j] = clamp(TC.world.fert[j] + 0.02, 0, 1);
                TC.markDirty(nx, ny);
              }
            }
          }
          break;
        }
      }
    }
    s.energyCap = taps * 12;

    // Consumption & growth
    if (tick % 8 === 0) s.food = Math.max(0, s.food - s.pop * 0.08);
    if (tick % 30 === 0) {
      const cap = housingCap();
      if (s.pop < cap && s.food > s.pop * 0.4 + 8) {
        s.pop += s.food > 100 ? 2 : 1;
        if (TC.audio) TC.audio.chime('good');
      }
    }
    if (s.food <= 0 && tick % 15 === 0 && s.pop > 0) {
      s.pop -= 1;
      s.starveTicks++;
      if (TC.ui) TC.ui.toast('Starvation! Colonists are dying.', 'bad');
    }

    // HUD rates, refreshed every 40 ticks (8 seconds of game time).
    if (tick > 0 && tick % 40 === 0) {
      const dt = 40 * 0.2;
      s.foodRate = (s.food - s._lastFood) / dt;
      s.stoneRate = (s.stone - s._lastStone) / dt;
      s._lastFood = s.food;
      s._lastStone = s.stone;
    }
  }

  // ---- Phase machine -----------------------------------------
  function phaseTick(rng) {
    const s = TC.state;
    s.phaseTick++;

    if (s.phase === TC.PHASE.CALM) {
      s.pressure = 70 * (s.phaseTick / TC.PHASE_TICKS[0]);
      if (s.phaseTick >= TC.PHASE_TICKS[0]) nextPhase(rng);
    } else if (s.phase === TC.PHASE.TREMOR) {
      s.pressure = 70 + 30 * (s.phaseTick / TC.PHASE_TICKS[1]);
      if (s.phaseTick >= TC.PHASE_TICKS[1]) nextPhase(rng);
    } else if (s.phase === TC.PHASE.ERUPTION) {
      s.pressure = 100;
      eruptSources(rng, 0.6);
      if (s.phaseTick >= TC.PHASE_TICKS[2]) {
        s.eruptionCount++;
        nextPhase(rng);
      }
    } else { // COOLING
      s.pressure = Math.max(0, 100 * (1 - s.phaseTick / TC.PHASE_TICKS[3]));
      if (s.phaseTick >= TC.PHASE_TICKS[3]) nextPhase(rng);
    }
    // Lava cools and creeps during every phase (slower when dormant).
    lavaTick(
      s.phase === TC.PHASE.ERUPTION ? 0.35 :
      s.phase === TC.PHASE.COOLING ? 0.15 : 0.05
    );
  }

  function nextPhase(rng) {
    const s = TC.state;
    s.phase = (s.phase + 1) % 4;
    s.phaseTick = 0;
    if (s.phase === TC.PHASE.CALM) {
      s.pressure = 0;
      s.fissures = [];
      s.windAngle += (rng() - 0.5) * 1.6; // wind shifts each cycle
    }
    if (s.phase === TC.PHASE.TREMOR) {
      s.fissures = pickFissures(rng);
      if (TC.audio) TC.audio.chime('warn');
      if (TC.ui) TC.ui.toast('Seismic tremors! Fissures are about to open.', 'warn');
    }
    if (s.phase === TC.PHASE.ERUPTION) {
      if (TC.audio) TC.audio.rumble(true);
      if (TC.ui) TC.ui.toast('ERUPTION! Lava is breaking out.', 'bad');
    }
    if (s.phase === TC.PHASE.COOLING) {
      if (TC.audio) TC.audio.rumble(false);
      if (TC.ui) TC.ui.toast('Eruption ' + s.eruptionCount + ' / ' + TC.WIN_CYCLES + ' survived.', 'good');
    }
  }

  // ---- Win / loss --------------------------------------------
  function checkEnd() {
    const s = TC.state;
    if (s.lost || (s.won && !s.endless)) return;

    if (s.tick > 50 && s.pop <= 0) {
      s.lost = true;
      return;
    }
    // All habitats gone and not enough stone to rebuild one.
    if (s.tick > 100 && countType('habitat') === 0 && s.stone < 15) {
      s.noHabitatTicks += 50;
      if (s.noHabitatTicks >= 150) { s.lost = true; return; }
    } else {
      s.noHabitatTicks = 0;
    }

    if (!s.won && s.eruptionCount >= TC.WIN_CYCLES && s.pop >= TC.WIN_POP) {
      s.won = true;
    }
  }

  // ---- Main tick ---------------------------------------------
  function simTick() {
    const s = TC.state;
    if (s.lost || (s.won && !s.endless)) return;
    const rng = TC.simRng;
    s.tick++;
    phaseTick(rng);
    economyTick();
    ashTick();
    checkEnd();
  }

  // ---- Save / Load -------------------------------------------
  function serialize() {
    const w = TC.world, s = TC.state;
    const r4 = (arr) => Array.from(arr, (v) => Math.round(v * 10000) / 10000);
    return {
      version: 1,
      seed: s.seed,
      tick: s.tick, phase: s.phase, phaseTick: s.phaseTick,
      pressure: s.pressure, windAngle: s.windAngle,
      eruptionCount: s.eruptionCount, endless: s.endless, won: s.won,
      pop: s.pop, food: s.food, stone: s.stone,
      energy: s.energy, science: s.science,
      foodRate: s.foodRate, stoneRate: s.stoneRate,
      _lastFood: s._lastFood, _lastStone: s._lastStone,
      techs: Object.assign({}, s.techs),
      noHabitatTicks: s.noHabitatTicks,
      elev: r4(w.elev), terrain: Array.from(w.terrain),
      fert: r4(w.fert), temp: r4(w.temp), ash: r4(w.ash),
      bid: Array.from(w.bid), lavaT: r4(w.lavaT), lavaH: r4(w.lavaH),
      vents: w.vents, startX: w.startX, startY: w.startY,
      buildings: s.buildings,
      fissures: s.fissures,
    };
  }

  function deserialize(data) {
    const w = TC.world, s = TC.state;
    w.elev.set(data.elev);
    w.terrain.set(data.terrain);
    w.fert.set(data.fert);
    w.temp.set(data.temp);
    w.ash.set(data.ash);
    w.bid.set(data.bid);
    w.lavaT.set(data.lavaT);
    w.lavaH.set(data.lavaH);
    w.vents = data.vents;
    w.startX = data.startX; w.startY = data.startY;

    s.seed = data.seed; s.tick = data.tick;
    s.phase = data.phase; s.phaseTick = data.phaseTick;
    s.pressure = data.pressure; s.windAngle = data.windAngle;
    s.eruptionCount = data.eruptionCount;
    s.endless = data.endless; s.won = data.won; s.lost = false;
    s.pop = data.pop; s.food = data.food; s.stone = data.stone;
    s.energy = data.energy; s.science = data.science;
    s.foodRate = data.foodRate || 0; s.stoneRate = data.stoneRate || 0;
    s._lastFood = data._lastFood || 0; s._lastStone = data._lastStone || 0;
    s.techs = Object.assign({}, data.techs);
    s.noHabitatTicks = data.noHabitatTicks || 0;
    s.buildings = data.buildings || [];
    s.fissures = data.fissures || [];

    // Rebuild the active-lava set from the grid.
    s._lava.clear();
    for (let i = 0; i < N; i++) if (TC.world.terrain[i] === T.LAVA) s._lava.add(i);
  }

  // ---- Exports -----------------------------------------------
  TC.createState = createState;
  TC.simTick = simTick;
  TC.canPlace = canPlace;
  TC.place = place;
  TC.unlockTech = unlockTech;
  TC.digChannel = digChannel;
  TC.clearAsh = clearAsh;
  TC.salvage = salvage;
  TC.buildingAt = buildingAt;
  TC.countType = countType;
  TC.housingCap = housingCap;
  TC.fissuresVisible = fissuresVisible;
  TC.depositAsh = depositAsh;
  TC.serialize = serialize;
  TC.deserialize = deserialize;
  TC.removeBuilding = removeBuilding;
})();

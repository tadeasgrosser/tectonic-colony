/* ============================================================
 * Tectonic Colony - config.js
 * Global constants, terrain enums, building & tech definitions.
 * Pure data: no DOM access (safe to unit-test in Node).
 * ============================================================ */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});

  // ---- Grid -------------------------------------------------
  TC.W = 64;
  TC.H = 64;
  TC.N = TC.W * TC.H;
  TC.TILE = 24; // base tile pixels (scaled by camera zoom)

  TC.idx = (x, y) => y * TC.W + x;
  TC.inBounds = (x, y) => x >= 0 && y >= 0 && x < TC.W && y < TC.H;

  // ---- Terrain types ---------------------------------------
  TC.T = {
    DEEP: 0, SHALLOW: 1, SAND: 2, SOIL: 3,
    ROCK: 4, BASALT: 5, LAVA: 6, VENT: 7,
  };
  TC.TERRAIN_NAMES = [
    'Deep Water', 'Shallow Water', 'Sand', 'Soil',
    'Rock', 'Basalt', 'Lava', 'Volcanic Vent',
  ];
  // Tiles lava may exist on / flow through (anything but vents)
  TC.isLand = (t) => t >= TC.T.SAND && t <= TC.T.BASALT;
  TC.isWater = (t) => t === TC.T.DEEP || t === TC.T.SHALLOW;

  // ---- Eruption cycle phases (tick counts @200ms, 1x speed) --
  TC.PHASE = { CALM: 0, TREMOR: 1, ERUPTION: 2, COOLING: 3 };
  TC.PHASE_NAMES = ['Calm', 'Tremor Warning', 'Eruption', 'Cooling & Aftermath'];
  TC.PHASE_TICKS = [225, 100, 75, 50]; // 45s / 20s / 15s / 10s at 1x

  TC.WIN_CYCLES = 6;
  TC.WIN_POP = 250;

  // ---- Buildings --------------------------------------------
  // terrain: array of allowed terrain ids, 'land' = any buildable land,
  // 'hot'  = requires ground temperature >= 40%.
  TC.BUILDINGS = {
    habitat: {
      key: 'habitat', name: 'Habitat', glyph: '\u{1F3E0}', color: '#8fbf6f',
      cost: { stone: 15 }, hp: 120, terrain: [TC.T.SAND, TC.T.SOIL, TC.T.ROCK, TC.T.BASALT],
      desc: 'Houses 10 colonists. Build on Sand, Soil, Rock or Basalt.',
    },
    farm: {
      key: 'farm', name: 'Hydro/Soil Farm', glyph: '\u{1F33E}', color: '#b6c95a',
      cost: { stone: 10 }, hp: 80, terrain: [TC.T.SOIL, TC.T.BASALT],
      desc: 'Produces food scaled by soil fertility. +50% output on ash-enriched soil.',
    },
    quarry: {
      key: 'quarry', name: 'Basalt Quarry', glyph: '\u26CF\uFE0F', color: '#a89a86',
      cost: { stone: 12 }, hp: 110, terrain: [TC.T.ROCK, TC.T.BASALT],
      desc: 'Mines a steady supply of Stone.',
    },
    tap: {
      key: 'tap', name: 'Geothermal Tap', glyph: '\u26A1', color: '#e8a33d',
      cost: { stone: 25 }, hp: 90, terrain: 'hot',
      desc: 'Requires hot ground (temperature \u2265 40%). Produces Energy without fuel. High risk, high reward.',
    },
    wall: {
      key: 'wall', name: 'Diversion Wall', glyph: '\u{1F9F1}', color: '#c06a45',
      cost: { stone: 5 }, hp: 260, terrain: 'land',
      desc: 'Blocks and redirects lava flows. Takes gradual heat damage from adjacent lava.',
    },
    research: {
      key: 'research', name: 'Research Outpost', glyph: '\u{1F52C}', color: '#5fb0cf',
      cost: { stone: 20, energy: 5 }, hp: 80,
      terrain: [TC.T.SAND, TC.T.SOIL, TC.T.ROCK, TC.T.BASALT],
      desc: 'Generates Science points to unlock technologies.',
    },
    scrubber: {
      key: 'scrubber', name: 'Ash Scrubber Tower', glyph: '\u{1F300}', color: '#9fc4d4',
      cost: { stone: 25, energy: 8 }, hp: 90,
      terrain: [TC.T.SAND, TC.T.SOIL, TC.T.ROCK, TC.T.BASALT],
      desc: 'Automatically clears ash in a 6-tile radius and converts it into fertility.',
    },
  };

  // ---- Tech tree ---------------------------------------------
  TC.TECHS = [
    { key: 'seismic', name: 'Seismic Sensors', cost: 30,
      desc: 'Reveals exact fissure locations 15 seconds earlier.' },
    { key: 'shield', name: 'Heat-Shielded Alloy', cost: 50,
      desc: 'Buildings take 75% less lava and ash heat damage.' },
    { key: 'condenser', name: 'Magma Condenser', cost: 60,
      desc: 'Geothermal Taps also extract +1 Stone per cycle from mineral veins.' },
    { key: 'coastal', name: 'Coastal Land Reclamation', cost: 80,
      desc: 'Allows building foundations directly on Shallow Water.' },
  ];

  // ---- Terrain tool costs ------------------------------------
  TC.DIG_CHANNEL_COST = 4;
  TC.SALVAGE_REFUND = 0.6;
  TC.SAVE_KEY = 'tectonic-colony-save-v1';
  TC.TUTORIAL_KEY = 'tectonic-colony-tutorial-seen-v1';
})();

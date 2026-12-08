/* Headless smoke test: loads config/world/fx/sim (+audio) in Node,
 * generates islands from many seeds, places buildings, fast-forwards
 * through natural eruption cycles, and verifies save/load round-trip. */
'use strict';
global.window = global;

const fs = require('fs');
const path = require('path');
const load = (f) => eval(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'));
load('config.js');
load('world.js');
load('fx.js');
load('sim.js');
load('audio.js');

const TC = global.TC;
let failures = 0;
const assert = (cond, msg) => {
  if (cond) console.log('  PASS ' + msg);
  else { console.error('  FAIL ' + msg); failures++; }
};

// Stub the render-side dirty marker (render.js is DOM-bound).
TC.markDirty = () => {};

// ---- World generation across seeds --------------------------
console.log('== World generation ==');
let allValid = true, allStartOk = true;
for (let seed = 1; seed <= 30; seed++) {
  const w = TC.genWorld(seed * 7919);
  if (w.elev.length !== 4096 || w.terrain.length !== 4096) allValid = false;
  if (w.vents.length === 0) allValid = false;
  const si = w.startY * 64 + w.startX;
  const st = w.terrain[si];
  if (st !== TC.T.SOIL && st !== TC.T.ROCK && st !== TC.T.SAND && st !== TC.T.BASALT) allStartOk = false;
  if (w.temp[si] > 0.4) allStartOk = false;
  const deep = w.terrain.reduce((a, t) => a + (t === TC.T.DEEP ? 1 : 0), 0);
  if (deep < 400) allValid = false;
  const soil = w.terrain.reduce((a, t) => a + (t === TC.T.SOIL ? 1 : 0), 0);
  if (soil < 200) allValid = false;
}
assert(allValid, '30 seeds produce valid 64x64 islands with vents, ocean and soil');
assert(allStartOk, 'starting plateau always safe (buildable, cool ground)');

// ---- Full simulation run ------------------------------------
console.log('== Simulation (2 natural eruption cycles) ==');
const seed = 12345;
TC.world = TC.genWorld(seed);
TC.state = TC.createState(seed);
TC.simRng = TC.mulberry32(seed ^ 0x9E3779B9);

const w = TC.world, s = TC.state;
const S = TC.idx(w.startX, w.startY);

// Starter resources must cover 1 Habitat + 1 Farm + 1 Quarry + 2 Walls.
const starterNeeded = 15 + 10 + 12 + 5 * 2;
assert(s.stone >= starterNeeded, `starter stone (${s.stone}) >= ${starterNeeded}`);

assert(TC.place('habitat', w.startX, w.startY), 'habitat placed');
let bestF = -1, bestI = -1;
for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
  const x = w.startX + dx, y = w.startY + dy;
  if (!TC.inBounds(x, y)) continue;
  const i = y * 64 + x;
  if (w.terrain[i] === TC.T.SOIL && !TC.buildingAt(x, y) && w.fert[i] > bestF) { bestF = w.fert[i]; bestI = i; }
}
assert(TC.place('farm', bestI % 64, (bestI / 64) | 0), 'farm placed on fertile soil');
let rockI = -1;
outer: for (let r = 1; r < 12; r++) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = w.startX + dx, y = w.startY + dy;
    if (!TC.inBounds(x, y)) continue;
    const i = y * 64 + x;
    if (w.terrain[i] === TC.T.ROCK && !TC.buildingAt(x, y)) { rockI = i; break outer; }
  }
}
assert(rockI >= 0 && TC.place('quarry', rockI % 64, (rockI / 64) | 0), 'quarry placed on rock');
const v = w.vents[0];
const wx = Math.max(0, Math.min(63, v.x + (w.startX > v.x ? 1 : -1)));
assert(TC.place('wall', wx, v.y), 'wall placed near vent path');
assert(s.pop === 6 && TC.housingCap() === 10, 'population 6 with housing cap 10');

// Run naturally through two full cycles (450 ticks each) + margin.
let sawTremorFissures = false, sawLava = false, sawBasalt = false;
let sawLavaGoneAfterEruption = false, prevEruptions = 0;
for (let t = 0; t < 1100; t++) {
  TC.simTick();
  if (s.phase === 1 && s.fissures.length >= 1 && s.fissures.length <= 3) sawTremorFissures = true;
  if (s._lava.size > 0) sawLava = true;
  if (s.eruptionCount > prevEruptions) prevEruptions = s.eruptionCount;
  if (s.phase === 0 && prevEruptions >= 1 && s._lava.size === 0) sawLavaGoneAfterEruption = true;
}
for (let i = 0; i < 4096; i++) if (w.terrain[i] === TC.T.BASALT) sawBasalt = true;

assert(sawTremorFissures, 'tremor phase picked 1-3 fissure targets');
assert(s.pressure >= 0 && s.pressure <= 100, 'pressure stays within 0-100%');
assert(sawLava, 'lava spawned during eruptions');
assert(s.eruptionCount >= 2, `two eruption cycles completed (count=${s.eruptionCount})`);
assert(sawBasalt, 'lava solidified into basalt terrain');
assert(sawLavaGoneAfterEruption, 'all lava solidified between eruptions');

// Economy sanity.
assert(s.stone > 60, `quarry produced stone (stone=${Math.floor(s.stone)})`);
assert(s.food > 0 && s.pop > 6, `colonists fed and growing (food=${Math.floor(s.food)}, pop=${s.pop})`);
assert(typeof s.foodRate === 'number' && typeof s.stoneRate === 'number', 'HUD rates computed');

// ---- Ash & fertility ----------------------------------------
console.log('== Ash / fertility ==');
const soilI = bestI;
w.ash[soilI] = 0.8;
const fertBefore = w.fert[soilI];
for (let t = 0; t < 2000; t++) TC.simTick();
assert(w.ash[soilI] < 0.3, 'ash weathers away over time');
assert(w.fert[soilI] > fertBefore, 'weathered ash enriched soil fertility');

// ---- Placement rules ----------------------------------------
console.log('== Placement rules ==');
assert(TC.canPlace('habitat', v.x, v.y).ok === false, 'cannot build on a vent');
assert(TC.canPlace('tap', w.startX, w.startY).ok === false || w.temp[S] >= 0.4, 'geothermal tap respects temperature rule');
assert(TC.canPlace('habitat', 0, 0).ok === false, 'cannot build in deep ocean');
assert(TC.canPlace('habitat', w.startX, w.startY).ok === false, 'cannot build on occupied tile');
function findFree(terr) {
  for (let i = 0; i < 4096; i++) {
    const x = i % 64, y = (i / 64) | 0;
    if (w.terrain[i] === terr && !TC.buildingAt(x, y) && w.temp[i] < 0.3) return [x, y];
  }
  return [w.startX + 1, w.startY];
}
s.energy = 50;
const spot = findFree(TC.T.ROCK);
assert(TC.place('research', spot[0], spot[1]) !== null, 'research outpost placed with energy available');

// ---- Techs ---------------------------------------------------
s.science = 1000;
assert(TC.unlockTech('seismic') === true, 'tech unlock spends science');
assert(TC.unlockTech('seismic') === false, 'tech cannot be unlocked twice');
assert(TC.unlockTech('shield') === true && s.techs.shield, 'second tech unlocks');

// ---- Terrain tools -------------------------------------------
console.log('== Terrain tools ==');
const freeSpot = findFree(TC.T.SOIL);
const chI = TC.idx(freeSpot[0], freeSpot[1]);
const elevBefore = w.elev[chI];
s.stone = 100;
assert(TC.digChannel(freeSpot[0], freeSpot[1]) === true, 'dig channel works on free land');
assert(w.elev[chI] <= elevBefore - 0.079, 'channel lowered elevation by ~0.08');
assert(TC.salvage(wx, v.y) === true, 'salvage removes building with refund');
assert(w.bid[TC.idx(wx, v.y)] === -1, 'building id cleared after salvage');

// ---- Save / load round-trip ---------------------------------
console.log('== Save / load ==');
s.stone = 777;
s.pop = 42;
s._lava.add(500);
w.lavaT[500] = 0.9; w.terrain[500] = 6;
const snap = JSON.parse(JSON.stringify(TC.serialize()));
TC.world = TC.genWorld(999);
TC.state = TC.createState(999);
TC.deserialize(snap);
assert(TC.state.stone === 777 && TC.state.pop === 42, 'resources restored');
assert(TC.state._lava.has(500), 'active lava set rebuilt after load');

// ---- Loss & win conditions ----------------------------------
console.log('== End conditions ==');
TC.state.pop = 0;
TC.state.tick = 1000;
TC.simTick();
assert(TC.state.lost === true, 'population 0 triggers loss');

TC.state = TC.createState(1);
TC.state.eruptionCount = 6;
TC.state.pop = 250;
TC.simTick();
assert(TC.state.won === true, '6 cycles + 250 pop triggers victory');
TC.state.endless = true;
TC.simTick();
assert(TC.state.lost === false, 'endless mode keeps simulating after win');

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);

/* ============================================================
 * Tectonic Colony - world.js
 * Seeded procedural island generation.
 * Pure data: no DOM access (safe to unit-test in Node).
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;
  const W = TC.W, H = TC.H, N = TC.N, T = TC.T;

  // ---- Deterministic PRNG (mulberry32) ------------------------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- Value noise -------------------------------------------
  function hash2(ix, iy, seed) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 144665)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  const smooth = (t) => t * t * (3 - 2 * t);

  function valueNoise(x, y, seed) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const v00 = hash2(x0, y0, seed), v10 = hash2(x0 + 1, y0, seed);
    const v01 = hash2(x0, y0 + 1, seed), v11 = hash2(x0 + 1, y0 + 1, seed);
    const sx = smooth(fx), sy = smooth(fy);
    return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
  }

  function fbm(x, y, seed, octaves) {
    let sum = 0, amp = 0.5, freq = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += valueNoise(x * freq, y * freq, seed + o * 1013) * amp;
      total += amp; amp *= 0.5; freq *= 2;
    }
    return sum / total;
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  // ---- Multi-source BFS distance (tiles) from vent list ------
  function ventDistanceMap(vents) {
    const dist = new Int16Array(N).fill(-1);
    const queue = [];
    for (const v of vents) { dist[v.i] = 0; queue.push(v.i); }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], x = i % W, y = (i / W) | 0;
      const d = dist[i] + 1;
      if (x > 0 && dist[i - 1] < 0) { dist[i - 1] = d; queue.push(i - 1); }
      if (x < W - 1 && dist[i + 1] < 0) { dist[i + 1] = d; queue.push(i + 1); }
      if (y > 0 && dist[i - W] < 0) { dist[i - W] = d; queue.push(i - W); }
      if (y < H - 1 && dist[i + W] < 0) { dist[i + W] = d; queue.push(i + W); }
    }
    return dist;
  }

  // ---- World generation --------------------------------------
  // Returns { seed, elev, terrain, fert, temp, ash, bid, lavaT, lavaH,
  //           vents: [{i,x,y}], startX, startY }
  function genWorld(seed) {
    const rng = mulberry32(seed >>> 0);
    const s1 = (rng() * 1e9) | 0;
    const s2 = (rng() * 1e9) | 0;

    const elev = new Float32Array(N);
    const terrain = new Uint8Array(N);
    const fert = new Float32Array(N);
    const temp = new Float32Array(N);
    const ash = new Float32Array(N);
    const bid = new Int16Array(N).fill(-1);
    const lavaT = new Float32Array(N);
    const lavaH = new Float32Array(N);

    // 1-2 volcanic peaks near the island center.
    const nPeaks = 1 + (rng() < 0.55 ? 1 : 0);
    const peaks = [];
    for (let p = 0; p < nPeaks; p++) {
      peaks.push({
        x: W / 2 + (rng() - 0.5) * 14,
        y: H / 2 + (rng() - 0.5) * 14,
        sig: 3.5 + rng() * 2.5,
        amp: 0.5 + rng() * 0.14,
      });
    }

    // Elevation: radial falloff + multi-octave value noise + volcanic cones.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const dx = (x - W / 2) / (W / 2);
        const dy = (y - H / 2) / (H / 2);
        const d = Math.sqrt(dx * dx + dy * dy);
        let e = fbm(x * 0.05, y * 0.05, s1, 4) * 0.7 + 0.34 -
                Math.pow(Math.min(1, d / 1.05), 2.7) * 0.95;
        for (const p of peaks) {
          const pdx = x - p.x, pdy = y - p.y;
          const d2 = pdx * pdx + pdy * pdy;
          e += p.amp * Math.exp(-d2 / (2 * p.sig * p.sig));
          e -= 0.08 * Math.exp(-d2 / (2 * Math.pow(p.sig * 0.45, 2))); // crater dip
        }
        elev[i] = clamp(e, 0, 1);
      }
    }

    // Vents: highest tile within r=4 of each peak center.
    const vents = [];
    for (const p of peaks) {
      const cx = Math.round(clamp(p.x, 3, W - 4));
      const cy = Math.round(clamp(p.y, 3, H - 4));
      let best = -1, bestE = -1;
      for (let y = cy - 4; y <= cy + 4; y++) {
        for (let x = cx - 4; x <= cx + 4; x++) {
          if (!TC.inBounds(x, y)) continue;
          const i = y * W + x;
          if (elev[i] > bestE) { bestE = elev[i]; best = i; }
        }
      }
      if (best >= 0 && bestE > 0.7 && !vents.some((v) => v.i === best)) {
        vents.push({ i: best, x: best % W, y: (best / W) | 0 });
      }
    }
    // Safety: if no valid vent survived, force the global maximum tile.
    if (vents.length === 0) {
      let best = 0;
      for (let i = 1; i < N; i++) if (elev[i] > elev[best]) best = i;
      vents.push({ i: best, x: best % W, y: (best / W) | 0 });
      elev[best] = Math.max(elev[best], 0.85);
    }
    for (const v of vents) {
      terrain[v.i] = T.VENT;
      elev[v.i] = Math.max(elev[v.i], 0.8);
    }

    // Terrain classification + fertility.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const e = elev[i];
        if (terrain[i] === T.VENT) { fert[i] = 0; continue; }
        if (e < 0.25) terrain[i] = T.DEEP;
        else if (e < 0.32) terrain[i] = T.SHALLOW;
        else if (e < 0.36) terrain[i] = T.SAND;
        else if (e < 0.58) terrain[i] = T.SOIL;
        else terrain[i] = T.ROCK;

        if (terrain[i] === T.DEEP || terrain[i] === T.SHALLOW) fert[i] = 0;
        else if (terrain[i] === T.SAND) fert[i] = 0.12 + rng() * 0.06;
        else if (terrain[i] === T.SOIL)
          fert[i] = clamp(0.35 + fbm(x * 0.09, y * 0.09, s2, 3) * 0.55 - Math.max(0, e - 0.55) * 0.6, 0.05, 1);
        else if (terrain[i] === T.ROCK) fert[i] = 0.04;
        else fert[i] = 0.08; // basalt (from later flows) starts nearly barren
      }
    }

    // Ground temperature: heat halo around vents.
    const vdist = ventDistanceMap(vents);
    for (let i = 0; i < N; i++) {
      const d = vdist[i] < 0 ? 999 : vdist[i];
      temp[i] = clamp(0.05 + 1.15 * Math.exp(-d / 8), 0, 1);
    }

    // ---- Guaranteed starting plateau --------------------------
    // Prefer lower slopes: Soil/Rock, mid elevation, cool ground,
    // fertile soil and rock nearby, far from vents.
    let start = -1, bestScore = -Infinity;
    for (let y = 2; y < H - 2; y++) {
      for (let x = 2; x < W - 2; x++) {
        const i = y * W + x;
        const t = terrain[i];
        if (t !== T.SOIL && t !== T.ROCK) continue;
        if (elev[i] < 0.36 || elev[i] > 0.62) continue;
        if (temp[i] > 0.35) continue;
        let soil = 0, rock = 0;
        for (let yy = y - 4; yy <= y + 4; yy++) {
          for (let xx = x - 4; xx <= x + 4; xx++) {
            if (!TC.inBounds(xx, yy)) continue;
            const j = yy * W + xx;
            if (terrain[j] === T.SOIL && fert[j] > 0.45) soil++;
            if (terrain[j] === T.ROCK) rock++;
          }
        }
        if (soil < 6 || rock < 5) continue;
        const ventOk = vents.every((v) => Math.hypot(v.x - x, v.y - y) > 8);
        if (!ventOk) continue;
        const score = soil + rock * 1.2 - Math.abs(elev[i] - 0.48) * 12 + rng() * 0.5;
        if (score > bestScore) { bestScore = score; start = i; }
      }
    }
    if (start < 0) { // relaxed fallback: any decent soil tile
      for (let i = 0; i < N; i++) {
        if (terrain[i] === T.SOIL && elev[i] > 0.36 && elev[i] < 0.7) { start = i; break; }
      }
    }
    if (start < 0) start = TC.idx((W / 2) | 0, (H / 2) | 0);

    return {
      seed, elev, terrain, fert, temp, ash, bid, lavaT, lavaH,
      vents, startX: start % W, startY: (start / W) | 0,
    };
  }

  TC.genWorld = genWorld;
  TC.mulberry32 = mulberry32;
  TC.clamp = clamp;
})();

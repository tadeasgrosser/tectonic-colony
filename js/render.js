/* ============================================================
 * Tectonic Colony - render.js
 * Offscreen terrain canvas with dirty-tile redraw, camera,
 * overlays, lava glow, buildings, particles, screen shake.
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;
  const W = TC.W, H = TC.H, N = TC.N, T = TC.T, TILE = TC.TILE;
  const clamp = TC.clamp;

  const cam = { x: 0, y: 0, zoom: 1.4, min: 0.5, max: 3.2 };
  let terrainCanvas, terrainCtx;
  let overlayCanvas, overlayCtx;
  let overlayKind = 0; // 0 none, 1 fertility, 2 heat, 3 contours
  let overlayTimer = 0;
  let dirty = new Set();
  let shallowTiles = [];
  let ventTiles = [];
  let mapCanvas = null, ctx = null;
  let time = 0;

  const PALETTE = {
    [T.DEEP]: [16, 42, 68],
    [T.SHALLOW]: [32, 96, 138],
    [T.SAND]: [201, 180, 122],
    [T.SOIL]: [107, 82, 51],
    [T.ROCK]: [110, 106, 99],
    [T.BASALT]: [58, 58, 64],
    [T.LAVA]: [255, 92, 31],
    [T.VENT]: [42, 33, 38],
  };

  // ---- Dirty tiles -------------------------------------------
  TC.markDirty = (x, y) => dirty.add(y * W + x);
  function markAllDirty() {
    for (let i = 0; i < N; i++) dirty.add(i);
  }

  // ---- Tile painting -----------------------------------------
  function tileColor(i) {
    const t = TC.world.terrain[i];
    const e = TC.world.elev[i];
    const base = PALETTE[t] || PALETTE[T.ROCK];
    let r = base[0], g = base[1], b = base[2];

    // Elevation shading (higher = brighter).
    const shade = 0.82 + e * 0.36;
    r *= shade; g *= shade; b *= shade;

    if (t === T.SOIL) {
      // Fertility tints soil toward rich green-brown.
      const f = TC.world.fert[i];
      g += f * 34; r -= f * 10;
    }
    if (t === T.ROCK && e > 0.72) { r += 14; g += 8; b += 8; } // snowy-hot peak hint

    // Ash blanket.
    const a = TC.world.ash[i];
    if (a > 0 && TC.isLand(t)) {
      const cov = Math.min(1, a * 1.4);
      r = r * (1 - cov) + 128 * cov;
      g = g * (1 - cov) + 124 * cov;
      b = b * (1 - cov) + 120 * cov;
    }
    return [r | 0, g | 0, b | 0];
  }

  function drawTile(x, y) {
    const i = y * W + x;
    const [r, g, b] = tileColor(i);
    terrainCtx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
    terrainCtx.fillRect(x * TILE, y * TILE, TILE, TILE);

    const t = TC.world.terrain[i];
    if (t === T.VENT) {
      // Glowing vent cracks.
      const glow = 0.5 + 0.5 * Math.sin(time * 3 + i);
      terrainCtx.fillStyle = 'rgba(255,110,40,' + (0.35 + glow * 0.4).toFixed(2) + ')';
      terrainCtx.fillRect(x * TILE + 8, y * TILE + 8, 8, 8);
      terrainCtx.fillStyle = 'rgba(255,200,80,0.5)';
      terrainCtx.fillRect(x * TILE + 10, y * TILE + 10, 4, 4);
    } else if (t === T.LAVA) {
      // Cooling crust: darker as temperature drops.
      const temp = TC.world.lavaT[i];
      const heat = clamp((temp - 0.2) / 0.8, 0, 1);
      terrainCtx.fillStyle = 'rgba(' + (120 + 120 * heat) + ',' + (30 + 70 * heat) + ',10,0.85)';
      terrainCtx.fillRect(x * TILE, y * TILE, TILE, TILE);
      if (heat > 0.4) {
        terrainCtx.fillStyle = 'rgba(255,220,90,' + (heat * 0.5).toFixed(2) + ')';
        terrainCtx.fillRect(x * TILE + 6, y * TILE + 6, TILE - 12, TILE - 12);
      }
    } else if (TC.isWater(t)) {
      // Static shoreline highlight handled per-frame; add depth bands here.
      const e = TC.world.elev[i];
      terrainCtx.fillStyle = 'rgba(0,20,40,' + (clamp((0.32 - e) * 2, 0, 0.5)).toFixed(2) + ')';
      terrainCtx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
  }

  function refreshDirty(maxPerFrame) {
    let n = 0;
    for (const i of dirty) {
      drawTile(i % W, (i / W) | 0);
      dirty.delete(i);
      if (++n >= maxPerFrame) break;
    }
  }

  // ---- Overlay rendering --------------------------------------
  function buildOverlay() {
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    if (overlayKind === 0) return;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        let fill = null;
        if (overlayKind === 1) { // Fertility heatmap
          const f = TC.world.fert[i];
          if (f > 0.02 && TC.isLand(TC.world.terrain[i]))
            fill = 'rgba(60,220,60,' + (0.15 + f * 0.55).toFixed(2) + ')';
        } else if (overlayKind === 2) { // Heat / magma view
          const heat = Math.max(TC.world.temp[i], TC.world.lavaT[i]);
          if (heat > 0.03)
            fill = 'rgba(255,' + (80 - heat * 60 | 0) + ',20,' + (0.12 + heat * 0.6).toFixed(2) + ')';
        }
        if (fill) {
          overlayCtx.fillStyle = fill;
          overlayCtx.fillRect(x * TILE, y * TILE, TILE, TILE);
        }
        if (overlayKind === 3) { // Elevation contours
          const band = Math.floor(TC.world.elev[i] * 14);
          const right = x < W - 1 ? Math.floor(TC.world.elev[i + 1] * 14) : band;
          const down = y < H - 1 ? Math.floor(TC.world.elev[i + W] * 14) : band;
          overlayCtx.fillStyle = 'rgba(255,255,255,0.06)';
          overlayCtx.fillRect(x * TILE, y * TILE, TILE, TILE);
          if (right !== band) {
            overlayCtx.fillStyle = 'rgba(255,240,200,0.75)';
            overlayCtx.fillRect(x * TILE + TILE - 2, y * TILE, 2, TILE);
          }
          if (down !== band) {
            overlayCtx.fillStyle = 'rgba(255,240,200,0.75)';
            overlayCtx.fillRect(x * TILE, y * TILE + TILE - 2, TILE, 2);
          }
        }
      }
    }
  }

  // ---- Camera helpers -----------------------------------------
  function centerOn(tx, ty) {
    cam.x = tx * TILE + TILE / 2;
    cam.y = ty * TILE + TILE / 2;
  }

  function screenToWorld(sx, sy) {
    return {
      x: cam.x + (sx - mapCanvas.width / 2) / cam.zoom,
      y: cam.y + (sy - mapCanvas.height / 2) / cam.zoom,
    };
  }

  function zoomAt(sx, sy, factor) {
    const before = screenToWorld(sx, sy);
    cam.zoom = clamp(cam.zoom * factor, cam.min, cam.max);
    const after = screenToWorld(sx, sy);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
    clampCam();
  }

  function clampCam() {
    const halfW = mapCanvas.width / 2 / cam.zoom;
    const halfH = mapCanvas.height / 2 / cam.zoom;
    const mapPx = W * TILE;
    cam.x = clamp(cam.x, Math.min(halfW, mapPx / 2), Math.max(mapPx - halfW, mapPx / 2));
    cam.y = clamp(cam.y, Math.min(halfH, mapPx / 2), Math.max(mapPx - halfH, mapPx / 2));
  }

  // ---- Main draw ----------------------------------------------
  function draw(dt) {
    time += dt;
    // Lava crusts and vent cracks animate, so keep them freshly painted.
    if (TC.state && dirty.size < 300) {
      let n = 0;
      for (const i of TC.state._lava) { dirty.add(i); if (++n > 60) break; }
      for (let k = 0; k < 4 && ventTiles.length > 0; k++) {
        dirty.add(ventTiles[(Math.random() * ventTiles.length) | 0]);
      }
    }
    refreshDirty(900);

    // Screen shake during seismic activity.
    let shakeX = 0, shakeY = 0;
    const s = TC.state;
    if (s && !s.lost) {
      if (s.phase === TC.PHASE.TREMOR) {
        shakeX = (Math.random() - 0.5) * 2.4; shakeY = (Math.random() - 0.5) * 2.4;
      } else if (s.phase === TC.PHASE.ERUPTION) {
        shakeX = (Math.random() - 0.5) * 5; shakeY = (Math.random() - 0.5) * 5;
      }
    }

    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
    ctx.save();
    ctx.translate(
      mapCanvas.width / 2 - cam.x * cam.zoom + shakeX,
      mapCanvas.height / 2 - cam.y * cam.zoom + shakeY
    );
    ctx.scale(cam.zoom, cam.zoom);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(terrainCanvas, 0, 0);

    drawWaterRipples();
    drawLavaGlow();
    if (overlayKind > 0) ctx.drawImage(overlayCanvas, 0, 0);
    drawFissures();
    drawBuildings();
    TC.fx.draw(ctx);
    drawHover();
    ctx.restore();
  }

  function drawWaterRipples() {
    ctx.strokeStyle = 'rgba(190,225,255,0.35)';
    ctx.lineWidth = 1;
    const step = 2;
    for (let k = 0; k < shallowTiles.length; k += step) {
      const i = shallowTiles[k];
      const x = (i % W) * TILE, y = ((i / W) | 0) * TILE;
      const ph = Math.sin(time * 1.8 + (i % W) * 0.9 + ((i / W) | 0) * 1.3);
      if (ph < 0.25) continue;
      ctx.globalAlpha = 0.25 + ph * 0.4;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 12 + ph * 3);
      ctx.lineTo(x + 12, y + 10 + ph * 3);
      ctx.lineTo(x + 20, y + 13 + ph * 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawLavaGlow() {
    const s = TC.state;
    if (!s) return;
    for (const i of s._lava) {
      const temp = TC.world.lavaT[i];
      const heat = clamp((temp - 0.2) / 0.8, 0, 1);
      const pulse = 0.55 + 0.45 * Math.sin(time * 4 + i);
      const x = (i % W) * TILE + TILE / 2, y = ((i / W) | 0) * TILE + TILE / 2;
      const r = 10 + heat * 14;
      const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
      grad.addColorStop(0, 'rgba(255,150,40,' + (0.35 * heat * pulse).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(255,60,10,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  function drawFissures() {
    const s = TC.state;
    if (!s || !TC.fissuresVisible()) return;
    for (const f of s.fissures) {
      const pulse = (Math.sin(time * 5) + 1) / 2;
      const x = f.x * TILE + TILE / 2, y = f.y * TILE + TILE / 2;
      ctx.strokeStyle = 'rgba(255,60,40,' + (0.4 + pulse * 0.55).toFixed(2) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 8 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,180,60,' + (0.5 - pulse * 0.3).toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(x, y, 14 - pulse * 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawBuildings() {
    const s = TC.state;
    if (!s) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of s.buildings) {
      if (!b.alive) continue;
      const def = TC.BUILDINGS[b.type];
      const x = b.x * TILE, y = b.y * TILE;
      ctx.fillStyle = 'rgba(10,12,16,0.75)';
      ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = def.color;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      ctx.globalAlpha = 1;
      ctx.font = '12px sans-serif';
      ctx.fillText(def.glyph, x + TILE / 2, y + TILE / 2 + 1);
      if (b.hp < b.maxHp) {
        const frac = clamp(b.hp / b.maxHp, 0, 1);
        ctx.fillStyle = '#300';
        ctx.fillRect(x + 3, y + TILE - 4, TILE - 6, 2);
        ctx.fillStyle = frac > 0.5 ? '#7ee07e' : frac > 0.25 ? '#e0c040' : '#e05040';
        ctx.fillRect(x + 3, y + TILE - 4, (TILE - 6) * frac, 2);
      }
    }
  }

  function drawHover() {
    const ui = TC.ui;
    if (!ui || !ui.hoverTile) return;
    const { x, y } = ui.hoverTile;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1);
  }

  // ---- Init ---------------------------------------------------
  function init(canvas) {
    mapCanvas = canvas;
    ctx = canvas.getContext('2d');

    terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = W * TILE;
    terrainCanvas.height = H * TILE;
    terrainCtx = terrainCanvas.getContext('2d');

    overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = W * TILE;
    overlayCanvas.height = H * TILE;
    overlayCtx = overlayCanvas.getContext('2d');
  }

  function onWorldChanged() {
    if (!terrainCanvas || !TC.world) return;
    shallowTiles = [];
    ventTiles = [];
    for (let i = 0; i < N; i++) {
      if (TC.world.terrain[i] === T.SHALLOW) shallowTiles.push(i);
    }
    for (const v of TC.world.vents) ventTiles.push(v.i);
    markAllDirty();
    TC.fx.clear();
  }

  function setOverlay(kind) {
    overlayKind = kind;
    buildOverlay();
  }
  function getOverlay() { return overlayKind; }
  function tickOverlay(dt) {
    if (overlayKind > 0) {
      overlayTimer += dt;
      if (overlayTimer > 0.5) { overlayTimer = 0; buildOverlay(); }
    }
  }

  TC.render = {
    cam, init, draw, onWorldChanged, setOverlay, getOverlay,
    tickOverlay, centerOn, screenToWorld, zoomAt, clampCam,
  };
})();

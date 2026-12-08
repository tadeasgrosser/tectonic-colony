/* ============================================================
 * Tectonic Colony - fx.js
 * Lightweight particle system: ash clouds, steam, sparks, smoke.
 * Coordinates are world pixels (tile * TC.TILE + offset).
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;
  const MAX_PARTICLES = 700;

  const list = [];

  function push(p) {
    if (list.length >= MAX_PARTICLES) list.shift();
    list.push(p);
  }

  const fx = {
    list,

    // Drifting ash cloud that deposits ash where it dissipates.
    ashCloud(px, py, windAngle, count) {
      for (let k = 0; k < count; k++) {
        const a = windAngle + (Math.random() - 0.5) * 0.7;
        const spd = 0.5 + Math.random() * 0.9;
        push({
          type: 'ash', x: px, y: py,
          vx: Math.cos(a) * spd + (Math.random() - 0.5) * 0.3,
          vy: Math.sin(a) * spd + (Math.random() - 0.5) * 0.3 - 0.15,
          life: 2.2 + Math.random() * 2.2, maxLife: 4.4,
          size: 5 + Math.random() * 9,
        });
      }
    },

    steam(px, py) {
      push({
        type: 'steam', x: px + (Math.random() - 0.5) * 14, y: py,
        vx: (Math.random() - 0.5) * 0.3, vy: -0.5 - Math.random() * 0.4,
        life: 0.9 + Math.random() * 0.9, maxLife: 1.8,
        size: 4 + Math.random() * 6,
      });
    },

    sparks(px, py, count) {
      for (let k = 0; k < count; k++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 0.4 + Math.random() * 1.2;
        push({
          type: 'spark', x: px, y: py,
          vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 0.5,
          life: 0.4 + Math.random() * 0.5, maxLife: 0.9,
          size: 1.5 + Math.random() * 2,
        });
      }
    },

    smoke(px, py) {
      push({
        type: 'smoke', x: px + (Math.random() - 0.5) * 8, y: py,
        vx: (Math.random() - 0.5) * 0.2, vy: -0.35 - Math.random() * 0.25,
        life: 1.4 + Math.random() * 1.2, maxLife: 2.6,
        size: 5 + Math.random() * 7,
      });
    },

    update(dt) {
      for (let k = list.length - 1; k >= 0; k--) {
        const p = list[k];
        p.life -= dt;
        p.x += p.vx * dt * 60;
        p.y += p.vy * dt * 60;
        if (p.type === 'ash') p.vy += 0.002 * dt * 60; // gentle fallout
        if (p.life <= 0) {
          if (p.type === 'ash' && TC.simTick) {
            const tx = (p.x / TC.TILE) | 0, ty = (p.y / TC.TILE) | 0;
            if (TC.inBounds(tx, ty)) TC.depositAsh(TC.idx(tx, ty), 0.022);
          }
          list.splice(k, 1);
        }
      }
    },

    clear() { list.length = 0; },

    draw(ctx) {
      const now = performance.now() / 1000;
      for (const p of list) {
        const f = Math.max(0, p.life / p.maxLife);
        if (p.type === 'ash') {
          ctx.fillStyle = 'rgba(120,116,110,' + (0.34 * f).toFixed(3) + ')';
        } else if (p.type === 'steam') {
          ctx.fillStyle = 'rgba(230,235,240,' + (0.5 * f).toFixed(3) + ')';
        } else if (p.type === 'spark') {
          ctx.fillStyle = 'rgba(255,' + (140 + 80 * f | 0) + ',60,' + (0.9 * f).toFixed(3) + ')';
        } else {
          ctx.fillStyle = 'rgba(90,88,86,' + (0.4 * f).toFixed(3) + ')';
        }
        const s = p.size * (0.6 + 0.4 * f);
        ctx.beginPath();
        ctx.arc(p.x, p.y + (p.type === 'ash' ? Math.sin(now * 2 + p.x) * 2 : 0), s, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };

  TC.fx = fx;
})();

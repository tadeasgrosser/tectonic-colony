/* ============================================================
 * Tectonic Colony - audio.js
 * Procedural Web Audio SFX: rumble, hiss, click, chime.
 * No external audio files. Everything is created lazily after
 * the first user gesture (browser autoplay policy).
 * ============================================================ */
(function () {
  'use strict';
  const TC = window.TC;

  let ctx = null;
  let master = null;
  let rumbleNodes = null;
  let muted = false;
  let lastHiss = 0;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; return false; }
    return true;
  }

  function noiseBuffer(seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  const audio = {
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      if (muted) audio.rumble(false);
      return muted;
    },
    resume() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },

    // Crisp UI click for placement / buttons.
    click() {
      if (!ensure() || muted) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(440, t + 0.06);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + 0.09);
    },

    // Alert chime: 'warn' (amber, descending), 'good' (rising major third).
    chime(kind) {
      if (!ensure() || muted) return;
      const t = ctx.currentTime;
      const freqs = kind === 'warn' ? [660, 520] : kind === 'bad' ? [440, 330] : [523, 659];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        const st = t + i * 0.14;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.exponentialRampToValueAtTime(0.15, st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.3);
        osc.connect(g); g.connect(master);
        osc.start(st); osc.stop(st + 0.32);
      });
    },

    // Hiss when lava meets water (throttled).
    hiss() {
      if (!ensure() || muted) return;
      const now = performance.now();
      if (now - lastHiss < 350) return;
      lastHiss = now;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(0.4);
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 2600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.10, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      src.connect(filter); filter.connect(g); g.connect(master);
      src.start(t); src.stop(t + 0.4);
    },

    // Low volcanic rumble during tremor/eruption phases.
    rumble(on) {
      if (!ensure()) return;
      if (on && !rumbleNodes && !muted) {
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 42;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.4;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 10;
        lfo.connect(lfoGain); lfoGain.connect(osc.frequency);

        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer(2);
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 130;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.8);

        osc.connect(filter); src.connect(filter);
        filter.connect(g); g.connect(master);
        osc.start(t); lfo.start(t); src.start(t);
        rumbleNodes = { osc, lfo, src, g };
      } else if (!on && rumbleNodes) {
        const t = ctx.currentTime;
        const r = rumbleNodes;
        rumbleNodes = null;
        r.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        setTimeout(() => {
          try { r.osc.stop(); r.lfo.stop(); r.src.stop(); } catch (e) { /* already stopped */ }
        }, 700);
      }
    },
  };

  TC.audio = audio;
})();

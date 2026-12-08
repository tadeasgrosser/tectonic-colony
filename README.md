# Tectonic Colony

A browser strategy/survival game: manage a frontier settlement on a procedural
volcanic island where magma pressure builds, fissures open, lava reshapes the
terrain, and volcanic ash both threatens and enriches your colony.

Built with pure HTML5 + CSS3 + vanilla JavaScript (ES6+). Zero dependencies,
zero build tools.

## Run it

Open `index.html` directly in any modern browser — or serve the folder with any
static file server:

```bash
npx serve .        # or: python3 -m http.server
```

## Deploy to Cloudflare Pages

1. Push this repository to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**.
3. Select the repository with these settings:
   - **Framework preset:** None
   - **Build command:** (leave empty)
   - **Build output directory:** `/`
4. Deploy. Every push to the production branch redeploys automatically.

(Any static host works — Netlify, GitHub Pages, etc. — since the game is a
static bundle of plain files.)

## How to play

- **Goal:** survive **6 major eruption cycles** and grow the colony to
  **250 colonists**. An Endless Mode toggle unlocks after winning.
- **Lose** if the population hits 0, or all Habitats are destroyed with no
  stone left to rebuild.
- **Camera:** drag with left/right mouse button, WASD/arrow keys, or touch.
  Zoom with the mouse wheel, pinch, or the +/− buttons.
- **The cycle:** Calm → Tremor Warning (pulsing fissures show where lava will
  break out — wall it off, dig channels, or salvage) → Eruption → Cooling.
  Cooled lava becomes buildable basalt; ash enriches soil fertility.
- **Hotkeys:** `1–4` map overlays (terrain / fertility / heat / contours),
  `Space` pause, `T` tech tree, `Esc` cancel tool.

## Code structure

| File          | Responsibility                                                    |
| ------------- | ----------------------------------------------------------------- |
| `index.html`  | Canvas, HUD layout, tech modal, end screens                       |
| `style.css`   | Dark volcanic slate UI theme, responsive layout                   |
| `js/config.js`| Constants, terrain enums, building & tech definitions             |
| `js/world.js` | Seeded procedural island generator (value noise + radial falloff) |
| `js/sim.js`   | Fixed-timestep simulation: phases, lava automaton, economy        |
| `js/fx.js`    | Particles (ash clouds, steam, sparks)                             |
| `js/audio.js` | Procedural Web Audio SFX (rumble, hiss, click, chime)             |
| `js/render.js`| Offscreen terrain canvas with dirty-tile redraw, camera, overlays |
| `js/ui.js`    | HUD, dock, input, tooltips, modals, tutorial, save/load           |
| `js/main.js`  | Boot and the render/sim decoupled game loop                       |

## Tests

Headless simulation smoke test (no browser needed):

```bash
node test/smoke.js
```

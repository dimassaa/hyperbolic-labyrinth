# Hyperbolic Labyrinth

**A playable maze on a hyperbolic tiling, drawn in the Poincaré disk.**
Click a neighbouring cell with an open edge; the world re-centres around you
through a Möbius isometry. Find three lanterns.

![Hyperbolic Labyrinth](screenshot.png)

*Seeded run: `{4,5}`, seed `PRIM1`, 14 moves.*

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)
![Vanilla JavaScript](https://img.shields.io/badge/JavaScript-vanilla-f7df1e?logo=javascript&logoColor=black)

## Why it is interesting

- The default universe is `{4,5}`: **five squares meet at every corner**.
  That is impossible in the Euclidean plane (five right angles would be
  `450°`), so the tiling bends into the hyperbolic plane. Each square has
  hyperbolic angles of `72°`; the missing `72°` is the curvature.
- The whole infinite surface fits inside one **Poincaré disk**. The rim is
  infinitely far away, but every cell in the generated patch is still drawn
  with real geodesic arcs.
- Every move is a **Möbius transformation**, an isometry. The new cell is the
  same size as the old one. A finite 597-cell patch therefore feels unbounded.
- No WebGL, no engine, no dependencies: the geometry, maze, camera and
  rendering are implemented from first principles in about 1,100 lines of
  vanilla JavaScript and Canvas 2D.

## Features

- Four reflection-generated hyperbolic tilings: `{4,5}`, `{5,4}`, `{3,7}`,
  `{7,3}`.
- Smooth isometric camera; each move follows a hyperbolic geodesic and
  re-centres the chosen cell.
- A perfect maze generated with randomised Prim growth.
- Three lanterns, gold horizon beacons, a golden path thread, win state and
  an about card.
- Reproducible mazes through a base-36 seed in the URL.
- Touch/pointer input, mobile layout, keyboard-accessible controls and
  `prefers-reduced-motion` support.
- 23,880 headless checks for geometry, adjacency, mazes, lanterns and camera
  mathematics.

## Quick start

Open `index.html` in a modern browser. There is no build step, no server
requirement, no network access and no runtime dependency.

```sh
# Any of these work:
xdg-open index.html       # Linux
open index.html           # macOS
start index.html          # Windows
```

Optional local server:

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

### GitHub Pages

The app is a static site. In the repository, go to **Settings → Pages → Build
and deployment → Deploy from a branch**, choose the `main` branch and `/ (root)`.
No build command is needed.

### Deep links

The seed is base-36 and case-insensitive:

```text
index.html?p=4&q=5&seed=PRIM1
index.html?p=3&q=7&seed=ABC123
```

The seed in the subtitle identifies the maze. The same seed and tiling rebuild
the same maze and lantern placement.

## Controls

| Action | Input |
| --- | --- |
| Move to a neighbour | Click/tap a cell connected by an open edge |
| Preview a move | Hover an open neighbour |
| Change the universe | `{4,5}`, `{5,4}`, `{3,7}`, `{7,3}` buttons |
| Rebuild the maze | **new labyrinth** |
| Read the geometry note | **about** |
| Close a dialog | `Esc` or the dialog button |

Walls are the bright lines. Gaps between cells are passages. The golden thread
is the unique maze path from the start to your current cell. Gold ticks on the
horizon point toward the three lanterns, but a wall may still stand in the way.

## How it works

### Tiling generation

Each universe is a regular `{p,q}` tiling: regular `p`-gons, `q` meeting at
each vertex. The app starts with one polygon centred at the origin and
repeatedly **reflects it across its geodesic edges**. A reflection is an
inversion in the circle through the edge that is orthogonal to the unit
circle. The generated patch is a complete combinatorial ball of cells (up to a
preset depth), so the boundary is balanced rather than cut off arbitrarily.

Geodesics in the Poincaré disk are circular arcs orthogonal to the boundary
(or diameters). The renderer draws every wall and cell edge as such an arc.
The central polygon's size comes from hyperbolic right-triangle identities:

```text
cosh(centre-to-edge) = cos(π/q) / sin(π/p)
cosh(circumradius)    = cot(π/p) · cot(π/q)
```

### Camera

A disk-preserving Möbius map has the form

```text
M(z) = (u z + v) / (conj(v) z + conj(u)),   |u|² - |v|² = 1.
```

Moving to a cell applies a translation `T_p(z) = (z-p)/(1-conj(p)z)` that sends
the new cell's centre to zero. The animation interpolates along the hyperbolic
geodesic, so each intermediate frame is also an isometry. The camera is
composed and renormalised after every move; if floating point ever loses
precision, it falls back to the canonical camera for the current cell.

### Maze and lanterns

The tiling graph is turned into a **perfect maze** (a spanning tree) with
randomised Prim growth. Prim was chosen over a recursive backtracker because it
keeps many short branches alive: paths from the start stay short and the three
lanterns can be spread out without a 200-step forced march.

The start cell is given exactly one doorway by growing the tree from one
neighbour only. Lanterns are usually chosen 5–18 tree steps from the start,
maximising the minimum distance between them, so the hunt is short but spread
across branches.

## Tests

```sh
node test.js
# or, if you prefer npm:
npm test
```

No packages are required. The suite checks:

- reflection involutions and disk invariance for all presets;
- central polygon edge-midpoint geometry;
- generated patch size, vertex containment and symmetric adjacency;
- perfect-maze property, connectivity and parent paths;
- both DFS and Prim mazes, including the single-door start used by the app;
- lantern placement;
- Möbius camera maps the current cell centre to the origin;
- animated move endpoints.

Current result:

```text
OK: 23880 checks passed
```

The browser app was also exercised through a headless Chromium session: moves
in every tiling, a 400-move stress run, a full three-lantern run, the win/about
cards, a 390×844 mobile viewport and the `file://` path. The screenshot in this
repository comes from that run.

## Project layout

```text
index.html      page, HUD and dialogs
style.css       layout and typography
hyperbolic.js   tiling, reflections, Möbius maps, mazes, lanterns (browser + Node)
app.js          canvas rendering, input, camera animation, UI state
test.js         headless geometry/maze/camera checks
package.json    npm metadata and the `npm test` shortcut
screenshot.png  captured game view
JOURNAL.md      build log, decisions and time stamps
LICENSE         MIT
```

`window.HyperbolicLabyrinth` exposes the live state and a few functions for
console tinkering. It is a debug surface, not a stable API.

## Status and limits

Working:

- four hyperbolic universes, generated by reflection;
- smooth isometric re-centring with a guarded fallback;
- click/touch movement, hover affordance and keyboard-accessible buttons;
- perfect maze, golden path thread, three lanterns and beacons, win state;
- deep links with reproducible seeds;
- reduced-motion support;
- direct `file://` operation and GitHub Pages hosting.

Not implemented / known limits:

- the playable patch is finite (about 440–620 cells), not an infinite tiling;
- no save/resume, score history, sound, pinch zoom, minimap or keyboard cell
  navigation;
- the seed can only be set through the URL, not from the UI;
- the far rim is deliberately faded because the outermost cells are tiny and
  visually noisy;
- a Möbius map can send a very distant cell centre close to the numerical
  boundary; non-finite render values are skipped rather than crashing, and the
  camera has a canonical fallback. This is a low-probability edge case, tested
  over several hundred moves;
- Canvas 2D is the only renderer, so very large patches would need culling or a
  different backend.

## Browser support

Modern evergreen browsers with Canvas 2D, `Path2D`, pointer events and
`requestAnimationFrame`: recent Chrome, Edge, Firefox and Safari. There is no
transpilation or polyfill layer.

## License

MIT © 2026 [dimassaa](https://github.com/dimassaa). See [LICENSE](LICENSE).

The code is original. No third-party libraries, fonts, images or data are
bundled; `screenshot.png` is a capture of this program.

## References

The mathematics is standard and was implemented from first principles:

- [Poincaré disk model](https://en.wikipedia.org/wiki/Poincar%C3%A9_disk_model)
- [Uniform tilings in the hyperbolic plane](https://en.wikipedia.org/wiki/Uniform_tilings_in_hyperbolic_plane)
- [Hyperbolic geometry](https://en.wikipedia.org/wiki/Hyperbolic_geometry)
- [Möbius transformation](https://en.wikipedia.org/wiki/M%C3%B6bius_transformation)
- [Prim's algorithm](https://en.wikipedia.org/wiki/Prim%27s_algorithm)

Wikipedia prose is CC BY-SA; no prose, tables or images were copied, only
standard mathematical facts and formulas.

The build chronology, design decisions and honest list of unfinished items are
in [JOURNAL.md](JOURNAL.md).

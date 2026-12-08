/*
 * Hyperbolic Labyrinth - browser front end.
 * Rendering and input only; all geometry lives in hyperbolic.js.
 */
(function () {
  'use strict';

  const H = window.Hyperbolic;
  const TAU = Math.PI * 2;

  // Depth chosen per tiling so the generated patch is a complete ball of
  // cells (balanced boundary) at a comfortable size for a one-hour build.
  const PRESETS = {
    '4,5': { p: 4, q: 5, maxDepth: 6 }, // 597 cells
    '5,4': { p: 5, q: 4, maxDepth: 5 }, // 441 cells
    '3,7': { p: 3, q: 7, maxDepth: 9 }, // 472 cells
    '7,3': { p: 7, q: 3, maxDepth: 5 }, // 617 cells
  };
  const MOVE_MS = 420;
  const BURST_MS = 900;
  const REDUCE_MOTION =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MOVE_DURATION = REDUCE_MOTION ? 1 : MOVE_MS;

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const els = {
    subtitle: document.getElementById('subtitle'),
    lanterns: document.getElementById('lanterns'),
    steps: document.getElementById('steps'),
    hint: document.getElementById('hint'),
    newMaze: document.getElementById('new-maze'),
    win: document.getElementById('win'),
    winStats: document.getElementById('win-stats'),
    winNew: document.getElementById('win-new'),
    winClose: document.getElementById('win-close'),
    about: document.getElementById('about'),
    aboutOpen: document.getElementById('about-open'),
    aboutClose: document.getElementById('about-close'),
  };
  const universeButtons = Array.from(document.querySelectorAll('.universes button'));

  let W = 0;
  let Hgt = 0;
  let CX = 0;
  let CY = 0;
  let R = 1;
  let DPR = 1;

  const state = {
    p: 4,
    q: 5,
    seed: 0,
    tiling: null,
    maze: null,
    lanterns: [],
    lanternSet: new Set(),
    collected: new Set(),
    visited: new Set(),
    path: [],
    cur: 0,
    camera: H.mobiusIdentity(),
    anim: null,
    hover: -1,
    pointer: null,
    steps: 0,
    won: false,
    burst: null,
    winTimer: 0,
    cameraFallbacks: 0,
    moveAborts: 0,
  };

  // --- utilities -----------------------------------------------------------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seedFromNow() {
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }

  function seedLabel(seed) {
    return seed.toString(36).toUpperCase().padStart(7, '0');
  }

  function readQuery() {
    const params = new URLSearchParams(window.location.search);
    const p = parseInt(params.get('p'), 10);
    const q = parseInt(params.get('q'), 10);
    const rawSeed = params.get('seed');
    let seed = null;
    if (rawSeed) {
      const n = parseInt(rawSeed, 36);
      if (Number.isFinite(n)) seed = n >>> 0;
    }
    return { p, q, seed };
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    Hgt = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(Hgt * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = Hgt + 'px';
    CX = W / 2;
    CY = Hgt / 2;
    R = Math.min(W, Hgt) * 0.455;
  }

  function unitFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    return H.c((e.clientX - rect.left - CX) / R, (e.clientY - rect.top - CY) / R);
  }

  function screen(z) {
    return { x: CX + z.x * R, y: CY + z.y * R };
  }

  function finitePoint(p) {
    return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
  }

  function validCamera(cam) {
    if (!cam || !finitePoint(cam.u) || !finitePoint(cam.v)) return false;
    const det = H.cabs2(cam.u) - H.cabs2(cam.v);
    return Number.isFinite(det) && Math.abs(det - 1) < 1e-6;
  }

  // --- labyrinth state -----------------------------------------------------
  function newLabyrinth(p, q, seed) {
    const preset = PRESETS[p + ',' + q] || PRESETS['4,5'];
    state.p = preset.p;
    state.q = preset.q;
    state.seed = seed >>> 0;
    state.tiling = H.generateTiling(state.p, state.q, {
      maxTiles: 2000,
      maxDepth: preset.maxDepth,
    });
    state.maze = H.carveMazePrim(
      state.tiling,
      mulberry32(state.seed ^ (state.p * 73856093) ^ (state.q * 19349663)),
      { singleExitStart: true }
    );
    state.lanterns = H.pickLanterns(state.tiling, state.maze);
    state.lanternSet = new Set(state.lanterns);
    state.collected = new Set();
    state.visited = new Set([0]);
    state.path = H.pathTo(state.maze.parent, 0);
    state.cur = 0;
    state.camera = H.mobiusIdentity();
    state.anim = null;
    state.hover = -1;
    state.steps = 0;
    state.won = false;
    state.burst = null;
    state.cameraFallbacks = 0;
    state.moveAborts = 0;
    clearTimeout(state.winTimer);
    els.win.classList.add('hidden');
    els.about.classList.add('hidden');
    if (els.hint) els.hint.classList.remove('faded');
    updateHud();
    updateUniverseButtons();
  }

  function updateHud() {
    const seed = seedLabel(state.seed);
    els.subtitle.textContent = `{${state.p},${state.q}} · ${state.tiling.tiles.length} cells · seed ${seed}`;
    els.lanterns.innerHTML = state.lanterns
      .map((idx) => {
        const lit = state.collected.has(idx);
        return `<span class="${lit ? 'lit' : ''}">${lit ? '◆' : '◇'}</span>`;
      })
      .join(' ');
    els.steps.textContent = String(state.steps);
  }

  function updateUniverseButtons() {
    for (const b of universeButtons) {
      const active = Number(b.dataset.p) === state.p && Number(b.dataset.q) === state.q;
      b.classList.toggle('active', active);
    }
  }

  function isOpenNeighbor(target) {
    if (target < 0 || target === state.cur) return false;
    const { neighbors } = state.tiling;
    const key = H.edgeKey(state.cur, target);
    if (!state.maze.open.has(key)) return false;
    for (let k = 0; k < state.p; k++) {
      if (neighbors[state.cur][k] === target) return true;
    }
    return false;
  }

  function nearestTile(world) {
    const tiles = state.tiling.tiles;
    let best = -1;
    let bestQ = Infinity;
    for (let i = 0; i < tiles.length; i++) {
      const c = tiles[i].center;
      const num = H.cabs2(H.csub(world, c));
      const den = H.cabs2(H.csub(H.c(1, 0), H.cmul(H.cconj(c), world)));
      const q = num / den;
      if (Number.isFinite(q) && q < bestQ) {
        bestQ = q;
        best = i;
      }
    }
    return best;
  }

  function startMove(target) {
    if (state.anim || state.won) return;
    if (!validCamera(state.camera)) state.camera = H.cameraFor(state.tiling, state.cur);
    const pView = H.mobiusApply(state.camera, state.tiling.tiles[target].center);
    if (!finitePoint(pView)) {
      state.moveAborts++;
      return;
    }
    state.anim = {
      base: state.camera,
      pView,
      target,
      t0: performance.now(),
      dur: MOVE_DURATION,
    };
    state.hover = -1;
    canvas.style.cursor = 'crosshair';
    if (els.hint) els.hint.classList.add('faded');
  }

  function finishMove(now) {
    const a = state.anim;
    state.anim = null;
    state.cur = a.target;
    const composed = H.mobiusCompose(H.mobiusTranslate(a.pView), a.base);
    // A Möbius map near the ideal boundary can lose precision after a long
    // sequence of moves. Falling back to the canonical camera for the cell
    // keeps the game playable instead of corrupting every later frame.
    if (validCamera(composed)) {
      state.camera = composed;
    } else {
      state.camera = H.cameraFor(state.tiling, state.cur);
      state.cameraFallbacks++;
    }
    state.steps++;
    state.visited.add(a.target);

    if (state.lanternSet.has(a.target) && !state.collected.has(a.target)) {
      state.collected.add(a.target);
      state.burst = { t0: now };
      if (state.collected.size === state.lanterns.length) {
        clearTimeout(state.winTimer);
        state.winTimer = setTimeout(showWin, 850);
      }
    }

    state.path = H.pathTo(state.maze.parent, state.cur);
    updateHud();
    updateHover();
  }

  function cameraNow(now) {
    if (!state.anim) return state.camera;
    const a = state.anim;
    const t = Math.min(1, (now - a.t0) / a.dur);
    const e = t * t * (3 - 2 * t);
    if (t >= 1) {
      finishMove(now);
      return state.camera;
    }
    const cam = H.partialMoveCamera(a.base, a.pView, e);
    if (!validCamera(cam)) {
      // Do not strand the player between cells: complete the move and let
      // finishMove fall back to the canonical camera for the target.
      finishMove(now);
      return state.camera;
    }
    return cam;
  }

  // --- drawing -------------------------------------------------------------
  /*
   * Append the Poincare-disk geodesic from a to b to a Path2D. The current
   * path point is assumed to be a (after moveTo). Canvas arcs are drawn in
   * screen space; the disk itself is a circle, so orthogonality is preserved
   * by the uniform scale.
   */
  function appendArc(path, a, b) {
    if (!finitePoint(a) || !finitePoint(b)) return;
    const g = H.geodesicCircle(a, b);
    if (!g || g.r > 1e6) {
      path.lineTo(CX + b.x * R, CY + b.y * R);
      return;
    }
    const a1 = Math.atan2(a.y - g.y, a.x - g.x);
    const a2 = Math.atan2(b.y - g.y, b.x - g.x);
    let d = a2 - a1;
    while (d < 0) d += TAU;
    while (d >= TAU) d -= TAU;
    const mx = g.x + g.r * Math.cos(a1 + d / 2);
    const my = g.y + g.r * Math.sin(a1 + d / 2);
    const inside = mx * mx + my * my <= 1;
    const sx = CX + g.x * R;
    const sy = CY + g.y * R;
    const sr = g.r * R;
    if (inside) path.arc(sx, sy, sr, a1, a1 + d, false);
    else path.arc(sx, sy, sr, a1, a2, true);
  }

  function addSegment(path, cam, a, b) {
    const wa = H.mobiusApply(cam, a);
    const wb = H.mobiusApply(cam, b);
    if (!finitePoint(wa) || !finitePoint(wb)) return;
    path.moveTo(CX + wa.x * R, CY + wa.y * R);
    appendArc(path, wa, wb);
  }

  function tilePath(cam, tile) {
    const path = new Path2D();
    const n = tile.verts.length;
    let prev = null;
    for (let k = 0; k <= n; k++) {
      const v = H.mobiusApply(cam, tile.verts[k % n]);
      if (!finitePoint(v)) return null;
      if (k === 0) path.moveTo(CX + v.x * R, CY + v.y * R);
      else appendArc(path, prev, v);
      prev = v;
    }
    path.closePath();
    return path;
  }

  function draw(cam, now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, Hgt);

    const bg = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(W, Hgt) * 0.72);
    bg.addColorStop(0, '#0b1228');
    bg.addColorStop(0.5, '#050711');
    bg.addColorStop(1, '#020309');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, Hgt);

    const { tiles, neighbors } = state.tiling;
    const { open } = state.maze;

    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, TAU);
    ctx.clip();

    const disk = ctx.createRadialGradient(CX, CY, 0, CX, CY, R);
    disk.addColorStop(0, 'rgba(24, 38, 78, 0.34)');
    disk.addColorStop(0.7, 'rgba(10, 18, 40, 0.28)');
    disk.addColorStop(1, 'rgba(6, 10, 24, 0.55)');
    ctx.fillStyle = disk;
    ctx.fillRect(CX - R, CY - R, 2 * R, 2 * R);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Faint full tiling: the hyperbolic fabric behind the maze.
    const web = new Path2D();
    for (let i = 0; i < tiles.length; i++) {
      for (let k = 0; k < state.p; k++) {
        const j = neighbors[i][k];
        if (j >= 0 && j < i) continue;
        addSegment(web, cam, tiles[i].verts[k], tiles[i].verts[(k + 1) % state.p]);
      }
    }
    ctx.strokeStyle = 'rgba(105, 170, 255, 0.065)';
    ctx.lineWidth = 0.75;
    ctx.stroke(web);

    // Visited cells.
    ctx.fillStyle = 'rgba(80, 190, 255, 0.035)';
    for (const i of state.visited) {
      if (i === state.cur) continue;
      const path = tilePath(cam, tiles[i]);
      if (path) ctx.fill(path);
    }

    // The unique tree path from the start to the player: a golden thread.
    if (state.path.length > 1) {
      const thread = new Path2D();
      for (let k = 1; k < state.path.length; k++) {
        addSegment(
          thread,
          cam,
          tiles[state.path[k - 1]].center,
          tiles[state.path[k]].center
        );
      }
      ctx.strokeStyle = 'rgba(255, 170, 80, 0.12)';
      ctx.lineWidth = 7;
      ctx.stroke(thread);
      ctx.strokeStyle = 'rgba(255, 205, 135, 0.62)';
      ctx.lineWidth = 1.25;
      ctx.stroke(thread);
    }

    // Maze walls, drawn once per shared edge.
    const walls = new Path2D();
    for (let i = 0; i < tiles.length; i++) {
      for (let k = 0; k < state.p; k++) {
        const j = neighbors[i][k];
        if (j >= 0 && i > j) continue;
        if (j >= 0 && open.has(H.edgeKey(i, j))) continue;
        addSegment(walls, cam, tiles[i].verts[k], tiles[i].verts[(k + 1) % state.p]);
      }
    }
    const wallGrad = ctx.createLinearGradient(0, 0, W, Hgt);
    wallGrad.addColorStop(0, '#65e6ff');
    wallGrad.addColorStop(0.55, '#9d93ff');
    wallGrad.addColorStop(1, '#ffb45e');
    ctx.strokeStyle = 'rgba(110, 210, 255, 0.14)';
    ctx.lineWidth = 6;
    ctx.stroke(walls);
    ctx.strokeStyle = wallGrad;
    ctx.lineWidth = 1.45;
    ctx.globalAlpha = 0.92;
    ctx.stroke(walls);
    ctx.globalAlpha = 1;

    // Open neighbours get a whisper of light. On touch there is no hover, so
    // this is the only affordance showing which doorways are usable.
    ctx.fillStyle = 'rgba(111, 230, 255, 0.024)';
    for (let k = 0; k < state.p; k++) {
      const j = neighbors[state.cur][k];
      if (j >= 0 && open.has(H.edgeKey(state.cur, j))) {
        const path = tilePath(cam, tiles[j]);
        if (path) ctx.fill(path);
      }
    }

    // Current cell glow. No outline: open edges must read as openings, and
    // the filled glow already marks the cell.
    const cur = tiles[state.cur];
    const curPath = tilePath(cam, cur);
    const glow = ctx.createRadialGradient(CX, CY, 0, CX, CY, R * 0.28);
    glow.addColorStop(0, 'rgba(255, 180, 94, 0.16)');
    glow.addColorStop(0.65, 'rgba(255, 160, 70, 0.05)');
    glow.addColorStop(1, 'rgba(255, 150, 60, 0)');
    ctx.fillStyle = glow;
    if (curPath) ctx.fill(curPath);

    // Hovered open neighbour.
    if (state.hover >= 0 && state.hover !== state.cur) {
      const hp = tilePath(cam, tiles[state.hover]);
      const hc = screen(H.mobiusApply(cam, tiles[state.hover].center));
      if (hp && finitePoint(hc)) {
        const hg = ctx.createRadialGradient(hc.x, hc.y, 0, hc.x, hc.y, R * 0.13);
        hg.addColorStop(0, 'rgba(111, 230, 255, 0.2)');
        hg.addColorStop(1, 'rgba(111, 230, 255, 0)');
        ctx.fillStyle = hg;
        ctx.fill(hp);
        ctx.strokeStyle = 'rgba(150, 240, 255, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.stroke(hp);
      }
    }

    // Soft rim: the outermost cells are tiny and would otherwise read as
    // visual noise. The maze fades into the dark; lanterns are drawn after
    // the fade so a distant light still shows.
    const fade = ctx.createRadialGradient(CX, CY, R * 0.72, CX, CY, R);
    fade.addColorStop(0, 'rgba(2, 3, 9, 0)');
    fade.addColorStop(0.72, 'rgba(2, 3, 9, 0.16)');
    fade.addColorStop(1, 'rgba(2, 3, 9, 0.94)');
    ctx.fillStyle = fade;
    ctx.fillRect(CX - R, CY - R, 2 * R, 2 * R);

    // Lanterns.
    for (let n = 0; n < state.lanterns.length; n++) {
      const idx = state.lanterns[n];
      if (state.collected.has(idx)) continue;
      const w = H.mobiusApply(cam, tiles[idx].center);
      if (!finitePoint(w)) continue;
      const s = screen(w);
      const scale = Math.max(0, 1 - H.cabs2(w));
      const rad = Math.max(2.2, 8.5 * scale);
      const pulse = 0.82 + 0.18 * Math.sin(now * 0.004 + n * 2.1);
      const halo = rad * (4.0 + 0.5 * pulse);
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, halo);
      g.addColorStop(0, 'rgba(255, 245, 210, 1)');
      g.addColorStop(0.16, 'rgba(255, 196, 110, 0.95)');
      g.addColorStop(0.48, 'rgba(255, 150, 55, 0.22)');
      g.addColorStop(1, 'rgba(255, 140, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, halo, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff2cd';
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(1.4, rad * 0.55), 0, TAU);
      ctx.fill();
    }

    // Player at the origin of the current cell.
    const pr = R * 0.036;
    const pg = ctx.createRadialGradient(CX, CY, 0, CX, CY, pr);
    pg.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    pg.addColorStop(0.22, 'rgba(255, 225, 175, 0.7)');
    pg.addColorStop(0.6, 'rgba(255, 180, 90, 0.15)');
    pg.addColorStop(1, 'rgba(255, 170, 80, 0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(CX, CY, pr, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff8e8';
    ctx.beginPath();
    ctx.arc(CX, CY, 1.7, 0, TAU);
    ctx.fill();

    // Collection burst.
    if (state.burst) {
      const age = now - state.burst.t0;
      if (age > BURST_MS) state.burst = null;
      else {
        const t = age / BURST_MS;
        for (let r = 0; r < 3; r++) {
          const rr = R * (0.045 + t * 0.3) + r * R * 0.018;
          ctx.strokeStyle = `rgba(255, 205, 130, ${(1 - t) * (0.42 / (r + 1))})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(CX, CY, rr, 0, TAU);
          ctx.stroke();
        }
      }
    }

    ctx.restore();

    // Disk rim.
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, TAU);
    ctx.strokeStyle = 'rgba(115, 185, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Beacons: a distant lantern's direction on the horizon. This is a
    // direction, not a route: the maze wall may still stand in the way.
    for (const idx of state.lanterns) {
      if (state.collected.has(idx)) continue;
      const w = H.mobiusApply(cam, tiles[idx].center);
      if (!finitePoint(w) || H.cabs2(w) < 1e-10) continue;
      const angle = Math.atan2(w.y, w.x);
      ctx.strokeStyle = 'rgba(255, 190, 100, 0.16)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(CX, CY, R * 0.985, angle - 0.022, angle + 0.022);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 210, 140, 0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(CX, CY, R * 0.985, angle - 0.016, angle + 0.016);
      ctx.stroke();
    }
  }

  // --- interaction ---------------------------------------------------------
  function updateHover() {
    if (state.anim || state.won || !state.pointer || H.cabs2(state.pointer) >= 1) {
      state.hover = -1;
      canvas.style.cursor = 'crosshair';
      return;
    }
    const world = H.mobiusInverseApply(state.camera, state.pointer);
    const target = nearestTile(world);
    state.hover = isOpenNeighbor(target) ? target : -1;
    canvas.style.cursor = state.hover >= 0 ? 'pointer' : 'crosshair';
  }

  function onPointerMove(e) {
    state.pointer = unitFromEvent(e);
    updateHover();
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    const z = unitFromEvent(e);
    if (H.cabs2(z) >= 1) return;
    if (state.anim) return;
    const world = H.mobiusInverseApply(state.camera, z);
    const target = nearestTile(world);
    if (isOpenNeighbor(target)) startMove(target);
  }

  function onPointerLeave() {
    state.pointer = null;
    state.hover = -1;
    canvas.style.cursor = 'crosshair';
  }

  function showWin() {
    if (state.collected.size !== state.lanterns.length) return;
    state.won = true;
    state.hover = -1;
    canvas.style.cursor = 'crosshair';
    els.winStats.textContent =
      `Three lanterns, ${state.steps} steps, ${state.visited.size} of ` +
      `${state.tiling.tiles.length} cells seen. Seed ${seedLabel(state.seed)}.`;
    els.win.classList.remove('hidden');
  }

  function hideWin(keepWandering) {
    clearTimeout(state.winTimer);
    els.win.classList.add('hidden');
    if (keepWandering) state.won = false;
  }

  // --- boot ----------------------------------------------------------------
  function init() {
    resize();
    window.addEventListener('resize', resize);

    const query = readQuery();
    let p = 4;
    let q = 5;
    if (PRESETS[query.p + ',' + query.q]) {
      p = query.p;
      q = query.q;
    }
    const seed = query.seed !== null ? query.seed : seedFromNow();
    newLabyrinth(p, q, seed);

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerleave', onPointerLeave);

    els.newMaze.addEventListener('click', () => {
      newLabyrinth(state.p, state.q, seedFromNow());
    });
    els.winNew.addEventListener('click', () => {
      newLabyrinth(state.p, state.q, seedFromNow());
    });
    els.winClose.addEventListener('click', () => hideWin(true));
    els.aboutOpen.addEventListener('click', () => els.about.classList.remove('hidden'));
    els.aboutClose.addEventListener('click', () => els.about.classList.add('hidden'));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        els.about.classList.add('hidden');
        // Use hideWin so leaving the win card also unblocks movement.
        hideWin(true);
      }
    });

    for (const b of universeButtons) {
      b.addEventListener('click', () => {
        newLabyrinth(Number(b.dataset.p), Number(b.dataset.q), seedFromNow());
      });
    }

    // The scene animates continuously: lantern pulse, collection rings and
    // camera moves all need a frame clock. One loop keeps the code simple.
    function frame(now) {
      // Schedule first: a single bad frame must not kill the animation loop.
      requestAnimationFrame(frame);
      const cam = cameraNow(now);
      draw(cam, now);
    }
    requestAnimationFrame(frame);
  }

  // Small debug surface: useful from the console and from browser tests.
  window.HyperbolicLabyrinth = {
    state,
    newLabyrinth,
    startMove,
    cameraNow,
    showWin,
    hideWin,
    nearestTile,
    isOpenNeighbor,
  };

  init();
})();

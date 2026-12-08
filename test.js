/* Headless checks for the hyperbolic tiling, maze and camera math. */
'use strict';

const H = require('./hyperbolic.js');

let checks = 0;
function ok(cond, message) {
  checks++;
  if (!cond) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}
function close(a, b, eps, message) {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  ok(d < (eps || 1e-8), `${message} (distance ${d.toExponential(3)})`);
}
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

// --- geometry --------------------------------------------------------------
for (const [p, q] of [[4, 5], [5, 4], [3, 7], [7, 3]]) {
  const geom = H.polygonGeometry(p, q);
  ok(geom.rv > 0 && geom.rv < 1, `{${p},${q}} circumradius inside disk`);
  ok(geom.m > 0 && geom.m < geom.rv, `{${p},${q}} edge midpoint inside polygon`);

  const central = H.centralPolygon(geom);
  ok(central.length === p, `{${p},${q}} has ${p} vertices`);

  // Reflection must be an involution and keep the disk invariant.
  const x = H.c(0.13, -0.27);
  const a = central[0];
  const b = central[1];
  close(H.reflect(H.reflect(x, a, b), a, b), x, 1e-10, `{${p},${q}} reflection involution`);
  ok(H.cabs2(H.reflect(x, a, b)) < 1, `{${p},${q}} reflection stays in disk`);

  // Edge midpoint of the central polygon must sit at radius m.
  const mid = H.c(0, 0);
  const g = H.geodesicCircle(a, b);
  if (g) {
    const dx = -g.x;
    const dy = -g.y;
    const len = Math.hypot(dx, dy);
    const arcMid = H.c(g.x + (dx / len) * g.r, g.y + (dy / len) * g.r);
    close(arcMid, H.c(0, 0), 1, 'sanity');
    if (Math.abs(a.x - b.x) < 1e-12) {
      // Top edge midpoint lies on the y axis.
      close(H.c(0, arcMid.y), H.c(0, geom.m), 2e-3, `{${p},${q}} edge midpoint radius`);
    }
  }
}

// --- tiling + adjacency ----------------------------------------------------
for (const [p, q] of [[4, 5], [5, 4], [3, 7]]) {
  const tiling = H.generateTiling(p, q, { maxTiles: 520, maxDepth: 14 });
  const { tiles, neighbors } = tiling;
  ok(tiles.length > 250, `{${p},${q}} generated enough tiles (${tiles.length})`);
  ok(tiles.length <= 520, `{${p},${q}} respects cap`);
  for (let i = 0; i < tiles.length; i++) {
    ok(H.cabs2(tiles[i].center) < 1 - 1e-12, `{${p},${q}} centre ${i} inside disk`);
    ok(tiles[i].verts.length === p, `{${p},${q}} tile ${i} vertex count`);
    for (const v of tiles[i].verts) {
      ok(H.cabs2(v) < 1 + 1e-9, `{${p},${q}} vertex inside disk`);
    }
    for (let k = 0; k < p; k++) {
      const j = neighbors[i][k];
      if (j < 0) continue;
      ok(j >= 0 && j < tiles.length && j !== i, `{${p},${q}} neighbour range`);
      let reverse = false;
      for (let k2 = 0; k2 < p; k2++) if (neighbors[j][k2] === i) reverse = true;
      ok(reverse, `{${p},${q}} adjacency symmetric ${i}<->${j}`);
    }
  }

  for (const [name, carve] of [
    ['dfs', H.carveMaze],
    ['prim', H.carveMazePrim],
  ]) {
    const rng = mulberry32(12345 + p * 100 + q + name.length);
    const maze = carve(tiling, rng);
    const label = `{${p},${q}} ${name}`;
    ok(maze.open.size === tiles.length - 1, `${label} maze is a tree`);
    ok(maze.parent.filter((x) => x >= 0).length === tiles.length - 1, `${label} parent count`);
    for (let i = 0; i < tiles.length; i++) {
      const path = H.pathTo(maze.parent, i);
      ok(path.length > 0 && path[0] === 0, `${label} path starts at root`);
      ok(path[path.length - 1] === i, `${label} path ends at target`);
    }
    const dist = H.bfsDistances(tiling, maze, 0);
    ok(dist.every((d) => d >= 0), `${label} every tile reachable`);

    const lanterns = H.pickLanterns(tiling, maze);
    ok(lanterns.length === 3, `${label} three lanterns`);
    ok(new Set(lanterns).size === 3, `${label} lanterns distinct`);
    for (const i of lanterns) ok(dist[i] > 0, `${label} lantern not at start`);
  }

  // The app uses Prim with a single doorway on the start cell.
  const singleRng = mulberry32(999 + p * 100 + q);
  const single = H.carveMazePrim(tiling, singleRng, { singleExitStart: true });
  ok(single.open.size === tiles.length - 1, `{${p},${q}} single-exit maze is a tree`);
  const singleDist = H.bfsDistances(tiling, single, 0);
  ok(singleDist.every((d) => d >= 0), `{${p},${q}} single-exit every tile reachable`);
  let startDegree = 0;
  for (let k = 0; k < p; k++) {
    const j = neighbors[0][k];
    if (j >= 0 && single.open.has(H.edgeKey(0, j))) startDegree++;
  }
  ok(startDegree === 1, `{${p},${q}} start cell has exactly one doorway`);

  // Camera: after a move, the new cell must be exactly at the origin.
  for (let i = 1; i < Math.min(12, tiles.length); i++) {
    const cam = H.cameraFor(tiling, i);
    close(H.mobiusApply(cam, tiles[i].center), H.c(0, 0), 1e-9, `{${p},${q}} camera centre`);
    close(H.mobiusInverseApply(cam, H.c(0, 0)), tiles[i].center, 1e-9, `{${p},${q}} camera inverse`);
    ok(H.cabs2(H.mobiusApply(cam, tiles[0].center)) < 1, `{${p},${q}} camera keeps disk`);
  }

  // Animated move: at t=1 the moving camera composes to the final camera.
  const startCam = H.cameraFor(tiling, 0);
  const j = neighbors[0].find((x) => x >= 0);
  const targetInView = H.mobiusApply(startCam, tiles[j].center);
  const endCam = H.partialMoveCamera(startCam, targetInView, 1);
  close(H.mobiusApply(endCam, tiles[j].center), H.c(0, 0), 1e-8, `{${p},${q}} animated move lands`);
  const startCam2 = H.partialMoveCamera(startCam, targetInView, 0);
  close(H.mobiusApply(startCam2, tiles[j].center), targetInView, 1e-8, `{${p},${q}} animated move starts`);
}

console.log(`OK: ${checks} checks passed`);

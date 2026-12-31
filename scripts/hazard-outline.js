// hazard-outline.js -- the edge of one hazard area as the game's own map draws it (#460), for scripts/places-from-export.js. An area is circles and
// turned boxes, joined by the game's area material: each shape is a signed distance, joined in the asset's order (circles first, then boxes) by its
// cheaper smooth union, and the area is where that distance is under a margin. Circles and boxes of one area only; areas are never joined to each
// other. The edge is found by marching squares and then simplified. No dependencies.

// Margin and BoxesRoundness are the material's settings. The join's reach is not read from the game's files: it is a fit against its map.
export const GAME = Object.freeze({ margin: 1000, roundness: 4000, smooth: 6000 });

const CELL = 250; // the sampling step, world units (cm)
const TOLERANCE = 100; // how far the simplified edge may lie from the sampled one
const ROUND = 10; // coordinates are written to this
const BLOCK = 8; // cells a side of a block that is passed over when the edge cannot reach it
const MAX_SAMPLES = 40_000_000;

const smoothUnion = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

// The joined distance of an area's shapes at a point. A circle is [x, y, radius]; a box is [x, y, width, height, yaw]: the whole sides, yaw in degrees.
export function joinedDistance(circles, boxes) {
  const turned = boxes.map(([x, y, w, h, yaw]) => {
    const a = (yaw * Math.PI) / 180;
    return [x, y, w / 2, h / 2, Math.cos(a), Math.sin(a)];
  });
  return (px, py) => {
    let d = Infinity;
    for (const [x, y, r] of circles) d = smoothUnion(d, Math.hypot(px - x, py - y) - r, GAME.smooth);
    for (const [x, y, hw, hh, cos, sin] of turned) {
      const qx = Math.abs((px - x) * cos + (py - y) * sin) - hw;
      const qy = Math.abs(-(px - x) * sin + (py - y) * cos) - hh;
      d = smoothUnion(d, Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - GAME.roundness, GAME.smooth);
    }
    return d;
  };
}

// A rectangle that holds the whole area, on the sampling grid.
function boundsOf(circles, boxes, cell) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x, y, rx, ry) => { minX = Math.min(minX, x - rx); minY = Math.min(minY, y - ry); maxX = Math.max(maxX, x + rx); maxY = Math.max(maxY, y + ry); };
  for (const [x, y, r] of circles) take(x, y, r, r);
  for (const [x, y, w, h] of boxes) { const reach = Math.hypot(w, h) / 2 + GAME.roundness; take(x, y, reach, reach); }
  const pad = GAME.margin + GAME.smooth + cell; // the join can reach further than any one shape, by less than its own reach
  const down = (v) => Math.floor((v - pad) / cell) * cell;
  const up = (v) => Math.ceil((v + pad) / cell) * cell;
  return [down(minX), down(minY), up(maxX), up(maxY)];
}

// distance - margin on the grid: negative inside. The joined distance changes no faster than the point moves, so a block whose middle is further from
// the edge than its corners are from its middle has no edge in it, and is not sampled.
function sample(f, [minX, minY, maxX, maxY], cell) {
  const nx = Math.round((maxX - minX) / cell) + 1;
  const ny = Math.round((maxY - minY) / cell) + 1;
  if (!(nx * ny <= MAX_SAMPLES)) throw new RangeError("an area is too large to outline");
  const values = new Float64Array(nx * ny).fill(NaN);
  const passed = [];
  for (let bj = 0; bj < ny - 1; bj += BLOCK) {
    for (let bi = 0; bi < nx - 1; bi += BLOCK) {
      const ei = Math.min(bi + BLOCK, nx - 1);
      const ej = Math.min(bj + BLOCK, ny - 1);
      const middle = f(minX + ((bi + ei) / 2) * cell, minY + ((bj + ej) / 2) * cell) - GAME.margin;
      if (Math.abs(middle) > (Math.hypot(ei - bi, ej - bj) / 2) * cell + 1) { passed.push([bi, bj, ei, ej, Math.sign(middle)]); continue; }
      for (let j = bj; j <= ej; j += 1) {
        for (let i = bi; i <= ei; i += 1) if (Number.isNaN(values[j * nx + i])) values[j * nx + i] = f(minX + i * cell, minY + j * cell) - GAME.margin;
      }
    }
  }
  for (const [bi, bj, ei, ej, side] of passed) {
    for (let j = bj; j <= ej; j += 1) {
      for (let i = bi; i <= ei; i += 1) if (Number.isNaN(values[j * nx + i])) values[j * nx + i] = side;
    }
  }
  return { values, nx, ny };
}

// The segments of each kind of cell, from side to side with the inside on the left (with y drawn growing upwards). A cell's corners are numbered 1 (low x, low y), 2, 4 and 8, going
// round; its sides are B (between 1 and 2), R, T and L.
const SEGMENTS = [[], ["BL"], ["RB"], ["RL"], ["TR"], null, ["TB"], ["TL"], ["LT"], ["BT"], null, ["RT"], ["LR"], ["BR"], ["LB"], []];
const SADDLE = { 5: { in: ["BR", "TL"], out: ["BL", "TR"] }, 10: { in: ["LB", "RT"], out: ["RB", "LT"] } };

// The closed edges of the sampled area, as lists of points.
function march({ values, nx, ny }, f, [minX, minY], cell) {
  const next = new Map(); // edge of the grid -> the edge the outline goes to from there
  const at = new Map(); // edge of the grid -> the point where the outline crosses it
  const cross = (i, j, upright) => {
    const id = 2 * (j * nx + i) + (upright ? 1 : 0);
    if (!at.has(id)) {
      const a = values[j * nx + i];
      const b = values[(j + (upright ? 1 : 0)) * nx + i + (upright ? 0 : 1)];
      const t = a / (a - b);
      at.set(id, [minX + (i + (upright ? 0 : t)) * cell, minY + (j + (upright ? t : 0)) * cell]);
    }
    return id;
  };
  for (let j = 0; j < ny - 1; j += 1) {
    for (let i = 0; i < nx - 1; i += 1) {
      const o = j * nx + i;
      const kind = (values[o] < 0 ? 1 : 0) | (values[o + 1] < 0 ? 2 : 0) | (values[o + nx + 1] < 0 ? 4 : 0) | (values[o + nx] < 0 ? 8 : 0);
      if (kind === 0 || kind === 15) continue;
      const segments = SEGMENTS[kind] || SADDLE[kind][f(minX + (i + 0.5) * cell, minY + (j + 0.5) * cell) < GAME.margin ? "in" : "out"];
      const side = (s) => (s === "B" ? cross(i, j, false) : s === "T" ? cross(i, j + 1, false) : s === "L" ? cross(i, j, true) : cross(i + 1, j, true));
      for (const [from, to] of segments) next.set(side(from), side(to));
    }
  }
  const rings = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue; // already part of a ring
    const ring = [];
    for (let id = start; next.has(id);) {
      ring.push(at.get(id));
      const to = next.get(id);
      next.delete(id);
      id = to;
    }
    rings.push(ring);
  }
  return rings;
}

const fromSegment = ([px, py], [ax, ay], [bx, by]) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

// Douglas-Peucker on a closed ring, cut at its first point and the point furthest from it.
function simplify(ring, tolerance) {
  const points = [...ring, ring[0]];
  let far = 0;
  let reach = -1;
  ring.forEach(([x, y], i) => { const d = Math.hypot(x - ring[0][0], y - ring[0][1]); if (d > reach) [far, reach] = [i, d]; });
  const keep = new Set([0, far]);
  const spans = [[0, far], [far, points.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop();
    let worst = tolerance;
    let split = -1;
    for (let i = a + 1; i < b; i += 1) {
      const d = fromSegment(points[i], points[a], points[b]);
      if (d > worst) [worst, split] = [d, i];
    }
    if (split < 0) continue;
    keep.add(split);
    spans.push([a, split], [split, b]);
  }
  return [...keep].filter((i) => i < ring.length).sort((a, b) => a - b).map((i) => ring[i]);
}

const doubleArea = (ring) => ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y; }, 0);

// The area's edges: a list of rings, each a flat list x, y, x, y, ... An outer edge goes one way round (positive by the shoelace sum) and the edge of
// a hole the other, so that a nonzero fill leaves the holes open and fills where two areas lie over one another.
export function outlineOf(circles, boxes, { cell = CELL, tolerance = TOLERANCE } = {}) {
  if (!circles.length && !boxes.length) return [];
  const f = joinedDistance(circles, boxes);
  const bounds = boundsOf(circles, boxes, cell);
  const rings = [];
  for (const raw of march(sample(f, bounds, cell), f, bounds, cell)) {
    const points = simplify(raw, tolerance).map(([x, y]) => [Math.round(x / ROUND) * ROUND, Math.round(y / ROUND) * ROUND]);
    const ring = points.filter(([x, y], i) => { const [u, v] = points[(i + 1) % points.length]; return x !== u || y !== v; });
    if (ring.length >= 3 && Math.abs(doubleArea(ring)) >= 2 * cell * cell) rings.push(ring.flat()); // a speck smaller than a sample is dropped
  }
  return rings;
}

// A ring as places.json writes it: the first point, then the step from each point to the next. Short numbers, which compress to about half.
export const toSteps = (ring) => ring.map((v, i) => (i < 2 ? v : v - ring[i - 2]));

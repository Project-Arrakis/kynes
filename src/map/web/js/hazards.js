// hazards.js -- the quicksand, drumsand and radiation areas (#460). Pure: the server reads the places file through it, and the page reads the config
// answer through it and works out what to draw. An area is { kind, circles: [[x, y, radius]], boxes: [[x, y, width, height, yaw]] } in world units;
// width and height are the whole sides, yaw is in degrees, and +y is down the screen. A box is drawn with its corners rounded (CORNER).

import { classifyStatic } from "./names.js";

export const HAZARD_KINDS = Object.freeze(["radiation-low", "radiation-high", "drumsand", "quicksand"]); // bottom to top, as they are drawn
export const AREA_MAPS = Object.freeze(["HaggaBasin", "DeepDesert", "PolarCap"]);
export const AREA_TITLES = Object.freeze({ quicksand: "Quicksand", drumsand: "Drumsand", "radiation-low": "Radiation", "radiation-high": "High radiation" });
export const MAX_AREAS = 5000; // on one map
export const MAX_SHAPES = 20000; // on one map
const MAX_AXIS = 10_000_000;
const MAX_SIZE = 2_000_000;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const within = (v, max) => typeof v === "number" && Math.abs(v) <= max; // false for NaN and for anything that is no number
const size = (v) => within(v, MAX_SIZE) && v > 0;
const isCircle = (c) => Array.isArray(c) && c.length === 3 && within(c[0], MAX_AXIS) && within(c[1], MAX_AXIS) && size(c[2]);
const isBox = (b) => Array.isArray(b) && b.length === 5 && within(b[0], MAX_AXIS) && within(b[1], MAX_AXIS) && size(b[2]) && size(b[3]) && within(b[4], 360);

// { areas: { <map>: [area] } } rebuilt from the listed fields only, or { reason }: one thing that is wrong refuses all of it.
export function readAreaMap(raw) {
  if (!isObject(raw)) return { reason: "not_an_object" };
  const areas = {};
  for (const [key, list] of Object.entries(raw)) {
    if (!AREA_MAPS.includes(key)) return { reason: "unknown_map" };
    if (!Array.isArray(list)) return { reason: "not_a_list" };
    if (list.length > MAX_AREAS) return { reason: "too_many_areas" };
    let shapes = 0;
    const out = [];
    for (const a of list) {
      if (!isObject(a) || !Array.isArray(a.circles) || !Array.isArray(a.boxes)) return { reason: "bad_area" };
      if (!HAZARD_KINDS.includes(a.kind)) return { reason: "bad_kind" };
      shapes += a.circles.length + a.boxes.length;
      if (shapes > MAX_SHAPES) return { reason: "too_many_shapes" };
      if (!a.circles.length && !a.boxes.length) return { reason: "empty_area" };
      if (!a.circles.every(isCircle) || !a.boxes.every(isBox)) return { reason: "bad_shape" };
      out.push({ kind: a.kind, circles: a.circles.map((c) => [...c]), boxes: a.boxes.map((b) => [...b]) });
    }
    areas[key] = out;
  }
  return { areas };
}

const read = new WeakMap(); // config answer -> its areas (or null)

// The areas of one map in a config answer, or null. The same answer gives the same list, so what is built from a list is kept with it.
export function areasOf(config, mapKey) {
  if (!config?.hazardAreas) return null;
  let areas = read.get(config);
  if (areas === undefined) read.set(config, (areas = readAreaMap(config.hazardAreas).areas || null));
  return areas && Object.hasOwn(areas, mapKey) && areas[mapKey].length ? areas[mapKey] : null;
}

// ---- kinds ------------------------------------------------------------------------------------------------------------------------------

// Each kind stands for the dots of one row of the Hazards group, so it is read as such a dot is: the same row, switch, words for the search.
const dot = (subtype, subtypeLabel) => classifyStatic({ id: subtype, type: "hazard", subtype, ...(subtypeLabel ? { subtypeLabel } : {}), x: 0, y: 0 });
const radiation = { item: dot("Hazard_Radiation") };
const LIKE = {
  quicksand: { item: dot("Hazard_Quicksand") },
  drumsand: { item: dot("Hazard_Drumsand", "Drumsand zone") },
  "radiation-low": radiation,
  "radiation-high": radiation
};

// The words each kind's areas are searched by, their own: a dot's words name every hazard (names.js), which would keep all of them drawn.
const WORDS = Object.freeze({
  quicksand: "quicksand hazards zones area danger",
  drumsand: "drumsand hazards zones area danger",
  "radiation-low": "radiation low hazards zones area danger",
  "radiation-high": "high radiation hazards zones area danger"
});

export const areaRowKey = (kind) => LIKE[kind].item.kk;
export function areaShown(kind, off, tokens) {
  return !off.has(areaRowKey(kind)) && tokens.every((t) => WORDS[kind].includes(t));
}

// Row key -> { n: its areas, label }.
export function rowCounts(areas) {
  const rows = new Map();
  for (const { kind } of areas) {
    const { item } = LIKE[kind];
    const row = rows.get(item.kk);
    if (row) row.n += 1;
    else rows.set(item.kk, { n: 1, label: item.kindLabel });
  }
  return rows;
}

// Says whether a place's dot is shown beside these areas: not where areas stand for its kind.
export function dotShownBeside(areas) {
  if (!areas) return () => true;
  const rows = rowCounts(areas);
  return (item) => !rows.has(item.kk);
}

// ---- geometry ---------------------------------------------------------------------------------------------------------------------------

const TAU = Math.PI * 2;
const EPS = 1; // world units (1 cm): a boundary counts as covered when just outside it lies another shape, so two shapes side by side have no line between them

const turn = (yaw) => { const a = (yaw * Math.PI) / 180; return [Math.cos(a), Math.sin(a)]; };

export function boxCorners([x, y, w, h, yaw]) {
  const [cos, sin] = turn(yaw);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const lx = (u * w) / 2;
    const ly = (v * h) / 2;
    return [x + lx * cos - ly * sin, y + lx * sin + ly * cos];
  });
}

// The game shows no sharp rectangle: a box's corners are rounded by this part of its shorter side (compared with the game's own map).
export const CORNER = 0.4;

// What is drawn for these shapes, as circles and sharp boxes: a rounded box is two boxes across one another and a circle in each corner. A corner's
// circle carries, fourth, the shorter side of its box.
export function drawnShapes(circles, boxes) {
  const corners = [];
  const across = [];
  for (const [x, y, w, h, yaw] of boxes) {
    const short = Math.min(w, h);
    const r = CORNER * short;
    const [cos, sin] = turn(yaw);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = u * (w / 2 - r);
      const ly = v * (h / 2 - r);
      corners.push([x + lx * cos - ly * sin, y + lx * sin + ly * cos, r, short]);
    }
    across.push([x, y, w, h - 2 * r, yaw], [x, y, w - 2 * r, h, yaw]);
  }
  return { circles: [...circles, ...corners], boxes: across };
}

// A point in a box's own frame.
function local([x, y, , , yaw], px, py) {
  const [cos, sin] = turn(yaw);
  return [(px - x) * cos + (py - y) * sin, -(px - x) * sin + (py - y) * cos];
}
const inCircle = ([x, y, r], px, py) => (px - x) ** 2 + (py - y) ** 2 <= r * r;
// A point in a box as it is drawn, with its corners rounded.
function inRounded(box, px, py) {
  const [lx, ly] = local(box, px, py);
  const r = CORNER * Math.min(box[2], box[3]);
  const [qx, qy] = [Math.abs(lx) - (box[2] / 2 - r), Math.abs(ly) - (box[3] / 2 - r)];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= r;
}

// The kind drawn on top at a world point, among those `shown(kind)` allows, or null.
export function hazardAt(areas, x, y, shown) {
  for (let i = HAZARD_KINDS.length - 1; i >= 0; i -= 1) {
    const kind = HAZARD_KINDS[i];
    if (!shown(kind)) continue;
    for (const a of areas) if (a.kind === kind && (a.circles.some((c) => inCircle(c, x, y)) || a.boxes.some((b) => inRounded(b, x, y)))) return kind;
  }
  return null;
}

// Intervals are [from, to] pairs. Angles are kept in [0, TAU), one that goes past TAU as two.
function angles(from, to) {
  if (to - from >= TAU) return [[0, TAU]];
  const a = ((from % TAU) + TAU) % TAU;
  const b = a + (to - from);
  return b <= TAU ? [[a, b]] : [[a, TAU], [0, b - TAU]];
}
const overlap = (first, second) => first.flatMap(([a, b]) => second.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([from, to]) => to > from));
// What is left of [0, end] without the covered intervals.
function uncovered(covered, end) {
  covered.sort((a, b) => a[0] - b[0]);
  const free = [];
  let at = 0;
  for (const [from, to] of covered) {
    if (from > at) free.push([at, from]);
    at = Math.max(at, to);
  }
  if (at < end) free.push([at, end]);
  return free.filter(([from, to]) => to - from > 1e-9);
}

// The angles of the circle (x, y, r) that lie in another circle.
function arcInCircle(x, y, r, [cx, cy, cr]) {
  const d = Math.hypot(cx - x, cy - y);
  if (d === 0) return r <= cr ? [[0, TAU]] : [];
  const k = (r * r + d * d - cr * cr) / (2 * r * d);
  if (k <= -1) return [[0, TAU]];
  if (k >= 1) return [];
  const mid = Math.atan2(cy - y, cx - x);
  const half = Math.acos(k);
  return angles(mid - half, mid + half);
}
// The angles of the circle (x, y, r) that lie in a box: within its four sides, one after the other.
function arcInBox(x, y, r, box) {
  const [lx, ly] = local(box, x, y);
  const yaw = (box[4] * Math.PI) / 180;
  let inside = [[0, TAU]];
  // each side allows cos(angle - side) <= room / r, in the box's frame
  for (const [side, room] of [[0, box[2] / 2 - lx], [Math.PI, box[2] / 2 + lx], [Math.PI / 2, box[3] / 2 - ly], [-Math.PI / 2, box[3] / 2 + ly]]) {
    const m = room / r;
    if (m >= 1) continue;
    if (m <= -1) return [];
    inside = overlap(inside, angles(side + Math.acos(m) + yaw, side + TAU - Math.acos(m) + yaw));
  }
  return inside;
}
// The part of the segment from (x, y) by (dx, dy), as 0..1, that lies in a circle.
function lineInCircle(x, y, dx, dy, [cx, cy, r]) {
  const a = dx * dx + dy * dy;
  const b = 2 * ((x - cx) * dx + (y - cy) * dy);
  const c = (x - cx) ** 2 + (y - cy) ** 2 - r * r;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return [];
  const from = Math.max(0, (-b - Math.sqrt(disc)) / (2 * a));
  const to = Math.min(1, (-b + Math.sqrt(disc)) / (2 * a));
  return to > from ? [[from, to]] : [];
}
function lineInBox(x, y, dx, dy, box) {
  const start = local(box, x, y);
  const end = local(box, x + dx, y + dy);
  let from = 0;
  let to = 1;
  for (const axis of [0, 1]) {
    const half = box[2 + axis] / 2;
    const step = end[axis] - start[axis];
    if (Math.abs(step) < 1e-9) {
      if (Math.abs(start[axis]) > half) return [];
      continue;
    }
    const a = (-half - start[axis]) / step;
    const b = (half - start[axis]) / step;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return to > from ? [[from, to]] : [];
}

// A file within the limits above can still hold shapes that all lie over one another, and working out their outline would hang the page. Past either
// bound there is none. The game's largest map needs about 4,300 pairs out of 250,000 comparisons.
const MAX_PAIRS = 50_000;
const MAX_COMPARED = 5_000_000;

// For each shape, the others whose surroundings it reaches: found by a sweep along x. Null when there are too many.
function neighbours(shapes) {
  let pairs = 0;
  let compared = 0;
  const near = shapes.map(() => []);
  const order = shapes.map((_, i) => i).sort((a, b) => shapes[a].minX - shapes[b].minX);
  for (let i = 0; i < order.length; i += 1) {
    const a = shapes[order[i]];
    for (let j = i + 1; j < order.length && shapes[order[j]].minX <= a.maxX + 2 * EPS; j += 1) {
      const b = shapes[order[j]];
      compared += 1;
      if (compared > MAX_COMPARED) return null;
      if (b.minY > a.maxY + 2 * EPS || a.minY > b.maxY + 2 * EPS) continue;
      pairs += 1;
      if (pairs > MAX_PAIRS) return null;
      near[order[i]].push(b);
      near[order[j]].push(a);
    }
  }
  return near;
}

const once = (list) => [...new Map(list.map((s) => [s.join(), s])).values()];

// The edge of the union of circles and boxes, as pieces: { arc: [x, y, radius, from, to] } (radians, from < to) or { line: [x1, y1, x2, y2], deep }
// (`deep`: how far the box reaches behind that side; a corner's arc has its box's shorter side).
// Each shape's own boundary, without the parts that another shape covers. Null when the shapes are too many over one another (neighbours).
export function unionOutline(circles, boxes) {
  const shapes = [
    ...once(circles).map((c) => ({ circle: c, minX: c[0] - c[2], maxX: c[0] + c[2], minY: c[1] - c[2], maxY: c[1] + c[2] })),
    ...once(boxes).map((b) => {
      const corners = boxCorners(b);
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      return { box: b, corners, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    })
  ];
  const near = neighbours(shapes);
  if (!near) return null;
  const pieces = [];
  shapes.forEach((shape, i) => {
    if (shape.circle) {
      const [x, y, r, deep] = shape.circle;
      const covered = near[i].flatMap((o) => (o.circle ? arcInCircle(x, y, r + EPS, o.circle) : arcInBox(x, y, r + EPS, o.box)));
      const free = uncovered(covered, TAU);
      // an arc through angle 0 is one piece, so its dashes run on
      if (free.length > 1 && free[0][0] === 0 && free.at(-1)[1] === TAU) free.at(-1)[1] = TAU + free.shift()[1];
      for (const [from, to] of free) if ((to - from) * r > 2 * EPS) pieces.push({ arc: [x, y, r, from, to], ...(deep ? { deep } : {}) });
      return;
    }
    for (let side = 0; side < 4; side += 1) {
      const [x1, y1] = shape.corners[side];
      const [x2, y2] = shape.corners[(side + 1) % 4];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.hypot(dx, dy);
      const ox = x1 + (dy / length) * EPS; // the same side, just outside
      const oy = y1 - (dx / length) * EPS;
      const covered = near[i].flatMap((o) => (o.circle ? lineInCircle(ox, oy, dx, dy, o.circle) : lineInBox(ox, oy, dx, dy, o.box)));
      for (const [from, to] of uncovered(covered, 1)) if ((to - from) * length > 2 * EPS) pieces.push({ line: [x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to], deep: shape.box[side % 2 === 0 ? 3 : 2] });
    }
  });
  return pieces;
}

// hazards.js -- the quicksand, drumsand and radiation areas (#460). Pure: the server reads the places file through it, and the page reads the config
// answer through it and works out what to draw. An area is { kind, rings }: its edges as closed rings, already worked out by the game's own shape
// formula (scripts/hazard-outline.js). As written, a ring is [x, y, dx, dy, ...]: the first point and then the step to each next one, in world units,
// +y down the screen. As held by the page (areasOf) it is [x, y, x, y, ...]. An outer edge goes one way round and the edge of a hole the other: what
// a nonzero fill covers is the area, and that is what is drawn and what the pointer finds.

import { classifyStatic } from "./names.js";

export const HAZARD_KINDS = Object.freeze(["radiation-low", "radiation-high", "drumsand", "quicksand"]); // bottom to top, as they are drawn
export const AREA_MAPS = Object.freeze(["HaggaBasin", "DeepDesert", "PolarCap"]);
export const AREA_TITLES = Object.freeze({ quicksand: "Quicksand", drumsand: "Drumsand", "radiation-low": "Radiation", "radiation-high": "High radiation" });
export const MAX_AREAS = 5000; // on one map
export const MAX_RINGS = 20000; // on one map
export const MAX_POINTS = 200_000; // on one map; the game's largest has about 23,000
const MAX_AXIS = 10_000_000;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// A ring as written: at least three points, every number finite, every point it leads to on the map's axes, and some width and height to it.
function isRing(ring) {
  if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2) return false;
  let [x, y] = [0, 0];
  let [wide, high] = [false, false];
  for (let i = 0; i < ring.length; i += 2) {
    if (!Number.isFinite(ring[i]) || !Number.isFinite(ring[i + 1])) return false;
    x += ring[i]; y += ring[i + 1];
    if (!(Math.abs(x) <= MAX_AXIS && Math.abs(y) <= MAX_AXIS)) return false;
    wide ||= x !== ring[0]; high ||= y !== ring[1];
  }
  return wide && high;
}

// { areas: { <map>: [area] } } rebuilt from the listed fields only, or { reason }: one thing that is wrong refuses all of it. `skipUnknown` is for the
// page, which may be older than the server: a map or a kind it does not know is passed over and the rest is taken.
export function readAreaMap(raw, { skipUnknown = false } = {}) {
  if (!isObject(raw)) return { reason: "not_an_object" };
  const areas = {};
  for (const [key, list] of Object.entries(raw)) {
    if (!AREA_MAPS.includes(key)) {
      if (skipUnknown) continue;
      return { reason: "unknown_map" };
    }
    if (!Array.isArray(list)) return { reason: "not_a_list" };
    if (list.length > MAX_AREAS) return { reason: "too_many_areas" };
    let rings = 0;
    let points = 0;
    const out = [];
    for (const a of list) {
      if (!isObject(a)) return { reason: "bad_area" };
      if (skipUnknown && typeof a.kind === "string" && !HAZARD_KINDS.includes(a.kind)) continue;
      // circles and boxes: a file made before the outlines were. It must be made again with the converter.
      if (Object.hasOwn(a, "circles") || Object.hasOwn(a, "boxes")) return { reason: "old_form" };
      if (!Array.isArray(a.rings)) return { reason: "bad_area" };
      if (!HAZARD_KINDS.includes(a.kind)) return { reason: "bad_kind" };
      if (!a.rings.length) return { reason: "empty_area" };
      rings += a.rings.length;
      if (rings > MAX_RINGS) return { reason: "too_many_rings" };
      const copy = [];
      for (const ring of a.rings) {
        points += Array.isArray(ring) ? ring.length / 2 : 0;
        if (points > MAX_POINTS) return { reason: "too_many_points" };
        if (!isRing(ring)) return { reason: "bad_shape" };
        copy.push(ring.slice());
      }
      out.push({ kind: a.kind, rings: copy });
    }
    areas[key] = out;
  }
  return { areas };
}

// A written ring's steps added up: [x, y, x, y, ...].
function pointsOf(ring) {
  const out = ring.slice();
  for (let i = 2; i < out.length; i += 1) out[i] += out[i - 2];
  return out;
}

const read = new WeakMap(); // config answer -> its areas as points (or null)

const framed = new WeakMap(); // a map's areas -> { key, inside }

// The areas last read of each map. The config is read again while a page stays open: an answer with the same areas gives the same list, so that
// what was built from them is kept.
const last = new Map(); // map -> { text, list }
function listOf(key, written) {
  const text = JSON.stringify(written);
  let kept = last.get(key);
  if (kept?.text !== text) last.set(key, (kept = { text, list: written.map((a) => ({ kind: a.kind, rings: a.rings.map(pointsOf) })) }));
  return kept.list;
}

// Those of a map's areas that the frame (the chart's picture, { minX, maxX, minY, maxY }) shows some of: the game's map stops at its edge, so what
// lies wholly outside is not drawn, pointed at or counted. The same list and frame give the same list.
function within(list, frame) {
  const key = `${frame.minX} ${frame.maxX} ${frame.minY} ${frame.maxY}`;
  let kept = framed.get(list);
  if (kept?.key !== key) {
    const inside = list.filter((a) => {
      const [minX, minY, maxX, maxY] = areaBox(a);
      return maxX > frame.minX && minX < frame.maxX && maxY > frame.minY && minY < frame.maxY;
    });
    framed.set(list, (kept = { key, inside: inside.length ? inside : null }));
  }
  return kept.inside;
}

// The areas of one map in a config answer, within its frame where one is given, or null. The same areas give the same list, so what is built from a
// list is kept with it.
export function areasOf(config, mapKey, frame = null) {
  if (!config?.hazardAreas) return null;
  let areas = read.get(config);
  if (areas === undefined) {
    const { areas: written } = readAreaMap(config.hazardAreas, { skipUnknown: true });
    areas = written ? Object.fromEntries(Object.entries(written).map(([key, list]) => [key, listOf(key, list)])) : null;
    read.set(config, areas);
  }
  const list = areas && Object.hasOwn(areas, mapKey) && areas[mapKey].length ? areas[mapKey] : null;
  return list && frame ? within(list, frame) : list;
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
// The rings below are points, as areasOf holds them.

const boxes = new WeakMap(); // ring -> [minX, minY, maxX, maxY]
export function ringBox(ring) {
  let box = boxes.get(ring);
  if (box) return box;
  box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]);
    box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]);
  }
  boxes.set(ring, box);
  return box;
}
export const areaBox = ({ rings }) => rings.map(ringBox).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

// How many times the rings go round a point, as a canvas' nonzero fill counts it.
function winding(rings, px, py) {
  let turns = 0;
  for (const ring of rings) {
    const [minX, minY, maxX, maxY] = ringBox(ring);
    if (px < minX || px > maxX || py < minY || py > maxY) continue; // such a ring adds nothing
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [x1, y1, x2, y2] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
      if ((y1 <= py) === (y2 <= py)) continue;
      const side = (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1);
      if (y1 <= py) { if (side > 0) turns += 1; } else if (side < 0) turns -= 1;
    }
  }
  return turns;
}

// How far inside the rings (and outside those of `without`, where given) each point of a `width` x `height` grid over a rectangle of the world lies:
// 0 for a point that is not inside. The edges are walked once, row by row, and the distances are carried across the grid in two sweeps, so the cost
// grows with the edges and with the grid, never with the one times the other.
function depths(rings, [minX, minY, maxX, maxY], width, height, without = null) {
  const cellW = (maxX - minX) / width;
  const cellH = (maxY - minY) / height;
  const across = width + 2;
  const d = new Float64Array(across * (height + 2)); // the grid, with one point of outside all round
  const set = (list, value) => {
    const rows = Array.from({ length: height }, () => []); // where the edges cross each row, and which way
    for (const ring of list) {
      let [ax, ay] = [ring[ring.length - 2], ring[ring.length - 1]];
      for (let i = 0; i < ring.length; i += 2) {
        const [bx, by] = [ring[i], ring[i + 1]];
        const [low, high] = ay < by ? [ay, by] : [by, ay];
        for (let j = Math.max(0, Math.ceil((low - minY) / cellH - 0.5)); j < height; j += 1) {
          const y = minY + (j + 0.5) * cellH;
          if (y >= high) break;
          if (y >= low) rows[j].push([ax + ((y - ay) * (bx - ax)) / (by - ay), by > ay ? 1 : -1]);
        }
        [ax, ay] = [bx, by];
      }
    }
    rows.forEach((row, j) => {
      row.sort((p, q) => p[0] - q[0]);
      let turns = 0; // a nonzero fill: inside while the edges crossed do not cancel
      for (let n = 0; n < row.length - 1; n += 1) {
        turns += row[n][1];
        if (!turns) continue;
        const from = Math.max(0, Math.ceil((row[n][0] - minX) / cellW - 0.5));
        const to = Math.min(width, Math.ceil((row[n + 1][0] - minX) / cellW - 0.5));
        for (let i = from; i < to; i += 1) d[(j + 1) * across + i + 1] = value;
      }
    });
  };
  set(rings, Infinity);
  if (without) set(without, 0);
  // each point inside takes the shortest way out through a neighbour: within a few percent of the straight line, which a soft fade cannot show
  const slant = Math.hypot(cellW, cellH);
  for (const way of [1, -1]) {
    for (let k = way > 0 ? 0 : d.length - 1; k >= 0 && k < d.length; k += way) {
      if (d[k]) d[k] = Math.min(d[k], d[k - way] + cellW, d[k - way * across] + cellH, d[k - way * (across + 1)] + slant, d[k - way * (across - 1)] + slant);
    }
  }
  const half = Math.min(cellW, cellH) / 2; // from the edge, not from the middle of the nearest point outside
  const out = new Float64Array(width * height);
  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const deep = d[(j + 1) * across + i + 1];
      if (deep) out[j * width + i] = deep - half;
    }
  }
  return out;
}

// The kind drawn on top at a world point, among those `shown(kind)` allows, or null. Areas of one kind are one union, as they are filled.
export function hazardAt(areas, x, y, shown) {
  for (let i = HAZARD_KINDS.length - 1; i >= 0; i -= 1) {
    const kind = HAZARD_KINDS[i];
    if (!shown(kind)) continue;
    let turns = 0;
    for (const a of areas) if (a.kind === kind) turns += winding(a.rings, x, y);
    if (turns !== 0) return kind;
  }
  return null;
}

const SPOTS = 24; // the points tried on each side of an area's box

// Where something may be put on an area: points well inside it (inside the frame, where one is given, and outside the areas of `without`), the
// deepest first, apart from one another. `half` is the depth of the deepest.
export function anchorsOf(a, frame = null, without = []) {
  let [minX, minY, maxX, maxY] = areaBox(a);
  if (frame) [minX, minY, maxX, maxY] = [Math.max(minX, frame.minX), Math.max(minY, frame.minY), Math.min(maxX, frame.maxX), Math.min(maxY, frame.maxY)];
  if (!(maxX > minX && maxY > minY)) return { spots: [], half: 0 };
  const inside = [];
  depths(a.rings, [minX, minY, maxX, maxY], SPOTS, SPOTS, without.length ? without.flatMap((o) => o.rings) : null).forEach((deep, k) => {
    if (deep) inside.push([minX + (((k % SPOTS) + 0.5) / SPOTS) * (maxX - minX), minY + ((Math.floor(k / SPOTS) + 0.5) / SPOTS) * (maxY - minY), deep]);
  });
  inside.sort((p, q) => q[2] - p[2]);
  const half = inside.length ? inside[0][2] : 0;
  const spots = [];
  for (const [x, y, deep] of inside) {
    if (spots.length >= 16 || deep < half / 2) break;
    if (spots.every(([u, v]) => Math.hypot(x - u, y - v) >= half / 3)) spots.push([x, y]);
  }
  return { spots, half };
}

// Twice the area a ring goes round, its sign the way it goes: an outer edge one way, a hole's the other.
const turning = (ring) => { let sum = 0; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]; return sum; };

// The rings of an area, part by part: each outer edge with the holes in it.
function partsOf(rings) {
  if (rings.length < 2) return [rings];
  const turns = rings.map(turning);
  const way = Math.sign(turns.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))); // the largest ring is an outer edge
  const holes = rings.filter((_, i) => Math.sign(turns[i]) !== way).map((ring) => ({ ring, box: ringBox(ring) }));
  return rings.filter((_, i) => Math.sign(turns[i]) === way).map((outer) => {
    const [x0, y0, x1, y1] = ringBox(outer);
    return [outer, ...holes.filter(({ box: [a, b, c, d] }) => a >= x0 && b >= y0 && c <= x1 && d <= y1).map((h) => h.ring)];
  });
}

// The deepest points of some rings, each at least `r` from the ones before it and parted from each by a neck, where the area is narrower than at the
// point itself. As [x, y, depth], the deepest first.
function deepestOf(rings, [minX, minY, maxX, maxY], r) {
  const cells = (extent) => Math.max(8, Math.min(48, Math.ceil(extent / (r / 6))));
  const [wide, high] = [cells(maxX - minX), cells(maxY - minY)];
  const [cellW, cellH] = [(maxX - minX) / wide, (maxY - minY) / high];
  const deep = depths(rings, [minX, minY, maxX, maxY], wide, high);
  // how deep it is at a point: the deepest of the four cells round it, so that a line between two points sees no neck the grid made
  const at = (x, y) => {
    const [i, j] = [Math.floor((x - minX) / cellW - 0.5), Math.floor((y - minY) / cellH - 0.5)];
    let most = 0;
    for (const [u, v] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) if (u >= 0 && u < wide && v >= 0 && v < high) most = Math.max(most, deep[v * wide + u]);
    return most;
  };
  const necked = ([x, y, d], [u, v]) => {
    const steps = Math.ceil(Math.hypot(u - x, v - y) / Math.min(cellW, cellH));
    for (let k = 1; k < steps; k += 1) if (at(x + ((u - x) * k) / steps, y + ((v - y) * k) / steps) < 0.9 * d) return true;
    return false;
  };
  const inside = [];
  deep.forEach((d, k) => { if (d) inside.push([minX + ((k % wide) + 0.5) * cellW, minY + (Math.floor(k / wide) + 0.5) * cellH, d]); });
  inside.sort((p, q) => q[2] - p[2]);
  const out = [];
  for (const p of inside) {
    if (out.length && p[2] < 0.6 * r) break;
    if (out.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= r && necked(p, q))) out.push(p);
  }
  // each in the middle of the cells about as deep round it, so that it is not half a cell off
  return out.map(([x, y, d]) => {
    const round = inside.filter(([u, v, e]) => e >= 0.97 * d && Math.hypot(u - x, v - y) <= r / 2);
    return [round.reduce((sum, c) => sum + c[0], 0) / round.length, round.reduce((sum, c) => sum + c[1], 0) / round.length, d];
  });
}

// The centre of the circle that fits some points best (least squares), where they lie on one to within 4% of its radius; else null.
function fittedCentre(points) {
  if (points.length < 8) return null;
  const n = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // the sums of uu, uv, vv, u, v, 1, uw, vw and w, where w = uu + vv
  for (const [u, v] of points) { const w = u * u + v * v; [u * u, u * v, v * v, u, v, 1, u * w, v * w, w].forEach((term, k) => { n[k] += term; }); }
  const [uu, uv, vv, u, v, one, uw, vw, w] = n;
  const det = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const whole = det(uu, uv, u, uv, vv, v, u, v, one);
  if (!whole) return null;
  const cu = det(uw, uv, u, vw, vv, v, w, v, one) / whole / 2;
  const cv = det(uu, uw, u, uv, vw, v, u, w, one) / whole / 2;
  const radius = Math.sqrt(det(uu, uv, uw, uv, vv, vw, u, v, w) / whole + cu * cu + cv * cv);
  const off = Math.sqrt(points.reduce((sum, [a, b]) => sum + (Math.hypot(a - cu, b - cv) - radius) ** 2, 0) / points.length);
  return off <= 0.04 * radius ? [cu, cv] : null;
}

// A point moved to the centre of its circle: of the edge on the side away from the other points (all of it where there is no other). It stays as it
// is where that edge is no circle's, or the centre is far from it or outside the box.
function centred([x, y, depth], others, rings, [minX, minY, maxX, maxY]) {
  const points = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const [u, v] = [ring[i] - x, ring[i + 1] - y];
      if (others.every(([p, q]) => u * (x - p) + v * (y - q) >= 0)) points.push([u, v]);
    }
  }
  const to = fittedCentre(points);
  if (!to || Math.hypot(...to) > depth / 2 || x + to[0] < minX || x + to[0] > maxX || y + to[1] < minY || y + to[1] > maxY) return [x, y, depth];
  return [x + to[0], y + to[1], depth];
}

// The middles of the circles an area is made of, told from its outline: in each of its separate parts the deepest points (`r` is a usual circle's
// radius), each moved to the centre of its circle. As [x, y, depth].
export function middlesOf(a, r, frame = null) {
  return partsOf(a.rings).flatMap((rings) => {
    let [minX, minY, maxX, maxY] = areaBox({ rings });
    if (frame) [minX, minY, maxX, maxY] = [Math.max(minX, frame.minX), Math.max(minY, frame.minY), Math.min(maxX, frame.maxX), Math.min(maxY, frame.maxY)];
    if (!(maxX > minX && maxY > minY && r > 0)) return [];
    const box = [minX, minY, maxX, maxY];
    const found = deepestOf(rings, box, r);
    return found.map((m) => centred(m, found.filter((o) => o !== m), rings, box));
  });
}

const BAND = 0.03; // of the frame's width: quicksand this close to a side of the map is the band along its edge
const NEARBY = 0.06; // of the width: patches whose middles are this close are one cluster

// The quicksand patches away from the map's edge, in clusters of those near one another, each cluster's largest first.
export function patchClusters(areas, frame) {
  const width = frame.maxX - frame.minX;
  const size = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
  const inner = areas.filter((a) => a.kind === "quicksand").map((a) => ({ a, box: areaBox(a) }))
    .filter(({ box: [x0, y0, x1, y1] }) => Math.min(x0 - frame.minX, y0 - frame.minY, frame.maxX - x1, frame.maxY - y1) >= BAND * width)
    .sort((p, q) => size(q.box) - size(p.box));
  const clusters = [];
  for (const { a, box: [x0, y0, x1, y1] } of inner) {
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const near = clusters.find((c) => Math.hypot(c.x - x, c.y - y) <= NEARBY * width);
    if (near) near.patches.push(a); else clusters.push({ x, y, patches: [a] });
  }
  return clusters.map((c) => c.patches);
}

// The radiation haze of some areas over a rectangle of the world, as `width` x `height` strengths 0 to 255: nothing outside, full from `fades[i]`
// inside area i, and a smooth curve between, with no steps that would show as rings.
export function hazeAlpha(areas, box, width, height, fades) {
  const alpha = new Uint8ClampedArray(width * height);
  areas.forEach((a, n) => {
    depths(a.rings, box, width, height).forEach((deep, k) => {
      const t = Math.min(1, deep / fades[n]);
      const v = 255 * t * t * (3 - 2 * t); // flat at both ends
      if (v > alpha[k]) alpha[k] = v;
    });
  });
  return alpha;
}

// The radiation haze in each look: its colour, and how strong it is at the heart of a low zone and of a high one. It is a light tint: in the high zone
// the ground keeps at least 70% of its contrast (light spots against dark), so a darker ground takes a darker colour and less of it.
export const HAZE_LOOKS = Object.freeze({
  survey: Object.freeze({ colour: [180, 225, 0], low: 0.06, high: 0.15 }),
  "survey-dark": Object.freeze({ colour: [112, 140, 0], low: 0.04, high: 0.1 }),
  "thumper-light": Object.freeze({ colour: [186, 235, 0], low: 0.1, high: 0.25 }),
  thumper: Object.freeze({ colour: [68, 95, 0], low: 0.04, high: 0.1 })
});

// The haze of low and high zones together, as one strength for each point, 0 to 255. `low` and `high` are their fades (hazeAlpha; either may be
// null) and the peaks their strengths, 0 to 1. Where both lie, the stronger shows and never the two added: the high zone's own fade carries the step
// up from the low one, so no edge shows.
export function hazeBlend(low, high, lowPeak, highPeak) {
  const out = new Uint8ClampedArray((low || high).length);
  for (let i = 0; i < out.length; i += 1) {
    const under = low ? (lowPeak * low[i]) / 255 : 0;
    const rise = high ? (Math.max(0, highPeak - under) * high[i]) / 255 : 0;
    out[i] = Math.round(255 * (under + rise));
  }
  return out;
}

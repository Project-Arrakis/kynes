// Hazard areas (#460): the quicksand, drumsand and radiation areas, drawn instead of dots. They come from the operator's places.json, where
// scripts/places-from-export.js writes them from the game's export, and reach the page in the config answer. Every shape here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { request } from "node:http";

import { anchorsOf, middlesOf, patchClusters, areaRowKey, areaShown, areasOf, dotShownBeside, hazardAt, hazeAlpha, hazeBlend, HAZE_LOOKS, MAX_AREAS, MAX_POINTS, MAX_RINGS, readAreaMap, rowCounts } from "../src/map/web/js/hazards.js";
import { createPlacesLoader, createStaticStore, parsePlacesFile } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createStore } from "../src/map/web/js/store.js";
import { classifyStatic, tokensOf } from "../src/map/web/js/names.js";
import { convertAreas, convertExport, run, ExportError } from "../scripts/places-from-export.js";
import { fakeHazardAreas, SPOT } from "../scripts/fake-hazards.js";
import { GAME, joinedDistance, outlineOf, toSteps } from "../scripts/hazard-outline.js";

const tmp = (t) => { const d = mkdtempSync(join(tmpdir(), "map-hazards-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
// An area as places.json writes it: closed rings, each the first point and then the step to each next one. A disc is 64 straight sides.
const discPoints = (x, y, r, n = 64) => Array.from({ length: n }, (_, i) => [x + Math.round(r * Math.cos((i * 2 * Math.PI) / n)), y + Math.round(r * Math.sin((i * 2 * Math.PI) / n))]).flat();
const rectPoints = (x, y, w, h, yaw = 0) => {
  const a = (yaw * Math.PI) / 180;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [Math.round(x + ((u * w) / 2) * Math.cos(a) - ((v * h) / 2) * Math.sin(a)), Math.round(y + ((u * w) / 2) * Math.sin(a) + ((v * h) / 2) * Math.cos(a))]);
};
const reversed = (ring) => Array.from({ length: ring.length / 2 }, (_, i) => ring.slice(ring.length - 2 * i - 2, ring.length - 2 * i)).flat();
const area = (kind, ...rings) => ({ kind, rings: rings.map(toSteps) });
const circle = (kind, x, y, r) => area(kind, discPoints(x, y, r));
const box = (kind, x, y, w, h, yaw = 0) => area(kind, rectPoints(x, y, w, h, yaw));
// the same areas as the page holds them: absolute points
const held = (list) => areasOf({ hazardAreas: { HaggaBasin: list } }, "HaggaBasin");
const areaMap = (list, key = "HaggaBasin") => ({ [key]: list });
const reasonOf = (raw) => readAreaMap(raw).reason;

// ---- the areas as read --------------------------------------------------------------------------------------------------------------

test("areas: a good set is taken, rebuilt from the listed fields only", () => {
  const raw = { HaggaBasin: [{ kind: "drumsand", rings: [[10, 20, 30, 0, 0, 30]], name: "x", source: "y" }], DeepDesert: [circle("quicksand", 0, 0, 100)], PolarCap: [] };
  const { areas, reason } = readAreaMap(raw);
  assert.equal(reason, undefined);
  assert.deepEqual(areas, { HaggaBasin: [{ kind: "drumsand", rings: [[10, 20, 30, 0, 0, 30]] }], DeepDesert: [circle("quicksand", 0, 0, 100)], PolarCap: [] });
  assert.equal(Object.getPrototypeOf(areas), Object.prototype);
  assert.notEqual(areas.HaggaBasin[0].rings[0], raw.HaggaBasin[0].rings[0], "a copy");
});

test("areas: each thing that is wrong refuses all of them, with a fixed word", () => {
  const good = [0, 0, 100, 0, 0, 100];
  const one = (a) => reasonOf(areaMap([a]));
  for (const raw of [null, 3, "x", []]) assert.equal(reasonOf(raw), "not_an_object");
  assert.equal(reasonOf({ Arrakeen: [] }), "unknown_map");
  assert.equal(reasonOf(JSON.parse('{"__proto__": []}')), "unknown_map");
  assert.equal(reasonOf({ HaggaBasin: {} }), "not_a_list");
  assert.equal(reasonOf(areaMap(Array.from({ length: MAX_AREAS + 1 }, () => ({ kind: "quicksand", rings: [good] })))), "too_many_areas");
  for (const bad of [null, [], "x", { kind: "quicksand" }, { kind: "quicksand", rings: {} }]) assert.equal(one(bad), "bad_area");
  assert.equal(one({ kind: "lava", rings: [good] }), "bad_kind");
  assert.equal(one({ kind: "constructor", rings: [good] }), "bad_kind");
  assert.equal(one({ kind: "quicksand", rings: [] }), "empty_area");
  const badRings = [[], [0, 0, 1, 1], [0, 0, 1, 1, 2], [0, 0, 1, 1, 2, "3"], [0, 0, 1, null, 2, 3], [0, 0, 1, Number.NaN, 2, 3], [0, 0, 1, Infinity, 2, 3], [2e7, 0, 1, 0, 0, 1], [9e6, 0, 9e6, 0, -9e6, 1], "123456", null];
  for (const ring of badRings) assert.equal(one({ kind: "quicksand", rings: [ring] }), "bad_shape", JSON.stringify(ring));
  assert.equal(one({ kind: "quicksand", rings: Array(3) }), "bad_shape", "holes in the list");
  assert.equal(one({ kind: "quicksand", rings: Array.from({ length: MAX_RINGS + 1 }, () => good) }), "too_many_rings");
  assert.equal(one({ kind: "quicksand", rings: [new Array(2 * MAX_POINTS + 2).fill(0)] }), "too_many_points");
  const long = Array.from({ length: MAX_POINTS }, (_, i) => (i === 2 || i === 5 ? 1 : 0)); // MAX_POINTS / 2 points, with a width and a height
  assert.equal(reasonOf(areaMap(Array.from({ length: 3 }, () => ({ kind: "quicksand", rings: [long] })))), "too_many_points", "counted over the map");
  assert.equal(reasonOf({ HaggaBasin: [circle("quicksand", 0, 0, 100)], DeepDesert: [circle("lava", 0, 0, 100)] }), "bad_kind", "one bad area refuses every map's");
});

test("areas: a file made with circles and boxes is refused by that name, so that it is made again", () => {
  for (const old of [{ kind: "quicksand", circles: [[1, 2, 3]], boxes: [] }, { kind: "quicksand", circles: [], boxes: [[1, 2, 3, 4, 0]] }, { kind: "quicksand", rings: [[0, 0, 1, 0, 0, 1]], boxes: [] }]) {
    assert.equal(reasonOf(areaMap([old])), "old_form");
  }
});

test("areas of a config answer: the steps become points, once for each answer, and a bad or absent part is nothing", () => {
  const config = { hazardAreas: areaMap([{ kind: "quicksand", rings: [[100, 200, 50, 0, 0, 50]] }]) };
  const list = areasOf(config, "HaggaBasin");
  assert.deepEqual(list, [{ kind: "quicksand", rings: [[100, 200, 150, 200, 150, 250]] }]);
  assert.equal(areasOf(config, "HaggaBasin"), list, "the same answer gives the same list, so what is built from it is kept");
  assert.equal(areasOf(config, "DeepDesert"), null);
  assert.equal(areasOf(config, "__proto__"), null);
  assert.equal(areasOf({}, "HaggaBasin"), null);
  assert.equal(areasOf(null, "HaggaBasin"), null);
  assert.equal(areasOf({ hazardAreas: areaMap([circle("lava", 0, 0, 500)]) }, "HaggaBasin"), null);
});

// ---- the game's shape formula (scripts/hazard-outline.js) -------------------------------------------------------------------------------

// The points of a ring of the converter, and whether a point is inside the rings as the page tells it.
const pairs = (ring) => Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i], ring[2 * i + 1]]);
const insideOf = (rings) => { const list = held([{ kind: "quicksand", rings: rings.map(toSteps) }]); return (x, y) => hazardAt(list, x, y, () => true) === "quicksand"; };
const extent = (rings) => { const all = rings.flatMap(pairs); const xs = all.map((p) => p[0]); const ys = all.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, wanted ${want} within ${by}`);
const turning = (ring) => pairs(ring).reduce((sum, [x, y], i, all) => { const [u, v] = all[(i + 1) % all.length]; return sum + x * v - u * y; }, 0);

test("the game's settings", () => {
  assert.deepEqual(GAME, { margin: 1000, roundness: 4000, smooth: 6000 });
});

test("outline: a lone circle grows by exactly the margin", () => {
  const rings = outlineOf([[5000, -3000, 6000]], []);
  assert.equal(rings.length, 1);
  for (const [x, y] of pairs(rings[0])) near(Math.hypot(x - 5000, y + 3000), 7000, 150, "from the centre");
  assert.ok(turning(rings[0]) > 0, "an outer edge");
  near(turning(rings[0]) / 2, Math.PI * 7000 ** 2, 0.02 * Math.PI * 7000 ** 2, "its area");
});

test("outline: two circles 3800 apart join, 5500 apart they do not", () => {
  const two = (gap) => outlineOf([[0, 0, 6000], [12000 + gap, 0, 6000]], []);
  assert.equal(two(3800).length, 1);
  assert.equal(insideOf(two(3800))(6000 + 1900, 0), true, "the middle of the gap");
  assert.equal(two(5500).length, 2);
  assert.equal(insideOf(two(5500))(6000 + 2750, 0), false);
});

test("outline: a lone box reaches half its size and 5000 out on each side, with round corners", () => {
  const rings = outlineOf([], [[1000, 2000, 20000, 10000, 0]]);
  assert.equal(rings.length, 1);
  const [minX, minY, maxX, maxY] = extent(rings);
  near(minX, 1000 - 15000, 150, "left"); near(maxX, 1000 + 15000, 150, "right"); near(minY, 2000 - 10000, 150, "low"); near(maxY, 2000 + 10000, 150, "high");
  const inside = insideOf(rings);
  // the corner is a quarter circle of 5000 about the box's own corner
  assert.equal(inside(11000 + 3400, 7000 + 3400), true);
  assert.equal(inside(11000 + 3700, 7000 + 3700), false);
  assert.equal(inside(15500, 11500), false, "no sharp corner");
  const [a, b, c, d] = extent(outlineOf([], [[0, 0, 20000, 10000, 90]]));
  near(a, -10000, 150, "turned: left"); near(b, -15000, 150, "turned: low"); near(c, 10000, 150, "turned: right"); near(d, 15000, 150, "turned: high");
});

test("join: the game's cheaper smooth union, the circles first and then the boxes, in the asset's order", () => {
  // half way between two circles g apart each is g/2 away: the join takes a quarter of 6000 off
  near(joinedDistance([[0, 0, 1000], [5000, 0, 1000]], [])(2500, 0), 1500 - 1500, 1e-9, "midway");
  near(joinedDistance([[0, 0, 1000]], [])(3000, 0), 2000, 1e-9, "one shape is its own distance");
  near(joinedDistance([], [[0, 0, 2000, 2000, 0]])(9000, 0), 8000 - 4000, 1e-9, "a box's own roundness");
  const smin = (a, b) => { const h = Math.max(6000 - Math.abs(a - b), 0) / 6000; return Math.min(a, b) - (h * h * 6000) / 4; };
  const circles = [[0, 0, 1000], [6000, 0, 2000]];
  const boxes = [[0, 5000, 3000, 1000, 0]];
  const [p, q] = [2500, 1500];
  const c = circles.map(([x, y, r]) => Math.hypot(p - x, q - y) - r);
  const b = Math.hypot(Math.max(Math.abs(p) - 1500, 0), Math.max(Math.abs(q - 5000) - 500, 0)) - 4000;
  near(joinedDistance(circles, boxes)(p, q), smin(smin(c[0], c[1]), b), 1e-9, "folded in order");
});

test("outline: a ring of shapes keeps its hole, which goes round the other way", () => {
  const circles = Array.from({ length: 16 }, (_, i) => [Math.round(30000 * Math.cos((i * Math.PI) / 8)), Math.round(30000 * Math.sin((i * Math.PI) / 8)), 6000]);
  const rings = outlineOf(circles, []);
  assert.equal(rings.length, 2);
  assert.deepEqual(rings.map((r) => Math.sign(turning(r))).sort(), [-1, 1]);
  const inside = insideOf(rings);
  assert.equal(inside(0, 0), false, "the hole");
  assert.equal(inside(30000, 0), true, "the band");
});

function randomShapes(seed, n) {
  let s = seed;
  const next = (from, to) => { s = Math.imul(s, 48271) >>> 0; return from + (s % (to - from)); };
  return {
    circles: Array.from({ length: n }, () => [next(0, 90000), next(0, 90000), next(1000, 6000)]),
    boxes: Array.from({ length: n }, () => [next(0, 90000), next(0, 90000), next(500, 15000), next(500, 15000), next(-180, 180)])
  };
}

test("outline and pointing agree with the formula, and the simplified edge stays within 150 of it", () => {
  for (const seed of [7, 4611, 99]) {
    const { circles, boxes } = randomShapes(seed, 5);
    const d = joinedDistance(circles, boxes);
    const rings = outlineOf(circles, boxes);
    for (const ring of rings) {
      pairs(ring).forEach(([x, y], i, all) => {
        const [u, v] = all[(i + 1) % all.length];
        for (const t of [0, 0.25, 0.5, 0.75]) near(d(x + (u - x) * t, y + (v - y) * t), 1000, 150, "on the edge");
      });
    }
    const inside = insideOf(rings);
    let checked = 0;
    for (let x = -20000; x <= 110000; x += 1700) {
      for (let y = -20000; y <= 110000; y += 1700) {
        const off = d(x, y) - 1000;
        if (Math.abs(off) <= 150) continue;
        checked += 1;
        assert.equal(inside(x, y), off < 0, `seed ${seed} at ${x}, ${y}: ${off}`);
      }
    }
    assert.ok(checked > 4000);
  }
});

test("outline: an area too large to sample is refused, not tried", () => {
  assert.throws(() => outlineOf([[0, 0, 1], [9_000_000, 9_000_000, 1]], []), RangeError);
});

test("the steps of a ring: the first point, then the way to each next one", () => {
  assert.deepEqual(toSteps([10, 20, 40, 20, 40, -10]), [10, 20, 30, 0, 0, -30]);
});

// ---- on the page ----------------------------------------------------------------------------------------------------------------------

test("the area under a point: by its rings, holes left open; quicksand over drumsand over radiation; a hidden kind is passed over", () => {
  const list = held([circle("radiation-low", 0, 0, 100), circle("quicksand", 0, 0, 10), box("drumsand", 0, 0, 60, 4, 90), circle("radiation-high", 500, 0, 5)]);
  const all = () => true;
  assert.equal(hazardAt(list, 0, 0, all), "quicksand");
  assert.equal(hazardAt(list, 0, 20, all), "drumsand", "the box stands upright after its turn");
  assert.equal(hazardAt(list, 20, 0, all), "radiation-low");
  assert.equal(hazardAt(list, 500, 4, all), "radiation-high");
  assert.equal(hazardAt(list, 1000, 0, all), null);
  assert.equal(hazardAt(list, 0, 0, (k) => k !== "quicksand"), "drumsand");
  const holed = held([area("quicksand", discPoints(0, 0, 1000), reversed(discPoints(0, 0, 400)))]);
  assert.equal(hazardAt(holed, 0, 0, all), null);
  assert.equal(hazardAt(holed, 700, 0, all), "quicksand");
  const two = held([area("quicksand", discPoints(0, 0, 1000), reversed(discPoints(0, 0, 400))), circle("quicksand", 0, 0, 200)]);
  assert.equal(hazardAt(two, 0, 0, all), "quicksand", "another area in the hole fills it");
  assert.equal(hazardAt(two, 300, 0, all), null);
});

test("anchors: points well inside an area, the deepest first, and how deep it is", () => {
  const [square] = held([box("radiation-low", 0, 0, 10000, 10000)]);
  const { spots, half } = anchorsOf(square);
  near(half, 5000, 500, "the depth of a square");
  assert.ok(spots.length > 1);
  for (const [x, y] of spots) assert.ok(Math.abs(x) <= 2600 && Math.abs(y) <= 2600, `well inside: ${x}, ${y}`);
  const [band] = held([area("radiation-low", discPoints(0, 0, 9000), reversed(discPoints(0, 0, 6000)))]);
  for (const [x, y] of anchorsOf(band).spots) assert.ok(Math.hypot(x, y) > 6000 && Math.hypot(x, y) < 9000, "not in the hole");
});

test("haze: nothing outside, full deep inside, and no step in between that the eye could see as a ring", () => {
  const list = held([circle("radiation-low", 0, 0, 10000)]);
  const size = 200;
  const alpha = hazeAlpha(list, [-10000, -10000, 10000, 10000], size, size, [4500]);
  assert.equal(alpha.length, size * size);
  const row = [...alpha.slice((size / 2) * size, (size / 2 + 1) * size)];
  assert.equal(alpha[0], 0, "outside");
  assert.equal(row[size / 2], 255, "the heart");
  assert.ok(row[1] > 0 && row[1] < 20, `faint at the rim: ${row[1]}`);
  for (let i = 1; i <= size / 2; i += 1) {
    assert.ok(row[i] >= row[i - 1], "stronger inwards");
    assert.ok(row[i] - row[i - 1] <= 10, `a smooth fade: ${row[i - 1]} then ${row[i]}`);
  }
  const both = hazeAlpha(held([circle("radiation-low", -5000, 0, 6000), circle("radiation-low", 5000, 0, 6000)]), [-11000, -6000, 11000, 6000], 220, 120, [2700, 2700]);
  assert.ok(both[60 * 220 + 110] > 0, "where two lie over one another");
  assert.ok(Math.max(...both) === 255);
});

test("kinds: each belongs to the Hazards row of its dots, and follows its switch and the search", () => {
  const dot = (subtype, label) => classifyStatic({ id: subtype, type: "hazard", subtype, ...(label ? { subtypeLabel: label } : {}), x: 0, y: 0 });
  assert.equal(areaRowKey("quicksand"), dot("Hazard_Quicksand").kk);
  assert.equal(areaRowKey("drumsand"), dot("Hazard_Drumsand", "Drumsand zone").kk);
  assert.equal(areaRowKey("radiation-low"), dot("Hazard_Radiation").kk);
  assert.equal(areaRowKey("radiation-high"), dot("Hazard_Radiation").kk);
  assert.equal(areaShown("drumsand", new Set(), []), true);
  assert.equal(areaShown("drumsand", new Set([areaRowKey("drumsand")]), []), false);
  assert.equal(areaShown("drumsand", new Set(), tokensOf("drumsand")), true);
  assert.equal(areaShown("drumsand", new Set(), tokensOf("cave")), false);
  const counts = rowCounts([circle("radiation-low", 0, 0, 1), circle("radiation-high", 0, 0, 1), circle("drumsand", 0, 0, 1)]);
  assert.deepEqual([...counts].map(([k, v]) => [k, v.n]).sort(), [[areaRowKey("drumsand"), 1], [areaRowKey("radiation-low"), 2]]);
});

// ---- the panel ----------------------------------------------------------------------------------------------------------------------

const dotItem = (id, subtype, x = 0, y = 0) => classifyStatic({ id, type: "hazard", subtype, x, y });

test("panel: a kind with areas counts its areas, not its dots; a kind without areas keeps its dots", () => {
  const items = [dotItem("a", "Hazard_Drumsand"), dotItem("b", "Hazard_Drumsand"), dotItem("c", "Hazard_Quicksand")];
  const areas = [circle("drumsand", 0, 0, 1), circle("radiation-low", 0, 0, 1), circle("radiation-high", 0, 0, 1)];
  const group = (off, list) => buildTree({ items, off, mapKey: "HaggaBasin", areas: list }).groups.find((g) => g.key === "hazard");
  const rows = (g) => Object.fromEntries(g.rows.map((r) => [r.key, [r.n, r.v]]));
  assert.deepEqual(rows(group(new Set(), areas)), { [areaRowKey("drumsand")]: [1, 1], [areaRowKey("quicksand")]: [1, 1], [areaRowKey("radiation-low")]: [2, 2] });
  assert.equal(group(new Set(), areas).n, 4);
  assert.deepEqual(rows(group(new Set([areaRowKey("radiation-low")]), areas))[areaRowKey("radiation-low")], [2, 0]);
  assert.deepEqual(rows(group(new Set(), null)), { [areaRowKey("drumsand")]: [2, 2], [areaRowKey("quicksand")]: [1, 1] }, "without areas: as before");
});

// ---- the chart ----------------------------------------------------------------------------------------------------------------------

const restored = new WeakSet(); // the tests whose end already puts the real globals back
function chart(t, { areas = null, items = [], off = new Set(), tokens = [], hoverKind = null, skin = "survey" } = {}) {
  globalThis.picturesArrive = false; // no picture has arrived: a mark is drawn as its dot; a test sets it to have them
  const before = { document: globalThis.document, Path2D: globalThis.Path2D, Image: globalThis.Image };
  globalThis.Image = class { set src(url) { this.url = url; } get complete() { return globalThis.picturesArrive; } get naturalWidth() { return globalThis.picturesArrive ? 64 : 0; } get naturalHeight() { return this.naturalWidth; } };
  if (!restored.has(t)) { // the first call's are the real ones: a later call would hold the fakes
    restored.add(t);
    t.after(() => Object.assign(globalThis, before));
  }
  const calls = [];
  const made = []; // calls that build something once (not cleared with a frame)
  const props = {};
  const paths = [];
  globalThis.Path2D = class { constructor() { this.ops = []; paths.push(this); } moveTo(...a) { this.ops.push(["moveTo", ...a]); } lineTo(...a) { this.ops.push(["lineTo", ...a]); } arc(...a) { this.ops.push(["arc", ...a]); } closePath() { this.ops.push(["closePath"]); } };
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : name === "getImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { const call = Object.assign([String(name), ...args, props.globalAlpha], { style: { ...props } }); calls.push(call); if (name === "putImageData") made.push(call); }),
    set: (_, name, value) => { props[name] = value; return true; }
  });
  // every canvas notes the picture files drawn onto it, so that a symbol's bitmap can be told from another
  const makeCanvas = () => {
    const el = { width: 0, height: 0, style: {}, dataset: {}, holds: [], setAttribute() {}, classList: { add() {}, toggle() {} } };
    const own = new Proxy({}, {
      get: (_, name) => (name === "drawImage" ? (...args) => { if (args[0]?.url) el.holds.push(args[0].url); return ctx.drawImage(...args); } : ctx[name]),
      set: (_, name, value) => { ctx[name] = value; return true; }
    });
    el.getContext = () => own;
    return el;
  };
  globalThis.document = { createElement: makeCanvas, querySelectorAll: () => [] };
  const bounds = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  const cam = createCamera();
  cam.setBounds(bounds);
  const store = {
    s: { config: areas ? { hazardAreas: areaMap(areas) } : {}, mapKey: "HaggaBasin", mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0
  };
  const view = { skin, reduced: true, layers: { counts: true, labels: false, grid: false, picture: false, trails: false, rings: false }, off, tokens, hoverKind, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  cam.zoom = cam.fitZoom * 8; cam.fitted = false; [cam.cx, cam.cy] = [0, 0];
  const draw = () => { calls.length = 0; renderer.draw(0, 0); };
  draw();
  // a path built shape by shape: the icon painter's own paths are made from a string and have no such steps
  const isArea = (c) => c[0] === "fill" && c[1] instanceof globalThis.Path2D && c[1].ops.length > 0;
  const filled = () => calls.filter(isArea);
  const isLayer = (c) => c[0] === "drawImage" && c[1]?.width === 1200 && typeof c[1].getContext === "function"; // the areas' own canvas, copied onto the chart
  const isHaze = (c) => c[0] === "drawImage" && typeof c[1]?.getContext === "function" && c[1].width <= 256 && c[4] > 100; // placed over ground, not at a marker's size
  return { renderer, cam, view, store, calls, made, paths, draw, filled, isArea, isLayer, isHaze, at: (x, y) => cam.toScreen(x, y) };
}

test("chart: a kind with areas is drawn as areas and its dots are not drawn; without areas the dot is, as before", (t) => {
  const items = [dotItem("a", "Hazard_Drumsand", 1000, 1000), dotItem("c", "Hazard_Quicksand", -20000, 0)];
  const without = chart(t, { items });
  assert.equal(without.renderer.pick(...without.at(1000, 1000))?.item, items[0]);
  assert.equal(without.filled().length, 0);
  const withAreas = chart(t, { items, areas: [circle("drumsand", 1000, 1000, 5000)] });
  assert.equal(withAreas.renderer.pick(...withAreas.at(1000, 1000)), null, "the drumsand dot is gone");
  assert.equal(withAreas.renderer.pick(...withAreas.at(-20000, 0))?.item, items[1], "quicksand has no areas here: its dot stays");
  assert.ok(withAreas.filled().length >= 1, "the area is filled");
});

test("chart: the switch, the search and Highlight on hover act on the areas", (t) => {
  const areas = [circle("drumsand", 0, 0, 5000)];
  const off = chart(t, { areas, off: new Set([areaRowKey("drumsand")]) });
  assert.equal(off.filled().length, 0);
  assert.equal(off.renderer.areaAt(...off.at(0, 0)), null);
  assert.equal(chart(t, { areas, tokens: tokensOf("cave") }).filled().length, 0);
  const plain = chart(t, { areas }).filled()[0].at(-1);
  const dimmed = chart(t, { areas, hoverKind: "poi-cave" }).filled()[0].at(-1);
  assert.ok(dimmed < plain, "another kind pointed at: the areas are dimmed");
});

test("chart: what is under the pointer is named, at any zoom", (t) => {
  const c = chart(t, { areas: [circle("radiation-high", 0, 0, 9000), box("quicksand", 3000, 0, 4000, 4000, 45)] });
  assert.deepEqual(c.renderer.areaAt(...c.at(0, 0)), { kind: "radiation-high", title: "High radiation", detail: "Hazard area" });
  assert.equal(c.renderer.areaAt(...c.at(3000, 2000)).title, "Quicksand");
  assert.equal(c.renderer.areaAt(...c.at(-30000, 0)), null);
  assert.equal(chart(t, {}).renderer.areaAt(600, 450), null);
});

test("chart: the outlines are built once and kept; panning and zooming build nothing; a new config answer builds them again", (t) => {
  const c = chart(t, { areas: fakeHazardAreas(300) });
  const built = c.paths.length;
  assert.ok(built > 0 && built <= 16, `a few paths for hundreds of areas, not one for each shape: ${built}`);
  c.cam.cx += 40000; c.draw();
  c.cam.zoom *= 3; c.draw();
  c.cam.zoom /= 9; c.draw();
  assert.equal(c.paths.length, built);
  c.store.s.config = { hazardAreas: areaMap([circle("drumsand", SPOT.x, SPOT.y, 100)]) };
  c.draw();
  assert.ok(c.paths.length > built);
});

test("chart: a frame in which nothing moved copies the areas and paints none; whatever changes them paints them again", (t) => {
  const c = chart(t, { areas: [circle("drumsand", 0, 0, 5000), circle("quicksand", 20000, 0, 5000)] });
  const painted = () => { c.draw(); return c.filled().length > 0; };
  assert.equal(painted(), false, "nothing changed");
  assert.equal(c.calls.filter(c.isLayer).length, 1, "but they are still shown");
  const changes = {
    "the camera moved": () => { c.cam.cx += 100; },
    "the zoom": () => { c.cam.zoom *= 1.5; },
    "the size": () => { c.renderer.resize(1000, 800, 1, { l: 0, t: 0, r: 0, b: 0 }); },
    "the pixel ratio": () => { c.renderer.resize(1000, 800, 2, { l: 0, t: 0, r: 0, b: 0 }); },
    "a switch": () => { c.view.off.add(areaRowKey("quicksand")); },
    "the switch back": () => { c.view.off.delete(areaRowKey("quicksand")); },
    "the search": () => { c.view.tokens = tokensOf("drumsand"); },
    "the highlight": () => { c.view.hoverKind = "poi-cave"; },
    "the list of areas": () => { c.store.s.config = { hazardAreas: areaMap([circle("drumsand", 0, 0, 900)]) }; }
  };
  for (const [name, change] of Object.entries(changes)) {
    change();
    assert.equal(painted(), true, name);
    assert.equal(painted(), false, `${name}, then still`);
  }
  const copies = () => c.calls.filter((x) => x[0] === "drawImage" && typeof x[1]?.getContext === "function" && x[1].width === 2000).length; // the chart is 1000 wide at ratio 2
  c.draw();
  assert.equal(copies(), 1, "shown: copied");
  c.view.off.add(areaRowKey("drumsand"));
  c.draw();
  assert.equal(c.filled().length + copies(), 0, "nothing shown: nothing copied");
});

test("search: each hazard is found by its own name, and the sand and radiation words separate them", () => {
  const shown = (query) => ["quicksand", "drumsand", "radiation-low", "radiation-high"].filter((k) => areaShown(k, new Set(), tokensOf(query)));
  assert.deepEqual(shown("drumsand"), ["drumsand"]);
  assert.deepEqual(shown("Drumsand zone"), ["drumsand"]);
  assert.deepEqual(shown("quicksand"), ["quicksand"]);
  assert.deepEqual(shown("sand"), ["quicksand", "drumsand"]);
  assert.deepEqual(shown("radiation"), ["radiation-low", "radiation-high"]);
  assert.deepEqual(shown("high radiation"), ["radiation-high"]);
  assert.deepEqual(shown("low radiation"), ["radiation-low"]);
  assert.deepEqual(shown("hazard"), ["quicksand", "drumsand", "radiation-low", "radiation-high"]);
  assert.deepEqual(shown("cave"), []);
});

test("status bar: a dot that an area stands for is not counted in its square", () => {
  const shown = dotShownBeside([circle("drumsand", 0, 0, 1)]);
  assert.equal(shown(dotItem("a", "Hazard_Drumsand")), false);
  assert.equal(shown(dotItem("b", "Hazard_Quicksand")), true, "no quicksand areas: its dots are counted");
  assert.equal(dotShownBeside(null)(dotItem("a", "Hazard_Drumsand")), true);
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
  assert.match(main, /dotShownBeside\(areas\)/, "the status bar's tally asks it");
});

test("wiring: the panel is refreshed when the config is read again for the map list", () => {
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
  const reload = /^async function reloadChoices\(\) \{\r?\n[\s\S]*?\r?\n\}/m.exec(main)[0];
  assert.match(reload, /panels\.refreshLayers\(\)/);
});

test("chart: the areas lie under the marks, in every paint", (t) => {
  for (const skin of ["survey", "thumper"]) {
    const items = [dotItem("c", "Hazard_Quicksand", 0, 0)];
    const c = chart(t, { skin, items, areas: [circle("drumsand", 0, 0, 5000)] });
    const [sx, sy] = c.at(0, 0);
    const area = c.calls.findIndex(c.isLayer);
    const mark = c.calls.findIndex((x, i) => i > area && x[0] === "arc" && Math.abs(x[1] - sx) < 1 && Math.abs(x[2] - sy) < 1);
    const markPicture = c.calls.findIndex((x, i) => i > area && x[0] === "drawImage" && Math.abs(x[2] + x[4] / 2 - sx) < 1);
    assert.ok(area >= 0 && (mark > area || markPicture > area), skin);
  }
});

// ---- the game's own look ------------------------------------------------------------------------------------------------------------
// The operator compared with the game's map: drumsand has a grid of dots, a ring of larger ones inside the rim and a thin outline; quicksand
// is striped and has no outline; radiation is a soft haze with no line round it, and Kynes adds its own radiation picture once on each zone.

const areaFills = (c) => c.filled().filter((x) => x[1].ops.length);
const strokesOf = (c) => c.calls.filter((x) => x[0] === "stroke" && x[1] instanceof globalThis.Path2D && x[1].ops.length > 0);
// The ring of dots: each run of it, with the gap it was dashed with and the points it went through.
function rings(c) {
  const out = [];
  let points = [];
  let dash = [];
  for (const x of c.calls) {
    if (x[0] === "beginPath") points = [];
    else if (x[0] === "moveTo" || x[0] === "lineTo") points.push([x[1], x[2]]);
    else if (x[0] === "setLineDash") dash = x[1];
    else if (x[0] === "stroke" && x.style.lineCap === "round" && Math.abs(x.style.lineWidth * c.cam.zoom - 4.4) < 0.01) out.push({ points, gap: dash[1], x });
  }
  return out;
}

test("look: quicksand is filled and striped, with no line round it", (t) => {
  const c = chart(t, { areas: [circle("quicksand", 0, 0, 5000), box("quicksand", 4000, 0, 6000, 3000, 20)] });
  const fills = areaFills(c);
  assert.equal(fills.length, 2, "the sand, then the stripes over it");
  assert.equal(typeof fills[0].style.fillStyle, "string");
  assert.equal(typeof fills[1].style.fillStyle, "object", "a pattern");
  assert.equal(strokesOf(c).length, 0, "no outline");
  assert.equal(c.paths.length, 1, "one ready path");
  assert.equal(fills[0][1].ops.filter((o) => o[0] === "closePath").length, 2);
});

test("look: drumsand has a grid of dots all over, a thin solid outline and a ring of dots inside the rim", (t) => {
  const c = chart(t, { areas: [circle("drumsand", 0, 0, 5000)] });
  const fills = areaFills(c);
  assert.equal(fills.length, 2, "the sand, then the grid of dots over it");
  assert.equal(typeof fills[1].style.fillStyle, "object", "a pattern");
  const [outline, ...more] = strokesOf(c);
  assert.equal(more.length, 0);
  assert.equal(outline[1], fills[0][1], "the outline is the edge of what is filled");
  assert.ok(Math.abs(outline.style.lineWidth * c.cam.zoom - 1.25) < 0.01, "thin at any zoom");
  const [ring, ...others] = rings(c);
  assert.equal(others.length, 0);
  assert.equal(ring.points.length, 64);
  for (const [x, y] of ring.points) near(Math.hypot(x, y), 5000 - 6 / c.cam.zoom, 30, "6 px inside the rim");
});

test("look: the ring's dots are spaced evenly all the way round, with no two bunched where it closes", (t) => {
  const c = chart(t, { areas: [box("drumsand", 0, 0, 20000, 10000, 30)] });
  const [ring] = rings(c);
  const length = ring.points.reduce((sum, [x, y], i) => { const [u, v] = ring.points[(i + 1) % ring.points.length]; return sum + Math.hypot(u - x, v - y); }, 0);
  const count = length / ring.gap;
  near(count, Math.round(count), 1e-6, "a whole number of gaps");
  near(ring.gap * c.cam.zoom, 9, 0.5, "about 9 px");
});

test("look: the ring keeps to the area's side of a hole, and is left off a zone too small on screen to hold it", (t) => {
  const c = chart(t, { areas: [area("drumsand", discPoints(0, 0, 9000), reversed(discPoints(0, 0, 4000)))] });
  const inset = 6 / c.cam.zoom;
  const radii = rings(c).map((r) => Math.hypot(...r.points[0])).sort((a, b) => a - b);
  near(radii[0], 4000 + inset, 30, "outwards from the hole");
  near(radii[1], 9000 - inset, 30, "inwards from the rim");
  assert.equal(rings(chart(t, { areas: [circle("drumsand", 0, 0, 800)] })).length, 0);
});

// Decided for the kind, by its usual width on screen: at the fit view of a real map, circles a hair either side of a per-ring limit differed.
test("look: circles a hair apart in size are drawn alike at every zoom, and the ring comes in gradually", (t) => {
  const c = chart(t, { areas: [circle("drumsand", -30000, 0, 4980), circle("drumsand", 0, 0, 5000), circle("drumsand", 30000, 0, 5020)] });
  // the strength of the ring dots when the middle circle is `px` across: one value for all three circles, or 0 where none has them
  const strengthAt = (px) => {
    c.cam.zoom = px / 10000;
    c.draw();
    const drawn = rings(c);
    assert.ok(drawn.length === 0 || drawn.length === 3, `${px} px: ${drawn.length} of 3 circles have a ring`);
    const strengths = new Set(drawn.map((r) => r.x.style.globalAlpha));
    assert.ok(strengths.size <= 1, `${px} px: ${[...strengths]}`);
    return drawn.length ? drawn[0].x.style.globalAlpha : 0;
  };
  for (const px of [23.95, 24.1, 30, 43.9]) assert.equal(strengthAt(px), 0, `${px} px: none yet`);
  let last = 0;
  for (let px = 44; px <= 54; px += 0.5) {
    const now = strengthAt(px);
    assert.ok(now >= last && now - last <= 0.15, `${px} px: ${last} to ${now}`);
    last = now;
  }
  assert.ok(strengthAt(48) > 0.2 && strengthAt(48) < 0.7, "part way");
  near(strengthAt(52), 0.9, 1e-9, "in full");
  near(strengthAt(200), 0.9, 1e-9, "and no stronger");
});

test("look: a zone far smaller than the usual has no ring: its dots would run into its drum", (t) => {
  const small = circle("drumsand", 40000, 0, 2000); // 0.4 of the usual width
  const c = chart(t, { areas: [circle("drumsand", -30000, 0, 5000), circle("drumsand", 0, 0, 5000), small] });
  const count = (px) => { c.cam.zoom = px / 10000; c.draw(); return rings(c).length; };
  assert.equal(count(120), 2, "48 px across, under what a full drum and its ring need");
  assert.equal(count(140), 3, "56 px across holds both");
});

test("look: radiation is one smooth picture of haze, with no steps and no line round it", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 0, 0, 10000)] });
  assert.equal(areaFills(c).length, 0, "no stepped fills");
  assert.equal(strokesOf(c).length, 0);
  const fades = () => c.made.filter((x) => x[1].data.length === 192 * 192 * 4); // not the paper's grain, which is made the same way
  const made = fades();
  assert.equal(made.length, 1);
  const data = made[0][1].data;
  assert.ok(data.some((v, i) => i % 4 === 3 && v === Math.round(255 * HAZE_LOOKS.survey.low)) && data[3] === 0, "clear outside, full strength inside");
  const copies = () => c.calls.filter(c.isHaze);
  assert.equal(copies().length, 1);
  c.cam.cx += 500; c.draw();
  assert.equal(copies().length, 1);
  assert.equal(fades().length, 1, "made once, then only placed");
});

test("work: a moving frame paints each kind once, whatever the number of areas", (t) => {
  const c = chart(t, { areas: fakeHazardAreas(300) });
  c.cam.cx += 100; c.draw();
  assert.equal(areaFills(c).length, 4, "quicksand and drumsand: a colour and a pattern each");
  assert.equal(strokesOf(c).length, 1, "drumsand's outline");
  assert.ok(c.calls.filter(c.isHaze).length <= 100, "a haze for each radiation zone or group of zones");
});

const isPicture = (x) => x[0] === "drawImage" && (x[1]?.width === 64 || x[1]?.width === 128) && x[4] <= 40 && !x[1].holds?.length;
const pictures = (c) => c.calls.filter(isPicture);
const middle = (x) => [x[2] + x[4] / 2, x[3] + x[5] / 2];

test("look: each radiation zone carries the radiation picture once, inside itself, at a bounded size", (t) => {
  const areas = [circle("radiation-high", 0, 0, 9000), circle("radiation-low", 5000, 0, 20000), circle("radiation-low", 40000, 0, 9000), circle("drumsand", -60000, 0, 9000)];
  const c = chart(t, { areas });
  assert.equal(pictures(c).length, 0, "no picture has arrived");
  globalThis.picturesArrive = true;
  c.draw(); // nothing moved: the picture's arrival alone paints the areas again
  const drawnAt = () => pictures(c).map(middle);
  assert.equal(drawnAt().length, 3, "one for each radiation zone, none for drumsand");
  const world = (p) => c.cam.toWorld(...p);
  const [high, ...low] = drawnAt().map(world);
  assert.ok(Math.hypot(...high) < 9000);
  for (const at of low) assert.ok(Math.hypot(...at) > 9000, "not on the high zone");
  const sizes = () => pictures(c).map((x) => x[4]);
  assert.ok(sizes().every((s) => s >= 20 && s <= 30), `${sizes()}`);
  c.cam.zoom *= 40; c.cam.cx = 0; c.cam.cy = 0; c.draw();
  assert.ok(sizes().every((s) => s === 30), "it does not grow without bound");
  c.view.off.add(areaRowKey("radiation-low"));
  c.draw();
  assert.equal(pictures(c).length, 0, "it goes with its switch");
});

test("look: the radiation picture lies on the areas' own canvas, under every mark", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 0, 0, 20000)], items: [dotItem("c", "Hazard_Quicksand", 0, 0)] });
  globalThis.picturesArrive = true;
  c.cam.cx += 1; // the areas are painted again (the picture may already be held from the check before)
  c.draw();
  const picture = c.calls.findIndex(isPicture);
  const copied = c.calls.findIndex(c.isLayer);
  assert.ok(picture >= 0 && picture < copied, "painted before the areas are copied onto the chart");
});

// Seen from far off a zone is a few pixels: the grid and the picture would not be seen.
test("look: a zone only a few pixels across has no grid of dots and no picture", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 0, 0, 900), circle("drumsand", 0, 20000, 500)] });
  globalThis.picturesArrive = true;
  c.cam.cx += 1; // painted again
  c.draw();
  assert.equal(areaFills(c).length, 1, "the sand alone");
  assert.equal(pictures(c).length, 0);
  c.cam.zoom *= 10;
  c.cam.cx = 0; c.cam.cy = 0;
  c.draw();
  assert.equal(areaFills(c).length, 2, "closer, the grid is there");
  assert.ok(pictures(c).length >= 1, "and the picture");
});

// ---- places.json -------------------------------------------------------------------------------------------------------------------

test("places file: the areas are read with the places; a bad part refuses the areas only, and the last good ones stay", () => {
  const good = { HaggaBasin: [], hazardAreas: areaMap([circle("quicksand", 1, 2, 3)]) };
  assert.deepEqual(parsePlacesFile(JSON.stringify(good)).byMap.hazardAreas, good.hazardAreas);
  assert.equal("hazardAreas" in parsePlacesFile("{}").byMap, false, "a file without them is as before");
  assert.deepEqual(parsePlacesFile(JSON.stringify({ HaggaBasin: [], hazardAreas: areaMap([circle("lava", 0, 0, 1)]) })), { byMap: { HaggaBasin: [] }, areasReason: "bad_kind" });
  const logs = [];
  let body = JSON.stringify(good);
  let mtimeMs = 1;
  const load = createPlacesLoader("places.json", { readFile: () => body, stat: () => ({ mtimeMs, size: body.length }), log: (e, f) => logs.push([e, f]) });
  const store = createStaticStore({ client: {}, publicTypes: ["hazard"], places: load });
  assert.deepEqual(store.hazardAreas(), good.hazardAreas);
  const place = { name: "Invented" };
  body = JSON.stringify({ HaggaBasin: [place], hazardAreas: 5 }); mtimeMs = 2;
  assert.deepEqual(store.hazardAreas(), good.hazardAreas);
  assert.deepEqual(load().HaggaBasin, [place], "the places of the file are taken");
  assert.deepEqual(logs, [["map.places.areas_refused", { reason: "not_an_object" }]]);
  body = JSON.stringify({ HaggaBasin: [], hazardAreas: { HaggaBasin: [{ kind: "quicksand", circles: [[1, 2, 3]], boxes: [] }] } }); mtimeMs = 3;
  assert.deepEqual(store.hazardAreas(), good.hazardAreas, "a file in the old form");
  assert.deepEqual(logs.at(-1), ["map.places.areas_refused", { reason: "old_form" }]);
  body = JSON.stringify({ HaggaBasin: [] }); mtimeMs = 4;
  assert.equal(store.hazardAreas(), null, "a file that no longer has them: they are gone");
});

test("store: no areas where the operator does not publish hazards, or has none", () => {
  const places = () => ({ hazardAreas: areaMap([circle("quicksand", 1, 2, 3)]) });
  assert.equal(createStaticStore({ client: {}, publicTypes: ["ore"], places }).hazardAreas(), null);
  assert.equal(createStaticStore({ client: {}, publicTypes: ["hazard"] }).hazardAreas(), null);
  assert.equal(createStaticStore({ client: {}, publicTypes: ["hazard"], places: () => ({ hazardAreas: { HaggaBasin: [] } }) }).hazardAreas(), null);
});

// ---- the config answer --------------------------------------------------------------------------------------------------------------

async function service(t, store, basePath = "", extra = {}) {
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["hazard"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "", basePath };
  const hub = { status: () => ({}), subscribe: () => () => {}, history: () => [], historySpan: () => 0 };
  const server = await new Promise((ok) => { const s = createMapApp({ config, hub, store, ...extra }).listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}${basePath}`;
}
// fetch() unpacks gzip by itself and always offers it: the plain request is made by hand.
const raw = (url, headers = {}) => new Promise((ok, no) => {
  request(url, { headers }, (res) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) })); }).on("error", no).end();
});

test("config answer: without areas it is as it was; with them it carries them, with a tag, compressed when asked", async (t) => {
  let areas = null;
  for (const base of ["", "/kynes"]) {
    areas = null;
    const url = `${await service(t, { hazardAreas: () => areas }, base)}/api/map/config`;
    const bare = await raw(url, { "accept-encoding": "gzip" });
    assert.equal(bare.status, 200);
    assert.equal(bare.headers["cache-control"], "no-store");
    assert.equal(bare.headers.etag, undefined);
    assert.equal(bare.headers["content-encoding"], undefined);
    assert.equal("hazardAreas" in JSON.parse(bare.body), false);

    areas = areaMap(fakeHazardAreas(100));
    const plain = await raw(url);
    assert.equal(plain.headers["cache-control"], "no-cache");
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.match(plain.headers.vary, /Accept-Encoding/);
    assert.deepEqual(JSON.parse(plain.body).hazardAreas, areas);
    const packed = await raw(url, { "accept-encoding": "gzip" });
    assert.equal(packed.headers["content-encoding"], "gzip");
    assert.ok(packed.body.length < plain.body.length / 2);
    assert.deepEqual(JSON.parse(gunzipSync(packed.body)).hazardAreas, areas);
    assert.notEqual(packed.headers.etag, plain.headers.etag);
    const again = await raw(url, { "accept-encoding": "gzip", "if-none-match": packed.headers.etag });
    assert.equal(again.status, 304);
    assert.equal(again.body.length, 0);
    // kept by a browser, so it must hold nothing of one visitor's
    const signedIn = await raw(url, { "accept-encoding": "gzip", cookie: "kynes_session=invented" });
    assert.equal(signedIn.headers.etag, packed.headers.etag);
    assert.equal(signedIn.headers["set-cookie"], undefined);
    areas = areaMap([circle("quicksand", 0, 0, 1)]);
    assert.equal((await raw(url, { "accept-encoding": "gzip", "if-none-match": packed.headers.etag })).status, 200, "changed areas are sent again");
  }
  const none = await raw(`${await service(t, {})}/api/map/config`);
  assert.equal(none.status, 200, "a store that knows nothing of areas");
  assert.equal(none.headers.etag, undefined);
});

test("config answer: where compressing fails it goes uncompressed, so the map still opens; it is logged and not kept", async (t) => {
  let fail = true;
  const compress = async (bytes) => { if (fail) { fail = false; throw new Error("no memory"); } return gzipSync(bytes); };
  const logged = [];
  const fields = {};
  const url = `${await service(t, { hazardAreas: () => areaMap([circle("quicksand", 0, 0, 1)]) }, "", { compress, log: (event, more) => { logged.push(event); fields[event] = more; } })}/api/map/config`;
  const plain = await raw(url, { "accept-encoding": "gzip" });
  assert.equal(plain.status, 200);
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.doesNotMatch(plain.headers.etag, /-gz/, "the tag is that of what was sent");
  assert.equal(JSON.parse(plain.body).hazardAreas.HaggaBasin.length, 1);
  assert.ok(logged.includes("map.config.compress_failed"), `${logged}`);
  assert.equal(fields["map.config.compress_failed"].why, "no memory", "and why");
  const next = await raw(url, { "accept-encoding": "gzip" });
  assert.equal(next.headers["content-encoding"], "gzip");
  assert.equal(JSON.parse(gunzipSync(next.body)).hazardAreas.HaggaBasin.length, 1);
});

test("page: the config is asked again with its tag, and a 304 keeps what is held", async () => {
  const sent = [];
  let answer = { status: 200, etag: '"a"', body: { maps: [], hazardAreas: areaMap([circle("quicksand", 0, 0, 1)]) } };
  const fetchImpl = async (url, o) => {
    sent.push(o.headers?.["if-none-match"]);
    return { ok: answer.status === 200, status: answer.status, headers: { get: () => answer.etag }, json: async () => answer.body };
  };
  const store = createStore({ fetchImpl, EventSourceImpl: class {} });
  const first = await store.loadConfig();
  answer = { status: 304 };
  assert.equal(await store.loadConfig(), first);
  assert.equal(store.s.config, first);
  answer = { status: 200, etag: null, body: { maps: [] } };
  assert.equal("hazardAreas" in (await store.loadConfig()), false);
  await store.loadConfig();
  assert.deepEqual(sent, [undefined, '"a"', '"a"', undefined]);
});

// ---- from the game's export ---------------------------------------------------------------------------------------------------------

// The export's shape, with invented numbers: property names end in generated ids.
const V = (X, Y) => ({ X, Y, Z: 5 });
const exportArea = (type, { spheres = [], boxes = [] } = {}) => ({
  "Type_2_AA11": `NewEnumerator${type}`,
  "Spheres_5_BB22": spheres.map(([x, y]) => V(x, y)),
  "SpheresRadius_7_CC33": spheres.map(([, , r]) => r),
  "Boxes_9_DD44": boxes.map(([x, y]) => V(x, y)),
  "BoxesSize_11_EE55": boxes.map(([, , w, h]) => V(w, h)),
  "BoxesRotation_13_FF66": boxes.map(([, , , , yaw, pitch = 0]) => ({ Pitch: pitch, Yaw: yaw, Roll: 0 }))
});
const worldAssets = (hagga, deep) => ({ assets: [
  { id: "DA_Something_Else", properties: {} },
  ...(hagga ? [{ id: "DA_WorldMap_AreasData_Survival_1", properties: { Areas: hagga } }] : []),
  ...(deep ? [{ id: "DA_WorldMap_AreasData_DeepDesert_1", properties: { Areas: deep } }] : [])
] });

test("converter: each of the game's areas is written as its own outline, by the game's formula; a box's size is the whole side", () => {
  const { areas, counts, unknown, points, repeated } = convertAreas(worldAssets(
    [
      exportArea(0, { spheres: [[10, -20, 3000]] }),
      exportArea(1, { boxes: [[50000, 2000, 20000, 10000, 360]] }),
      exportArea(2, { spheres: [[0, 40000, 3000]] }),
      exportArea(2, { spheres: [[9800, 40000, 3000]] }), // 3800 from the one before: two areas, not one
      exportArea(2, { spheres: [[0, 40000, 3000]] }), // the same area again
      exportArea(3, { spheres: [[0, 80000, 3000]] }),
      exportArea(9, { spheres: [[0, 0, 500]] }),
      exportArea(2)
    ],
    [exportArea(2, { spheres: [[7, 8, 900]] })]
  ));
  assert.deepEqual(areas.HaggaBasin.map((a) => [a.kind, a.rings.length]), [["drumsand", 1], ["radiation-low", 1], ["quicksand", 1], ["quicksand", 1], ["radiation-high", 1]]);
  const [drum, rad] = areasOf({ hazardAreas: areas }, "HaggaBasin");
  for (const [x, y] of pairs(drum.rings[0])) near(Math.hypot(x - 10, y + 20), 4000, 150, "a circle of 3000");
  const [minX, minY, maxX, maxY] = extent(rad.rings);
  near(minX, 35000, 150, "left"); near(maxX, 65000, 150, "right"); near(minY, -8000, 150, "low"); near(maxY, 12000, 150, "high");
  assert.deepEqual(counts.HaggaBasin, { drumsand: 1, "radiation-low": 1, quicksand: 2, "radiation-high": 1 });
  assert.deepEqual(unknown, { HaggaBasin: 1 });
  assert.deepEqual(repeated, { HaggaBasin: 1 });
  assert.equal(points.HaggaBasin, areas.HaggaBasin.reduce((n, a) => n + a.rings.reduce((m, r) => m + r.length / 2, 0), 0));
});

test("converter: Hagga Basin's edges are kept fine, about a pixel at its closest zoom", () => {
  const { areas } = convertAreas(worldAssets([exportArea(2, { spheres: [[0, 0, 6000]] })]));
  const worst = Math.max(...areasOf({ hazardAreas: areas }, "HaggaBasin")[0].rings.flatMap((ring) => pairs(ring).map(([x, y], i, all) => { const [u, v] = all[(i + 1) % all.length]; return 7000 - Math.hypot((x + u) / 2, (y + v) / 2); })));
  assert.ok(worst <= 45, `${worst}`);
});

const LEFT_OUT = /the Deep Desert list marks the boundaries between its 3x3 sector blocks, not quicksand on the surface/;

test("converter: the Deep Desert's list is left out, one line says why, and that is no loss", (t) => {
  const sand = [exportArea(2, { spheres: [[1, 1, 100]] })];
  const made = convertAreas(worldAssets(sand, sand));
  assert.deepEqual(Object.keys(made.areas), ["HaggaBasin"]);
  assert.deepEqual(made.leftOut, ["DeepDesert"]);
  assert.deepEqual(convertAreas(worldAssets(sand)).leftOut, []);
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "world-assets.json"), JSON.stringify(worldAssets(sand, sand)));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const withAreas = [...args, "--world-assets", join(dir, "world-assets.json")];
  const said = [];
  const say = { out: (s) => said.push(s) };
  run(withAreas, say);
  assert.equal(said.filter((line) => LEFT_OUT.test(line)).length, 1);
  // a file made before, with areas for the Deep Desert: they go without being counted as a loss
  const file = join(dir, "out", "places.json");
  const older = { HaggaBasin: [], hazardAreas: { HaggaBasin: [circle("quicksand", 0, 0, 100)], DeepDesert: [circle("quicksand", 0, 0, 100)] } };
  writeFileSync(file, JSON.stringify(older));
  said.length = 0;
  run(withAreas, say);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")).hazardAreas), ["HaggaBasin"]);
  assert.doesNotMatch(said.join("\n"), /had hazard areas/);
  writeFileSync(file, JSON.stringify({ ...older, hazardAreas: { DeepDesert: older.hazardAreas.DeepDesert } }));
  run(args, say);
  assert.equal("hazardAreas" in JSON.parse(readFileSync(file, "utf8")), false, "nothing but the Deep Desert's: written without the world assets too");
});

test("converter: an areas asset that is not there is named, not passed over in silence", () => {
  assert.throws(() => convertAreas(worldAssets(null, [exportArea(2, { spheres: [[1, 1, 100]] })])), /no DA_WorldMap_AreasData_Survival_1/);
});

// A map that has areas in the file being replaced is never left with none by accident: a game patch that renames a type or an asset would do it.
test("converter: it refuses, writing nothing, where a map that had areas would end with none", (t) => {
  const dir = tmp(t);
  const sand = [exportArea(2, { spheres: [[1, 1, 100]] })];
  const other = [exportArea(9, { spheres: [[1, 1, 100]] })];
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const assets = (name, value) => { writeFileSync(join(dir, name), JSON.stringify(value)); return ["--world-assets", join(dir, name)]; };
  const said = [];
  const say = { out: (s) => said.push(s) };
  run([...args, ...assets("good.json", worldAssets(sand))], say);
  const file = join(dir, "out", "places.json");
  const before = readFileSync(file, "utf8");
  const cases = {
    "no --world-assets": [[], /areas for HaggaBasin and the new one[\s\S]*no --world-assets/],
    "type names the script does not know": [assets("types.json", worldAssets(other)), /areas for HaggaBasin and the new one[\s\S]*type this script does not know/],
    "empty lists": [assets("empty.json", worldAssets([])), /areas for HaggaBasin and the new one[\s\S]*empty/]
  };
  for (const [name, [more, message]] of Object.entries(cases)) {
    assert.throws(() => run([...args, ...more], say), (e) => e instanceof ExportError && message.test(e.message) && /--allow-areas-lost/.test(e.message), name);
    assert.equal(readFileSync(file, "utf8"), before, `${name}: the file is as it was`);
  }
  // one map of two loses its areas, in an invented file
  const two = JSON.stringify({ HaggaBasin: [], hazardAreas: { HaggaBasin: [circle("quicksand", 0, 0, 100)], PolarCap: [circle("quicksand", 0, 0, 100)] } });
  writeFileSync(file, two);
  assert.throws(() => run([...args, "--world-assets", join(dir, "good.json")], say), (e) => e instanceof ExportError && /areas for PolarCap and the new one/.test(e.message));
  assert.equal(readFileSync(file, "utf8"), two);
  said.length = 0;
  run([...args, "--allow-areas-lost"], say);
  assert.equal("hazardAreas" in JSON.parse(readFileSync(file, "utf8")), false, "allowed by name");
  assert.match(said.join("\n"), /warning: the places.json replaced had hazard areas for HaggaBasin and PolarCap/);
});

test("converter: a file it cannot read is taken to have areas, and is not replaced by one without them", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const quiet = { out: () => {} };
  run(args, quiet);
  const file = join(dir, "out", "places.json");
  writeFileSync(file, "{ cut off");
  assert.throws(() => run(args, quiet), (e) => e instanceof ExportError && /cannot be read[\s\S]*--allow-areas-lost/.test(e.message));
  assert.equal(readFileSync(file, "utf8"), "{ cut off");
  run([...args, "--allow-areas-lost"], quiet);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).HaggaBasin, []);
});

test("converter: a map that ends with no areas is said, also where there was no file before", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "world-assets.json"), JSON.stringify(worldAssets([exportArea(9, { spheres: [[1, 1, 100]] })])));
  const said = [];
  run(["--places", join(dir, "places.json.in"), "--out", join(dir, "out"), "--world-assets", join(dir, "world-assets.json")], { out: (s) => said.push(s) });
  assert.match(said.join("\n"), /warning: no hazard areas for HaggaBasin/);
});

test("converter: the new file is given the old one's owner, and where that is refused it says so", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const file = join(dir, "out", "places.json");
  const said = [];
  const given = [];
  const out = (s) => said.push(s);
  const chown = (path, uid, gid) => given.push([path.endsWith(".tmp"), uid, gid]);
  run(args, { out, chown });
  assert.deepEqual(given, [], "a new file has no owner to keep");
  const { uid, gid } = statSync(file);
  run(args, { out, chown });
  assert.deepEqual(given, [[true, uid, gid]], "before it takes the old one's place");
  assert.doesNotMatch(said.join("\n"), /owner/);
  given.length = 0;
  run(args, { out, chown: (path, u, g) => { chown(path, u, g); if (u !== -1) throw Object.assign(new Error("no"), { code: "EPERM" }); } });
  assert.deepEqual(given, [[true, uid, gid], [true, -1, gid]], "the group is kept where the owner cannot be");
  assert.match(said.join("\n"), /warning: places.json could not be given the owner/);
});

test("converter: a places.json it cannot look at is not replaced", { skip: process.platform === "win32" && "links need a right Windows does not give by default" }, (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "world-assets.json"), JSON.stringify(worldAssets([exportArea(2, { spheres: [[1, 1, 100]] })])));
  const args = ["--places", join(dir, "places.json.in"), "--world-assets", join(dir, "world-assets.json"), "--out", join(dir, "out")];
  run(args, { out: () => {} });
  const file = join(dir, "out", "places.json");
  rmSync(file);
  symlinkSync(file, file); // a link to itself: looking at it fails with something other than "not there"
  assert.throws(() => run(args, { out: () => {} }), (e) => e instanceof ExportError && /could not be written \(ELOOP\)/.test(e.message));
  assert.deepEqual(readdirSync(join(dir, "out")), ["places.json"]);
});

test("converter: a kind that would disappear from a map is refused like a whole map, and allowed by the same flag", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const sand = exportArea(2, { spheres: [[1, 1, 100]] });
  const assets = (name, areas) => { writeFileSync(join(dir, name), JSON.stringify(worldAssets(areas))); return ["--world-assets", join(dir, name)]; };
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const said = [];
  const say = { out: (s) => said.push(s) };
  run([...args, ...assets("both.json", [sand, exportArea(0, { spheres: [[50000, 1, 100]] })])], say);
  const file = join(dir, "out", "places.json");
  const before = readFileSync(file, "utf8");
  const refused = (why) => (e) => e instanceof ExportError && /areas for drumsand on HaggaBasin and the new one would have none/.test(e.message) && why.test(e.message) && /--allow-areas-lost/.test(e.message);
  assert.throws(() => run([...args, ...assets("renamed.json", [sand, exportArea(9, { spheres: [[50000, 1, 100]] })])], say), refused(/type this script does not know/));
  assert.throws(() => run([...args, ...assets("gone.json", [sand])], say), refused(/none of that kind/));
  assert.equal(readFileSync(file, "utf8"), before);
  said.length = 0;
  run([...args, ...assets("gone.json", [sand]), "--allow-areas-lost"], say);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).hazardAreas.HaggaBasin.map((a) => a.kind), ["quicksand"]);
  assert.match(said.join("\n"), /warning: the places.json replaced had hazard areas for drumsand on HaggaBasin/);
});

test("converter: a places.json that is a link to a file that is not there is refused, not replaced", { skip: process.platform === "win32" && "links need a right Windows does not give by default" }, (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  run(args, { out: () => {} });
  const file = join(dir, "out", "places.json");
  rmSync(file);
  symlinkSync(join(dir, "elsewhere.json"), file);
  assert.throws(() => run(args, { out: () => {} }), (e) => e instanceof ExportError && /is a link to a file that is not there/.test(e.message));
  assert.ok(lstatSync(file).isSymbolicLink(), "still the link");
  assert.deepEqual(readdirSync(join(dir, "out")), ["places.json"]);
});

test("converter: --allow-areas-lost writes the file without areas also where the export no longer has their asset", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const assets = (name, value) => { writeFileSync(join(dir, name), JSON.stringify(value)); return ["--world-assets", join(dir, name)]; };
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const said = [];
  const say = { out: (s) => said.push(s) };
  run([...args, ...assets("good.json", worldAssets([exportArea(2, { spheres: [[1, 1, 100]] })]))], say);
  const file = join(dir, "out", "places.json");
  const before = readFileSync(file, "utf8");
  assert.throws(() => run([...args, ...assets("renamed.json", worldAssets())], say), (e) => e instanceof ExportError && /no areas/.test(e.message) && /--allow-areas-lost/.test(e.message));
  assert.equal(readFileSync(file, "utf8"), before);
  said.length = 0;
  run([...args, ...assets("renamed.json", worldAssets()), "--allow-areas-lost"], say);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).hazardAreas?.HaggaBasin, undefined);
  assert.match(said.join("\n"), /no hazard areas for HaggaBasin: the world assets file has no DA_WorldMap_AreasData_Survival_1/);
  assert.match(said.join("\n"), /warning: the places.json replaced had hazard areas for HaggaBasin/);
});

test("converter: an old area without a kind is not a kind that can be lost", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "assets.json"), JSON.stringify(worldAssets([exportArea(2, { spheres: [[1, 1, 100]] })])));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out"), "--world-assets", join(dir, "assets.json")];
  run(args, { out: () => {} });
  const file = join(dir, "out", "places.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  data.hazardAreas.HaggaBasin.push({ rings: [] });
  writeFileSync(file, JSON.stringify(data));
  run(args, { out: () => {} });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).hazardAreas.HaggaBasin.map((a) => a.kind), ["quicksand"]);
});

test("converter: an area with no size is counted and said, not passed over", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const sand = exportArea(2, { spheres: [[1, 1, 100]] });
  const assets = (name, areas) => { writeFileSync(join(dir, name), JSON.stringify(worldAssets(areas))); return ["--world-assets", join(dir, name)]; };
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const said = [];
  const say = { out: (s) => said.push(s) };
  run([...args, ...assets("both.json", [sand, exportArea(0, { spheres: [[50000, 1, 100]] })])], say);
  const nothing = [sand, exportArea(0, { spheres: [[50000, 1, 0]] })];
  assert.throws(() => run([...args, ...assets("flat.json", nothing)], say), (e) => e instanceof ExportError && /drumsand on HaggaBasin[\s\S]*no shape to draw/.test(e.message));
  said.length = 0;
  run([...args, ...assets("flat.json", nothing), "--allow-areas-lost"], say);
  assert.match(said.join("\n"), /not carried \(an area with no shape to draw\): 1/);
});

test("converter: a write that fails leaves the file that was there whole, and nothing beside it", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  const args = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  const quiet = { out: () => {} };
  run(args, quiet);
  const file = join(dir, "out", "places.json");
  const before = readFileSync(file, "utf8");
  chmodSync(file, 0o644);
  const full = (path, data, options) => { writeFileSync(path, data.slice(0, 5), options); throw Object.assign(new Error("no space"), { code: "ENOSPC" }); };
  assert.throws(() => run(args, { ...quiet, writeFile: full }), (e) => e instanceof ExportError && /could not be written \(ENOSPC\)/.test(e.message));
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(readdirSync(join(dir, "out")), ["places.json"]);
  run(args, quiet);
  assert.deepEqual(readdirSync(join(dir, "out")), ["places.json"]);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o644, "the mode the operator gave it is kept");
});

test("converter: what is not as expected refuses the whole export", () => {
  const bad = (area) => () => convertAreas(worldAssets([area]));
  assert.throws(() => convertAreas(null), ExportError);
  assert.throws(() => convertAreas({ assets: {} }), ExportError);
  assert.throws(() => convertAreas(worldAssets()), /no areas/);
  assert.throws(() => convertAreas({ assets: [{ id: "DA_WorldMap_AreasData_Survival_1", properties: {} }] }), ExportError);
  assert.throws(bad(null), ExportError);
  assert.throws(bad({}), ExportError);
  const short = exportArea(2, { spheres: [[1, 1, 100]] });
  short["SpheresRadius_7_CC33"] = [];
  assert.throws(bad(short), ExportError);
  const twice = exportArea(2, { spheres: [[1, 1, 100]] });
  twice["Type_3_ZZ"] = "NewEnumerator0";
  assert.throws(bad(twice), ExportError);
  assert.throws(bad(exportArea(2, { spheres: [[1, 1, "far"]] })), ExportError);
  assert.throws(bad(exportArea(2, { spheres: [[99_000_000, 1, 1]] })), ExportError);
  assert.throws(bad(exportArea(2, { spheres: [[1, 1, -1]] })), ExportError);
  assert.throws(bad(exportArea(2, { boxes: [[1, 1, -5, 5, 0]] })), ExportError);
  assert.throws(bad(exportArea(2, { boxes: [[1, 1, 9_000_000, 9_000_000, 0]] })), ExportError);
  assert.throws(bad(exportArea(2, { boxes: [[1, 1, 5, 5, 0, 20]] })), /tilted/);
});

test("converter: --world-assets adds the areas to places.json and prints counts only", (t) => {
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "world-assets.json"), JSON.stringify(worldAssets([exportArea(2, { spheres: [[123456, -654321, 777]] })])));
  const said = [];
  const argv = ["--places", join(dir, "places.json.in"), "--out", join(dir, "out")];
  run([...argv, "--world-assets", join(dir, "world-assets.json")], { out: (s) => said.push(s) });
  const made = readFileSync(join(dir, "out", "places.json"), "utf8");
  const [written] = areasOf({ hazardAreas: parsePlacesFile(made).byMap.hazardAreas }, "HaggaBasin");
  for (const [x, y] of pairs(written.rings[0])) near(Math.hypot(x - 123456, y + 654321), 1777, 150, "the shape in the file");
  assert.doesNotMatch(made, /circles|boxes/);
  assert.match(said.join("\n"), /hazard areas, HaggaBasin: 1 \(quicksand 1\), \d+ outline points/);
  assert.doesNotMatch(said.join("\n"), /123456|654321|777/);
  said.length = 0;
  run([...argv, "--allow-areas-lost"], { out: (s) => said.push(s) });
  assert.equal("hazardAreas" in JSON.parse(readFileSync(join(dir, "out", "places.json"), "utf8")), false, "without the option the file is as before");
  assert.match(said.join("\n"), /no hazard areas/);
  assert.equal(convertExport({ places: { HaggaBasin: [] } }).areaReport, null);
});

// ---- the map's frame ------------------------------------------------------------------------------------------------------------------
// The game's map stops its areas at its edge. The frame here is the chart's picture: -400,000 to 400,000 each way.

test("frame: the areas are painted clipped to the map's frame", (t) => {
  const c = chart(t, { areas: [circle("quicksand", 400000, 0, 20000)] });
  c.cam.cx = 390000; c.draw();
  const at = (name, from = 0) => c.calls.findIndex((x, i) => i >= from && x[0] === name);
  const rect = c.calls.findIndex((x) => x[0] === "rect" && x[1] === -400000 && x[2] === -400000 && x[3] === 800000 && x[4] === 800000);
  assert.ok(rect >= 0, "the frame, in world units");
  const clip = at("clip", rect);
  const fill = c.calls.findIndex(c.isArea);
  const copy = c.calls.findIndex(c.isLayer);
  assert.ok(clip > rect && clip < fill, "clipped before anything is painted");
  const world = c.calls.slice(0, rect).filter((x) => x[0] === "setTransform").at(-1);
  assert.equal(world[1], c.cam.zoom, "under the transform of the world");
  // the save the clip was made under is closed after the last area is painted and before the areas are copied onto the chart
  const save = c.calls.slice(0, rect).map((x) => x[0]).lastIndexOf("save");
  let depth = 0;
  const closed = c.calls.findIndex((x, i) => i >= save && (depth += x[0] === "save" ? 1 : x[0] === "restore" ? -1 : 0) === 0);
  const lastFill = c.calls.map(c.isArea).lastIndexOf(true);
  assert.ok(save >= 0 && closed > lastFill && closed < copy, `${save} ${closed} ${lastFill} ${copy}`);
});

test("frame: outside it nothing answers to the pointer", (t) => {
  const c = chart(t, { areas: [circle("quicksand", 400000, 0, 20000), circle("radiation-high", 0, -400000, 20000)] });
  assert.equal(c.renderer.areaAt(...c.at(395000, 0))?.title, "Quicksand");
  assert.equal(c.renderer.areaAt(...c.at(405000, 0)), null);
  assert.equal(c.renderer.areaAt(...c.at(0, -395000))?.title, "High radiation");
  assert.equal(c.renderer.areaAt(...c.at(0, -405000)), null);
});

test("frame: a radiation zone over the edge carries its picture inside the frame", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 405000, 0, 30000)] });
  globalThis.picturesArrive = true;
  c.cam.cx = 390000; c.draw();
  const [picture, ...more] = pictures(c);
  assert.ok(picture && !more.length);
  const [x] = c.cam.toWorld(picture[2] + picture[4], picture[3]); // its right edge
  assert.ok(x <= 400000, `${x}`);
});

test("frame: an area wholly outside it is neither counted nor listed", () => {
  const config = { hazardAreas: areaMap([circle("quicksand", 0, 0, 500), circle("quicksand", 450000, 0, 500), circle("drumsand", 400200, 0, 500)]) };
  const frame = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  assert.equal(areasOf(config, "HaggaBasin").length, 3, "no frame: all of them");
  const inside = areasOf(config, "HaggaBasin", frame);
  assert.deepEqual(inside.map((a) => a.kind), ["quicksand", "drumsand"]);
  assert.equal(areasOf(config, "HaggaBasin", { ...frame }), inside, "the same list again, so what is built from it is kept");
  assert.equal(areasOf({ hazardAreas: areaMap([circle("quicksand", 450000, 0, 500)]) }, "HaggaBasin", frame), null);
});

// ---- the haze of two zones ------------------------------------------------------------------------------------------------------------

const looksOf = ["survey", "survey-dark", "thumper-light", "thumper"];

test("haze looks: light enough to read the ground through, and high told from low, in each of the four looks", () => {
  assert.deepEqual(Object.keys(HAZE_LOOKS).sort(), [...looksOf].sort());
  // The ground under the game's high zones, as each look draws it: the luminance of its darker and lighter tenth.
  const ground = { survey: [57, 112], "survey-dark": [21, 41], "thumper-light": [174, 191], thumper: [15, 26] };
  for (const paint of looksOf) {
    const { colour: [r, g, b], low, high } = HAZE_LOOKS[paint];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const [dark, light] = ground[paint];
    const seen = (v) => (1 - high) * v + high * lum;
    const kept = (seen(light) - seen(dark)) / (seen(light) + seen(dark)) / ((light - dark) / (light + dark));
    assert.ok(kept >= 0.7, `${paint}: the ground keeps ${kept.toFixed(2)} of its contrast`);
    assert.ok(high >= 2 * low && low >= 0.04, `${paint}: ${low} and ${high}`);
  }
});

test("haze: where low and high lie over one another the stronger shows, never the sum, and the step up is soft", () => {
  const low = new Uint8ClampedArray([0, 128, 255, 255, 255, 255, 255, 0]);
  const high = new Uint8ClampedArray([0, 0, 0, 64, 128, 192, 255, 255]);
  const mixed = [...hazeBlend(low, high, 0.1, 0.3)];
  assert.deepEqual([mixed[0], mixed[2], mixed[6], mixed[7]], [0, 26, 77, 77], "nothing, low alone, both at their heart, high alone");
  assert.equal(mixed[1], 13);
  for (let i = 3; i <= 6; i += 1) assert.ok(mixed[i] > mixed[i - 1] && mixed[i] <= 77, `${mixed}`);
  assert.deepEqual([...hazeBlend(low, high, 0.1, 0.02)].slice(2, 7), [26, 26, 26, 26, 26], "a high zone dimmed below the low one takes nothing from it");
  assert.deepEqual([...hazeBlend(null, high, 0.1, 0.3)].slice(6), [77, 77]);
  assert.deepEqual([...hazeBlend(low, null, 0.1, 0.3)].slice(1, 3), [13, 26]);
});

// The pictures of the haze made so far (the paper's grain is made the same way, at another size), and the strength at a world point of the last one.
const hazes = (c) => c.made.filter((x) => x[1].data.length === 192 * 192 * 4);
const strengthAt = (c, x, y, reach) => {
  const { data } = hazes(c).at(-1)[1];
  const [i, j] = [x, y].map((v) => Math.floor(((v + reach) / (2 * reach)) * 192));
  return data[(j * 192 + i) * 4 + 3];
};
const overlapping = [circle("radiation-low", 0, 0, 20000), circle("radiation-high", 0, 0, 8000)];

test("look: a low and a high zone over one another are one picture, the high one's strength at its heart", (t) => {
  const c = chart(t, { areas: overlapping });
  assert.equal(hazes(c).length, 1);
  assert.equal(c.calls.filter(c.isHaze).length, 1, "one copy a frame for the two");
  assert.equal(c.calls.filter(c.isHaze)[0].at(-1), 1, "the strength is in the picture");
  const { low, high } = HAZE_LOOKS.survey;
  assert.equal(strengthAt(c, 0, 0, 20000), Math.round(255 * high));
  assert.equal(strengthAt(c, -10000, 0, 20000), Math.round(255 * low));
  const all = hazes(c)[0][1].data.filter((_, i) => i % 4 === 3);
  assert.equal(Math.max(...all), Math.round(255 * high), "never the two added");
});

test("look: the haze follows the switches, the highlight and the look", (t) => {
  const c = chart(t, { areas: overlapping });
  const { low, high } = HAZE_LOOKS.survey;
  c.view.tokens = tokensOf("high"); // the two share a row and its switch: the search tells them apart
  c.draw();
  assert.deepEqual([strengthAt(c, 0, 0, 20000), strengthAt(c, -10000, 0, 20000)], [Math.round(255 * high), 0]);
  c.view.tokens = [];
  c.view.hoverKind = "poi-cave"; // another kind pointed at: both are dimmed
  c.draw();
  assert.deepEqual([strengthAt(c, 0, 0, 20000), strengthAt(c, -10000, 0, 20000)], [Math.round(255 * 0.16 * high), Math.round(255 * 0.16 * low)]);
  c.view.hoverKind = null;
  c.view.paint = "thumper";
  c.draw();
  assert.equal(strengthAt(c, 0, 0, 20000), Math.round(255 * HAZE_LOOKS.thumper.high), "painted again for the other look");
  assert.deepEqual([...hazes(c).at(-1)[1].data.slice(0, 3)], HAZE_LOOKS.thumper.colour);
});

test("areas: a ring with no size is a bad shape, so that it never reaches the haze's picture", () => {
  assert.equal(reasonOf(areaMap([{ kind: "radiation-low", rings: [[5, 5, 0, 0, 0, 0]] }])), "bad_shape", "a point");
  assert.equal(reasonOf(areaMap([{ kind: "quicksand", rings: [[5, 5, 10, 0, 10, 0]] }])), "bad_shape", "a line");
});

test("chart: a chart with no width or height copies no picture of the areas (a browser would throw)", (t) => {
  const c = chart(t, { areas: [circle("quicksand", 0, 0, 5000)] });
  c.renderer.resize(0, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  c.draw();
  assert.equal(c.calls.some((x) => x[0] === "drawImage" && x[1]?.width === 0), false);
});

// ---- what building costs, and what is built ------------------------------------------------------------------------------------------

test("work: a kind that is not shown is not built", (t) => {
  const c = chart(t, { areas: [circle("drumsand", 0, 0, 5100), circle("quicksand", 20000, 0, 5100)], tokens: tokensOf("cave") });
  const areaPathsMade = () => c.paths.filter((p) => p.ops.length).length; // the icons' own paths are made from a string
  assert.equal(areaPathsMade(), 0);
  c.view.tokens = tokensOf("quicksand");
  c.draw();
  assert.equal(areaPathsMade(), 1, "the quicksand alone");
});

// Counted, not timed: how often the edges' coordinates are read. Walking them a few times is a handful of reads each; measuring every point of the
// haze's picture against every edge is tens of thousands.
test("work: building the haze walks the edges a few times, and not at all while radiation is off", (t) => {
  const areas = [area("radiation-low", discPoints(1000, 0, 200000, 360)), area("radiation-high", discPoints(1000, 0, 90000, 360))];
  const c = chart(t);
  c.store.s.config = { hazardAreas: areaMap(areas) };
  let reads = 0;
  let numbers = 0;
  for (const a of areasOf(c.store.s.config, "HaggaBasin")) {
    a.rings = a.rings.map((ring) => { numbers += ring.length; return new Proxy(ring, { get: (to, name) => { if (typeof name === "string" && name !== "length") reads += 1; return Reflect.get(to, name); } }); });
  }
  c.view.tokens = tokensOf("cave");
  c.draw();
  assert.ok(reads <= 4 * numbers, `off: ${reads} reads of ${numbers} numbers`);
  assert.equal(hazes(c).length, 0);
  c.view.tokens = [];
  globalThis.picturesArrive = true;
  c.draw();
  assert.equal(hazes(c).length, 1);
  assert.ok(reads <= 40 * numbers, `shown: ${reads} reads of ${numbers} numbers`);
  assert.ok(reads > numbers, `the counted rings are the ones that were read: ${reads} reads of ${numbers} numbers`);
});

test("work: an answer with the same areas builds and paints nothing again; other areas do", (t) => {
  const areas = fakeHazardAreas(30);
  const c = chart(t, { areas });
  const [paths, made] = [c.paths.length, c.made.length];
  c.store.s.config = { hazardAreas: structuredClone(areaMap(areas)) };
  c.draw();
  assert.deepEqual([c.paths.length, c.made.length, c.filled().length], [paths, made, 0]);
  c.store.s.config = { hazardAreas: areaMap(areas.slice(1)) };
  c.draw();
  assert.ok(c.filled().length > 0 && c.paths.length > paths);
});

// ---- the radiation pictures, the page's reading, a turned box, the config request ----------------------------------------------------

test("look: a low zone whose middle lies under the high zone has its picture on what is left of it", (t) => {
  const places = (areas) => {
    const c = chart(t, { areas });
    globalThis.picturesArrive = true;
    c.cam.cx += 1; c.draw();
    return pictures(c).map(middle).map((p) => c.cam.toWorld(...p));
  };
  const [, low, ...more] = places([circle("radiation-low", 0, 0, 20000), circle("radiation-high", 3000, 0, 16000)]);
  assert.ok(low && !more.length, "one for each zone");
  assert.ok(Math.hypot(low[0] - 3000, low[1]) > 16000 && Math.hypot(...low) < 20000, `${low}`);
  assert.equal(places([circle("radiation-low", 25000, 0, 10000), circle("radiation-high", 0, 0, 40000)]).length, 2, "wholly under it: it has its own still");
});

test("page: a kind or a map the page does not know is passed over, and the rest is drawn; the operator's file stays strict", () => {
  const raw = { HaggaBasin: [circle("quicksand", 0, 0, 500), { kind: "lava", rings: [] }, circle("drumsand", 900, 0, 500)], Arrakeen: [circle("quicksand", 0, 0, 5)] };
  assert.deepEqual(areasOf({ hazardAreas: raw }, "HaggaBasin")?.map((a) => a.kind), ["quicksand", "drumsand"]);
  assert.equal(reasonOf(raw), "bad_kind");
  assert.equal(areasOf({ hazardAreas: areaMap([circle("quicksand", 0, 0, 500), { kind: "quicksand", rings: [[1, 2]] }]) }, "HaggaBasin"), null, "a bad shape still refuses all");
});

test("box: a turn of 30 degrees goes from +x towards +y, worked by hand", () => {
  // 40,000 long and 2,000 wide. Turned by 30, its long side runs to (cos 30, sin 30), so the point 20,000 that way is on the box's end: a box
  // distance of 0, less the roundness of 4,000. The mirrored point is 17,320.5 from the long axis: 16,320.5 off the side, less 4,000.
  const box30 = [0, 0, 40000, 2000, 30];
  const f = joinedDistance([], [box30]);
  near(f(17320.508, 10000), -4000, 0.01, "along the turned side");
  near(f(17320.508, -10000), 12320.508, 0.01, "its mirror");
  const inside = insideOf(outlineOf([], [box30]));
  assert.equal(inside(17320, 10000), true);
  assert.equal(inside(17320, -10000), false);
});

test("page: the config is kept by the browser and checked each time, so another load does not download it again", async () => {
  const asked = [];
  const fetchImpl = async (url, o) => { asked.push(o.cache); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ maps: [] }) }; };
  await createStore({ fetchImpl, EventSourceImpl: class {} }).loadConfig();
  assert.deepEqual(asked, ["no-cache"]);
});

// ---- the symbols on the sand (our own drawings) ---------------------------------------------------------------------------------------
// Drumsand has a drum in the middle of every circle; quicksand a spiral once for each cluster of patches, and none on the band along the map's
// edge. The radiation picture, the drums and the spirals never lie over one another.
const joined = (kind, ...circles) => ({ kind, rings: outlineOf(circles, []).map(toSteps) });
// where each symbol of a file was drawn on the areas' picture: its middle on screen, and its size
const symbols = (c, file) => c.calls.filter((x) => x[0] === "drawImage" && x[1]?.holds?.some((u) => u.endsWith(file))).map((x) => ({ at: middle(x), size: x[4] }));
const drums = (c) => symbols(c, "sand_drum.png");
const spirals = (c) => symbols(c, "sand_spiral.png");
const DRUM_REACH = 0.386; // how far the drum and its waves reach from the middle, of the picture's size
function withPictures(t, options) {
  const c = chart(t, options);
  globalThis.picturesArrive = true;
  c.zoomTo = (zoom) => { c.cam.zoom = zoom; c.draw(); };
  c.draw();
  return c;
}

test("symbols: the middles of the circles an area is made of are told from its outline", () => {
  const of = (a) => middlesOf(held([a])[0], 9000);
  const one = of(circle("drumsand", 3000, -2000, 9000));
  assert.equal(one.length, 1);
  near(Math.hypot(one[0][0] - 3000, one[0][1] + 2000), 0, 1500, "at its middle");
  const two = of(joined("drumsand", [0, 0, 8000], [14400, 0, 8000])).sort((a, b) => a[0] - b[0]);
  assert.equal(two.length, 2, "two circles joined: one each");
  near(two[0][0], 0, 2500, "the first");
  near(two[1][0], 14400, 2500, "the second");
  assert.equal(of(circle("drumsand", 0, 0, 27000)).length, 1, "a large circle is one circle");
  assert.equal(of(box("drumsand", 0, 0, 80000, 18000, 25)).length, 1, "a long box has no neck");
});

test("symbols: patches near one another are one cluster, and those along the map's edge are in none", () => {
  const frame = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  const list = held([circle("quicksand", 0, 0, 8000), circle("quicksand", 20000, 0, 12000), circle("quicksand", 200000, 100000, 8000),
    circle("quicksand", 398000, 0, 8000), circle("quicksand", 372000, 150000, 8000), circle("drumsand", 0, 100000, 8000)]);
  const clusters = patchClusters(list, frame);
  assert.deepEqual(clusters.map((c) => c.length).sort(), [1, 2]);
  assert.equal(clusters.find((c) => c.length === 2)[0], list[1], "the largest patch first");
});

test("symbols: one drum in the middle of every drumsand circle, inside it, growing to a most", (t) => {
  const c = withPictures(t, { areas: [-60000, 0, 60000].map((x) => circle("drumsand", x, 0, 9000)) });
  const at = (px) => { c.zoomTo(px / 18000); return drums(c); };
  for (const px of [18, 24, 48, 100]) {
    const found = at(px);
    assert.equal(found.length, 3, `${px} px`);
    found.sort((a, b) => a.at[0] - b.at[0]).forEach((d, i) => {
      const [sx, sy] = c.at([-60000, 0, 60000][i], 0);
      near(Math.hypot(d.at[0] - sx, d.at[1] - sy), 0, Math.max(1.5, px / 12), `${px} px: in the middle`);
      assert.ok(DRUM_REACH * d.size <= px / 2 - 1, `${px} px: inside its circle, ${d.size}`);
    });
  }
  assert.ok(at(24)[0].size >= 20, "readable at the fit view of a real map");
  assert.ok(at(48)[0].size > at(24)[0].size);
  assert.equal(at(400)[0].size, 44, "no larger");
  assert.equal(at(12).length, 0, "too small to read: none");
});

test("symbols: circles joined into one area have a drum each where there is room, else one for the area", (t) => {
  const c = withPictures(t, { areas: [joined("drumsand", [-7000, 0, 8000], [7000, 0, 8000])] });
  c.zoomTo(60 / 18000);
  assert.equal(drums(c).length, 2);
  c.zoomTo(18 / 18000);
  assert.equal(drums(c).length, 1);
});

test("symbols: the drum and the ring of dots never touch", (t) => {
  const c = withPictures(t, { areas: [circle("drumsand", 0, 0, 9000)] });
  for (let px = 30; px <= 420; px += 3) {
    c.zoomTo(px / 18000);
    const [drum] = drums(c);
    for (const ring of rings(c)) {
      for (const [x, y] of ring.points) {
        const [sx, sy] = c.at(x, y);
        assert.ok(Math.hypot(sx - drum.at[0], sy - drum.at[1]) - 2.2 >= DRUM_REACH * drum.size, `${px} px`);
      }
    }
  }
});

test("symbols: quicksand has one spiral for each cluster, on a patch, and none on the border band", (t) => {
  const patches = [circle("quicksand", 0, 0, 12000), circle("quicksand", 28000, 0, 9000), circle("quicksand", -200000, 100000, 12000),
    circle("quicksand", 398000, 0, 12000), circle("quicksand", 0, 392000, 12000)];
  const c = withPictures(t, { areas: patches });
  c.zoomTo(0.0012);
  const found = spirals(c);
  assert.equal(found.length, 2);
  const world = found.map((s) => c.cam.toWorld(...s.at));
  for (const [x, y] of world) assert.equal(hazardAt(held(patches), x, y, () => true), "quicksand", "on a patch");
  assert.equal(world.filter(([x]) => x < -150000).length, 1);
});

test("symbols: a spiral covers no more than 0.7 of its patch, and a patch too small for that waits for a closer view", (t) => {
  const c = withPictures(t, { areas: [circle("quicksand", 0, 0, 12000), circle("quicksand", 200000, 0, 8000)] });
  c.zoomTo(0.0012);
  const found = spirals(c);
  assert.equal(found.length, 1, "the small patch, 19 px across, has none");
  assert.ok(found[0].size <= 0.7 * 24000 * 0.0012 + 0.5, `${found[0].size} px`);
  c.zoomTo(0.0016);
  assert.equal(spirals(c).length, 2);
});

test("symbols: no two lie over one another or over a radiation picture, at any zoom", (t) => {
  const areas = [
    ...Array.from({ length: 25 }, (_, i) => circle("drumsand", (i % 5) * 19000 - 40000, Math.floor(i / 5) * 19000 - 40000, 9000)),
    ...Array.from({ length: 16 }, (_, i) => circle("quicksand", (i % 4) * 60000 - 90000, Math.floor(i / 4) * 60000 - 90000, 9000)),
    circle("radiation-low", 0, 0, 90000), circle("radiation-high", 40000, 40000, 30000)
  ];
  const c = withPictures(t, { areas });
  for (let zoom = 0.0006; zoom <= 0.03; zoom *= 1.25) {
    c.zoomTo(zoom);
    const all = [...drums(c).map((d) => ({ ...d, r: DRUM_REACH * d.size })), ...spirals(c).map((d) => ({ ...d, r: d.size / 2 })), ...pictures(c).map((x) => ({ at: middle(x), r: x[4] / 2 }))];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) >= a.r + b.r - 0.01, `zoom ${zoom.toFixed(4)}`)));
  }
});

test("symbols: they go with their rows, and a still frame paints none again", (t) => {
  const c = withPictures(t, { areas: [circle("drumsand", 0, 0, 9000), circle("quicksand", 40000, 0, 12000)] });
  c.zoomTo(0.0015);
  assert.deepEqual([drums(c).length, spirals(c).length], [1, 1]);
  c.draw();
  assert.deepEqual([drums(c).length, spirals(c).length], [0, 0], "still: the areas' picture is only copied");
  c.view.off.add(areaRowKey("drumsand"));
  c.draw();
  assert.deepEqual([drums(c).length, spirals(c).length], [0, 1]);
  c.view.off.add(areaRowKey("quicksand"));
  c.draw();
  assert.deepEqual([drums(c).length, spirals(c).length], [0, 0]);
});

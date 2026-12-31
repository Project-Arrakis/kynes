// Hazard areas (#460): the quicksand, drumsand and radiation areas, drawn instead of dots. They come from the operator's places.json, where
// scripts/places-from-export.js writes them from the game's export, and reach the page in the config answer. Every shape here is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { request } from "node:http";

import { areaRowKey, areaShown, areasOf, dotShownBeside, boxCorners, drawnShapes, hazardAt, MAX_AREAS, MAX_SHAPES, readAreaMap, rowCounts, unionOutline } from "../src/map/web/js/hazards.js";
import { createPlacesLoader, createStaticStore, parsePlacesFile } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createStore } from "../src/map/web/js/store.js";
import { classifyStatic, tokensOf } from "../src/map/web/js/names.js";
import { convertAreas, convertExport, run, ExportError } from "../scripts/places-from-export.js";
import { fakeHazardAreas, SPOT } from "../scripts/fake-hazards.js";

const tmp = (t) => { const d = mkdtempSync(join(tmpdir(), "map-hazards-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const circle = (kind, x, y, r) => ({ kind, circles: [[x, y, r]], boxes: [] });
const box = (kind, x, y, w, h, yaw = 0) => ({ kind, circles: [], boxes: [[x, y, w, h, yaw]] });
const areaMap = (list, key = "HaggaBasin") => ({ [key]: list });
const reasonOf = (raw) => readAreaMap(raw).reason;

// ---- the shapes as read -------------------------------------------------------------------------------------------------------------

test("areas: a good set is taken, rebuilt from the listed fields only", () => {
  const raw = { HaggaBasin: [{ kind: "drumsand", circles: [[1, 2, 3]], boxes: [[4, 5, 6, 7, -90]], name: "x", source: "y" }], DeepDesert: [circle("quicksand", 0, 0, 1)], PolarCap: [] };
  const { areas, reason } = readAreaMap(raw);
  assert.equal(reason, undefined);
  assert.deepEqual(areas, { HaggaBasin: [{ kind: "drumsand", circles: [[1, 2, 3]], boxes: [[4, 5, 6, 7, -90]] }], DeepDesert: [circle("quicksand", 0, 0, 1)], PolarCap: [] });
  assert.equal(Object.getPrototypeOf(areas), Object.prototype);
});

test("areas: each thing that is wrong refuses all of them, with a fixed word", () => {
  for (const raw of [null, 3, "x", []]) assert.equal(reasonOf(raw), "not_an_object");
  assert.equal(reasonOf({ Arrakeen: [] }), "unknown_map");
  assert.equal(reasonOf(JSON.parse('{"__proto__": []}')), "unknown_map");
  assert.equal(reasonOf({ HaggaBasin: {} }), "not_a_list");
  assert.equal(reasonOf(areaMap(Array.from({ length: MAX_AREAS + 1 }, () => circle("quicksand", 0, 0, 1)))), "too_many_areas");
  for (const bad of [null, [], "x", { kind: "quicksand", circles: {}, boxes: [] }, { kind: "quicksand", circles: [] }]) assert.equal(reasonOf(areaMap([bad])), "bad_area");
  assert.equal(reasonOf(areaMap([circle("lava", 0, 0, 1)])), "bad_kind");
  assert.equal(reasonOf(areaMap([circle("constructor", 0, 0, 1)])), "bad_kind");
  const badCircles = [[1, 2], [1, 2, 3, 4], [1, 2, 0], [1, 2, -5], [1, 2, "3"], [1, null, 3], [1e9, 2, 3], [1, -1e9, 3], [1, 2, 3e6], "123"];
  for (const c of badCircles) assert.equal(reasonOf(areaMap([{ kind: "quicksand", circles: [c], boxes: [] }])), "bad_shape", JSON.stringify(c));
  const badBoxes = [[1, 2, 3, 4], [1, 2, 0, 4, 0], [1, 2, 3, -4, 0], [1, 2, 3, 4, 361], [1, 2, 3, 4, "0"], [1, 2, 3e6, 4, 0], [2e9, 2, 3, 4, 0]];
  for (const b of badBoxes) assert.equal(reasonOf(areaMap([{ kind: "quicksand", circles: [], boxes: [b] }])), "bad_shape", JSON.stringify(b));
  assert.equal(reasonOf(areaMap([{ kind: "quicksand", circles: [], boxes: [] }])), "empty_area");
  const many = { kind: "quicksand", circles: Array.from({ length: MAX_SHAPES + 1 }, (_, i) => [i, 0, 1]), boxes: [] };
  assert.equal(reasonOf(areaMap([many])), "too_many_shapes");
  assert.equal(reasonOf({ HaggaBasin: [circle("quicksand", 0, 0, 1)], DeepDesert: [circle("lava", 0, 0, 1)] }), "bad_kind", "one bad area refuses every map's");
});

test("areas of a config answer: read once for each answer, and a bad or absent part is nothing", () => {
  const config = { hazardAreas: areaMap([circle("quicksand", 0, 0, 5)]) };
  const list = areasOf(config, "HaggaBasin");
  assert.equal(list.length, 1);
  assert.equal(areasOf(config, "HaggaBasin"), list, "the same answer gives the same list, so what is built from it is kept");
  assert.equal(areasOf(config, "DeepDesert"), null);
  assert.equal(areasOf(config, "__proto__"), null);
  assert.equal(areasOf({}, "HaggaBasin"), null);
  assert.equal(areasOf(null, "HaggaBasin"), null);
  assert.equal(areasOf({ hazardAreas: areaMap([circle("lava", 0, 0, 5)]) }, "HaggaBasin"), null);
});

// ---- geometry -----------------------------------------------------------------------------------------------------------------------

test("a box: its width and height are the whole side, and yaw turns it as the world is turned (+y down the screen)", () => {
  assert.deepEqual(boxCorners([10, 20, 4, 2, 0]), [[8, 19], [12, 19], [12, 21], [8, 21]]);
  const turned = boxCorners([0, 0, 4, 2, 90]).map(([x, y]) => [Math.round(x), Math.round(y)]);
  assert.deepEqual(turned, [[1, -2], [1, 2], [-1, 2], [-1, -2]]);
});

// How far a point is inside a shape (negative: outside). Its own maths, apart from the code under test.
const depthCircle = ([x, y, r], px, py) => r - Math.hypot(px - x, py - y);
function depthBox([x, y, w, h, yaw], px, py) {
  const a = (yaw * Math.PI) / 180;
  const dx = px - x; const dy = py - y;
  const lx = dx * Math.cos(a) + dy * Math.sin(a);
  const ly = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.min(w / 2 - Math.abs(lx), h / 2 - Math.abs(ly));
}
const TAU = Math.PI * 2;
// Points along a piece of an outline, with the direction that leads out of the union.
function along(piece, t) {
  if (piece.arc) {
    const [x, y, r, a0, a1] = piece.arc;
    const a = a0 + (a1 - a0) * t;
    return { x: x + r * Math.cos(a), y: y + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) };
  }
  const [x1, y1, x2, y2] = piece.line;
  const len = Math.hypot(x2 - x1, y2 - y1);
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t, nx: (y2 - y1) / len, ny: -(x2 - x1) / len };
}
function distanceTo(piece, px, py) {
  if (piece.arc) {
    const [x, y, r, a0, a1] = piece.arc;
    let a = Math.atan2(py - y, px - x);
    while (a < a0 - 1e-9) a += TAU;
    if (a <= a1 + 1e-9) return Math.abs(Math.hypot(px - x, py - y) - r);
    return Math.min(...[a0, a1].map((e) => Math.hypot(px - x - r * Math.cos(e), py - y - r * Math.sin(e))));
  }
  const [x1, y1, x2, y2] = piece.line;
  const t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
  return Math.hypot(px - x1 - t * (x2 - x1), py - y1 - t * (y2 - y1));
}

function randomShapes(seed, n) {
  let s = seed;
  const next = (from, to) => { s = Math.imul(s, 48271) >>> 0; return from + (s % (to - from)); };
  return {
    circles: Array.from({ length: n }, () => [next(0, 30000), next(0, 30000), next(500, 4000)]),
    boxes: Array.from({ length: n }, () => [next(0, 30000), next(0, 30000), next(500, 7000), next(500, 7000), next(-180, 180)])
  };
}

test("union outline: every piece lies on the edge of the union, and no edge of the union is left out", () => {
  for (const seed of [7, 4611]) {
    const { circles, boxes } = randomShapes(seed, 40);
    const depths = (px, py, skip) => [...circles.map((c, i) => (skip === i ? -Infinity : depthCircle(c, px, py))), ...boxes.map((b, i) => (skip === circles.length + i ? -Infinity : depthBox(b, px, py)))];
    const pieces = unionOutline(circles, boxes);
    assert.ok(pieces.length > 40);
    for (const p of pieces) {
      for (const t of [0.25, 0.5, 0.75]) {
        const at = along(p, t);
        assert.ok(Math.max(...depths(at.x + at.nx, at.y + at.ny, -1)) < 0.01, `just outside a piece is inside no shape: ${JSON.stringify(p)}`);
        assert.ok(Math.max(...depths(at.x - at.nx, at.y - at.ny, -1)) > 0, "just inside a piece is inside one");
      }
    }
    const edges = [
      ...circles.map(([x, y, r]) => (t) => [x + r * Math.cos(t * TAU), y + r * Math.sin(t * TAU)]),
      ...boxes.map((b) => (t) => { const c = boxCorners(b); const i = Math.floor(t * 4) % 4; const u = t * 4 - Math.floor(t * 4); const [x1, y1] = c[i]; const [x2, y2] = c[(i + 1) % 4]; return [x1 + (x2 - x1) * u, y1 + (y2 - y1) * u]; })
    ];
    let checked = 0;
    edges.forEach((edge, i) => {
      for (let k = 0; k < 64; k += 1) {
        const [x, y] = edge((k + 0.5) / 64);
        if (Math.max(...depths(x, y, i)) > -5) continue;
        checked += 1;
        assert.ok(pieces.some((p) => distanceTo(p, x, y) < 0.01), `an edge point of shape ${i} is missing`);
      }
    });
    assert.ok(checked > 500);
  }
});

test("union outline: a shape inside another adds nothing, a repeated shape is drawn once, and a shared side of two boxes is not drawn", () => {
  assert.deepEqual(unionOutline([[0, 0, 100], [0, 0, 10]], [[0, 0, 20, 20, 0]]), [{ arc: [0, 0, 100, 0, TAU] }]);
  assert.deepEqual(unionOutline([[0, 0, 100], [0, 0, 100]], []), [{ arc: [0, 0, 100, 0, TAU] }]);
  assert.equal(unionOutline([], [[0, 0, 10, 10, 0], [0, 0, 10, 10, 0]]).length, 4);
  const joined = unionOutline([], [[0, 0, 100, 100, 0], [100, 0, 100, 100, 0]]);
  for (const p of joined) assert.ok(!(p.line[0] === 50 && p.line[2] === 50), `no line down the middle: ${p.line}`);
  const apart = unionOutline([[0, 0, 10], [100, 0, 10]], []);
  assert.equal(apart.length, 2);
});

test("union outline: thousands of shapes are worked out quickly", () => {
  const { circles, boxes } = randomShapes(99, 1500);
  const from = performance.now();
  assert.ok(unionOutline(circles.map(([x, y, r]) => [x * 20, y * 20, r]), boxes.map(([x, y, ...rest]) => [x * 20, y * 20, ...rest])).length > 1000);
  assert.ok(performance.now() - from < 2000);
});

test("the area under a point: inside a circle or a turned box; quicksand over drumsand over radiation; a hidden kind is passed over", () => {
  const list = [circle("radiation-low", 0, 0, 100), circle("quicksand", 0, 0, 10), box("drumsand", 0, 0, 60, 4, 90), circle("radiation-high", 500, 0, 5)];
  const all = () => true;
  assert.equal(hazardAt(list, 0, 0, all), "quicksand");
  assert.equal(hazardAt(list, 0, 20, all), "drumsand", "the box stands upright after its turn");
  assert.equal(hazardAt(list, 20, 0, all), "radiation-low");
  assert.equal(hazardAt(list, 500, 4, all), "radiation-high");
  assert.equal(hazardAt(list, 1000, 0, all), null);
  assert.equal(hazardAt(list, 0, 0, (k) => k !== "quicksand"), "drumsand");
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

function chart(t, { areas = null, items = [], off = new Set(), tokens = [], hoverKind = null, skin = "survey" } = {}) {
  globalThis.picturesArrive = false; // no picture has arrived: a mark is drawn as its dot; a test sets it to have them
  const before = { document: globalThis.document, Path2D: globalThis.Path2D, Image: globalThis.Image };
  globalThis.Image = class { set src(_) {} get complete() { return globalThis.picturesArrive; } get naturalWidth() { return globalThis.picturesArrive ? 64 : 0; } get naturalHeight() { return this.naturalWidth; } };
  t.after(() => Object.assign(globalThis, before));
  const calls = [];
  const props = {};
  const paths = [];
  globalThis.Path2D = class { constructor() { this.ops = []; paths.push(this); } moveTo(...a) { this.ops.push(["moveTo", ...a]); } lineTo(...a) { this.ops.push(["lineTo", ...a]); } arc(...a) { this.ops.push(["arc", ...a]); } closePath() { this.ops.push(["closePath"]); } };
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : name === "getImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { calls.push(Object.assign([String(name), ...args, props.globalAlpha], { style: { ...props } })); }),
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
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
  return { renderer, cam, view, store, calls, paths, draw, filled, isArea, isLayer, at: (x, y) => cam.toScreen(x, y) };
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
  c.view.off.add(areaRowKey("drumsand"));
  c.draw();
  assert.equal(c.filled().length + c.calls.filter((x) => x[0] === "drawImage" && typeof x[1]?.getContext === "function" && x[1].width === 2000).length, 0, "nothing shown: nothing copied");
});

test("union outline: a file of shapes that all cover each other gets no outline instead of hanging the page", () => {
  const stacked = Array.from({ length: 8000 }, (_, i) => [0, 0, 1000 + i]);
  assert.equal(unionOutline(stacked, []), null, "too many shapes over one another");
  const column = Array.from({ length: 8000 }, (_, i) => [0, i * 10000, 1000]);
  assert.equal(unionOutline(column, []), null, "too many to compare");
});

test("chart: areas with no outline are still filled", (t) => {
  const c = chart(t, { areas: [{ kind: "drumsand", circles: Array.from({ length: 8000 }, (_, i) => [0, 0, 1000 + i]), boxes: [] }] });
  assert.ok(c.filled().length >= 1);
  assert.equal(c.calls.filter((x) => x[0] === "stroke" && x[1] === null).length, 0);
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
const ringArcs = (c, r, zoom = c.cam.zoom) => c.calls.filter((x) => x[0] === "arc" && Math.abs(x[3] - (r - 6 / zoom)) < 1);

test("look: quicksand is filled and striped, with no line round it", (t) => {
  const c = chart(t, { areas: [circle("quicksand", 0, 0, 5000), box("quicksand", 4000, 0, 6000, 3000, 20)] });
  const fills = areaFills(c);
  assert.equal(fills.length, 2, "the sand, then the stripes over it");
  assert.equal(typeof fills[0].style.fillStyle, "string");
  assert.equal(typeof fills[1].style.fillStyle, "object", "a pattern");
  assert.equal(strokesOf(c).length, 0, "no outline");
  assert.equal(c.paths.length, 1, "so none is worked out either");
});

test("look: drumsand has a grid of dots all over, a thin solid outline and a ring of dots inside the rim", (t) => {
  const c = chart(t, { areas: [circle("drumsand", 0, 0, 5000)] });
  const fills = areaFills(c);
  assert.equal(fills.length, 2, "the sand, then the grid of dots over it");
  assert.equal(typeof fills[1].style.fillStyle, "object", "a pattern");
  const [outline, ...more] = strokesOf(c);
  assert.equal(more.length, 0);
  assert.ok(Math.abs(outline.style.lineWidth * c.cam.zoom - 1.25) < 0.01, "thin at any zoom");
  assert.equal(c.calls.filter((x) => x[0] === "setLineDash").map((x) => x[1]).filter((d) => d.length === 0).length >= 1, true, "solid");
  const ring = ringArcs(c, 5000);
  assert.equal(ring.length, 1, "one arc, 6 px inside the rim");
  const after = c.calls.slice(c.calls.indexOf(ring[0])).find((x) => x[0] === "stroke");
  assert.equal(after.style.lineCap, "round");
  assert.ok(Math.abs(after.style.lineWidth * c.cam.zoom - 4.4) < 0.01, "larger than the grid's dots");
});

test("look: the ring is inside a box too, and is left off a zone too small on screen to hold it", (t) => {
  const c = chart(t, { areas: [box("drumsand", 0, 0, 20000, 10000, 0)] });
  const inset = 6 / c.cam.zoom;
  const at = c.calls.filter((x) => (x[0] === "moveTo" || x[0] === "lineTo") && Math.abs(Math.abs(x[2]) - (5000 - inset)) < 1);
  assert.ok(at.length >= 2, "the long sides are drawn 6 px inside the box");
  const tiny = chart(t, { areas: [circle("drumsand", 0, 0, 800), box("drumsand", 9000, 0, 900, 900, 0)] });
  assert.equal(ringArcs(tiny, 800).length, 0);
  assert.equal(tiny.calls.filter((x) => (x[0] === "moveTo" || x[0] === "lineTo") && x[1] > 5000).length, 0, "the small box has none");
});

test("union outline: a side of a box says how deep the box is behind it", () => {
  assert.deepEqual(unionOutline([], [[0, 0, 10, 30, 0]]).map((p) => p.deep), [30, 10, 30, 10]);
});

test("look: radiation is a soft haze, stronger inwards, with no line round it", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 0, 0, 10000), box("radiation-low", 30000, 0, 8000, 4000, 0)] });
  const fills = areaFills(c);
  assert.ok(fills.length >= 4, "laid in steps");
  const radii = fills.map((x) => x[1].ops.find((o) => o[0] === "arc")[3]);
  assert.ok(radii.every((r, i) => i === 0 || r < radii[i - 1]), `each step is further in: ${radii}`);
  assert.equal(radii[0], 10000, "the first reaches the rim");
  const total = 1 - fills.reduce((left, x) => left * (1 - x.at(-1)), 1);
  assert.ok(total > 0.2 && total < 0.5, `seen through at its heart: ${total}`);
  assert.ok(fills[0].at(-1) < 0.15, "faint at the rim");
  assert.equal(strokesOf(c).length, 0);
});

const pictures = (c) => c.calls.filter((x) => x[0] === "drawImage" && (x[1]?.width === 64 || x[1]?.width === 128));
const middle = (x) => [x[2] + x[4] / 2, x[3] + x[5] / 2];

test("look: each radiation zone carries the radiation picture once, inside itself, at a bounded size", (t) => {
  const areas = [circle("radiation-high", 0, 0, 9000), { kind: "radiation-low", circles: [[0, 0, 20000], [28000, 0, 9000]], boxes: [] }, circle("drumsand", -60000, 0, 9000)];
  const c = chart(t, { areas });
  assert.equal(pictures(c).length, 0, "no picture has arrived");
  globalThis.picturesArrive = true;
  c.draw(); // nothing moved: the picture's arrival alone paints the areas again
  const drawnAt = () => pictures(c).map(middle);
  assert.equal(drawnAt().length, 2, "one for each radiation zone, none for drumsand");
  const [high, low] = drawnAt();
  const world = (p) => c.cam.toWorld(...p);
  assert.ok(Math.hypot(...world(high)) < 9000);
  assert.ok(hazardAt([areas[1]], ...world(low), () => true), "inside its own zone");
  assert.ok(Math.hypot(...world(low)) > 9000, "and not on the other's");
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
  const picture = c.calls.findIndex((x) => x[0] === "drawImage" && (x[1]?.width === 64 || x[1]?.width === 128));
  const copied = c.calls.findIndex(c.isLayer);
  assert.ok(picture >= 0 && picture < copied, "painted before the areas are copied onto the chart");
});

// Seen from far off a zone is a few pixels: the grid, the steps of the fade and the picture would not be seen, and drawing them for hundreds of
// zones costs every frame of a moving map.
test("look: a zone only a few pixels across is filled once, with no grid and no picture", (t) => {
  const c = chart(t, { areas: [circle("radiation-low", 0, 0, 900), circle("radiation-low", 20000, 0, 900), circle("drumsand", 0, 20000, 500)] });
  globalThis.picturesArrive = true;
  c.cam.cx += 1; // painted again
  c.draw();
  const fills = areaFills(c);
  assert.equal(fills.length, 2, "one fill for the haze, one for the sand");
  assert.ok(Math.abs(fills[0].at(-1) - 0.3) < 0.01, "at the strength the steps would add up to");
  assert.equal(pictures(c).length, 0);
  c.cam.zoom *= 10;
  c.cam.cx = 0; c.cam.cy = 0;
  c.draw();
  assert.ok(areaFills(c).length > 2, "closer, the fade and the grid are there");
  assert.ok(pictures(c).length >= 1, "and the picture");
});

// The game shows no sharp rectangle: a box is drawn, and pointed at, with its corners rounded to 40% of its shorter side.
test("a box is rounded: its sides stay, its corners are cut away", () => {
  const list = [box("quicksand", 0, 0, 100, 60)];
  const at = (x, y) => hazardAt(list, x, y, () => true);
  assert.equal(at(49.9, 0), "quicksand", "the middle of an end");
  assert.equal(at(0, 29.9), "quicksand", "the middle of a long side");
  assert.equal(at(40, 20), "quicksand", "inside the corner's curve");
  for (const [x, y] of [[49, 29], [-49, 29], [49, -29], [-49, -29], [43, 23]]) assert.equal(at(x, y), null, `the corner at ${x}, ${y}`);
});

test("a box is rounded: its outline is four sides and four quarter circles, turned with it", () => {
  const { circles, boxes } = drawnShapes([], [[1000, 2000, 10000, 6000, 90]]);
  const pieces = unionOutline(circles, boxes);
  const arcs = pieces.filter((p) => p.arc);
  const lines = pieces.filter((p) => p.line).map((p) => Math.round(Math.hypot(p.line[2] - p.line[0], p.line[3] - p.line[1])));
  assert.equal(arcs.length, 4);
  for (const { arc: [, , radius, from, to], deep } of arcs) {
    const sweep = ((to - from) * 180) / Math.PI;
    // where a corner meets a side the two lie on one another, and the arc may run on by the outline's 1 cm allowance (under 2 degrees at this size)
    assert.ok(radius === 2400 && sweep > 89.9 && sweep < 94, `${radius} ${sweep}`);
    assert.equal(deep, 6000, "a corner's ring goes as far as its box's");
  }
  assert.deepEqual(lines.sort((a, b) => a - b), [1200, 1200, 5200, 5200]);
});

test("look: the drumsand ring follows a box round its corners", (t) => {
  const c = chart(t, { areas: [box("drumsand", 0, 0, 20000, 10000)] });
  assert.equal(ringArcs(c, 4000).length, 4);
  const drawn = c.paths.flatMap((p) => p.ops).filter((o) => o[0] === "arc");
  assert.ok(drawn.some((o) => o[3] === 4000), "the fill and the outline are rounded too");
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
  body = JSON.stringify({ HaggaBasin: [] }); mtimeMs = 3;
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
    areas = areaMap([circle("quicksand", 0, 0, 1)]);
    assert.equal((await raw(url, { "accept-encoding": "gzip", "if-none-match": packed.headers.etag })).status, 200, "changed areas are sent again");
  }
  const none = await raw(`${await service(t, {})}/api/map/config`);
  assert.equal(none.status, 200, "a store that knows nothing of areas");
  assert.equal(none.headers.etag, undefined);
});

test("config answer: a compression that fails once is not kept: the next ask is served", async (t) => {
  let fail = true;
  const compress = async (bytes) => { if (fail) { fail = false; throw new Error("no memory"); } return gzipSync(bytes); };
  const url = `${await service(t, { hazardAreas: () => areaMap([circle("quicksand", 0, 0, 1)]) }, "", { compress })}/api/map/config`;
  assert.equal((await raw(url, { "accept-encoding": "gzip" })).status, 500);
  const next = await raw(url, { "accept-encoding": "gzip" });
  assert.equal(next.status, 200);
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

test("converter: the game's areas become the page's shapes; a box's size in the export is half of each side, yaw as it is, repeats once", () => {
  const { areas, counts, unknown } = convertAreas(worldAssets(
    [
      exportArea(0, { spheres: [[10.4, -20.6, 30.2], [10.4, -20.6, 30.2]] }),
      exportArea(1, { boxes: [[1, 2, 30.4, 40, -12.3456]] }),
      exportArea(2, { spheres: [[0, 0, 5]] }),
      exportArea(3, { spheres: [[0, 0, 5]] }),
      exportArea(9, { spheres: [[0, 0, 5]] }),
      exportArea(2)
    ],
    [exportArea(2, { spheres: [[7, 8, 9]] })]
  ));
  assert.deepEqual(areas.HaggaBasin, [
    { kind: "drumsand", circles: [[10, -21, 30]], boxes: [] },
    { kind: "radiation-low", circles: [], boxes: [[1, 2, 61, 80, -12.35]] },
    circle("quicksand", 0, 0, 5),
    circle("radiation-high", 0, 0, 5)
  ]);
  assert.deepEqual(areas.DeepDesert, [circle("quicksand", 7, 8, 9)]);
  assert.deepEqual(counts.HaggaBasin, { drumsand: 1, "radiation-low": 1, quicksand: 1, "radiation-high": 1 });
  assert.deepEqual(unknown, { HaggaBasin: 1, DeepDesert: 0 });
  assert.deepEqual(Object.keys(convertAreas(worldAssets(null, [exportArea(2, { spheres: [[1, 1, 1]] })])).areas), ["DeepDesert"]);
});

test("converter: an areas asset that is not there is named, not passed over in silence", (t) => {
  const both = worldAssets([exportArea(2, { spheres: [[1, 1, 1]] })], [exportArea(2, { spheres: [[1, 1, 1]] })]);
  assert.deepEqual(convertAreas(both).missing, []);
  assert.deepEqual(convertAreas(worldAssets([exportArea(2, { spheres: [[1, 1, 1]] })])).missing, ["DA_WorldMap_AreasData_DeepDesert_1"]);
  const dir = tmp(t);
  writeFileSync(join(dir, "places.json.in"), JSON.stringify({ HaggaBasin: [] }));
  writeFileSync(join(dir, "world-assets.json"), JSON.stringify(worldAssets(null, [exportArea(2, { spheres: [[1, 1, 1]] })])));
  const said = [];
  run(["--places", join(dir, "places.json.in"), "--out", join(dir, "out"), "--world-assets", join(dir, "world-assets.json")], { out: (s) => said.push(s) });
  assert.match(said.join("\n"), /no hazard areas for HaggaBasin: the world assets file has no DA_WorldMap_AreasData_Survival_1/);
});

test("converter: what is not as expected refuses the whole export", () => {
  const bad = (area) => () => convertAreas(worldAssets([area]));
  assert.throws(() => convertAreas(null), ExportError);
  assert.throws(() => convertAreas({ assets: {} }), ExportError);
  assert.throws(() => convertAreas(worldAssets()), /no areas/);
  assert.throws(() => convertAreas({ assets: [{ id: "DA_WorldMap_AreasData_Survival_1", properties: {} }] }), ExportError);
  assert.throws(bad(null), ExportError);
  assert.throws(bad({}), ExportError);
  const short = exportArea(2, { spheres: [[1, 1, 1]] });
  short["SpheresRadius_7_CC33"] = [];
  assert.throws(bad(short), ExportError);
  const twice = exportArea(2, { spheres: [[1, 1, 1]] });
  twice["Type_3_ZZ"] = "NewEnumerator0";
  assert.throws(bad(twice), ExportError);
  assert.throws(bad(exportArea(2, { spheres: [[1, 1, "far"]] })), ExportError);
  assert.throws(bad(exportArea(2, { spheres: [[99_000_000, 1, 1]] })), ExportError);
  assert.throws(bad(exportArea(2, { boxes: [[1, 1, 0, 5, 0]] })), ExportError);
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
  assert.deepEqual(parsePlacesFile(made).byMap.hazardAreas, areaMap([circle("quicksand", 123456, -654321, 777)]));
  assert.match(said.join("\n"), /hazard areas, HaggaBasin: 1 \(quicksand 1\)/);
  assert.doesNotMatch(said.join("\n"), /123456|654321|777/);
  said.length = 0;
  run(argv, { out: (s) => said.push(s) });
  assert.equal("hazardAreas" in JSON.parse(readFileSync(join(dir, "out", "places.json"), "utf8")), false, "without the option the file is as before");
  assert.match(said.join("\n"), /no hazard areas/);
  assert.equal(convertExport({ places: { HaggaBasin: [] } }).areaReport, null);
});

// A live fallen ship as the reference map draws it (kynes#207): the game's small-shipwreck glyph on its disc, a ring round a ship
// that is falling (filled by the feed's fall progress `p` when it sends one, test/map-ship-progress-waiting.test.js; an indeterminate
// sweep without one, and no sweep under reduced motion), nothing round a landed one; and a Ships row that says how many have landed
// and how many are falling, switches the markers and travels in the page link.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { classifyLive } from "../src/map/web/js/names.js";
import { buildTree, decodeFilters, encodeFilters, defaultState, itemShown, liveCountText } from "../src/map/web/js/filters.js";
import { ICON_BY_KIND, iconFile, paintPlan } from "../src/map/web/js/icons.js";
import { FALL_COLOUR, SHIP_PX, shipLook } from "../src/map/web/js/shipLook.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

const SHIP = "live-ship";
const ship = (st, i = 1, extra = {}) => Object.assign(classifyLive({ i: `f:ship:${i}`, k: "ship", c: "smallshipwreck", x: 0, y: 0, z: 0 }), { st, ...extra });
const shipRow = (tree) => tree.live.flatMap((l) => l.rows).find((r) => r.key === SHIP);
const MANIFEST = JSON.parse(readFileSync(new URL("../src/map/web/icons/MANIFEST.json", import.meta.url), "utf8"));

test("picture: a live ship wears the game's small-shipwreck glyph, not the Shipwrecks place picture", () => {
  assert.equal(iconFile(SHIP), "smallshipwreck.png");
  assert.notEqual(iconFile(SHIP), iconFile("poi-wreck"), "a fallen ship and a fixed wreck are told apart");
  assert.equal(paintPlan(SHIP, "survey").style, "glyph", "a glyph: the painter puts it on the skin's disc");
  assert.ok(paintPlan(SHIP, "survey").backing, "the disc behind the picture");
  assert.ok(paintPlan(SHIP, "thumper").backing, "the disc in Thumper too");
  const entry = MANIFEST.files.find((f) => f.file === "smallshipwreck.png");
  assert.ok(entry, "listed in the manifest");
  assert.equal(entry.source, "game-texture");
  assert.equal(entry.texture, "T_UI_IconMapMarkerShipwreck_D");
  const bytes = readFileSync(new URL("../src/map/web/icons/smallshipwreck.png", import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256);
  assert.equal(Object.values(ICON_BY_KIND).filter((f) => f === "smallshipwreck.png").length, 1, "only the live ship uses it");
});

test("picture: the Prescience card lists a row for each falling and landed ship (its picture: test/map-panel-dom.test.js)", () => {
  const rows = prescienceRows({ nextCycleAt: null, now: 0, items: [ship("falling", 1, { x: 1, y: 2, uid: "a" }), ship("landed", 2, { x: 3, y: 4, uid: "b" })] });
  assert.equal(rows.filter((r) => r.kind === "ship").length, 2);
  // the card itself, built by panels.js, wears the live-ship picture on these rows: test/map-panel-dom.test.js
});

test("look: falling has a ring and the down arrow; landed has the picture alone; a state the feed does not send has no ring", () => {
  const fall = shipLook("falling", { reduced: false, perf: 0 });
  assert.equal(fall.ring, true);
  assert.equal(fall.arrow, true);
  assert.ok(fall.arc, "a sweep while motion is allowed");
  assert.ok(fall.arc.end - fall.arc.start < Math.PI, "a short sweep, never a filled share");
  const landed = shipLook("landed", { reduced: false, perf: 0 });
  assert.deepEqual([landed.ring, landed.arrow, landed.arc], [false, false, null]);
  for (const st of ["hovering", undefined, "gone"]) assert.equal(shipLook(st, {}).ring, false, String(st));
});

test("look: the sweep turns with time, and stands still (no arc at all) under reduced motion", () => {
  const a = shipLook("falling", { perf: 0 }).arc.start;
  const b = shipLook("falling", { perf: 400 }).arc.start;
  assert.notEqual(a, b, "it moves");
  const still = shipLook("falling", { reduced: true, perf: 400 });
  assert.equal(still.arc, null, "reduced motion: the track and the arrow only, no sweep that could read as progress");
  assert.equal(still.ring, true);
  assert.deepEqual(shipLook("falling", { reduced: true, perf: 0 }), shipLook("falling", { reduced: true, perf: 9999 }), "nothing changes with time");
});

test("look: orange in Survey; the skin's accent in Thumper, where amber means a danger", () => {
  assert.equal(FALL_COLOUR, "#ff9a2e");
  assert.equal(shipLook("falling", { skin: "survey", accent: "#123456" }).colour, FALL_COLOUR);
  assert.equal(shipLook("falling", { skin: "thumper", accent: "#37ffa8" }).colour, "#37ffa8");
  assert.equal(shipLook("falling", { skin: "thumper-light", accent: "#0a7d52" }).colour, "#0a7d52");
  assert.ok(SHIP_PX >= 22 && SHIP_PX <= 32);
});

// ---- the chart (a recording canvas) ----------------------------------------------------------------------------------------------
function fakeBrowser() {
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; calls.push(["set", name, value]); return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  return { calls, canvas: makeCanvas() };
}
function chart(items, { off = new Set(), reduced = true, perf = 0 } = {}) {
  const { calls, canvas } = fakeBrowser();
  const bounds = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 };
  const cam = createCamera();
  cam.setBounds(bounds);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const live = items.map((item) => ({ item, x: item.x, y: item.y }));
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items: [], byUid: new Map(), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => live, serverNow: () => 0, trail: () => []
  };
  const view = { skin: "survey", reduced, layers: { counts: false, labels: false, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off, tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas, cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  // the icon painter is shared by every chart and paints a picture once: a first frame warms it, so the frame compared is the chart's own drawing
  renderer.draw(perf, 0);
  calls.length = 0;
  renderer.draw(perf, 0);
  return { renderer, cam, calls };
}
const at = (st, i, x, y, extra) => ship(st, i, { x, y, uid: `l:f:ship:${i}`, ...extra });
// two frames drew the same thing: the first call that differs is named, not a dump of thousands
function sameCalls(a, b, what) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) assert.fail(`${what}: call ${i} of ${a.length}/${b.length} differs: ${JSON.stringify(a[i])} vs ${JSON.stringify(b[i])}; before it: ${JSON.stringify(a.slice(Math.max(0, i - 4), i))}`);
  }
}
const squareDraws = (calls) => calls.filter((c) => c[0] === "drawImage" && typeof c[4] === "number" && c[4] === c[5]);

test("chart: a ship is drawn at its exact place, its picture SHIP_PX wide; the Ships row switched off draws none and leaves nothing to pick", () => {
  const s = at("landed", 1, 100000, 100000);
  const on = chart([s]);
  const [sx, sy] = on.cam.toScreen(100000, 100000);
  assert.equal(on.renderer.pick(sx, sy)?.item, s, "the marker sits where the feed says, no offset");
  const pics = squareDraws(on.calls);
  assert.ok(pics.some((c) => c[4] === SHIP_PX && Math.abs(c[2] + SHIP_PX / 2 - sx) < 0.01 && Math.abs(c[3] + SHIP_PX / 2 - sy) < 0.01), "the picture is centred on the ship");
  const off = chart([s], { off: new Set([SHIP]) });
  assert.equal(off.renderer.pick(sx, sy), null);
  assert.equal(squareDraws(off.calls).length, 0, "nothing drawn");
});

test("chart: with p the ring's arc ends at the share of the fall (half a turn for p = 0.5)", () => {
  const arcs = chart([at("falling", 1, 0, 0, { p: 0.5 })]).calls.filter((c) => c[0] === "arc");
  assert.ok(arcs.some((c) => Math.abs(c[4] - -Math.PI / 2) < 1e-9 && Math.abs(c[5] - Math.PI / 2) < 1e-9), "an arc from the top to the bottom");
});

test("chart: a falling ship draws its ring and arrow; a landed one draws neither; the field's yield value f is not read for a ship", () => {
  const arcs = (calls) => calls.filter((c) => c[0] === "arc");
  const landed = chart([at("landed", 1, 0, 0)]);
  const falling = chart([at("falling", 1, 0, 0)]);
  assert.ok(arcs(falling.calls).length > arcs(landed.calls).length, "the falling ship has its ring");
  assert.ok(falling.calls.some((c) => c[0] === "set" && c[1] === "fillStyle" && c[2] === FALL_COLOUR), "the arrow is orange");
  assert.ok(!landed.calls.some((c) => c[0] === "set" && c[2] === FALL_COLOUR), "a landed ship has no orange");
  const withF = chart([at("falling", 1, 0, 0, { f: 0.5 })]);
  sameCalls(withF.calls, falling.calls, "the feed's f (a field's yield) is not read for a ship: no invented progress");
  // reduced motion: two frames apart in time look the same
  sameCalls(chart([at("falling", 1, 0, 0)], { reduced: true, perf: 0 }).calls, chart([at("falling", 1, 0, 0)], { reduced: true, perf: 5000 }).calls, "reduced motion");
});

// ---- the filter row ------------------------------------------------------------------------------------------------------------
test("row: the Ships group is always listed, on every map ships fall on, empty or not, and an empty row says 'none right now'", () => {
  assert.ok(!buildTree({ mapKey: "PolarCap" }).live.some((l) => l.key === "ships"), "no ships fall in the Polar Sink (#412)");
  for (const mapKey of ["HaggaBasin", "DeepDesert"]) {
    const tree = buildTree({ mapKey });
    assert.ok(tree.live.some((l) => l.key === "ships"), `${mapKey}: the group`);
    const row = shipRow(tree);
    assert.equal(row.n, 0);
    assert.equal(liveCountText(row).count, "none right now", mapKey);
    assert.match(liveCountText(row).title, /no fallen ship/i);
  }
});

test("row: the count says how many have crashed and how many are falling, and the tooltip says the same in words", () => {
  const live = [at("landed", 1, 0, 0), at("landed", 2, 0, 0), at("falling", 3, 0, 0)];
  const row = shipRow(buildTree({ mapKey: "HaggaBasin", live, off: defaultState().off }));
  assert.deepEqual([row.n, row.landed, row.falling], [3, 2, 1]);
  assert.equal(liveCountText(row).count, "2 crashed · 1 falling");
  assert.match(liveCountText(row).title, /2 crashed and 1 falling/);
  const offRow = shipRow(buildTree({ mapKey: "DeepDesert", live, off: new Set([SHIP]) }));
  assert.equal(liveCountText(offRow).count, "2 crashed · 1 falling", "the count stays: it is what the server reports");
  assert.match(liveCountText(offRow).title, /switched off/);
  assert.equal(liveCountText(shipRow(buildTree({ mapKey: "HaggaBasin", live: [at("falling", 1, 0, 0)] }))).count, "0 crashed · 1 falling");
});

test("row: the worm and storm rows keep their plain count", () => {
  const tree = buildTree({ mapKey: "HaggaBasin", live: [classifyLive({ i: "w:1", k: "worm", c: "worm", x: 0, y: 0, z: 0 })] });
  const worm = tree.live.flatMap((l) => l.rows).find((r) => r.key === "live-worm");
  assert.equal(liveCountText(worm).count, "1");
  const storm = tree.live.flatMap((l) => l.rows).find((r) => r.key === "live-storm");
  assert.equal(liveCountText(storm).count, "0");
});

test("row: switched off, ships are hidden on the map and the state survives a reload through the page link (hide=live-ship)", () => {
  const state = { off: new Set([...defaultState().off, SHIP]), opts: defaultState().opts };
  const params = encodeFilters(state);
  assert.equal(params.hide, SHIP);
  const back = decodeFilters((k) => params[k] ?? null);
  assert.ok(back.off.has(SHIP));
  assert.equal(itemShown(at("falling", 1, 0, 0), back.off, []), false);
  assert.equal(itemShown(at("landed", 1, 0, 0), back.off, []), false);
  const fresh = decodeFilters((k) => encodeFilters(defaultState())[k] ?? null);
  assert.equal(fresh.off.has(SHIP), false, "on by default");
});

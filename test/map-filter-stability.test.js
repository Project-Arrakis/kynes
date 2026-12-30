// Switching a filter row on or off moves no other marker (kynes#407). Places of several kinds that share a grid cell are spread on a ring round
// their common centre, and the grid widens when the view holds too many markers; both are decided from every place, switched on or not.

import test from "node:test";
import assert from "node:assert/strict";

import { classifyStatic } from "../src/map/web/js/names.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

function fakeCanvas() {
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return () => {};
    },
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  return makeCanvas();
}

const bounds = { minX: -450000, maxX: 350000, minY: -450000, maxY: 350000 };
let id = 0;
const place = (subtype, x, y) => classifyStatic({ type: "poi", id: `t${id += 1}`, x, y, z: 0, name: subtype, subtype, subtypeLabel: subtype });

// The screen spot of every marker of the drawn frame, by kind and world place.
function spots(items, off) {
  const canvas = fakeCanvas();
  const cam = createCamera();
  cam.setBounds(bounds);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0, trail: () => []
  };
  const view = { skin: "survey", reduced: true, layers: { counts: false, labels: false, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off, tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, focus: null };
  const renderer = createRenderer({ canvas, cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  renderer.draw(0, 0);
  return new Map(renderer.stops(5000).map((s) => [`${s.kk}|${Math.round(s.x)}|${Math.round(s.y)}`, `${s.sx.toFixed(2)},${s.sy.toFixed(2)}`]));
}

// every marker that both frames draw sits on the same spot
function assertSameSpots(all, some, hidden) {
  let compared = 0;
  for (const [mark, spot] of some) {
    assert.ok(all.has(mark), `${mark} is drawn with ${hidden} on as well (same grouping)`);
    assert.equal(spot, all.get(mark), `${mark} stays put when ${hidden} is switched`);
    compared += 1;
  }
  assert.ok(compared > 0);
}

test("ring: two places of each of three kinds in one cell; switching one kind off leaves the other two where they were", () => {
  const items = [];
  for (const subtype of ["TradingPost", "OvermapLanding", "Cave"]) items.push(place(subtype, 1000, 1000), place(subtype, 1400, 1300));
  const landing = items.find((i) => i.cat === "landing");
  assert.ok(landing, "a landing place is classified");
  const all = spots(items, new Set());
  assert.equal(all.size, 3, "three groups");
  assert.equal(new Set(all.values()).size, 3, "not on top of one another");
  const without = spots(items, new Set([landing.kk]));
  assert.equal(without.size, 2);
  assertSameSpots(all, without, landing.kk);
});

test("grid: a kind that tips the view over the marker budget does not regroup the others when it is switched", () => {
  const others = [];
  // two ordinary kinds, a pair of each on a grid over the whole map: together they stay inside the marker budget
  const pair = (subtype, x, y) => others.push(place(subtype, x, y), place(subtype, x + 9000, y + 9000));
  for (let i = 0; i < 12; i += 1) for (let j = 0; j < 12; j += 1) { pair("TradingPost", -440000 + i * 65536, -440000 + j * 65536); pair("Trainer", -430000 + i * 65536, -430000 + j * 65536); }
  // and the landing places, which tip it over
  const landings = [];
  for (let i = 0; i < 12; i += 1) for (let j = 0; j < 12; j += 1) landings.push(place("OvermapLanding", -420000 + i * 65536, -420000 + j * 65536), place("OvermapLanding", -415000 + i * 65536, -415000 + j * 65536));
  const items = [...others, ...landings];
  const landing = landings[0];
  assert.equal(landing.cat, "landing");
  const all = spots(items, new Set());
  const never = spots(others, new Set());
  assert.ok([...never].some(([mark, spot]) => all.get(mark) !== spot), "the landing places do tip the grid, or this test says nothing");
  assertSameSpots(all, spots(items, new Set([landing.kk])), landing.kk);
});

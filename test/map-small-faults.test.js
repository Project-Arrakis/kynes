// Small faults that visitors met. Each part names its issue. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";

// The chart on a canvas that only notes what is asked of it.
function chart(t, { items = [], skin = "survey", image = null } = {}) {
  const before = { document: globalThis.document, Path2D: globalThis.Path2D };
  t.after(() => Object.assign(globalThis, before));
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { calls.push([String(name), ...args]); }),
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: makeCanvas, querySelectorAll: () => [] };
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  const bounds = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  const cam = createCamera();
  cam.setBounds(bounds);
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0
  };
  const view = { skin, reduced: true, layers: { counts: true, labels: false, grid: false, picture: false, trails: false, rings: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  return { calls, cam, renderer, view, draw() { calls.length = 0; renderer.draw(0, 0); return calls; } };
}
const rings = (calls) => calls.filter((c) => c[0] === "ellipse").length;

test("#488: the plain chart has no rings in Survey; Thumper keeps its own, and the notice stays", (t) => {
  const survey = chart(t).draw();
  assert.equal(rings(survey), 0);
  assert.ok(survey.some((c) => c[0] === "fillText" && String(c[1]).includes("Map picture not available")));
  assert.equal(rings(chart(t, { skin: "thumper" }).draw()), 12);
});

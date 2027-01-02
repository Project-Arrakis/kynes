// A map picture that does not arrive is asked for again (#452: the browser now asks about it at every load, so a service that is away for a moment must not
// leave a map without its picture until a reload). The waits grow, a switch of map asks at once, and nothing is asked in between.
import test from "node:test";
import assert from "node:assert/strict";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

const BOUNDS = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 };
const mapOf = (key, image) => ({ key, label: key, bounds: BOUNDS, grid: false, image, overlays: {} });

function page(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const asked = [];
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return noop;
    },
    set: () => true
  });
  const canvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => canvas(), querySelectorAll: () => [] };
  globalThis.Image = class {
    complete = false; naturalWidth = 0; naturalHeight = 0;
    set src(url) { this.url = url; asked.push(this); }
    fail() { this.complete = true; this.onerror?.(); }
    arrive() { this.complete = true; this.naturalWidth = this.naturalHeight = 64; this.onload?.(); }
  };
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const store = { s: { config: {}, mapDef: mapOf("HaggaBasin", "/assets/hagga-basin.webp"), items: [], byUid: new Map(), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() }, drawable: () => [], serverNow: () => Date.now() };
  const view = { skin: "survey", reduced: true, layers: { counts: true, labels: false, grid: false, picture: true, trails: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  let frames = 0;
  const renderer = createRenderer({ canvas: canvas(), cam, store, view, onNeedFrame: () => { frames += 1; } });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  const draw = (n = 1) => { for (let i = 0; i < n; i += 1) renderer.draw(0, Date.now()); };
  return { asked, store, draw, tick: (ms) => t.mock.timers.tick(ms), frames: () => frames };
}

test("a picture that failed is asked for again after a wait, and each wait is longer, up to a minute", (t) => {
  const p = page(t);
  p.draw(3);
  assert.equal(p.asked.length, 1);
  let seen = 1;
  for (const wait of [2000, 5000, 15_000, 30_000, 60_000, 60_000]) {
    p.asked.at(-1).fail();
    p.draw(50);
    p.tick(wait - 1); p.draw(50);
    assert.equal(p.asked.length, seen, `nothing more is asked inside ${wait} ms`);
    const before = p.frames();
    p.tick(1);
    assert.ok(p.frames() > before, "a frame is asked for, so the next request does not wait for the map to move");
    p.draw(3);
    assert.equal(p.asked.length, seen += 1);
  }
  p.asked.at(-1).arrive();
  p.draw(3); p.tick(120_000); p.draw(3);
  assert.equal(p.asked.length, seen, "one that arrived is not asked for again");
});

test("a switch of map asks at once for a picture that had not arrived, and only for that one", (t) => {
  const p = page(t);
  const hagga = p.store.s.mapDef;
  p.draw(); p.asked[0].fail();
  p.store.s.mapDef = mapOf("DeepDesert", "/assets/deep-desert.webp");
  p.draw(); p.asked[1].arrive(); p.draw();
  p.store.s.mapDef = hagga;
  p.draw(3);
  assert.deepEqual(p.asked.map((i) => i.url), ["/assets/hagga-basin.webp", "/assets/deep-desert.webp", "/assets/hagga-basin.webp"]);
  p.store.s.mapDef = mapOf("DeepDesert", "/assets/deep-desert.webp");
  p.draw(3);
  assert.equal(p.asked.length, 3, "the one that arrived is kept");
});

test("a picture drawn on another rectangle is asked for at another address, so a copy in memory is not drawn on it (#533)", (t) => {
  const p = page(t);
  p.draw(); p.asked[0].arrive(); p.draw();
  p.store.s.mapDef = { ...p.store.s.mapDef, bounds: { ...BOUNDS, maxX: BOUNDS.maxX - 5000 } };
  p.draw(3);
  assert.equal(p.asked.length, 2, "asked for once more");
  assert.match(p.asked[1].url, /^\/assets\/hagga-basin\.webp\?frame=/);
  p.asked[1].arrive(); p.draw(3);
  assert.equal(p.asked.length, 2);
});

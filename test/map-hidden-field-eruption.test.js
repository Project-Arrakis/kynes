// A spice field that a switch hides shows nothing at all: no eruption burst, no ring, no label, no Alerts line and no Prescience row. The burst used to
// take only a position, so it played for hidden fields too. The other live things that move (worms, breaches, storms) are held to the same rule.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { toggleKeys } from "../src/map/web/js/filters.js";
import { SPICE_SIZES } from "../src/map/web/js/kinds.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { fieldAlert } from "../src/map/web/js/alerts.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

const SIZES = ["large", "medium", "small"];
const NOW = 1_800_000_000_000;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// the two things the page says "erupted" about: a blooming field of the fixed places, and a field of the feed that went from bubbling to erupted
const staticField = (size) => classifyStatic({ id: `a-${size}`, type: "spice_active", subtype: size[0].toUpperCase() + size.slice(1), name: size, x: 30000, y: 20000, z: 0 });
const liveField = (cls, st = "bloom") => Object.assign(classifyLive({ i: `f:${cls}`, k: "field", c: cls, x: 30000, y: 20000, z: 0 }), { st, e: NOW + 120_000, f: -1, x: 30000, y: 20000 });

// ---- the chart (a recording canvas) ----------------------------------------------------------------------------------------------
function chart({ off = new Set(), tokens = [], live = [] } = {}) {
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (...a) => ({ data: new Uint8ClampedArray((a.length >= 4 ? a[2] * a[3] : a[0] * a[1]) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; calls.push(["set", name, value]); return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  const bounds = { minX: -200000, maxX: 200000, minY: -200000, maxY: 200000 };
  const cam = createCamera();
  cam.setBounds(bounds);
  cam.resize(1000, 1000, { l: 0, t: 0, r: 0, b: 0 });
  const store = {
    s: { config: {}, mapKey: "HaggaBasin", mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items: [], byUid: new Map(), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => live.map((item) => ({ item, x: item.x, y: item.y })), serverNow: () => NOW, breachAge: () => 1000, trail: () => [], trailTimed: () => []
  };
  const view = { skin: "survey", reduced: false, layers: { trails: false, counts: false, labels: true, grid: false, picture: false, rings: true, stormArea: true, iceShelf: false }, off, tokens, hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1000, 1000, 1, { l: 0, t: 0, r: 0, b: 0 });
  // one frame warms the shared icon painter and the grain, so what is compared is the chart's own drawing. As JSON: a gradient is a fresh object each
  // time, with a function of its own, which a deep comparison would call different in two identical frames.
  const frame = (perf = 1300) => { renderer.draw(perf, 0); calls.length = 0; renderer.draw(perf, 0); return JSON.parse(JSON.stringify(calls)); };
  return { renderer, cam, view, frame };
}
// the burst's own colours: its ring and its sparks
const bursts = (calls) => calls.filter((c) => c[0] === "set" && (c[2] === "#ffb347" || c[2] === "#ffcf7a")).length;
// as main.js does on the store's "bloom" event
const erupt = (c, item) => c.renderer.erupt(item.x, item.y, 0, item);

for (const size of SIZES) {
  for (const [source, make] of [["a blooming field of the places", staticField], ["a field of the feed", liveField]]) {
    test(`burst: ${source}, ${size}: none with its size row off; played with it on, whatever the other sizes are`, () => {
      const hidden = chart({ off: new Set([`spice-${size}`]) });
      erupt(hidden, make(size));
      assert.equal(bursts(hidden.frame()), 0, "no ring and no sparks");
      assert.equal(hidden.renderer.animating(), false, "and no frames are asked for");
      for (const off of [new Set(), new Set(SIZES.filter((s) => s !== size).map((s) => `spice-${s}`))]) {
        const shown = chart({ off });
        erupt(shown, make(size));
        assert.ok(bursts(shown.frame()) > 0, `played with ${[...off].join(",") || "nothing"} off`);
      }
    });
  }
}

test("burst: none for any size when the Spice group switch is off, none for flour sand with its Resources row off, none for a field the search leaves out", () => {
  const group = toggleKeys(SPICE_SIZES.map((r) => r[0]), new Set());
  for (const size of SIZES) {
    const c = chart({ off: group });
    erupt(c, staticField(size));
    erupt(c, liveField(size));
    assert.equal(bursts(c.frame()), 0, size);
  }
  const flour = chart({ off: new Set(["res-flour"]) });
  erupt(flour, liveField("flour"));
  assert.equal(bursts(flour.frame()), 0, "flour sand");
  const search = chart({ tokens: ["shipwreck"] });
  erupt(search, staticField("large"));
  assert.equal(bursts(search.frame()), 0, "search");
});

test("burst: a row switched off while the burst plays stops it", () => {
  const c = chart();
  erupt(c, liveField("small"));
  assert.ok(bursts(c.frame(500)) > 0);
  c.view.off = new Set(["spice-small"]);
  assert.equal(bursts(c.frame(700)), 0);
});

test("burst: hidden fields take none of the places of the bursts that are shown", () => {
  const c = chart({ off: new Set(["spice-small"]) });
  const large = Object.assign(staticField("large"), { x: -60000, y: -40000 }); // apart from the small ones, so its ring is its own
  erupt(c, large);
  for (let i = 0; i < 20; i += 1) erupt(c, staticField("small"));
  const [sx, sy] = c.cam.toScreen(large.x, large.y);
  assert.ok(c.frame().some((k) => k[0] === "arc" && Math.abs(k[1] - sx) < 0.01 && Math.abs(k[2] - sy) < 0.01), "the large field's ring is still there");
});

test("burst: the page hands the field itself to the chart, so it can be told apart", () => {
  assert.match(read("src/map/web/js/main.js"), /store\.on\("bloom", \(item\) => \{ renderer\.erupt\(item\.x, item\.y, performance\.now\(\), item\); dirty = true; \}\);/);
});

test("mark: a bubbling or erupted field whose size row is off draws nothing at all (no ring, no time, no name)", () => {
  for (const size of SIZES) {
    for (const st of ["pre", "bloom"]) {
      const off = new Set([`spice-${size}`]);
      const item = liveField(size, st);
      const empty = chart({ off }).frame();
      assert.deepEqual(chart({ off, live: [item] }).frame(), empty, `${size} ${st} hidden`);
      assert.notDeepEqual(chart({ live: [item] }).frame(), empty, `${size} ${st} shown (the control)`);
    }
  }
});

test("other moving things: a hidden worm, breach or storm draws nothing either", () => {
  const thing = (k, extra) => Object.assign(classifyLive({ i: `${k}:1`, k, c: k, x: 30000, y: 20000, z: 0 }), { x: 30000, y: 20000 }, extra);
  for (const [item, row] of [[thing("worm"), "live-worm"], [thing("breach", { st: "breaching", e: NOW }), "live-worm"], [thing("storm"), "live-storm"]]) {
    const off = new Set([row]);
    const empty = chart({ off }).frame();
    assert.deepEqual(chart({ off, live: [item] }).frame(), empty, `${item.cat} hidden`);
    assert.notDeepEqual(chart({ live: [item] }).frame(), empty, `${item.cat} shown (the control)`);
  }
});

test("Alerts and Prescience: a bubbling field whose row is off is not named by either; the others still are", () => {
  const items = [...SIZES, "flour"].map((cls, i) => Object.assign(liveField(cls, "pre"), { uid: `l:f:${cls}`, e: NOW + (i + 1) * 60_000 }));
  const rows = (rowsOff) => prescienceRows({ nextCycleAt: null, now: NOW, items, rowsOff });
  const keys = (rowsOff) => rows(rowsOff).map((r) => r.key.replace("spice-l:f:", ""));
  assert.deepEqual(keys(new Set()), ["large", "medium", "small", "flour"]);
  assert.deepEqual(keys(new Set(["spice-large"])), ["medium", "small", "flour"]);
  assert.deepEqual(keys(new Set(["spice-medium", "spice-small"])), ["large", "flour"]);
  assert.deepEqual(keys(new Set(["res-flour"])), ["large", "medium", "small"]);
  assert.equal(fieldAlert(rows(new Set(["spice-large"]))).key, "spice-l:f:medium", "the strip goes to the soonest field that is shown");
  assert.equal(fieldAlert(rows(new Set(["spice-large", "spice-medium", "spice-small", "res-flour"]))), null, "and is gone when none is");
  assert.match(read("src/map/web/js/panels.js"), /prescienceRows\(\{[^}]*rowsOff: view\.off \}\)/, "the card gives the visitor's switches");
});

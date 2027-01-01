// A grouped marker stands on a real place of its kind and keeps it from zoom step to zoom step (kynes#513). Every place here is invented.
import test from "node:test";
import assert from "node:assert/strict";

import * as cluster from "../src/map/web/js/cluster.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { isHostile, isLandmark } from "../src/map/web/js/icons.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { createRenderer } from "../src/map/web/js/render.js";

const { buildClusters, groupKey, layoutCells } = cluster;
const LAYOUT = { cap: 6, exempt: (kk) => isHostile(kk) || isLandmark(kk), own: (kk) => kk.startsWith("res-") };
// the three maps at their real sizes (src/map/catalog.js), so the steps of the grouping are the real ones
const square = (min, max) => ({ minX: min, maxX: max, minY: min, maxY: max });
const FRAMES = [["Hagga Basin", square(-456_752, 354_547)], ["Deep Desert", square(-1_268_450, 1_158_400)], ["Polar Sink", square(-203_200, 203_200)]];
const ZOOMS = [0.5, 1, 1.2, 2, 3, 5]; // one in each step of the grouping, two in the one of the whole map, and one where nothing is grouped

function random(seed) {
  let s = seed;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const RES = ["res-azurite", "res-basalt", "res-titanium", "res-stravidium"];
const res = (kk, id, x, y) => ({ uid: `${kk}:${id}`, kk, kindLabel: kk, title: kk, cat: "ore", group: "resource", x, y });
const row = (type, subtype, id, x, y) => classifyStatic({ type, id: `${subtype}${id}`, x, y, z: 0, name: subtype, subtype, subtypeLabel: subtype });
// Clumps of each kind all over a map, as rocks stand together: resources, places of interest, camps and hazards.
function world(b, perKind = 90) {
  const rnd = random(513);
  const w = b.maxX - b.minX; const h = b.maxY - b.minY;
  const kinds = [...RES.map((kk) => (id, x, y) => res(kk, id, x, y)), ...["TradingPost", "OvermapLanding", "Cave"].map((s) => (id, x, y) => row("poi", s, id, x, y)),
    (id, x, y) => row("enemy", "EnemyCamp", id, x, y), (id, x, y) => row("hazard", "Radiation", id, x, y)];
  const items = [];
  for (const make of kinds) {
    for (let i = 0; i < perKind; i += 1) {
      const x = b.minX + w * (0.03 + 0.94 * rnd()); const y = b.minY + h * (0.03 + 0.94 * rnd());
      const n = 1 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k += 1) items.push(make(`${i}-${k}`, Math.round(x + (rnd() - 0.5) * w * 0.02), Math.round(y + (rnd() - 0.5) * h * 0.02)));
    }
  }
  return items.filter(Boolean);
}

function draw(items, bounds, { z = 1, centre = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2], off = new Set(), selectedUid = null } = {}) {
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
  const cam = createCamera();
  cam.setBounds(bounds);
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Map", bounds, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0, trail: () => []
  };
  const view = { skin: "survey", reduced: true, layers: { counts: false, labels: false, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off, tokens: [], hoverKind: null, hoverUid: null, selectedUid, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  cam.zoom = cam.fitZoom * z; cam.fitted = false;
  [cam.cx, cam.cy] = centre;
  renderer.draw(0, 0);
  return { renderer, cam, marks: renderer.stops(Infinity).map((s) => ({ ...s, off: Math.hypot(...[cam.toScreen(s.x, s.y)].flatMap(([x, y]) => [s.sx - x, s.sy - y])) })) };
}
const spot = (kk, x, y) => `${kk}|${x}|${y}`;
const spotsOf = (items) => new Set(items.map((i) => spot(i.kk, i.x, i.y)));

test("the invented places hold every kind that is grouped: resources, places of interest, camps and hazards", () => {
  const kinds = new Set(world(FRAMES[0][1]).map((i) => i.kk));
  assert.equal(kinds.size, 9, [...kinds].join());
});

for (const [key, bounds] of FRAMES) {
  test(`${key}: at each zoom step every marker stands on a place of its kind, and is drawn at most half a picture from it`, () => {
    const items = world(bounds);
    const places = spotsOf(items);
    for (const z of ZOOMS) {
      const { marks } = draw(items, bounds, { z });
      assert.ok(marks.length > 10, `z=${z}: ${marks.length} markers`);
      if (z < 4) assert.ok(marks.some((m) => m.n > 1), `z=${z}: something is grouped`);
      for (const m of marks) {
        assert.ok(places.has(spot(m.fold ? m.topKk : m.kk, m.x, m.y)), `z=${z}: ${m.kk} x ${m.n} stands on a place of its kind`);
        assert.ok(m.off <= 22, `z=${z}: ${m.kk} x ${m.n} is ${m.off.toFixed(1)} px from its place`); // the widest picture is 44 px
      }
    }
  });

  test(`${key}: from step to step a marker keeps its place or goes into a bigger one, and zooming in splits them at the same places`, () => {
    const items = world(bounds);
    let wider = null;
    for (const z of ZOOMS) {
      const now = draw(items, bounds, { z });
      if (wider) {
        const here = new Set(now.marks.map((m) => spot(m.fold ? m.topKk : m.kk, m.x, m.y)));
        let kept = 0;
        for (const m of wider.marks) {
          const [x, y] = now.cam.toScreen(m.x, m.y);
          if (m.fold || x < 25 || y < 25 || x > now.cam.w - 25 || y > now.cam.h - 25) continue; // what the nearer view may not show
          // a kind that is folded into "+N" at one step may have a marker at the next; the others are all there
          if (!LAYOUT.own(m.kk) && !LAYOUT.exempt(m.kk)) continue;
          assert.ok(here.has(spot(m.kk, m.x, m.y)), `z=${z}: ${m.kk} x ${m.n} is where it was one step out`);
          kept += 1;
        }
        assert.ok(kept > 5, `z=${z}: ${kept} markers compared`);
      }
      wider = now;
    }
  });
}

test("when groups merge, the one with the most places keeps its place, whatever the order of the places", () => {
  const items = world(FRAMES[0][1]);
  const back = [...items].reverse();
  let finer = null;
  for (let cell = 1024; cell <= 2 ** 22; cell *= 2) {
    const groups = buildClusters(items, cell);
    assert.deepEqual(groups.map((g) => spot(g.kk, g.x, g.y)).sort(), buildClusters(back, cell).map((g) => spot(g.kk, g.x, g.y)).sort(), `cell ${cell}: the order does not matter`);
    if (finer) {
      const of = new Map(finer.flatMap((g) => g.items.map((i) => [i.uid, g])));
      for (const g of groups) {
        const parts = [...new Set(g.items.map((i) => of.get(i.uid)))];
        const most = Math.max(...parts.map((p) => p.n));
        assert.ok(parts.some((p) => p.n === most && p.x === g.x && p.y === g.y), `cell ${cell}: ${g.kk} x ${g.n} stands where its biggest part stood`);
      }
    }
    finer = groups;
  }
});

test("a resource stands at the same place whatever else is switched on, and nothing moves it where there is room", () => {
  const [, bounds] = FRAMES[0];
  const items = world(bounds);
  const others = new Set(items.map((i) => i.kk).filter((kk) => kk !== "res-titanium"));
  for (const z of ZOOMS) {
    const all = draw(items, bounds, { z }).marks.filter((m) => m.kk === "res-titanium").map((m) => spot(m.kk, m.x, m.y)).sort();
    const alone = draw(items, bounds, { z, off: others }).marks;
    assert.deepEqual(alone.map((m) => spot(m.kk, m.x, m.y)).sort(), all, `z=${z}`);
    const free = alone.filter((m) => m.off < 0.01);
    assert.ok(free.length > alone.length * 0.8, `z=${z}: ${free.length} of ${alone.length} are drawn exactly on their place, with the other rows off`);
  }
});

test("two kinds on one spot are half a picture apart, and only one of them gives way", () => {
  const [, bounds] = FRAMES[0];
  const at = (kk, x, y) => [0, 1, 2].map((i) => res(kk, i, x + i, y));
  const items = [...at("res-stravidium", 10_000, 20_000), ...at("res-titanium", 10_000, 20_000)];
  for (const z of [0.5, 1, 2, 3]) {
    const { marks } = draw(items, bounds, { z, centre: [10_000, 20_000] });
    assert.equal(marks.length, 2);
    const [a, b] = marks;
    assert.ok(Math.hypot(a.sx - b.sx, a.sy - b.sy) >= 10, `z=${z}: ${Math.hypot(a.sx - b.sx, a.sy - b.sy).toFixed(1)} px apart`);
    const moved = marks.map((m) => m.off).sort((p, q) => p - q);
    assert.ok(moved[0] < 0.01, "one is exactly on its place");
    assert.ok(moved[1] <= 18, `the other is ${moved[1].toFixed(1)} px from it`);
  }
  const apart = draw([...items.slice(0, 3), ...at("res-titanium", bounds.minX + 50_000, 20_000)], bounds, { z: 1 }).marks;
  assert.deepEqual(apart.map((m) => m.off < 0.01), [true, true], "with room, both are exactly on their places");
});

test("pictures set apart: never more than half their width, never one that is free, and as far as the crowd allows", () => {
  const { setApart } = cluster;
  const rnd = random(7);
  const marks = Array.from({ length: 400 }, (_, i) => ({ id: i, sx: rnd() * 500, sy: rnd() * 400, px: 20 + Math.floor(rnd() * 24) }));
  const was = marks.map((m) => ({ ...m }));
  const near = (a, b) => Math.hypot(a.sx - b.sx, a.sy - b.sy) < (a.px + b.px) / 4;
  setApart(marks);
  marks.forEach((m, i) => assert.ok(Math.hypot(m.sx - was[i].sx, m.sy - was[i].sy) <= m.px / 2 + 1e-6, `picture ${i}`));
  const count = (list) => list.reduce((n, a, i) => n + list.slice(i + 1).filter((b) => near(a, b)).length, 0);
  assert.ok(count(marks) < count(was) / 2, `${count(was)} covered before, ${count(marks)} after`);
  const free = [{ sx: 10, sy: 10, px: 20 }, { sx: 21, sy: 10, px: 20 }, { sx: -300, sy: -50, px: 36 }];
  setApart(free);
  assert.deepEqual(free.map((m) => [m.sx, m.sy]), [[10, 10], [21, 10], [-300, -50]]);
  const pile = Array.from({ length: 7 }, () => ({ sx: 100, sy: 100, px: 24 }));
  setApart(pile);
  for (const [i, a] of pile.entries()) for (const b of pile.slice(i + 1)) assert.ok(Math.hypot(a.sx - b.sx, a.sy - b.sy) >= 11, "seven on one spot are all half a picture apart");
  const mover = [{ sx: 50, sy: 50, px: 20 }];
  const still = [{ sx: 50, sy: 50, px: 20 }];
  setApart(mover, still);
  assert.deepEqual([still[0].sx, still[0].sy], [50, 50], "what is given as placed stays");
  assert.ok(Math.abs(Math.hypot(mover[0].sx - 50, mover[0].sy - 50) - 10) < 0.01);
});

test("the '+N' plate stands on a place of the kind whose picture it wears", () => {
  const kinds = ["a", "b", "c", "d", "e", "f", "g", "h"].map((k) => `trade-${k}`);
  const items = kinds.flatMap((kk, k) => Array.from({ length: 2 + (k % 3) }, (_, i) => ({ uid: `${kk}${i}`, kk, cat: "trade", x: 2000 + k * 900 + i * 300, y: 3000 + k * 500 + i * 200 })));
  const plate = layoutCells(buildClusters(items, 65536), LAYOUT).marks.find((m) => m.fold);
  assert.ok(plate);
  assert.ok(spotsOf(items).has(spot(plate.topKk, plate.x, plate.y)));
});

test("the group of the place that is selected stands on another of its places", () => {
  const [, bounds] = FRAMES[0];
  const items = Array.from({ length: 6 }, (_, i) => res("res-titanium", i, 40_000 + i * 700, 50_000));
  const stands = draw(items, bounds, { z: 1 }).marks[0];
  const chosen = items.find((i) => i.x === stands.x && i.y === stands.y);
  assert.ok(chosen, "the group stands on a place");
  const { marks } = draw(items, bounds, { z: 1, selectedUid: chosen.uid });
  const group = marks.find((m) => m.cluster);
  const one = marks.find((m) => !m.cluster);
  assert.equal(group.n, 5);
  assert.ok(items.some((i) => i !== chosen && i.x === group.x && i.y === group.y));
  assert.deepEqual([one.x, one.y, one.off < 0.01], [chosen.x, chosen.y, true]);
});

test("the selected place's group also leaves its spot when another place of the kind is exactly there", () => {
  const [, bounds] = FRAMES[0];
  const items = [res("res-titanium", 0, 40_000, 50_000), res("res-titanium", 1, 40_000, 50_000), res("res-titanium", 2, 44_000, 50_000)];
  for (const chosen of items.slice(0, 2)) {
    const { marks } = draw(items, bounds, { z: 1, selectedUid: chosen.uid });
    const group = marks.find((m) => m.cluster);
    assert.deepEqual([group.n, group.x], [2, 44_000], `with ${chosen.uid} selected`);
  }
});

test("moving the map moves no icon on it: which of two gives way does not depend on what is in view", () => {
  const [, bounds] = FRAMES[0];
  const { cam } = draw([], bounds, { z: 1 });
  // a row of twenty kinds, each a little nearer to the last than half a picture: every one gives way to the one before it
  const items = Array.from({ length: 20 }, (_, i) => res(`res-kind${String(i).padStart(2, "0")}`, 0, Math.round((i * 9.5) / cam.zoom), 0));
  const offs = (left) => new Map(draw(items, bounds, { z: 1, centre: [(600 - left) / cam.zoom, 0] }).marks.map((m) => { const [x] = cam.toScreen(m.x, 0); const [x0] = cam.toScreen(0, 0); return [m.kk, m.sx - left - (x - x0)]; }));
  const whole = offs(300);
  assert.equal(whole.size, 20);
  assert.ok(Math.max(...whole.values()) > 3, "they do give way");
  for (let left = 20; left > -155; left -= 7) {
    for (const [kk, off] of offs(left)) assert.ok(Math.abs(off - whole.get(kk)) < 0.01, `${kk} with the row at ${left}: ${off} px, not ${whole.get(kk)}`);
  }
});

test("22,000 places: the time to build the groups and to draw a frame (numbers in the test log)", (t) => {
  const [, bounds] = FRAMES[0];
  const rnd = random(22);
  const kinds = Array.from({ length: 13 }, (_, i) => `res-kind${i}`);
  const w = bounds.maxX - bounds.minX;
  const clumps = Array.from({ length: 900 }, () => [bounds.minX + rnd() * w, bounds.minY + rnd() * w]);
  const items = Array.from({ length: 22_000 }, (_, i) => { const [x, y] = clumps[i % clumps.length]; return res(kinds[(i * 7) % 13], i, Math.round(x + rnd() * 20_000), Math.round(y + rnd() * 20_000)); });
  const median = (run) => { const ms = Array.from({ length: 9 }, () => { const t0 = performance.now(); run(); return performance.now() - t0; }); return ms.sort((a, b) => a - b)[4]; };
  const lines = [];
  for (const cell of [524288, 131072, 65536, 32768]) {
    const ms = median(() => layoutCells(buildClusters(items, cell), LAYOUT));
    lines.push(`build at cell ${cell}: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 400);
  }
  for (const z of [1, 2.67, 3.68]) {
    const { renderer } = draw(items, bounds, { z });
    const ms = median(() => renderer.draw(0, 0));
    lines.push(`frame at zoom ${z}: ${ms.toFixed(2)} ms, ${renderer.visibleCount()} markers`);
    assert.ok(ms < 100);
  }
  assert.ok(items.every((i) => groupKey(i) === i.kk));
  t.diagnostic(lines.join("; "));
});

// A grouped marker stands on a real place of its kind and keeps it from zoom step to zoom step (kynes#513). Every place here is invented.
import test from "node:test";
import assert from "node:assert/strict";

import * as cluster from "../src/map/web/js/cluster.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { fiefItem } from "../src/map/web/js/fiefs.js";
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

function draw(items, bounds, { z = 1, centre = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2], off = new Set(), selectedUid = null, size = [1200, 900] } = {}) {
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
  globalThis.Path2D ??= class {}; // the shape of a sub-fief's icon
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
  renderer.resize(...size, 1, { l: 0, t: 0, r: 0, b: 0 });
  const frame = (at) => {
    cam.zoom = cam.fitZoom * at; cam.fitted = false;
    [cam.cx, cam.cy] = centre;
    renderer.draw(0, 0);
    return renderer.stops(Infinity).map((s) => { const [x, y] = cam.toScreen(s.x, s.y); return { ...s, dx: s.sx - x, dy: s.sy - y, off: Math.hypot(s.sx - x, s.sy - y) }; });
  };
  return { renderer, cam, view, frame, marks: frame(z) };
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

// ---- an icon that gives way never hops while the map is zoomed ----
const SLACK = 1; // px: a step of 1% of the zoom moves an icon by what it moves its place, and by this much more at the most
const OTHER_SIDE = 30; // px: where groups split or merge an icon that stays may take another side; the most on these maps is 27.9
// Zooms by steps of 1% and compares where each icon is drawn beside its place. Where groups split or merge, other icons come and go, and one that stays
// may take another side: those steps are kept apart (`changed`, how far each icon that stays moves beside its place).
function zoomThrough(items, bounds, { from = 0.9, to = 3.9, ...more } = {}) {
  const { frame, cam } = draw(items, bounds, { z: from, ...more });
  const inside = (m) => m.sx > 60 && m.sy > 60 && m.sx < cam.w - 60 && m.sy < cam.h - 60; // at the edge icons come and go as well
  const key = (m) => spot(m.fold ? `+${m.topKk}` : m.kk, m.x, m.y);
  let steps = 0; let split = 0; let gaveWay = 0; let worst = { by: 0 }; const changed = [];
  let last = null;
  for (let z = from; z < to; z *= 1.01) {
    const now = new Map(frame(z).map((m) => [key(m), m]));
    if (last) {
      const came = [...now].some(([k, m]) => !last.has(k) && inside(m)) || [...last].some(([k, m]) => !now.has(k) && inside(m));
      if (came) split += 1; else steps += 1;
      for (const [k, m] of now) {
        const was = last.get(k);
        const by = was ? Math.hypot(m.dx - was.dx, m.dy - was.dy) : 0;
        if (came) { if (was) changed.push(by); continue; }
        if (m.off > 1) gaveWay += 1;
        if (by > worst.by) worst = { by, k, z };
      }
    }
    last = now;
  }
  return { steps, split, gaveWay, worst, changed };
}

test("three icons within 8 px of one another: none changes sides or hops while the map is zoomed", () => {
  const [, bounds] = FRAMES[0];
  const { cam } = draw([], bounds);
  for (const [n, spots] of [[[0, 0], [5, 0], [8, 0]], [[0, 0], [8, 0], [4, 0]], [[0, 0], [3, 4], [-3, 4]], [[0, 0], [0, 0], [4, 1]]].entries()) {
    const items = spots.map(([x, y], i) => res(["res-azurite", "res-basalt", "res-titanium"][i], 0, Math.round(x / cam.zoom) + 1000, Math.round(y / cam.zoom) + 1000));
    const { steps, gaveWay, worst } = zoomThrough(items, bounds, { from: 0.8, to: 3.7, centre: [1000, 1000] });
    assert.ok(steps > 120 && gaveWay > 30, `case ${n}: ${steps} steps, ${gaveWay} icons off their place in them`);
    assert.ok(worst.by <= SLACK, `case ${n}: ${worst.k} hops by ${worst.by.toFixed(1)} px at ${worst.z?.toFixed(2)}`);
  }
});

for (const [key, bounds] of FRAMES) {
  for (const size of [[390, 844], [1440, 900]]) {
    test(`${key}, ${size[0]} px wide: in steps of 1% of the zoom no icon moves further than its place does, but for ${SLACK} px, and ${OTHER_SIDE} px where groups change`, () => {
      const { steps, split, gaveWay, worst, changed } = zoomThrough(world(bounds), bounds, { size });
      assert.ok(steps > 120, `${steps} steps with the same groups, ${split} where some split`);
      assert.ok(gaveWay > 1000, `${gaveWay} icons off their place in them`);
      assert.ok(worst.by <= SLACK, `${worst.k} hops by ${worst.by.toFixed(1)} px at ${worst.z?.toFixed(2)}`);
      const most = Math.max(...changed);
      assert.ok(split > 0 && changed.length > 200, `${changed.length} icons that stay in ${split} steps where groups change`);
      assert.ok(most <= OTHER_SIDE, `where groups change an icon that stays moves by ${most.toFixed(1)} px`);
    });
  }
}

test("giving way: never by more than half an icon's width, never where there is room, and a crowd is readable", () => {
  const { giveWays, offsetOf } = cluster;
  const CELL = 90; const wide = (m) => m.px;
  const seat = (marks, placed = []) => { giveWays(marks, CELL, placed); return marks.map((m) => { const [x, y] = offsetOf(m, 1, wide); return { ...m, x: m.x + x, y: m.y + y, off: Math.hypot(x, y) }; }); };
  const rnd = random(7);
  const marks = Array.from({ length: 300 }, () => ({ x: rnd() * 600, y: rnd() * 600, px: 20 + Math.floor(rnd() * 24) }));
  const seated = seat(marks);
  for (const m of seated) assert.ok(m.off <= m.px / 2 + 1e-6);
  const covered = (list) => list.reduce((n, a, i) => n + list.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < (a.px + b.px) / 8).length, 0);
  assert.ok(covered(seated) < covered(marks) / 2, `${covered(marks)} mostly covered before, ${covered(seated)} after`);
  assert.deepEqual(seat([{ x: 10, y: 10, px: 20 }, { x: 21, y: 10, px: 20 }, { x: -300, y: -50, px: 36 }]).map((m) => m.off), [0, 0, 0]);
  const pile = seat(Array.from({ length: 7 }, () => ({ x: 100, y: 100, px: 24 })));
  for (const [i, a] of pile.entries()) for (const b of pile.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 10.8, "seven on one spot are all about half an icon apart");
  const still = { x: 50, y: 50, px: 20 };
  const [mover] = seat([{ x: 50, y: 50, px: 20 }], [still]);
  assert.deepEqual([still.x, still.y], [50, 50], "what is given as placed stays");
  assert.ok(Math.abs(mover.off - 10) < 0.01);
});

test("which way an icon gives way does not depend on which one is asked for first, and a long row is no problem", () => {
  const { giveWays, offsetOf } = cluster;
  const row = () => Array.from({ length: 30_000 }, (_, i) => ({ x: i * 4, y: (i * 7) % 5, px: 24 }));
  const ask = (order) => { const marks = row(); giveWays(marks, 90); const out = []; for (const i of order) out[i] = offsetOf(marks[i], 1, (m) => m.px); return out; };
  const all = Array.from({ length: 30_000 }, (_, i) => i);
  const first = ask(all);
  assert.deepEqual(ask([...all].reverse()), first);
  assert.ok(first.some(([x, y]) => Math.hypot(x, y) > 5));
});

test("a member's base is exactly on its place whatever stands there, and the other icon gives way", () => {
  const [, bounds] = FRAMES[0];
  const base = fiefItem({ id: "f1", name: "Example Camp", member: "example-one", x: 30_000, y: 40_000 });
  const camps = Array.from({ length: 3 }, (_, i) => row("enemy", "EnemyCamp", i, 30_000, 40_000));
  const posts = Array.from({ length: 2 }, (_, i) => row("poi", "TradingPost", i, 30_000, 40_000));
  const ore = [0, 1, 2].map((i) => res("res-titanium", i, 30_000, 40_000));
  for (const others of [camps, posts, ore, [...camps, ...posts, ...ore]]) {
    for (const z of [1, 2, 3]) {
      const { renderer, cam, frame } = draw([...others, base], bounds, { z, centre: [30_000, 40_000] });
      const marks = frame(z);
      const mine = marks.find((m) => m.item === base);
      const [x, y] = cam.toScreen(base.x, base.y);
      // the icon is a pointer: its tip is on the place, and `lift` is how far its middle is above it
      const d = renderer.pick(mine.sx, mine.sy, 0);
      assert.deepEqual([mine.sx, Math.round((mine.sy + d.lift) * 1000) / 1000], [x, Math.round(y * 1000) / 1000], `z=${z}`);
      const rest = marks.filter((m) => m !== mine);
      assert.ok(rest.length && rest.every((m) => m.off > 5), `z=${z}: ${rest.map((m) => `${m.kk} ${m.off.toFixed(1)}`)}`);
    }
  }
});

test("a click on a group goes to the middle of its places, not to the one it stands on", () => {
  const { middleOf } = cluster;
  const [, bounds] = FRAMES[0];
  const items = [[0, 0], [300, 0], [0, 400], [30_000, 10_000]].map(([x, y], i) => res("res-titanium", i, 10_000 + x, 10_000 + y));
  const [group] = draw(items, bounds).marks;
  assert.equal(group.n, 4);
  assert.deepEqual([group.x, group.y].map((v) => v < 11_000), [true, true], "it stands where most of them are");
  assert.deepEqual(middleOf(group), [25_000, 15_000]);
  const kinds = ["a", "b", "c", "d", "e", "f", "g", "h"].map((k, i) => ({ uid: k, kk: `trade-${k}`, cat: "trade", x: 2000 + i * 1000, y: 3000 }));
  const plate = layoutCells(buildClusters(kinds, 65_536), LAYOUT).marks.find((m) => m.fold);
  const held = kinds.filter((i) => plate.parts.some((g) => g.kk === i.kk)).map((i) => i.x);
  assert.equal(held.length, plate.n);
  assert.deepEqual(middleOf({ of: plate, x: plate.x, y: plate.y }), [(Math.min(...held) + Math.max(...held)) / 2, 3000], "the plate: of all it holds");
  assert.deepEqual(middleOf({ x: 7, y: 8 }), [7, 8], "a mark that holds none: its own place");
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

test("selecting a place draws the same as a page that opens with it selected: the widths are those of the group without it", () => {
  const bounds = square(0, 400_000);
  // one place of each kind at one spot and a second of each a little to the side, in the same cell
  const items = [...RES.slice(0, 2).flatMap((kk) => [res(kk, "a", 40_000, 40_000), res(kk, "b", 44_000, 40_000)])];
  const at = (marks) => marks.map((m) => [m.kk, m.n, m.x, m.y, m.dx, m.dy].join(" ")).sort();
  for (const { uid } of items) {
    const page = draw(items, bounds, { z: 1 });
    page.view.selectedUid = uid;
    assert.deepEqual(at(page.frame(1)), at(draw(items, bounds, { z: 1, selectedUid: uid }).marks), uid);
  }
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
  // a row of twenty kinds, each nearer to the last than half a picture: every one gives way to the one before it
  const items = Array.from({ length: 20 }, (_, i) => res(`res-kind${String(i).padStart(2, "0")}`, 0, Math.round((i * 6) / cam.zoom), 0));
  const offs = (left) => new Map(draw(items, bounds, { z: 1, centre: [(600 - left) / cam.zoom, 0] }).marks.map((m) => { const [x] = cam.toScreen(m.x, 0); const [x0] = cam.toScreen(0, 0); return [m.kk, m.sx - left - (x - x0)]; }));
  const whole = offs(300);
  assert.equal(whole.size, 20);
  assert.ok(Math.max(...whole.values()) > 3, "they do give way");
  for (let left = 20; left > -90; left -= 7) {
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
  // fixed places, which are settled among all of them, and a crowd on one spot, on a phone
  const kindsOf = [["poi", "TradingPost"], ["poi", "OvermapLanding"], ["poi", "Cave"], ["enemy", "EnemyCamp"], ["hazard", "Radiation"]];
  for (const [n, wide] of [[900, 270_000], [2000, 270_000], [350, 40_000]]) {
    const many = Array.from({ length: n }, (_, i) => row(...kindsOf[i % 5], i, Math.round((rnd() - 0.5) * wide), Math.round((rnd() - 0.5) * wide)));
    const { renderer } = draw(many, bounds, { z: 3, size: [390, 844], centre: [0, 0] });
    const ms = median(() => renderer.draw(0, 0));
    lines.push(`${n} fixed places within ${wide} at 390 px, zoom 3: ${ms.toFixed(2)} ms, ${renderer.visibleCount()} markers`);
    assert.ok(ms < 100);
  }
  t.diagnostic(lines.join("; "));
});

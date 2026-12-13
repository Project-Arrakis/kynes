// The visible markers of a resource do not depend on which other resources are switched on (issue 65).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildClusters, countBudget, countMarkers, createClusterCache, layoutCells } from "../src/map/web/js/cluster.js";
import { isHostile, isLandmark } from "../src/map/web/js/icons.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = { cap: 6, exempt: (kk) => isHostile(kk) || isLandmark(kk) || kk.startsWith("spice-"), own: (kk) => kk.startsWith("res-"), priority: (kk) => (kk.startsWith("spice-") ? 0 : 1) };
const KINDS = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush"];

// every kind has a few nodes in the same neighbourhood (one 256k cell), as on the live map where the ores lie together
function nodes(kinds) {
  const items = [];
  KINDS.forEach((kk, k) => {
    if (!kinds.includes(kk)) return;
    for (let i = 0; i < 4; i += 1) items.push({ uid: `${kk}:${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: 20000 + k * 500 + i * 70, y: 30000 + k * 200 + i * 40 });
  });
  return items;
}
const markersOf = (items, kk, cell) => layoutCells(buildClusters(items, cell), layout).marks.filter((m) => m.kk === kk).map((m) => [m.n, Math.round(m.x), Math.round(m.y)]).sort();

test("resource switches: the markers of one resource are the same with every other resource on or off", () => {
  for (const cell of [4096, 65536, 262144]) {
    for (const kk of KINDS) {
      assert.deepEqual(markersOf(nodes(KINDS), kk, cell), markersOf(nodes([kk]), kk, cell), `${kk} at cell ${cell}`);
      assert.ok(markersOf(nodes([kk]), kk, cell).length >= 1, `${kk} has a marker`);
    }
  }
});

test("resource switches: a resource group stands at its own centre, not on the ring of the others", () => {
  const { marks } = layoutCells(buildClusters(nodes(KINDS), 262144), layout);
  for (const m of marks) { assert.equal([m.mx, m.my].join(), [m.x, m.y].join(), m.kk); assert.equal(m.slots, 1); }
  const alone = layoutCells(buildClusters(nodes(["res-titanium"]), 262144), layout).marks[0];
  const among = marks.find((m) => m.kk === "res-titanium");
  assert.deepEqual([alone.mx, alone.my, alone.slot, alone.slots], [among.mx, among.my, among.slot, among.slots]);
});

test("resource switches: with twelve resources in one cell no resource is folded into a '+N' plate", () => {
  const { marks } = layoutCells(buildClusters(nodes(KINDS), 262144), layout);
  assert.equal(marks.filter((m) => m.fold).length, 0);
  assert.deepEqual(marks.map((m) => m.kk).sort(), [...KINDS].sort(), "one marker per resource");
  assert.equal(marks.reduce((a, m) => a + m.n, 0), nodes(KINDS).length, "every node is in a marker");
});

test("resource switches: resources take no room from the other kinds of the cell, and the other kinds still fold as before", () => {
  const places = ["poi-a", "poi-b", "poi-c", "poi-d", "poi-e", "poi-f", "poi-g", "poi-h"].map((kk, k) => ({ uid: `p${k}`, kk, kindLabel: kk, cat: "poi", group: "poi", x: 20100 + k * 10, y: 30100 }));
  const withRes = layoutCells(buildClusters([...places, ...nodes(KINDS)], 262144), layout).marks;
  const without = layoutCells(buildClusters(places, 262144), layout).marks;
  const strip = (marks) => marks.filter((m) => !m.kk.startsWith("res-")).map((m) => [m.kk, m.n, m.fold ? 1 : 0]).sort();
  assert.deepEqual(strip(withRes), strip(without));
  assert.ok(without.some((m) => m.fold), "eight places in one cell still fold (cap 6)");
});

test("resource switches: the counts and the budget agree with the layout, and the budget counts each resource's own markers", () => {
  const items = [...nodes(KINDS)];
  for (const cell of [4096, 65536, 262144]) {
    assert.equal(countMarkers(items, cell, layout), layoutCells(buildClusters(items, cell), layout).markers, `cell ${cell}`);
    assert.equal(countBudget(items, cell, layout), layoutCells(buildClusters(items, cell), layout).markers, "resources are never folded, so every one counts against the budget");
  }
  const cache = createClusterCache(8, layout);
  assert.equal(cache.markers(items, "s", 262144), layoutCells(buildClusters(items, 262144), layout).markers);
});

test("resource switches: the page marks every res- kind as its own", () => {
  assert.match(text("src/map/web/js/render.js"), /own: \(kk\) => kk\.startsWith\("res-"\)/);
});

test("resource switches: owned kinds sharing a cell are flagged crowded and seated on separate spots; a lone one is not", async () => {
  const { nudgeOffset, NUDGE_SLOTS } = await import("../src/map/web/js/cluster.js");
  const { marks } = layoutCells(buildClusters(nodes(KINDS), 262144), layout);
  assert.ok(marks.filter((m) => m.kk.startsWith("res-")).every((m) => m.crowd === true));
  const lone = layoutCells(buildClusters(nodes(["res-titanium"]), 262144), layout).marks[0];
  assert.equal(lone.crowd, false);
  const spots = Array.from({ length: NUDGE_SLOTS }, (_, i) => nudgeOffset(i, 22));
  for (let i = 0; i < spots.length; i += 1) for (let j = i + 1; j < spots.length; j += 1) assert.ok(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]) >= 7, `spots ${i} and ${j}`);
  assert.deepEqual(nudgeOffset(3, 22), nudgeOffset(3 + NUDGE_SLOTS, 22), "the same kind always the same spot");
});

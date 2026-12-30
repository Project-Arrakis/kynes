// The "+N" plate of a crowded cell stands on the ring of every kind, like the groups beside it (kynes#407): it takes the seat of the largest
// kind it holds, so it can never land on a seated marker.
import test from "node:test";
import assert from "node:assert/strict";
import { createClusterCache } from "../src/map/web/js/cluster.js";

test("the plate shares the ring of the seated markers and has a seat of its own", () => {
  const items = [];
  // four kinds that are never folded and three ordinary ones, two places each, all in one cell
  for (const kk of ["x-a", "x-b", "x-c", "x-d", "trade-a", "trade-b", "trade-c"]) items.push({ x: 1000, y: 1000, kk, cat: kk }, { x: 1400, y: 1300, kk, cat: kk });
  const cache = createClusterCache(4, { exempt: (kk) => kk.startsWith("x-") });
  const { marks } = cache.get(items, "s", 65536, 65536, items);
  const plate = marks.find((m) => m.fold);
  assert.ok(plate, "something is folded");
  const ring = marks.filter((m) => m.slots > 1);
  assert.ok(ring.includes(plate), "the plate is on the ring");
  assert.equal(new Set(ring.map((m) => `${m.slots}|${m.mx}|${m.my}`)).size, 1, "one ring");
  assert.equal(new Set(ring.map((m) => m.slot)).size, ring.length, "one seat each");
});

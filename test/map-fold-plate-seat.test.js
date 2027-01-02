// The "+N" plate of a crowded cell never lies on a marker beside it (kynes#407): it stands where the largest kind it holds would stand, and gives way last (#513).
import test from "node:test";
import assert from "node:assert/strict";
import { createClusterCache, giveWays, inOrder, offsetOf } from "../src/map/web/js/cluster.js";

test("the plate is the last to be placed, and has a spot of its own", () => {
  const items = [];
  // four kinds that are never folded and three ordinary ones, two places each, all in one cell
  for (const kk of ["x-a", "x-b", "x-c", "x-d", "trade-a", "trade-b", "trade-c"]) items.push({ x: 1000, y: 1000, kk, cat: kk }, { x: 1400, y: 1300, kk, cat: kk });
  const cache = createClusterCache(4, { exempt: (kk) => kk.startsWith("x-") });
  const marks = inOrder(cache.get(items, "s", 65536, 65536, items).marks);
  const plate = marks.at(-1);
  assert.ok(plate.fold, "something is folded, and it comes last");
  giveWays(marks, 65536);
  const zoom = 64 / 65536; // the cell is 64 px wide
  for (const m of marks) { const [x, y] = offsetOf(m, zoom, () => 24); Object.assign(m, { sx: m.x * zoom + x, sy: m.y * zoom + y }); }
  for (const m of marks) if (m !== plate) assert.ok(Math.hypot(m.sx - plate.sx, m.sy - plate.sy) >= 11, m.kk);
});

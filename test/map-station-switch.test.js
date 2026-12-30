// #427: Imperial and buried testing stations share one row and one switch.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, decodeFilters, itemShown, loadRemembered, loadSets } from "../src/map/web/js/filters.js";
import { classifyStatic } from "../src/map/web/js/names.js";

// invented rows, never a real place
const station = (id, subtype) => classifyStatic({ id, type: "poi", subtype, x: 1, y: 2 });
const items = [station("1", "Ecolab"), station("2", "BuriedEcolab")];
const stationRows = (off) => buildTree({ items, off, mapKey: "DeepDesert" }).groups.flatMap((g) => g.rows).filter((r) => /station/i.test(r.label));
const link = (params) => decodeFilters((k) => params[k] ?? null);
const storage = (value) => ({ getItem: () => JSON.stringify(value) });

test("both kinds of station are one row, and each keeps its own title", () => {
  const rows = stationRows(new Set());
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.n, r.v]), [["poi-station", "Testing Station", 2, 2]]);
  assert.deepEqual(items.map((i) => i.title), ["Imperial Testing Station", "Buried Testing Station"]);
});

test("the one switch hides and shows every station", () => {
  const off = new Set(["poi-station"]);
  assert.deepEqual(items.map((i) => itemShown(i, off, [])), [false, false]);
  assert.equal(stationRows(off)[0].v, 0);
  assert.deepEqual(items.map((i) => itemShown(i, new Set(), [])), [true, true]);
});

test("an old link that showed only the buried row shows the shared one", () => {
  assert.deepEqual([...link({ f: "c", only: "poi-buriedstation,poi-cave" }).only].sort(), ["poi-cave", "poi-station"]);
  assert.deepEqual([...link({ f: "c", only: "poi-buriedstation,poi-station" }).only], ["poi-station"]);
});

test("an old off switch for the buried row does not hide the stations", () => {
  assert.ok(!link({ f: "c", hide: "poi-buriedstation" }).off.has("poi-station"));
  assert.ok(!link({ f: "c", hide: "poi-buriedstation" }).off.has("poi-buriedstation"));
  assert.deepEqual([...loadRemembered(storage({ off: ["poi-buriedstation"] }), "DeepDesert").off], []);
  assert.deepEqual(loadSets(storage({ list: [{ name: "a", off: ["poi-buriedstation", "poi-station"] }] }), "DeepDesert").list[0].off, ["poi-station"]);
});

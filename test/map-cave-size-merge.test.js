// #288: the places file's cave size must reach the page when the Console serves the same cave. mergePlaces drops a places row that duplicates a Console row of the same
// kind (within SAME_PLACE_UU), and with it the size (#124); now the one field `caveSize` is copied onto the nearest Console row, nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergePlaces, createStaticStore } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cave = (id, x, y, extra = {}) => ({ id, type: "poi", subtype: "Cave", name: `Cave ${id}`, x, y, ...extra });

test("a Console cave and a file cave at the same spot give one row, and it has the size", () => {
  const consoleRows = [cave("c1", 0, 0)];
  const out = mergePlaces(consoleRows, [cave("p-c1", 10, 10, { caveSize: "large" })]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "c1", "the Console's row stays the row");
  assert.equal(out[0].caveSize, "large");
  assert.equal("caveSize" in consoleRows[0], false, "the input row is not changed (it is the cached Console list)");
});

test("only that one field is copied: nothing else of the file's row reaches the Console's", () => {
  const out = mergePlaces([cave("c1", 0, 0)], [cave("p-c1", 10, 10, { caveSize: "small", name: "Other name", note: "x", x2: 5 })]);
  assert.deepEqual(out[0], { ...cave("c1", 0, 0), caveSize: "small" });
});

test("a size on a row of another kind is not carried, and a file row of another kind never gives a size to a cave", () => {
  const sietch = { id: "s1", type: "poi", subtype: "Sietch", x: 0, y: 0 };
  assert.equal("caveSize" in mergePlaces([sietch], [{ ...sietch, id: "p-s1", caveSize: "large" }])[0], false, "a Sietch is not a cave");
  assert.equal("caveSize" in mergePlaces([cave("c1", 0, 0)], [{ ...sietch, id: "p-s1", caveSize: "large" }])[0], false, "a Sietch row near a cave gives nothing");
  assert.equal(mergePlaces([cave("c1", 0, 0)], [{ ...sietch, id: "p-s1", caveSize: "large" }]).length, 2, "and it is its own row, as before");
});

test("two Console caves near one file row: the nearest takes the size, the other does not", () => {
  const out = mergePlaces([cave("far", 80, 0), cave("near", 20, 0)], [cave("p-x", 0, 0, { caveSize: "medium" })]);
  assert.equal(out.length, 2);
  assert.equal(out.find((r) => r.id === "near").caveSize, "medium");
  assert.equal("caveSize" in out.find((r) => r.id === "far"), false);
});

test("a size the Console row already has is never overwritten; the first file row wins when two meet one Console row", () => {
  assert.equal(mergePlaces([cave("c1", 0, 0, { caveSize: "small" })], [cave("p", 1, 1, { caveSize: "large" })])[0].caveSize, "small");
  const out = mergePlaces([cave("c1", 0, 0)], [cave("p1", 1, 1, { caveSize: "large" }), cave("p2", 2, 2, { caveSize: "small" })]);
  assert.equal(out[0].caveSize, "large");
});

test("nothing changes without a size; a file row beyond the distance is its own row with its own size; a bad size is not copied", () => {
  const consoleRows = [cave("c1", 0, 0)];
  const same = mergePlaces(consoleRows, [cave("p", 5, 5)]);
  assert.deepEqual(same, consoleRows);
  assert.ok(same[0] === consoleRows[0], "no size, no copy: the very same row");
  const far = mergePlaces(consoleRows, [cave("p", 500, 0, { caveSize: "large" })]);
  assert.equal(far.length, 2);
  assert.equal(far[1].caveSize, "large");
  for (const bad of ["huge", "Large", null, 3, ["large"]]) assert.equal("caveSize" in mergePlaces(consoleRows, [cave("p", 5, 5, { caveSize: bad })])[0], false, JSON.stringify(bad));
  assert.equal(mergePlaces(consoleRows, [])[0], consoleRows[0]);
});

test("the edge of the distance: 90 units takes the size, 91 does not", () => {
  assert.equal(mergePlaces([cave("c1", 0, 0)], [cave("p", 90, 0, { caveSize: "large" })])[0].caveSize, "large");
  assert.equal("caveSize" in mergePlaces([cave("c1", 0, 0)], [cave("p", 91, 0, { caveSize: "large" })])[0], false);
});

test("through the store: the page's rows carry the size of the Console's cave, and the cave is not doubled", async () => {
  const consoleRows = [cave("c1", 0, 0), cave("c2", 5000, 0)];
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: consoleRows } : { rows: [] }; } };
  const byMap = { HaggaBasin: [cave("a", 3, 3, { caveSize: "medium" }), cave("b", 5004, 2, { caveSize: "small" })] };
  const store = createStaticStore({ client, publicTypes: new Set(STATIC_TYPES), places: () => byMap, layout: () => null });
  const data = await store.get("HaggaBasin");
  const caves = data.rows.filter((r) => r.subtype === "Cave");
  assert.equal(caves.length, 2, "not doubled");
  assert.equal(caves.find((r) => r.id === "c1").caveSize, "medium");
  assert.equal(caves.find((r) => r.id === "c2").caveSize, "small");
});

test("docs and changelog say it", () => {
  assert.match(text("docs/map.md"), /size[^\n]*(Console'?s? (row|cave)|copied onto)/i);
  assert.match(text("CHANGELOG.md").split("\n## [0.4.0]")[0], /#288\b/);
});

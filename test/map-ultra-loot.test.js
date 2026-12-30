// #431: Deep Desert caves with ultra rare loot wear the large cave icon. Everything here is invented: never a real place or id.
import test from "node:test";
import assert from "node:assert/strict";
import { convertExport, convertRow, ExportError } from "../scripts/places-from-export.js";
import { mergePlaces, sanitizeRow } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";
import { bigCave, groupKey } from "../src/map/web/js/cluster.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { classifyStatic } from "../src/map/web/js/names.js";

const TYPES = new Set(STATIC_TYPES);
const exported = (id, subtype = "Cave") => ({ id, type: "poi", subtype, x: 1000, y: 2000 });
const cave = (id, x, y, extra = {}) => ({ id, type: "poi", subtype: "Cave", name: `Cave ${id}`, x, y, ...extra });

test("converter: an id is marked in its own layout only, and only on a cave", () => {
  const places = { HaggaBasin: [exported("a")] };
  const layouts = { "00": [exported("a"), exported("s", "Ecolab")], "01": [exported("a")] };
  const { result, ultraReport } = convertExport({ places, layouts, ultraLoot: { layouts: { "00": ["a", "s", "nobody"], "05": ["a"] } } });
  assert.equal(result.DeepDesert["00"][0].ultraLoot, true);
  assert.equal("ultraLoot" in result.DeepDesert["00"][1], false, "not a cave");
  assert.equal("ultraLoot" in result.DeepDesert["01"][0], false, "the same id in another layout");
  assert.equal("ultraLoot" in result.HaggaBasin[0], false, "the file speaks of the Deep Desert only");
  assert.deepEqual(ultraReport, { applied: 1, notCave: 1, unknownId: 2, layouts: 2 });
  assert.equal("ultraLoot" in convertRow(exported("a"), "t"), false);
});

test("converter: a malformed ultra loot file is refused whole", () => {
  const places = { HaggaBasin: [exported("a")] };
  for (const bad of [null, [], {}, { layouts: [] }, { layouts: { "12": ["a"] } }, { layouts: { "00": "a" } }, { layouts: { "00": [7] } }]) {
    assert.throws(() => convertExport({ places, ultraLoot: bad }), ExportError, JSON.stringify(bad));
  }
});

test("service: only a plain true is carried", () => {
  assert.equal(sanitizeRow(cave("a", 1, 1, { ultraLoot: true }), TYPES).ultraLoot, true);
  for (const bad of ["true", 1, {}, false, null]) assert.equal("ultraLoot" in sanitizeRow(cave("a", 1, 1, { ultraLoot: bad }), TYPES), false, JSON.stringify(bad));
});

test("service: the mark is copied onto the Console's cave, with or without a size, and the input is not changed", () => {
  const consoleRows = [cave("c1", 0, 0)];
  const out = mergePlaces(consoleRows, [cave("p1", 10, 10, { ultraLoot: true, name: "Other" })]);
  assert.deepEqual(out, [{ ...cave("c1", 0, 0), ultraLoot: true }]);
  assert.equal("ultraLoot" in consoleRows[0], false);
  const both = mergePlaces([cave("c1", 0, 0)], [cave("p1", 1, 1, { caveSize: "large" }), cave("p2", 2, 2, { ultraLoot: true })]);
  assert.deepEqual(both, [{ ...cave("c1", 0, 0), caveSize: "large", ultraLoot: true }]);
  const sietch = { id: "s", type: "poi", subtype: "Sietch", x: 0, y: 0 };
  assert.equal("ultraLoot" in mergePlaces([sietch], [{ ...sietch, id: "p-s", ultraLoot: true }])[0], false);
});

test("page: a marked cave is drawn as a large one, groups apart from plain caves, and the group says why", () => {
  const rich = classifyStatic(cave("1", 0, 0, { ultraLoot: true }));
  const plain = classifyStatic(cave("2", 0, 0));
  assert.equal(rich.ul, true);
  assert.equal(plain.ul, false);
  assert.ok(bigCave(rich) && !bigCave(plain));
  assert.notEqual(groupKey(rich), groupKey(plain));
  assert.equal(rich.kk, plain.kk, "the same row and switch");
  assert.match(rich.hay, /ultra rare loot/);
  const note = (items) => buildTree({ items, mapKey: "DeepDesert" }).groups.find((g) => g.key === "poi").note;
  assert.equal(note([rich, plain]), "Larger cave icons: ultra rare loot.");
  assert.equal(note([plain]), "");
  assert.equal(note([rich, classifyStatic(cave("3", 0, 0, { caveSize: "large" }))]), "Larger cave icons: large caves and ultra rare loot.");
});

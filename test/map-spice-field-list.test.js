// #372: with a per-layout field list the Deep Desert draws that layout's spice fields, whatever older weeks the server's database still holds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createStaticStore } from "../src/map/staticStore.js";
import { loadMapConfig, STATIC_TYPES } from "../src/map/config.js";

// Everything here is invented: made-up places, never a real field.
const field = (size, x, y) => ({ size, x, y });
const LISTS = {
  "03": [field("Small", 10_000, 20_000), field("Small", 110_000, 20_000), field("Medium", 210_000, 20_000), field("Large", 310_000, 20_000), field("Medium", 1_200_000, -300_000)],
  "04": [field("Small", -400_000, 400_000)]
};
const pool = (id, size, x, y) => ({ id, type: "spice", name: `${size} Spice`, subtype: size, x, y, z: null, confidence: "decoded", sector: "A1" });
const active = (id, size, x, y, partition = 8) => ({ id, type: "spice_active", name: `Active ${size} Spice`, subtype: size, x, y, z: null, confidence: "decoded", sector: "A1", partition_id: partition });
const flour = { id: "f1", type: "flour_sand", name: "Flour Sand", x: 5_000, y: 5_000, partition_id: 8 };

function storeOf(spiceRows, { layout = () => 3, lists = LISTS, publicTypes = STATIC_TYPES } = {}) {
  const client = { getJson: async (path) => (path === "/api/map/spice" ? { rows: spiceRows, currentSeed: "s", nextCycleAt: "" } : { rows: [] }) };
  return createStaticStore({ client, publicTypes, layout, spiceFields: () => lists });
}
const at = (rows) => rows.filter((r) => r.type === "spice" || r.type === "spice_active").map((r) => `${r.type} ${r.subtype} ${r.x} ${r.y}`).sort();
const listed = (layout) => LISTS[layout].map((f) => `spice ${f.size} ${f.x} ${f.y}`).sort();

test("the Deep Desert draws exactly the layout's fields: rows of earlier weeks are gone, missing fields are there", async () => {
  const rows = [pool("p1", "Small", 10_000, 20_000), pool("old1", "Small", 555_000, 555_000), pool("old2", "Medium", -555_000, 555_000), pool("old3", "Large", 0, -555_000)];
  const got = await storeOf(rows).get("DeepDesert");
  assert.deepEqual(at(got.rows), listed("03"));
  assert.equal(new Set(got.rows.map((r) => r.id)).size, got.rows.length, "every row has its own id");
});

test("a server row that stands on a listed field makes it active, at the list's place, size and sector", async () => {
  const rows = [pool("p1", "Small", 10_000, 20_000), active("a1", "Small", 210_003, 19_998)]; // a depleted Medium field is reported as Small
  const got = await storeOf(rows).get("DeepDesert");
  assert.deepEqual(at(got.rows), listed("03").filter((s) => s !== "spice Medium 210000 20000").concat("spice_active Medium 210000 20000").sort());
  const one = got.rows.find((r) => r.type === "spice_active");
  assert.equal(one.id, "a1");
  assert.equal(one.name, "Active Medium Spice");
  assert.equal(one.pt, 8);
  assert.equal(one.confidence, undefined, "the place is the list's, not a decoded one");
  assert.notEqual(one.sector, "A1", "the sector is of the list's place");
});

test("a field past the edge of the field id's range is matched where the server puts it, and drawn where it is", async () => {
  // the server's place of a coordinate past 1,048,575 is 2^20 away from the true one
  const got = await storeOf([active("a1", "Medium", 1_200_000 - 1_048_576, -300_000), pool("p1", "Medium", 1_200_000 - 1_048_576, -300_000)]).get("DeepDesert");
  assert.deepEqual(got.rows.filter((r) => r.type === "spice_active").map((r) => [r.x, r.y]), [[1_200_000, -300_000]]);
  assert.equal(got.rows.filter((r) => r.type === "spice").length, 4, "no second mark for that field, and none at the server's place");
});

test("an active row that stands on no listed field stays where the server says, marked unsure, and is not added to the known fields", async () => {
  const got = await storeOf([active("a9", "Small", 700_000, 700_000)]).get("DeepDesert");
  const one = got.rows.find((r) => r.id === "a9");
  assert.deepEqual([one.type, one.x, one.y], ["spice_active", 700_000, 700_000]);
  assert.equal(one.confidence, "unsure, not listed", "the card says the place is not to be relied on");
  assert.deepEqual(at(got.rows.filter((r) => r.id !== "a9")), listed("03"));
});

test("the server's idle rows are never drawn beside a list, not even of a size the list holds none of", async () => {
  const lists = { "03": [field("Small", 10_000, 20_000)] };
  const got = await storeOf([pool("big", "Large", 600_000, 0), pool("old", "Small", 650_000, 0)], { lists }).get("DeepDesert");
  assert.deepEqual(at(got.rows), ["spice Small 10000 20000"]);
});

test("other rows are untouched", async () => {
  const got = await storeOf([flour, pool("old", "Small", 555_000, 0)]).get("DeepDesert");
  assert.equal(got.rows.filter((r) => r.type === "flour_sand").length, 1);
});

test("no list, no list for the layout, or an unknown layout: the server's rows, as before", async () => {
  const rows = [pool("old1", "Small", 555_000, 555_000), active("a1", "Small", 10_000, 20_000)];
  const plain = await createStaticStore({ client: { getJson: async (p) => (p === "/api/map/spice" ? { rows, currentSeed: "s", nextCycleAt: "" } : { rows: [] }) }, publicTypes: STATIC_TYPES }).get("DeepDesert");
  for (const opts of [{ lists: {} }, { layout: () => 5 }, { layout: () => null }]) {
    const got = await storeOf(rows, opts).get("DeepDesert");
    assert.deepEqual(got.rows, plain.rows, JSON.stringify(Object.keys(opts)));
    assert.equal(got.etag, plain.etag);
  }
});

test("only the Deep Desert: another map's rows are not judged by the list", async () => {
  const got = await storeOf([pool("h1", "Small", 1_000, 1_000)]).get("HaggaBasin");
  assert.deepEqual(at(got.rows), ["spice Small 1000 1000"]);
});

test("when the layout changes the new layout's fields are drawn at once", async () => {
  let layout = 3;
  const store = storeOf([], { layout: () => layout });
  const first = await store.get("DeepDesert");
  assert.deepEqual(at(first.rows), listed("03"));
  layout = 4;
  const next = await store.get("DeepDesert");
  assert.deepEqual(at(next.rows), listed("04"));
  assert.notEqual(next.etag, first.etag);
});

test("a field is active only on the sietch the server's row belongs to", async () => {
  const store = storeOf([active("a1", "Small", 10_000, 20_000, 8), active("a2", "Small", 110_000, 20_000, 9)]);
  for (const [partition, x] of [[8, 10_000], [9, 110_000]]) {
    const got = await store.get("DeepDesert", { partition, untagged: false });
    assert.deepEqual(got.rows.filter((r) => r.type === "spice_active").map((r) => r.x), [x]);
    assert.equal(got.rows.filter((r) => r.type === "spice").length, 4);
  }
});

test("a type the operator does not publish is not added by the list", async () => {
  const got = await storeOf([active("a1", "Small", 10_000, 20_000)], { publicTypes: ["spice_active"] }).get("DeepDesert");
  assert.deepEqual(at(got.rows), ["spice_active Small 10000 20000"]);
});

test("KYNES_SPICE_FIELDS_FILE is read by the configuration, wired into the service and documented", () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  const env = { KYNES_CONSOLE_URL: "http://127.0.0.1:1", KYNES_API_KEY_FILE: "key" };
  const readFile = () => `dak_00000000_${"a".repeat(32)}`;
  assert.equal(loadMapConfig({ ...env, KYNES_SPICE_FIELDS_FILE: " fields.json " }, { readFile }).spiceFieldsFile, "fields.json");
  assert.equal(loadMapConfig(env, { readFile }).spiceFieldsFile, "");
  assert.match(read("src/map/main.js"), /createSpiceFieldsLoader\(config\.spiceFieldsFile/);
  assert.match(read(".env.example"), /^# KYNES_SPICE_FIELDS_FILE=/m);
  assert.match(read("docs/map.md"), /\| `KYNES_SPICE_FIELDS_FILE` \|/);
});

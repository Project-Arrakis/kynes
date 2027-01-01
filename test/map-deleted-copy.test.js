// #514: the game's database keeps the spice and flour sand fields of a copy of a map that was deleted. The Console finds no copy for such a row and says so
// (`partition_id: null`). An older Console does not say anything of it (no `partition_id`). The two are not the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStaticStore } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";
import { createStore } from "../src/map/web/js/store.js";

// Every row is invented.
const spice = (id, x, more) => ({ id, type: "spice_active", name: "Active Large Spice", subtype: "Large", x, y: 20_000, z: null, confidence: "decoded", ...more });
const flour = (id, x, more) => ({ id, type: "flour_sand", name: "Flour Sand", x, y: -20_000, z: null, confidence: "decoded", ...more });
const RUNNING = { partition_id: 8 };
const DELETED = { partition_id: null };
const ROWS = [spice("s-running", 10_000, RUNNING), spice("s-deleted", 20_000, DELETED), spice("s-unsaid", 30_000), flour("f-running", 10_000, RUNNING), flour("f-deleted", 20_000, DELETED), flour("f-unsaid", 30_000)];
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const ofFields = (rows) => rows.filter((r) => r.type === "spice_active" || r.type === "flour_sand").map((r) => r.id).sort();

function storeOf(answers, { places = [], ...more } = {}) {
  return createStaticStore({ client: { getJson: async (path) => (path === "/api/map/spice" ? { rows: answers() } : { rows: places }) }, publicTypes: STATIC_TYPES, ...more });
}

for (const map of ["DeepDesert", "HaggaBasin"]) {
  test(`${map}, one copy: a field the Console says is on no copy is not shown; one it says nothing of is, as before`, async () => {
    const got = await storeOf(() => ROWS).get(map, { partition: 8, untagged: true });
    assert.deepEqual(ofFields(got.rows), ["f-running", "f-unsaid", "s-running", "s-unsaid"]);
  });
  test(`${map}, two copies: neither is shown, as before`, async () => {
    const store = storeOf(() => ROWS);
    assert.deepEqual(ofFields((await store.get(map, { partition: 8, untagged: false, multi: true })).rows), ["f-running", "s-running"]);
    assert.deepEqual(ofFields((await store.get(map, { partition: 9, untagged: false, multi: true })).rows), []);
  });
  test(`${map}, no copy known yet: what the Console gives to a copy, or says nothing of, is shown; what it says is on no copy is not`, async () => {
    const got = await storeOf(() => ROWS).get(map, { partition: null, untagged: true });
    assert.deepEqual(ofFields(got.rows), ["f-running", "f-unsaid", "s-running", "s-unsaid"]);
  });
}

test("a field of the week's list is drawn as not active when only a deleted copy has it up", async () => {
  const list = [{ size: "Large", x: 10_000, y: 20_000 }, { size: "Large", x: 20_000, y: 20_000 }];
  const got = await storeOf(() => [spice("s-running", 10_000, RUNNING), spice("s-deleted", 20_000, DELETED)], { layout: () => 3, spiceFields: () => ({ "03": list }) }).get("DeepDesert", { partition: 8, untagged: true });
  assert.deepEqual(got.rows.filter((r) => /^spice/.test(r.type)).map((r) => [r.type, r.x]).sort(), [["spice", 20_000], ["spice_active", 10_000]]);
});

test("rows that are left out are said in the log once for a map, with their number, and again only after there were none", async () => {
  let clock = 1_000_000;
  let rows = ROWS;
  const said = [];
  const store = storeOf(() => rows, { now: () => clock, log: (event, more) => said.push([event, more]) });
  const read = async (map) => { clock += 16_000; await store.get(map, { partition: 8, untagged: true }); await wait(5); };
  const line = (map) => ["map.fields.no_copy", { map, count: 2 }];
  await read("DeepDesert"); await read("DeepDesert"); await read("DeepDesert");
  assert.deepEqual(said, [line("DeepDesert")]);
  await read("HaggaBasin");
  assert.deepEqual(said, [line("DeepDesert"), line("HaggaBasin")]);
  rows = ROWS.filter((r) => r.partition_id !== null);
  await read("DeepDesert");
  assert.equal(said.length, 2, "nothing is left out");
  rows = ROWS;
  await read("DeepDesert");
  assert.deepEqual(said.slice(2), [line("DeepDesert")]);
});

test("a fixed place belongs to every copy, whatever is said of a copy in its row", async () => {
  const ore = { id: "o1", type: "ore", subtype: "IronOre", x: 10, y: 10, ...DELETED };
  const got = await storeOf(() => [], { places: [ore] }).get("HaggaBasin", { partition: 8, untagged: true });
  assert.deepEqual(got.rows.map((r) => r.id), ["o1"]);
});

test("a page that is open while a copy is deleted loses its fields at the next reading", async () => {
  let clock = 1_000_000;
  let rows = [spice("s-running", 10_000, RUNNING), spice("s-other", 20_000, { partition_id: 9 }), flour("f-other", 20_000, { partition_id: 9 })];
  let here = { partition: 9, untagged: false, multi: true };
  const service = storeOf(() => rows, { now: () => clock });
  const cfg = { maps: [{ key: "DeepDesert", name: "Deep Desert", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [], instances: {} };
  const fetchImpl = async (url, { headers = {} } = {}) => {
    const path = String(url);
    if (!path.includes("/api/map/data")) return Response.json(path.endsWith("/api/map/config") ? cfg : { rows: [], frames: [] });
    const { etag, ...got } = await service.get("DeepDesert", { ...here, nodes: path.includes("nodes=only") ? "only" : "apart" });
    return headers["if-none-match"] === etag ? new Response(null, { status: 304 }) : Response.json({ ...got, instance: here.partition }, { headers: { etag } });
  };
  const page = createStore({ fetchImpl, EventSourceImpl: class { close() {} addEventListener() {} }, now: () => clock });
  const fields = () => page.s.items.map((i) => i.raw.id).filter((id) => /^[sf]-/.test(id)).sort();
  try {
    await page.loadConfig();
    await page.openMap("DeepDesert");
    assert.deepEqual(fields(), ["f-other", "s-other"]);
    rows = rows.map((r) => (r.partition_id === 9 ? { ...r, ...DELETED } : r)); // the copy is deleted, and its rows stay
    here = { partition: 8, untagged: true, multi: false };
    clock += 16_000;
    await page.refreshStatic(); // the page's own reading, every 15 seconds: the service answers with what it has and reads anew
    await wait(20);
    await page.refreshStatic();
    assert.deepEqual(fields(), ["s-running"]);
  } finally { clearInterval(page.s.poll); clearInterval(page.s.framer); }
});

// Every plant on every map (issue 81), phase 2, the service: the reader's list may be far bigger than 25,000 rows (up to a hard ceiling), the plants are kept in
// an index of their own that only changes when a plant does (the reader's tag changes every minute for spent ore), and the page can ask for them by area:
// counts per cell that split as the view gets closer (a quadtree), then the rows of one cell.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ConsoleError } from "../src/map/consoleClient.js";
import { createResourceSource, RESOURCE_MAX_ROWS } from "../src/map/resourceSource.js";
import { createStaticStore, sanitizeRow, feedRowToRow } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { buildPlantIndex, PLANTS_MAX_Z, PLANT_TILE_MAX_ROWS } from "../src/map/plantIndex.js";
import { MAPS } from "../src/map/catalog.js";

const HAGGA = MAPS.HaggaBasin;
const SUBS = ["PrimroseField", "BrittleBush", "Saguaro"];
// n plants spread over the whole Hagga Basin on a regular grid (deterministic), then some ore.
function plants(n, from = 0) {
  const side = Math.ceil(Math.sqrt(n));
  const out = [];
  for (let k = 0; k < n; k += 1) {
    const gx = k % side; const gy = Math.floor(k / side);
    out.push({ i: `p${from + k}`, t: "flora", s: SUBS[k % 3], x: Math.round(HAGGA.minX + ((gx + 0.5) / side) * (HAGGA.maxX - HAGGA.minX)), y: Math.round(HAGGA.minY + ((gy + 0.5) / side) * (HAGGA.maxY - HAGGA.minY)), z: 10, sp: 0 });
  }
  return out;
}
const ore = (n, sp = 0) => Array.from({ length: n }, (_, k) => ({ i: `o${k}`, t: "ore", s: "BasaltOre", x: HAGGA.minX + 1000 + k * 37, y: HAGGA.minY + 1000 + k * 11, z: 5, sp: k % 7 === 0 ? sp : 0 }));
const list = (rows, extra = {}) => ({ map: "HaggaBasin", seed: "s", readAt: 0, complete: true, omitted: 0, rows, ...extra });

function scripted(clock) {
  const queue = [];
  const client = { async getJsonConditional() { const next = queue.shift(); if (next instanceof Error) throw next; return next; } };
  return { queue, source: createResourceSource({ client, now: () => clock.t }) };
}
function storeWith(resources, consoleRows = []) {
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: consoleRows } : { rows: [], currentSeed: "s", nextCycleAt: null }; } };
  return createStaticStore({ client, publicTypes: new Set(["ore", "scrap", "flora", "poi", "spice", "trainer"]), now: () => 1_000_000, resources });
}
async function liveStore(rows, { consoleRows = [] } = {}) {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: list(rows), etag: '"t1"' });
  const store = storeWith(source, consoleRows);
  await store.get("HaggaBasin");
  return { store, queue, source, clock };
}
// Time moves, the store asks the reader again (it answers a stale view at once and refreshes behind it), and the new view is read.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function advance(store, clock, ms) {
  clock.t += ms;
  await store.get("HaggaBasin");
  await sleep(40);
  return store.get("HaggaBasin", { plants: "area" });
}
const sum = (cells) => cells.reduce((a, c) => a + c.slice(2).reduce((x, y) => x + y, 0), 0);

// ---- the source: a big list is accepted up to a hard ceiling, and a refusal says why ----
test("source (81): a list of 99,000 rows is accepted; the ceiling is 150,000 rows", async () => {
  assert.equal(RESOURCE_MAX_ROWS, 150_000);
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: list(plants(99_000)), etag: '"big"' });
  await source.ensure("HaggaBasin");
  const s = source.inspect("HaggaBasin");
  assert.equal(s.state, "live");
  assert.equal(s.rows, 99_000);
});

test("source (81): a list over the ceiling is refused whole with a clear reason, never cut short and never silent", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: list(new Array(RESOURCE_MAX_ROWS + 1).fill(plants(1)[0])), etag: "" });
  await source.ensure("HaggaBasin");
  assert.deepEqual(source.inspect("HaggaBasin"), { state: "failed", status: 0, reason: "too many rows" });
  assert.equal(source.peek("HaggaBasin").copy, null);
});

test("source (81): an answer that is too big in bytes is refused with its own reason, a shape that is not a list with another", async () => {
  const clock = { t: 1_000_000 };
  const a = scripted(clock);
  a.queue.push(Object.assign(new Error("too large"), { status: 0 }));
  await a.source.ensure("HaggaBasin");
  assert.deepEqual(a.source.inspect("HaggaBasin"), { state: "failed", status: 0, reason: "too large" });
  const b = scripted(clock);
  b.queue.push({ body: { map: "HaggaBasin", rows: "no" }, etag: "" });
  await b.source.ensure("HaggaBasin");
  assert.deepEqual(b.source.inspect("HaggaBasin"), { state: "failed", status: 0, reason: "unusable" });
  const c = scripted(clock);
  c.queue.push(new ConsoleError("down", { status: 500 }));
  await c.source.ensure("HaggaBasin");
  assert.equal(c.source.inspect("HaggaBasin").reason, undefined, "a plain HTTP failure has its status, no reason");
});

// ---- the index ----
test("index (81): the density of a depth sums to the number of plants, per kind, and the kinds are named", () => {
  const rows = plants(900).map((p) => ({ id: `r${p.i}`, type: "flora", subtype: p.s.replace("Field", ""), x: p.x, y: p.y, z: p.z }));
  const idx = buildPlantIndex(rows, HAGGA);
  assert.equal(idx.count, 900);
  assert.deepEqual(idx.kinds, ["brittlebush", "primrose", "saguaro"].sort());
  for (const z of [0, 1, 3, 6]) {
    const d = idx.density(z);
    assert.equal(d.z, z);
    assert.equal(d.n, 2 ** z);
    assert.equal(sum(d.cells), 900, `depth ${z}`);
    assert.ok(d.cells.every((c) => c.length === 2 + idx.kinds.length));
  }
  assert.equal(idx.density(0).cells.length, 1);
});

test("index (81): a tile holds exactly the plants of its cell, and the tiles of a depth together hold every plant once", () => {
  const rows = plants(2_000).map((p) => ({ id: `r${p.i}`, type: "flora", subtype: "Saguaro", x: p.x, y: p.y, z: p.z }));
  const idx = buildPlantIndex(rows, HAGGA);
  const z = 3; let total = 0; const seen = new Set();
  for (let x = 0; x < 2 ** z; x += 1) {
    for (let y = 0; y < 2 ** z; y += 1) {
      const t = idx.tile(z, x, y);
      assert.equal(t.omitted, 0);
      for (const r of t.rows) { assert.ok(!seen.has(r.id)); seen.add(r.id); }
      total += t.rows.length;
    }
  }
  assert.equal(total, 2_000);
  const t0 = idx.tile(0, 0, 0);
  assert.equal(t0.rows.length, 2_000);
  const one = idx.tile(3, 0, 0).rows[0];
  assert.deepEqual(Object.keys(one).sort(), ["id", "subtype", "type", "x", "y", "z"], "the shape of the rows of the data answer");
});

test("index (81): a point on the frame's far edge or outside it is put in the nearest edge cell, never lost", () => {
  const rows = [
    { id: "ra", type: "flora", subtype: "Saguaro", x: HAGGA.maxX, y: HAGGA.maxY, z: 0 },
    { id: "rb", type: "flora", subtype: "Saguaro", x: HAGGA.minX - 5000, y: HAGGA.minY - 5000, z: 0 },
  ];
  const idx = buildPlantIndex(rows, HAGGA);
  assert.equal(idx.density(4).cells.reduce((a, c) => a + c[2], 0), 2);
  assert.equal(idx.tile(4, 15, 15).rows.length, 1);
  assert.equal(idx.tile(4, 0, 0).rows.length, 1);
});

test("index (81): a cell over the row cap at the deepest depth is cut at the cap and says how many it left out", () => {
  const rows = Array.from({ length: PLANT_TILE_MAX_ROWS + 100 }, (_, k) => ({ id: `r${String(k).padStart(5, "0")}`, type: "flora", subtype: "Saguaro", x: 1000, y: 1000, z: 0 }));
  const idx = buildPlantIndex(rows, HAGGA);
  const n = 2 ** PLANTS_MAX_Z;
  const x = Math.min(n - 1, Math.floor(((1000 - HAGGA.minX) / (HAGGA.maxX - HAGGA.minX)) * n));
  const y = Math.min(n - 1, Math.floor(((1000 - HAGGA.minY) / (HAGGA.maxY - HAGGA.minY)) * n));
  const t = idx.tile(PLANTS_MAX_Z, x, y);
  assert.equal(t.rows.length, PLANT_TILE_MAX_ROWS);
  assert.equal(t.omitted, 100);
  assert.equal(t.rows[0].id, "r00000", "the cut is deterministic: by id");
});

test("index (81): depth and cell are checked: out of range is refused", () => {
  const idx = buildPlantIndex([], HAGGA);
  for (const [z, x, y] of [[-1, 0, 0], [PLANTS_MAX_Z + 1, 0, 0], [2, 4, 0], [2, 0, -1], [1.5, 0, 0], [2, 0.5, 0]]) assert.throws(() => idx.tile(z, x, y), RangeError, `${z},${x},${y}`);
  assert.throws(() => idx.density(PLANTS_MAX_Z + 1), RangeError);
  assert.equal(idx.density(2).cells.length, 0);
});

// ---- the store ----
test("store (81): with the area mode, a live list serves its ore and scrap in the rows and its plants through the index; the full mode is unchanged", async () => {
  const { store } = await liveStore([...ore(50), ...plants(300)]);
  const full = await store.get("HaggaBasin");
  assert.equal(full.rows.filter((r) => r.type === "flora").length, 300);
  const area = await store.get("HaggaBasin", { plants: "area" });
  assert.equal(area.rows.filter((r) => r.type === "flora").length, 0, "no plants in the rows");
  assert.equal(area.rows.filter((r) => r.type === "ore").length, 50, "the ore is still in the rows");
  assert.equal(area.plantsByArea.count, 300);
  assert.match(area.plantsByArea.tag, /^[0-9a-f]{16}$/);
  assert.notEqual(area.etag, full.etag, "the two answers are different representations");
  assert.equal(full.plantsByArea, null);
  assert.equal(area.omitted, 0);
});

test("store (81): with no live list, the area mode keeps the Console's plants in the rows and says plantsByArea is null", async () => {
  const store = storeWith(null, [{ id: "c1", type: "flora", subtype: "Saguaro", x: 5, y: 5, z: 0 }, { id: "c2", type: "ore", subtype: "BasaltOre", x: 6, y: 6, z: 0 }]);
  const area = await store.get("HaggaBasin", { plants: "area" });
  assert.equal(area.plantsByArea, null);
  assert.equal(area.rows.filter((r) => r.type === "flora").length, 1);
  assert.equal(await store.plants("HaggaBasin"), null);
});

test("store (81): the plants tag and the index do not change when only a spent flag of the ore changes, and do when a plant does", async () => {
  const { store, queue, clock } = await liveStore([...ore(70, 0), ...plants(400)]);
  const first = await store.get("HaggaBasin", { plants: "area" });
  const idx1 = (await store.plants("HaggaBasin")).index;
  queue.push({ body: list([...ore(70, 1), ...plants(400)]), etag: '"t2"' });
  const second = await advance(store, clock, 40_000);
  assert.equal(second.plantsByArea.tag, first.plantsByArea.tag, "the plants did not change");
  assert.equal((await store.plants("HaggaBasin")).index, idx1, "the index is the same object, not built again");
  assert.notEqual(second.etag, first.etag, "the spent ore changed the answer");
  queue.push({ body: list([...ore(70, 1), ...plants(401)]), etag: '"t3"' });
  const third = await advance(store, clock, 40_000);
  assert.notEqual(third.plantsByArea.tag, first.plantsByArea.tag);
  assert.equal(third.plantsByArea.count, 401);
  assert.notEqual((await store.plants("HaggaBasin")).index, idx1);
});

test("store (81): the plants index follows the same rule as the rows: a list that is not live is not used", async () => {
  const { store, source, clock } = await liveStore(plants(100));
  assert.equal((await store.plants("HaggaBasin")).count, 100);
  clock.t += 11 * 60_000; // past the grace
  const r = await store.get("HaggaBasin", { plants: "area" });
  assert.equal(r.plantsByArea, null);
  assert.equal(await store.plants("HaggaBasin"), null);
  assert.ok(source.inspect("HaggaBasin").used === false);
});

test("store (81): 99,000 plants build their index quickly, once; a minute later with only the ore changed nothing is built again", async () => {
  const rows = [...ore(300), ...plants(99_000)];
  const t0 = Date.now();
  const { store, queue, clock } = await liveStore(rows);
  const built = Date.now() - t0;
  assert.ok(built < 8_000, `${built} ms`);
  const p = await store.plants("HaggaBasin");
  assert.equal(p.count, 99_000);
  const d = p.density(6);
  assert.ok(JSON.stringify(d).length < 400_000, "the density of depth 6 stays small: " + JSON.stringify(d).length);
  queue.push({ body: list([...ore(300, 1), ...plants(99_000)]), etag: '"t2"' });
  const t1 = Date.now();
  await advance(store, clock, 40_000);
  assert.equal((await store.plants("HaggaBasin")).index, p.index);
  assert.ok(Date.now() - t1 < 3_000, `${Date.now() - t1} ms`);
});

// ---- the routes ----
async function serve(store) {
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "" };
  const app = createMapApp({ config, hub: { status: () => ({ connected: true }) }, store });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        let buf = Buffer.concat(chunks);
        if (res.headers["content-encoding"] === "gzip") buf = gunzipSync(buf);
        resolve({ status: res.statusCode, text: buf.toString("utf8"), headers: res.headers });
      });
    });
    req.on("error", reject);
    req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

test("route (81): /data without plants=area is what the page has always got; with plants=area the plants are not in it and plantsByArea says how many", async () => {
  const { store } = await liveStore([...ore(20), ...plants(200)]);
  const s = await serve(store);
  try {
    const full = await s.get("/api/map/data?map=HaggaBasin");
    const j = JSON.parse(full.text);
    assert.equal(j.rows.filter((r) => r.type === "flora").length, 200);
    assert.equal(j.plantsByArea, undefined);
    const area = await s.get("/api/map/data?map=HaggaBasin&plants=area");
    const a = JSON.parse(area.text);
    assert.equal(a.rows.filter((r) => r.type === "flora").length, 0);
    assert.equal(a.plantsByArea.count, 200);
    assert.notEqual(full.headers.etag, area.headers.etag);
    const again = await s.get("/api/map/data?map=HaggaBasin&plants=area", { "if-none-match": area.headers.etag });
    assert.equal(again.status, 304);
    const other = await s.get("/api/map/data?map=HaggaBasin&plants=banana");
    assert.equal(JSON.parse(other.text).rows.filter((r) => r.type === "flora").length, 200, "an unknown value is the full answer");
  } finally { s.stop(); }
});

test("route (81): /plants gives the density of a depth, then the rows of one cell; both carry the tag and an entity tag, and gzip", async () => {
  const { store } = await liveStore([...ore(20), ...plants(500)]);
  const tag = (await store.get("HaggaBasin", { plants: "area" })).plantsByArea.tag;
  const s = await serve(store);
  try {
    const d = await s.get("/api/map/plants?map=HaggaBasin&z=2");
    assert.equal(d.status, 200);
    const dj = JSON.parse(d.text);
    assert.equal(dj.map, "HaggaBasin");
    assert.equal(dj.tag, tag);
    assert.equal(dj.z, 2);
    assert.equal(sum(dj.cells), 500);
    assert.ok(d.headers.etag);
    assert.match(d.headers["cache-control"] || "", /no-cache|max-age/);
    const t = await s.get("/api/map/plants?map=HaggaBasin&z=2&x=1&y=1");
    const tj = JSON.parse(t.text);
    assert.equal(tj.tag, tag);
    assert.ok(tj.rows.length > 0 && tj.rows.every((r) => r.type === "flora"));
    assert.equal(tj.omitted, 0);
    const gz = await s.get("/api/map/plants?map=HaggaBasin&z=2", { "accept-encoding": "gzip" });
    assert.equal(gz.headers["content-encoding"], "gzip");
    assert.equal(JSON.parse(gz.text).tag, tag);
    assert.notEqual(gz.headers.etag, d.headers.etag);
    const m = await s.get("/api/map/plants?map=HaggaBasin&z=2", { "if-none-match": d.headers.etag });
    assert.equal(m.status, 304);
  } finally { s.stop(); }
});

test("route (81): /plants refuses a bad map, depth or cell with 400, and a map with no live plants with 404", async () => {
  const { store } = await liveStore(plants(50));
  const s = await serve(store);
  try {
    for (const q of ["map=Nowhere&z=1", "map=HaggaBasin", "map=HaggaBasin&z=abc", "map=HaggaBasin&z=-1", "map=HaggaBasin&z=99", "map=HaggaBasin&z=2&x=4&y=0", "map=HaggaBasin&z=2&x=0", "map=HaggaBasin&z=2&y=0", "map=HaggaBasin&z=2&x=-1&y=0", "map=HaggaBasin&z=2&x=1.5&y=0", "map=HaggaBasin&z=2&x=1&y=0&y=1"]) {
      const r = await s.get(`/api/map/plants?${q}`);
      assert.equal(r.status, 400, q);
    }
    const none = await s.get("/api/map/plants?map=DeepDesert&z=1");
    assert.equal(none.status, 404);
    assert.ok(JSON.parse(none.text).error);
  } finally { s.stop(); }
});

test("route (81): the status says why a list was refused: reason for too many rows", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: list(new Array(RESOURCE_MAX_ROWS + 1).fill(plants(1)[0])), etag: "" });
  await source.ensure("HaggaBasin");
  const s = await serve(storeWith(source));
  try {
    const j = JSON.parse((await s.get("/api/map/status")).text);
    assert.deepEqual(j.resources.HaggaBasin, { state: "failed", status: 0, reason: "too many rows" });
  } finally { s.stop(); }
});

test("docs (81): docs/map.md describes plants by area, the ceiling, the routes and the failed reasons", () => {
  const docs = readFileSync(new URL("../docs/map.md", import.meta.url), "utf8");
  for (const word of ["plants=area", "plantsByArea", "/api/map/plants", "150,000", "too many rows", "too large", "unusable"]) assert.ok(docs.includes(word), word);
});

test("client (81): an oversized answer and an unreadable answer are told apart (the source can say which)", async () => {
  const { createConsoleClient } = await import("../src/map/consoleClient.js");
  const big = new Response("x".repeat(2000), { status: 200, headers: { "content-type": "application/json" } });
  const bad = new Response("{not json", { status: 200, headers: { "content-type": "application/json" } });
  const client = (res) => createConsoleClient({ baseUrl: "http://127.0.0.1:9", apiKey: "dak_00000000_fake", fetchImpl: async () => res });
  await assert.rejects(client(big).getJsonConditional("/feed/v1/resources", { map: "HaggaBasin" }, { maxBytes: 1000 }), (e) => e.reason === "too large");
  await assert.rejects(client(bad).getJsonConditional("/feed/v1/resources", { map: "HaggaBasin" }), (e) => e.reason === "unusable");
});

// ---- Copilot review of this change ----
test("source (review): a body that is JSON null, false or 0 is refused as unusable, not as an unexplained empty answer", async () => {
  for (const body of [null, false, 0]) {
    const a = scripted({ t: 1_000_000 });
    a.queue.push({ body, etag: "" });
    await a.source.ensure("HaggaBasin");
    assert.deepEqual(a.source.inspect("HaggaBasin"), { state: "failed", status: 0, reason: "unusable" }, JSON.stringify(body));
  }
});

test("source (review): a refused refresh after a good copy keeps the copy and the status says why it was refused (lastReason)", async () => {
  const clock = { t: 1_000_000 };
  const a = scripted(clock);
  a.queue.push({ body: list(ore(3)), etag: '"a"' });
  await a.source.ensure("HaggaBasin");
  clock.t += 2 * 60_000;
  a.queue.push({ body: { map: "HaggaBasin", rows: "no" }, etag: "" });
  await a.source.ensure("HaggaBasin");
  const st = a.source.inspect("HaggaBasin");
  assert.equal(st.lastStatus, 0);
  assert.equal(st.lastReason, "unusable");
  clock.t += 60_000;
  a.queue.push({ body: list(ore(3)), etag: '"b"' });
  await a.source.ensure("HaggaBasin");
  assert.equal(a.source.inspect("HaggaBasin").lastReason, undefined, "a good answer clears it");
});

test("index (review): the plants answers carry the frame the cells are laid over, so a client never has to guess it (the Deep Desert picture has another frame in /config)", async () => {
  const { store } = await liveStore([...ore(5), ...plants(300)]);
  const f = HAGGA;
  const frame = { minX: f.minX, maxX: f.maxX, minY: f.minY, maxY: f.maxY };
  assert.deepEqual((await store.get("HaggaBasin", { plants: "area" })).plantsByArea.frame, frame);
  const s = await serve(store);
  try {
    assert.deepEqual(JSON.parse((await s.get("/api/map/plants?map=HaggaBasin&z=1")).text).frame, frame);
    assert.deepEqual(JSON.parse((await s.get("/api/map/plants?map=HaggaBasin&z=1&x=0&y=0")).text).frame, frame);
  } finally { s.stop(); }
});

// ---- the three states: live, farmed (not live) and possible, which is a plant spot (issue 81) ----
test("state (81): a feed row says live, farmed or possible: ore and scrap from the spent flag, every plant row is a plant spot", async () => {
  const { store } = await liveStore([...ore(14, 1), { i: "s1", t: "scrap", s: "ScrapMetal", x: HAGGA.minX + 5000, y: HAGGA.minY + 5000, z: 1, sp: 1 }, ...plants(30)]);
  const full = await store.get("HaggaBasin");
  const nodes = full.rows.filter((r) => r.type === "ore" || r.type === "scrap");
  assert.ok(nodes.some((r) => r.spent) && nodes.some((r) => !r.spent));
  for (const r of nodes) assert.equal(r.state, r.spent ? "farmed" : "live", `${r.id}`);
  const flora = full.rows.filter((r) => r.type === "flora");
  assert.equal(flora.length, 30);
  assert.ok(flora.every((r) => r.state === "possible" && !r.spent), "a plant is never live or farmed: nothing says it stands");
  const area = await store.get("HaggaBasin", { plants: "area" });
  assert.ok(area.rows.filter((r) => r.type === "ore").every((r) => r.state === (r.spent ? "farmed" : "live")));
});

test("state (81): the Console's own rows carry no state (the list does not say), and a state that is not one of the three is dropped", async () => {
  const consoleRows = [{ id: "c1", type: "ore", subtype: "BasaltOre", x: HAGGA.minX + 100, y: HAGGA.minY + 100, spent: true, state: "live" }];
  const { store } = await liveStore([], { consoleRows });
  const rows = (await store.get("HaggaBasin")).rows.filter((r) => r.id === "c1");
  for (const r of rows) assert.equal(r.state, undefined, "the Console's rows say nothing about being live");
  // sanitizeRow is what every Console row goes through: it never copies a state, whatever the row says; only a feed row is given one, by feedRowToRow
  for (const state of ["live", "farmed", "possible", "alive-ish"]) assert.equal(sanitizeRow({ id: "x", type: "ore", x: 1, y: 2, state }, new Set(["ore"])).state, undefined, state);
  assert.equal(sanitizeRow({ id: "y", type: "poi", x: 1, y: 2, state: "live" }, new Set(["poi"])).state, undefined);
  // a plant row from the feed is possible even when its sp says 1: a plant is never farmed
  const f = feedRowToRow({ i: "p", t: "flora", s: "Primrose", x: 1, y: 2, z: 3, sp: 1 }, new Set(["flora"]));
  assert.equal(f.state, "possible");
  assert.equal("spent" in f, false);
});

test("state (81): the plants answers name their state, so a count is of plant spots and nothing else", async () => {
  const { store } = await liveStore([...ore(5), ...plants(200)]);
  const area = await store.get("HaggaBasin", { plants: "area" });
  assert.equal(area.plantsByArea.state, "possible");
  const s = await serve(store);
  try {
    const d = JSON.parse((await s.get("/api/map/plants?map=HaggaBasin&z=1")).text);
    assert.equal(d.state, "possible");
    const t = JSON.parse((await s.get("/api/map/plants?map=HaggaBasin&z=1&x=0&y=0")).text);
    assert.equal(t.state, "possible");
    assert.ok(t.rows.every((r) => r.state === "possible"));
    const data = JSON.parse((await s.get("/api/map/data?map=HaggaBasin&plants=area")).text);
    assert.equal(data.plantsByArea.state, "possible");
  } finally { s.stop(); }
});

test("docs (81): plants are 'plant spots', defined once, the states are documented, and the known issue says plants standing now are not known", () => {
  const docs = readFileSync(new URL("../docs/map.md", import.meta.url), "utf8");
  assert.ok(docs.includes("A plant spot is a place where a plant can grow; whether one stands there now is not known."), "the plant spot is defined once, in these words");
  assert.ok(!/possible plant places?/i.test(docs), "the old wording is gone from the docs");
  assert.ok(!/trainer/i.test(docs.slice(docs.indexOf("**States (issue 81)."), docs.indexOf("**Plants by area (issue 81).**"))), "the states section names no private tool");
  assert.match(docs, /\| `state` \|/);
  assert.ok(!/of which about 84,000 are plants/.test(docs), "the count is of places, not of plants");
  const known = readFileSync(new URL("../docs/KNOWN-ISSUES.md", import.meta.url), "utf8");
  assert.match(known, /plants standing now are not known/i);
  const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const from = log.indexOf("## [0.2.0] - ");
  assert.ok(from >= 0, "the 0.2.0 section is there");
  const unreleased = log.slice(from, log.indexOf("\n## [", from + 1));
  assert.match(unreleased, /plant spots/);
  assert.doesNotMatch(unreleased, /possible plant places?/i);
  assert.match(unreleased, /### Known issues[\s\S]*plants standing now are not known/i);
});

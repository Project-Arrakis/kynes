import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { createConsoleClient, ConsoleError } from "../src/map/consoleClient.js";
import { createResourceSource, RESOURCE_TTL_MS, RESOURCE_GRACE_MS, RESOURCE_MAX_ROWS } from "../src/map/resourceSource.js";
import { createStaticStore, feedRowToRow, mergeResources, sanitizeRow } from "../src/map/staticStore.js";
import { createMapApp, acceptsGzip, etagMatches } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { startFakeConsole, resourceBody } from "../scripts/map-fake-console.js";
import { classifyStatic, SPENT_WORDS } from "../src/map/web/js/names.js";
import { buildTree, spentText } from "../src/map/web/js/filters.js";
import { staticKind } from "../src/map/web/js/kinds.js";
import { createStore } from "../src/map/web/js/store.js";

const web = (name) => readFileSync(new URL(`../src/map/web/${name}`, import.meta.url), "utf8");
const TYPES = new Set(["ore", "scrap", "flora", "poi", "spice", "trainer"]);

// ---- the sanitiser allow-list ------------------------------------------------------------------
test("sanitizer: spent passes only as a plain true, only on a resource node, and unknown fields still drop", () => {
  const base = { id: 1, type: "ore", x: 1, y: 2, subtype: "BauxiteOre" };
  assert.equal(sanitizeRow({ ...base, spent: true }, TYPES).spent, true);
  for (const bad of [1, "true", "yes", {}, [], 0, false, null]) assert.equal("spent" in sanitizeRow({ ...base, spent: bad }, TYPES), false, `spent: ${JSON.stringify(bad)}`);
  assert.equal("spent" in sanitizeRow({ id: 1, type: "poi", x: 1, y: 2, spent: true }, TYPES), false, "a place is never spent");
  const row = sanitizeRow({ ...base, spent: true, owner: "x", steamId: "1", extra: { a: 1 } }, TYPES);
  assert.deepEqual(Object.keys(row).sort(), ["id", "spent", "subtype", "type", "x", "y"]);
});

test("feed rows: read field by field, bad rows dropped, ids and subtypes bounded", () => {
  const good = { i: "n1", t: "ore", s: "BauxiteOre", x: 10.4, y: -20.6, z: 300, sp: 1 };
  assert.deepEqual(feedRowToRow(good, TYPES), { id: "rn1", type: "ore", x: 10, y: -21, z: 300, subtype: "BauxiteOre", spent: true, state: "farmed" });
  assert.equal("spent" in feedRowToRow({ ...good, sp: 0 }, TYPES), false);
  assert.equal("spent" in feedRowToRow({ ...good, sp: 2 }, TYPES), false, "only 1 means spent");
  // not copied: anything outside i, t, s, x, y, z, sp
  const withExtra = feedRowToRow({ ...good, owner: "someone", name: "n", sector: "A1", confidence: "x" }, TYPES);
  assert.deepEqual(Object.keys(withExtra).sort(), ["id", "spent", "state", "subtype", "type", "x", "y", "z"]);
  // dropped
  for (const bad of [null, "x", [], { ...good, t: "poi" }, { ...good, t: "spice" }, { ...good, i: "" }, { ...good, i: "x".repeat(64) }, { ...good, i: {} }, { ...good, x: "a" }, { ...good, y: NaN }, { ...good, x: Infinity }]) {
    assert.equal(feedRowToRow(bad, TYPES), null, JSON.stringify(bad));
  }
  assert.ok(feedRowToRow({ ...good, i: "x".repeat(63) }, TYPES), "63 characters is the longest id");
  // a subtype that is not a plain class name is left out, the row stays
  assert.equal("subtype" in feedRowToRow({ ...good, s: "../etc/passwd" }, TYPES), false);
  assert.equal(feedRowToRow({ ...good, s: "BP_Primrose_C" }, TYPES).subtype, "Primrose");
  assert.equal("z" in feedRowToRow({ ...good, z: null }, TYPES), false);
  // only the types the operator allows are served
  assert.equal(feedRowToRow(good, new Set(["flora"])), null);
});

// ---- the replace rule ----------------------------------------------------------------------
const consoleRows = [
  { id: "1", type: "ore", x: 1, y: 1, subtype: "AzuriteOre" },
  { id: "2", type: "scrap", x: 2, y: 2, subtype: "ScrapMetalWreckage" },
  { id: "3", type: "scrap", x: 3, y: 3, subtype: "Shipwreck" },
  { id: "4", type: "flora", x: 4, y: 4, subtype: "PlantFiber" },
  { id: "5", type: "poi", x: 5, y: 5, subtype: "Cave" },
  { id: "6", type: "trainer", x: 6, y: 6 },
  { id: "7", type: "spice", x: 7, y: 7 }
];
const feedRows = [{ id: "ra", type: "ore", x: 9, y: 9, subtype: "BasaltOre", spent: true }];

test("merge rule: a usable list replaces ore, scrap nodes and plants and nothing else", () => {
  const out = mergeResources(consoleRows, feedRows, true);
  assert.deepEqual(out.map((r) => r.id), ["3", "5", "6", "7", "ra"], "the shipwreck place, the poi, the Trainers row and the spice stay");
  assert.equal(out.find((r) => r.id === "ra").spent, true);
});

test("merge rule: not usable means the Console's rows, as they were", () => {
  assert.equal(mergeResources(consoleRows, feedRows, false), consoleRows);
});

// ---- the consoleClient conditional GET -------------------------------------------------------------
const jsonResponse = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...(init.headers || {}) }, ...init });

test("client: getJsonConditional sends If-None-Match, understands 304, and bounds the body", async () => {
  const seen = [];
  const answers = [() => jsonResponse({ a: 1 }, { headers: { etag: '"v1"' } }), () => new Response(null, { status: 304 }), () => new Response("x".repeat(500)), () => jsonResponse({ error: "not ready" }, { status: 503 })];
  const client = createConsoleClient({ baseUrl: "http://127.0.0.1:1", apiKey: "dak_00000000_fake", fetchImpl: async (url, init) => { seen.push({ url: String(url), headers: init.headers }); return answers.shift()(); } });
  const first = await client.getJsonConditional("/feed/v1/resources", { map: "HaggaBasin" });
  assert.deepEqual(first, { body: { a: 1 }, etag: '"v1"' });
  assert.ok(!("if-none-match" in seen[0].headers));
  assert.match(seen[0].url, /\/feed\/v1\/resources\?map=HaggaBasin$/);
  assert.equal(seen[0].headers.authorization, "Bearer dak_00000000_fake");
  assert.deepEqual(await client.getJsonConditional("/feed/v1/resources", { map: "HaggaBasin" }, { etag: '"v1"' }), { notModified: true });
  assert.equal(seen[1].headers["if-none-match"], '"v1"');
  await assert.rejects(client.getJsonConditional("/feed/v1/resources", {}, { maxBytes: 100 }), (e) => e instanceof ConsoleError && /oversized/.test(e.message));
  await assert.rejects(client.getJsonConditional("/feed/v1/resources", {}), (e) => e.status === 503);
});

// ---- the resource source ---------------------------------------------------------------------------
function scripted(clock) {
  const calls = [];
  const queue = [];
  const client = { async getJsonConditional(path, query, opts) { calls.push({ path, query, etag: opts?.etag || "" }); const next = queue.shift(); if (next instanceof Error) throw next; return next; } };
  const source = createResourceSource({ client, now: () => clock.t });
  return { calls, queue, source };
}
const body = (extra = {}) => ({ map: "HaggaBasin", seed: "s", readAt: 0, complete: true, rows: [{ i: "a", t: "ore", s: "BasaltOre", x: 1, y: 2, z: 3, sp: 0 }], ...extra });

test("source: asks only when due, sends the entity tag, and a 304 keeps the same rows", async () => {
  const clock = { t: 1_000_000 };
  const { calls, queue, source } = scripted(clock);
  queue.push({ body: body(), etag: '"t1"' });
  await source.ensure("HaggaBasin");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { path: "/feed/v1/resources", query: { map: "HaggaBasin" }, etag: "" });
  const rows = source.peek("HaggaBasin").copy.rows;
  clock.t += RESOURCE_TTL_MS - 1;
  await source.ensure("HaggaBasin");
  assert.equal(calls.length, 1, "inside the TTL nothing is asked");
  clock.t += 2;
  queue.push({ notModified: true });
  await source.ensure("HaggaBasin");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].etag, '"t1"');
  assert.equal(source.peek("HaggaBasin").copy.rows, rows, "a 304 keeps the very same rows");
  assert.equal(source.peek("HaggaBasin").state, "live");
});

test("source: one ask at a time, and a failed ask is not repeated at once", async () => {
  const clock = { t: 5_000_000 };
  const { calls, queue, source } = scripted(clock);
  queue.push(Object.assign(new ConsoleError("x", { status: 503 })));
  await Promise.all([source.ensure("DeepDesert"), source.ensure("DeepDesert"), source.ensure("DeepDesert")]);
  assert.equal(calls.length, 1, "three callers, one request");
  assert.equal(source.peek("DeepDesert").copy, null);
  await source.ensure("DeepDesert");
  assert.equal(calls.length, 1, "no retry within 30 seconds of a failure");
  clock.t += 30_001;
  queue.push({ body: body({ map: "DeepDesert" }), etag: "" });
  await source.ensure("DeepDesert");
  assert.equal(calls.length, 2);
  assert.equal(source.peek("DeepDesert").usable, true);
});

test("source: a copy that cannot be confirmed is marked stale, then dropped after the grace", async () => {
  const clock = { t: 2_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: body(), etag: '"t1"' });
  await source.ensure("HaggaBasin");
  assert.equal(source.peek("HaggaBasin").state, "live");
  clock.t += RESOURCE_TTL_MS * 2 + 1;
  queue.push(new ConsoleError("down"));
  await source.ensure("HaggaBasin"); // fails: the copy stays
  assert.equal(source.peek("HaggaBasin").state, "stale");
  assert.equal(source.peek("HaggaBasin").usable, true, "still served inside the grace");
  clock.t += RESOURCE_GRACE_MS;
  assert.equal(source.peek("HaggaBasin").usable, false, "past the grace it is not used");
  assert.equal(source.peek("HaggaBasin").state, null);
});

test("source: an incomplete, oversized or wrong-map list is not used, but an old readAt is no reason to refuse one", async () => {
  const clock = { t: 9_000_000_000 };
  for (const [label, b] of [
    ["incomplete", body({ complete: false, readAt: clock.t })],
    ["complete missing", body({ complete: undefined, readAt: clock.t })],
    ["complete as a string", body({ complete: "true", readAt: clock.t })]
  ]) {
    const { queue, source } = scripted(clock);
    queue.push({ body: b, etag: "" });
    await source.ensure("HaggaBasin");
    assert.equal(source.peek("HaggaBasin").usable, false, label);
  }
  for (const [label, b] of [["another map", body({ map: "DeepDesert", readAt: clock.t })], ["too many rows", body({ readAt: clock.t, rows: new Array(RESOURCE_MAX_ROWS + 1).fill({}) })], ["no rows list", { map: "HaggaBasin", complete: true }]]) {
    const { queue, source } = scripted(clock);
    queue.push({ body: b, etag: "" });
    await source.ensure("HaggaBasin");
    assert.equal(source.peek("HaggaBasin").copy, null, `${label} is refused`);
  }
  const ok = scripted(clock);
  ok.queue.push({ body: body({ map: "HaggaBasin", readAt: clock.t }), etag: "" });
  await ok.source.ensure("PolarCap");
  assert.equal(ok.source.peek("PolarCap").copy, null, "PolarCap asked, a Hagga Basin list is refused");
  // readAt is when a row last changed, not when the feed last looked: a list unchanged for hours is still current (the feed answers 503 when its own read is too old)
  const quiet = scripted(clock);
  quiet.queue.push({ body: body({ readAt: clock.t - 5 * 3_600_000 }), etag: "" });
  await quiet.source.ensure("HaggaBasin");
  assert.equal(quiet.source.peek("HaggaBasin").usable, true);
  const alias = scripted(clock);
  alias.queue.push({ body: body({ map: "PolarCap_1", readAt: clock.t }), etag: "" });
  await alias.source.ensure("PolarCap");
  assert.equal(alias.source.peek("PolarCap").usable, true, "the Console's own name for the map is understood");
});

// ---- the store: replace, fall back, mark stale, etag -----------------------------------------------------
function storeWith(clock, resources, poi = consoleRows) {
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: poi } : { rows: [], currentSeed: "s", nextCycleAt: null }; } };
  const chronicle = { observeSpice: () => [], observeSeed: () => [] };
  return createStaticStore({ client, publicTypes: TYPES, chronicle, now: () => clock.t, resources });
}
const feedBody = (rows, extra = {}) => ({ map: "HaggaBasin", seed: "s", readAt: 0, complete: true, rows, ...extra });
const FEED = [{ i: "a", t: "ore", s: "BasaltOre", x: 10, y: 20, z: 1, sp: 0 }, { i: "b", t: "ore", s: "BasaltOre", x: 30, y: 40, z: 1, sp: 1 }];

test("store: with no feed the Console's rows are served as before", async () => {
  const clock = { t: 1_000_000 };
  const data = await storeWith(clock, null).get("HaggaBasin");
  assert.deepEqual(data.rows.map((r) => r.id).sort(), ["1", "2", "3", "4", "5", "6", "7"].sort());
  assert.equal(data.resources, null);
});

test("store: a complete fresh list replaces ore, scrap nodes and plants and carries spent through", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: feedBody(FEED, { omitted: 4205, layout: "abc" }), etag: 'W/"f1"' });
  const data = await storeWith(clock, source).get("HaggaBasin");
  assert.equal(data.omitted, 4205, "the feed's count of left-out plants is passed on");
  assert.deepEqual(data.rows.map((r) => r.id).sort(), ["3", "5", "6", "7", "ra", "rb"].sort());
  assert.equal(data.rows.find((r) => r.id === "rb").spent, true);
  assert.equal("spent" in data.rows.find((r) => r.id === "ra"), false);
  assert.equal(data.resources, "live");
});

test("store: a node outside the map, or of a kind the map cannot have, is never served or counted", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: feedBody([
    { i: "in", t: "ore", s: "JasmiumOre", x: 10, y: 20, z: 1, sp: 0 },
    { i: "wrongmap", t: "ore", s: "TitaniumOre", x: 10, y: 20, z: 1, sp: 0 },
    { i: "outside", t: "ore", s: "BasaltOre", x: 9_000_000, y: 20, z: 1, sp: 0 },
    { i: "plant", t: "flora", s: "Primrose", x: 30, y: 40, z: 1, sp: 0 }
  ]), etag: 'W/"f9"' });
  const data = await storeWith(clock, source).get("HaggaBasin");
  assert.deepEqual(data.rows.filter((r) => r.id.startsWith("r")).map((r) => r.id).sort(), ["rin", "rplant"]);
});

test("store: an incomplete list, an empty list, or no answer leaves the Console's rows", async () => {
  for (const answer of [{ body: feedBody(FEED, { complete: false }), etag: "" }, { body: feedBody([]), etag: "" }, new ConsoleError("down", { status: 503 })]) {
    const clock = { t: 1_000_000 };
    const { queue, source } = scripted(clock);
    queue.push(answer);
    const data = await storeWith(clock, source).get("HaggaBasin");
    assert.equal(data.rows.length, consoleRows.length);
    assert.ok(data.rows.some((r) => r.id === "1"), "the Console's ore is still there");
    assert.equal(data.resources, null);
  }
});

test("store: rows of a type the operator does not publish are not served from the feed", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: feedBody([...FEED, { i: "c", t: "flora", s: "Primrose", x: 50, y: 60, z: 1, sp: 0 }]), etag: "" });
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: consoleRows } : { rows: [] }; } };
  const store = createStaticStore({ client, publicTypes: new Set(["ore", "poi", "scrap", "spice", "trainer"]), chronicle: { observeSpice: () => [], observeSeed: () => [] }, now: () => clock.t, resources: source });
  const data = await store.get("HaggaBasin");
  assert.ok(data.rows.some((r) => r.id === "ra") && data.rows.some((r) => r.id === "rb") && !data.rows.some((r) => r.id === "rc"), "plants are not a public type here");
});

test("store: when the feed stops answering the list goes stale, then the Console's rows return", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: feedBody(FEED), etag: '"f1"' });
  const store = storeWith(clock, source);
  assert.equal((await store.get("HaggaBasin")).resources, "live");
  clock.t += RESOURCE_TTL_MS * 2 + 1;
  queue.push(new ConsoleError("down"));
  await store.get("HaggaBasin"); // starts a background refresh (it fails)
  await new Promise((r) => setImmediate(r));
  const stale = await store.get("HaggaBasin");
  assert.equal(stale.resources, "stale");
  assert.ok(stale.rows.some((r) => r.id === "ra"), "the last copy is still shown, marked");
  clock.t += RESOURCE_GRACE_MS;
  const back = await store.get("HaggaBasin");
  assert.equal(back.resources, null);
  assert.ok(back.rows.some((r) => r.id === "1") && !back.rows.some((r) => r.id === "ra"));
});

test("store: the entity tag follows the rows (a node turning spent changes it, an unchanged list does not)", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: feedBody(FEED), etag: '"f1"' });
  const store = storeWith(clock, source);
  const a = await store.get("HaggaBasin");
  clock.t += RESOURCE_TTL_MS + 1;
  queue.push({ notModified: true });
  await store.get("HaggaBasin");
  await new Promise((r) => setImmediate(r));
  const same = await store.get("HaggaBasin");
  assert.equal(same.etag, a.etag, "a 304 from the feed changes nothing");
  clock.t += RESOURCE_TTL_MS + 1;
  queue.push({ body: feedBody(FEED.map((r) => ({ ...r, sp: 1 }))), etag: '"f2"' });
  await store.get("HaggaBasin");
  await new Promise((r) => setImmediate(r));
  const flipped = await store.get("HaggaBasin");
  assert.notEqual(flipped.etag, a.etag);
  assert.equal(flipped.rows.filter((r) => r.spent).length, 2);
});

test("store: 30,000 rows are the cap per list, and a list over it is refused whole", async () => {
  const clock = { t: 1_000_000 };
  const many = (n) => Array.from({ length: n }, (_, i) => ({ i: `n${i}`, t: "ore", s: "BasaltOre", x: i, y: i, z: 0, sp: 0 }));
  const ok = scripted(clock);
  ok.queue.push({ body: feedBody(many(RESOURCE_MAX_ROWS)), etag: "" });
  assert.equal((await storeWith(clock, ok.source).get("HaggaBasin")).rows.filter((r) => r.type === "ore" && r.id.startsWith("rn")).length, RESOURCE_MAX_ROWS);
  const over = scripted(clock);
  over.queue.push({ body: feedBody(many(RESOURCE_MAX_ROWS + 1)), etag: "" });
  const data = await storeWith(clock, over.source).get("HaggaBasin");
  assert.equal(data.resources, null);
  assert.equal(data.rows.length, consoleRows.length);
});

// ---- the route: gzip and entity tags ---------------------------------------------------------------------
async function serve(store) {
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "" };
  const app = createMapApp({ config, hub: {}, store });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

test("route: /data is sent gzip when accepted, with Vary and a tag per encoding, and 304 for each tag", async () => {
  const rows = Array.from({ length: 3000 }, (_, i) => ({ id: `r${i}`, type: "ore", x: i, y: -i, z: 5, subtype: "BasaltOre", ...(i % 7 === 0 ? { spent: true } : {}) }));
  let builds = 0;
  const store = { async get() { builds += 1; return { rows, seed: "s", nextCycleAt: null, etag: '"abc"', stale: false, resources: "live", omitted: 17 }; } };
  const s = await serve(store);
  try {
    const plain = await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "identity" });
    assert.equal(plain.status, 200);
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(plain.headers.etag, '"abc"');
    assert.match(plain.headers.vary, /Accept-Encoding/i);
    assert.match(plain.headers["content-type"], /application\/json/);
    const plainBody = JSON.parse(plain.raw.toString("utf8"));
    assert.equal(plainBody.rows.length, 3000);
    assert.equal(plainBody.resources, "live");
    assert.equal(plainBody.resourcesOmitted, 17);
    assert.equal(plainBody.rows.filter((r) => r.spent).length, Math.ceil(3000 / 7));

    const zipped = await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip, deflate, br" });
    assert.equal(zipped.headers["content-encoding"], "gzip");
    assert.match(zipped.headers.vary, /Accept-Encoding/i);
    assert.equal(zipped.headers.etag, '"abc-gz"');
    assert.deepEqual(JSON.parse(gunzipSync(zipped.raw).toString("utf8")), plainBody, "same data in both encodings");
    assert.ok(zipped.raw.length < plain.raw.length / 3, `gzip ${zipped.raw.length} vs ${plain.raw.length}`);

    // each tag answers 304 on its own encoding
    const again = await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip", "if-none-match": '"abc-gz"' });
    assert.equal(again.status, 304);
    assert.equal(again.headers.etag, '"abc-gz"');
    assert.equal((await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "identity", "if-none-match": '"abc"' })).status, 304);
    // a tag from the other encoding is a different representation: full answer
    assert.equal((await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip", "if-none-match": '"abc"' })).status, 200);
    assert.equal((await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip;q=0", "if-none-match": '"abc-gz"' })).status, 200, "q=0 means no gzip");
  } finally { s.stop(); }
});

test("route: the body is made once per change, not once per request", async () => {
  let calls = 0;
  // JSON.stringify asks an array for toJSON(): that is one serialisation of the rows, counted without touching globals.
  const rows = Object.defineProperty([{ id: "r1", type: "ore", x: 1, y: 2 }], "toJSON", { value() { calls += 1; return Array.from(this); } });
  let etag = '"one"';
  const store = { async get() { return { rows, seed: null, nextCycleAt: null, etag, stale: false, resources: null }; } };
  const s = await serve(store);
  try {
    for (let i = 0; i < 5; i += 1) await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip" });
    assert.equal(calls, 1, "five requests, one serialisation");
    await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "identity" });
    assert.equal(calls, 1, "the plain form uses the same text");
    etag = '"two"';
    await s.get("/api/map/data?map=HaggaBasin", { "accept-encoding": "gzip" });
    assert.equal(calls, 2, "a new tag makes a new body");
  } finally { s.stop(); }
});

test("route: header helpers", () => {
  assert.equal(acceptsGzip("gzip"), true);
  assert.equal(acceptsGzip("br, gzip;q=0.5"), true);
  assert.equal(acceptsGzip("*"), true);
  assert.equal(acceptsGzip("gzip;q=0"), false);
  assert.equal(acceptsGzip("identity"), false);
  assert.equal(acceptsGzip(undefined), false);
  assert.equal(etagMatches('"a", "b"', '"b"'), true);
  assert.equal(etagMatches('W/"a"', '"a"'), true);
  assert.equal(etagMatches("*", '"a"'), true);
  assert.equal(etagMatches('"a-gz"', '"a"'), false);
  assert.equal(etagMatches(undefined, '"a"'), false);
});

// ---- end to end against the fake console and its fake feed ---------------------------------------------------
test("fake feed: the real client and source get the list, a tag, a 304, and a 503 while not ready", async (t) => {
  let n = 0;
  const fake = await startFakeConsole({ port: 0, tickMs: 1000, resources: (map) => (n += 1, resourceBody(map, 50, 1_000_000)) });
  t.after(() => fake.close());
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
  const clock = { t: Date.now() };
  const source = createResourceSource({ client, now: () => clock.t });
  await source.ensure("PolarCap");
  const first = source.peek("PolarCap");
  assert.equal(first.usable, true);
  assert.equal(first.copy.omitted, 0);
  const fresh = createResourceSource({ client: createConsoleClient({ baseUrl: fake.url, apiKey: fake.key }), now: () => clock.t });
  fake.state.resourcesDown = true;
  await fresh.ensure("HaggaBasin");
  assert.equal(fresh.peek("HaggaBasin").copy, null, "503 not ready leaves nothing");
  fake.state.resourcesDown = false;
  clock.t += 31_000;
  await fresh.ensure("HaggaBasin");
  assert.equal(fresh.peek("HaggaBasin").copy.rows.length, 50);
  clock.t += RESOURCE_TTL_MS + 1;
  await fresh.ensure("HaggaBasin");
  const last = fake.state.resourceAsks.at(-1);
  assert.equal(last.map, "HaggaBasin");
  assert.ok(last.ifNoneMatch.startsWith('W/"'), "the second ask carries the feed's weak tag");
  await assert.rejects(client.getJsonConditional("/feed/v1/resources", { map: "Nowhere" }), (e) => e.status === 400);
});

test("fake feed: rows follow the contract and about one in seven is spent", () => {
  const b = resourceBody("HaggaBasin", 700, 1_000_000);
  assert.equal(b.complete, true);
  for (const r of b.rows) {
    assert.ok(["ore", "scrap", "flora"].includes(r.t));
    assert.ok(typeof r.i === "string" && typeof r.s === "string" && Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.z));
    assert.ok(r.sp === 0 || r.sp === 1);
  }
  assert.ok(feedRowToRow(b.rows[0], TYPES));
  const spent = b.rows.filter((r) => r.sp === 1).length;
  assert.ok(spent > 50 && spent < 150, `${spent} spent of 700`);
  assert.equal(resourceBody("Nowhere"), null);
});

// ---- the page ------------------------------------------------------------------------------------------------------
test("page: a spent node is flagged, findable, and counted", () => {
  const spent = classifyStatic({ id: "r1", type: "ore", subtype: "BauxiteOre", x: 1, y: 2, spent: true });
  const open = classifyStatic({ id: "r2", type: "ore", subtype: "BauxiteOre", x: 1, y: 2 });
  assert.equal(spent.spent, true);
  assert.equal(open.spent, false);
  assert.ok(spent.hay.includes("spent") && !open.hay.includes("spent"));
  assert.equal(spent.kk, "res-bauxite");
  const tree = buildTree({ items: [spent, open, classifyStatic({ id: "r3", type: "ore", subtype: "BauxiteOre", x: 3, y: 3, spent: true })], live: [] });
  const group = tree.groups.find((g) => g.key === "resource");
  assert.equal(group.n, 3);
  assert.equal(group.sp, 2);
  const bauxite = group.rows.find((r) => r.key === "res-bauxite");
  assert.equal(bauxite.n, 3);
  assert.equal(bauxite.sp, 2);
  assert.equal(group.rows.find((r) => r.key === "res-basalt").sp, 0);
  assert.equal(spentText(3, 2), "3 nodes, 2 spent");
  assert.equal(spentText(1, 1), "1 node, 1 spent");
  assert.equal(spentText(3, 0), "", "nothing about spent nodes without any spent node");
  assert.match(SPENT_WORDS, /back in about 40 to 50 minutes/);
  assert.ok(!/\d+:\d\d|countdown|\bin \d+ ?m/i.test(SPENT_WORDS), "no countdown");
});

test("page: the game's names land on the existing kinds and icons", () => {
  assert.equal(staticKind("flora", "brittlebush", "Brittle Bush").key, "res-brittlebush");
  assert.equal(staticKind("scrap", "scrapmetal", "Scrap Metal").key, "res-scrapmetal");
  assert.equal(staticKind("flora", "primrosefield", "Primrose Field").key, "res-primrose");
  assert.equal(staticKind("flora", "saguaro", "Saguaro").key, "res-saguaro");
  assert.equal(staticKind("scrap", "fuelcellwreckage", "Fuel Cell Wreckage").key, "res-fuelcell");
  for (const sub of ["AzuriteOre", "BasaltOre", "BauxiteOre", "DolomiteOre", "ErythriteOre", "JasmiumOre", "MagnetiteOre", "RhyoliteOre"]) {
    assert.match(classifyStatic({ id: "x", type: "ore", subtype: sub, x: 0, y: 0 }).kk, /^res-/, sub);
  }
  for (const [sub, kk] of [["CoreFragment", "res-corefragment"], ["PoorIce", "res-poorice"]]) assert.equal(classifyStatic({ id: "x", type: "ore", subtype: sub, x: 0, y: 0 }).kk, kk, sub);
  const electronics = classifyStatic({ id: "x", type: "scrap", subtype: "ScrapElectronics", x: 0, y: 0 });
  assert.equal(electronics.kk, "res-scrapmetal", "scrap electronics are filed under Salvaged Metal");
  assert.equal(electronics.title, "Salvaged Metal");
  assert.equal(classifyStatic({ id: "x", type: "scrap", subtype: "ScrapMetal", x: 0, y: 0 }).kk, "res-scrapmetal");
});

test("page: the store keeps where the resources came from, and the wording stays honest", async () => {
  const bodyOf = { rows: [{ id: "r1", type: "ore", subtype: "BasaltOre", x: 1, y: 2, spent: true }], seed: null, nextCycleAt: null, stale: false, resources: "live", resourcesOmitted: 4205 };
  const fetchImpl = async (url) => new Response(JSON.stringify(String(url).includes("/data") ? bodyOf : { maps: [] }), { status: 200, headers: { etag: '"e"' } });
  const store = createStore({ fetchImpl, EventSourceImpl: class { addEventListener() {} close() {} } });
  store.s.config = { maps: [{ key: "HaggaBasin", bounds: {} }], pushHz: 2 };
  store.s.mapKey = "HaggaBasin";
  await store.refreshStatic();
  assert.equal(store.s.resources, "live");
  assert.equal(store.s.resourcesOmitted, 4205);
  assert.equal(store.s.items[0].spent, true);
  assert.match(web("js/kinds.js"), /none discovered this cycle/, "the empty-state wording is unchanged");
  const render = web("js/render.js");
  assert.match(render, /SPENT_ALPHA/);
  assert.match(render, /item\.spent && on\) alpha \*= SPENT_ALPHA/);
  assert.match(render, /MAX_SINGLE_MARKS/, "many marks are grouped, not drawn one by one");
  assert.match(render, /shownLists\(\)/, "the shown list is cached, not rebuilt each frame");
  assert.match(web("js/main.js"), /SPENT_WORDS/);
  assert.match(web("js/panels.js"), /SPENT_WORDS/);
});

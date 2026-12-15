// Where each map's resource list comes from, and why (issue 112): the status says it, per map, with counts and ages only.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";
import { ConsoleError } from "../src/map/consoleClient.js";
import { createResourceSource, RESOURCE_TTL_MS, RESOURCE_GRACE_MS } from "../src/map/resourceSource.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const ROW = { i: "a", t: "ore", s: "BasaltOre", x: 1, y: 2, z: 3, sp: 0 };
const body = (extra = {}) => ({ map: "HaggaBasin", seed: "s", readAt: 0, complete: true, rows: [ROW, { ...ROW, i: "b" }], ...extra });

function scripted(clock) {
  const queue = [];
  const client = { async getJsonConditional() { const next = queue.shift(); if (next instanceof Error) throw next; return next; } };
  return { queue, source: createResourceSource({ client, now: () => clock.t }) };
}
const failure = (status) => Object.assign(new ConsoleError("down", { status }), { status });

test("state: a map that has not been asked for is none", () => {
  const { source } = scripted({ t: 1_000_000 });
  assert.deepEqual(source.inspect("HaggaBasin"), { state: "none" });
});

test("state: a complete, fresh list is live, with its age, its row count and what was left out for the cap", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: body({ omitted: 74306 }), etag: '"t"' });
  await source.ensure("HaggaBasin");
  clock.t += 5_000;
  assert.deepEqual(source.inspect("HaggaBasin"), { state: "live", used: true, complete: true, ageSeconds: 5, rows: 2, omitted: 74306 });
});

test("state: a list the reader marks incomplete is incomplete and is not used (the Console's list is shown)", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: body({ map: "PolarCap", complete: false, omitted: 2476 }), etag: "" });
  await source.ensure("PolarCap");
  const s = source.inspect("PolarCap");
  assert.equal(s.state, "incomplete");
  assert.equal(s.used, false);
  assert.equal(s.complete, false);
  assert.equal(s.omitted, 2476);
});

test("state: a copy not confirmed for a minute is stale but still used inside the grace, and past the grace it is stale and not used", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push({ body: body(), etag: "" });
  await source.ensure("HaggaBasin");
  clock.t += RESOURCE_TTL_MS * 2 + 1;
  queue.push(failure(503));
  await source.ensure("HaggaBasin");
  const stale = source.inspect("HaggaBasin");
  assert.equal(stale.state, "stale");
  assert.equal(stale.used, true);
  assert.equal(stale.lastStatus, 503, "the last ask failed and says how");
  clock.t += RESOURCE_GRACE_MS;
  const gone = source.inspect("HaggaBasin");
  assert.equal(gone.state, "stale");
  assert.equal(gone.used, false);
});

test("state: no copy and a 503 is not ready, a 404 is route off, any other failure is failed with its status", async () => {
  for (const [status, state] of [[503, "not ready"], [404, "route off"], [500, "failed"], [0, "failed"]]) {
    const { queue, source } = scripted({ t: 1_000_000 });
    queue.push(failure(status));
    await source.ensure("DeepDesert");
    assert.deepEqual(source.inspect("DeepDesert"), { state, status }, String(status));
  }
});

test("state: a good answer after a failure clears the failure", async () => {
  const clock = { t: 1_000_000 };
  const { queue, source } = scripted(clock);
  queue.push(failure(503));
  await source.ensure("HaggaBasin");
  assert.equal(source.inspect("HaggaBasin").state, "not ready");
  clock.t += 31_000;
  queue.push({ body: body(), etag: "" });
  await source.ensure("HaggaBasin");
  const s = source.inspect("HaggaBasin");
  assert.equal(s.state, "live");
  assert.equal("lastStatus" in s, false);
});

test("state: an unusable body (wrong map, no rows list) is failed, not a silent none", async () => {
  const { queue, source } = scripted({ t: 1_000_000 });
  queue.push({ body: body({ map: "DeepDesert" }), etag: "" });
  await source.ensure("HaggaBasin");
  assert.deepEqual(source.inspect("HaggaBasin"), { state: "failed", status: 0, reason: "unusable" });
});

test("state: the answer carries counts and words only, never a row, an id or an address", async () => {
  const { queue, source } = scripted({ t: 1_000_000 });
  queue.push({ body: body({ omitted: 3 }), etag: "" });
  await source.ensure("HaggaBasin");
  const text = JSON.stringify(source.inspect("HaggaBasin"));
  assert.ok(!/BasaltOre|"a"|http|token/i.test(text), text);
});

// ---- the store and the route ----------------------------------------------------------------------
function storeWith(resources) {
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: [] } : { rows: [], currentSeed: "s", nextCycleAt: null }; } };
  const chronicle = { observeSpice: () => [], observeSeed: () => [] };
  return createStaticStore({ client, publicTypes: new Set(["ore", "scrap", "flora", "poi", "spice", "trainer"]), chronicle, now: () => 1_000_000, resources });
}

test("store: resourceStates names every map, none when no reader is set up, the source's answer otherwise", async () => {
  const none = storeWith(null).resourceStates();
  assert.deepEqual(Object.keys(none).sort(), ["DeepDesert", "HaggaBasin", "PolarCap"]);
  for (const v of Object.values(none)) assert.deepEqual(v, { state: "none" });
  const { queue, source } = scripted({ t: 1_000_000 });
  queue.push({ body: body({ complete: false }), etag: "" });
  await source.ensure("HaggaBasin");
  const states = storeWith(source).resourceStates();
  assert.equal(states.HaggaBasin.state, "incomplete");
  assert.deepEqual(states.PolarCap, { state: "none" });
});

test("store (review): a complete list that holds no usable row is reported empty and not used, because the Console's rows are what is drawn", async () => {
  for (const [label, rows] of [["no row at all", []], ["only rejected rows", [{ i: "z", t: "tree", s: "X", x: 1, y: 2, z: 3, sp: 0 }, { i: "y", t: "ore", s: "BasaltOre", x: "far", y: 2, z: 3, sp: 0 }]]]) {
    const { queue, source } = scripted({ t: 1_000_000 });
    queue.push({ body: body({ rows }), etag: "" });
    await source.ensure("HaggaBasin");
    const store = storeWith(source);
    assert.equal(source.inspect("HaggaBasin").used, true, "the source alone cannot tell: " + label);
    const view = await store.get("HaggaBasin");
    assert.equal(view.resources, null, "the page is shown the Console's rows: " + label);
    const st = store.resourceStates().HaggaBasin;
    assert.equal(st.state, "empty", label);
    assert.equal(st.used, false, label);
    assert.equal(st.rows, rows.length, label);
  }
  const { queue, source } = scripted({ t: 1_000_000 });
  queue.push({ body: body(), etag: "" });
  await source.ensure("HaggaBasin");
  const store = storeWith(source);
  await store.get("HaggaBasin");
  assert.deepEqual([store.resourceStates().HaggaBasin.state, store.resourceStates().HaggaBasin.used], ["live", true], "a list with usable rows is still live");
});

async function serve(store) {
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "" };
  const app = createMapApp({ config, hub: { status: () => ({ connected: true }) }, store });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const get = (path) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

test("route: /api/map/status carries a resources object with the state of every map", async () => {
  const { queue, source } = scripted({ t: 1_000_000 });
  queue.push({ body: body({ map: "PolarCap", complete: false, omitted: 2476 }), etag: "" });
  await source.ensure("PolarCap");
  const s = await serve(storeWith(source));
  try {
    const r = await s.get("/api/map/status");
    assert.equal(r.status, 200);
    const j = JSON.parse(r.text);
    assert.equal(j.connected, true, "the existing fields stay");
    assert.deepEqual(Object.keys(j.resources).sort(), ["DeepDesert", "HaggaBasin", "PolarCap"]);
    assert.equal(j.resources.PolarCap.state, "incomplete");
    assert.equal(j.resources.PolarCap.omitted, 2476);
    assert.equal(j.resources.HaggaBasin.state, "none");
    assert.ok(!/BasaltOre/.test(r.text));
  } finally { s.stop(); }
});

test("docs: docs/map.md describes the resources field of the status and each state", () => {
  const docs = readFileSync(new URL("../docs/map.md", import.meta.url), "utf8");
  for (const word of ["resources", "live", "stale", "incomplete", "not ready", "route off", "failed", "none", "ageSeconds"]) assert.ok(docs.includes(word), word);
  assert.match(docs, /\/api\/map\/status/);
  assert.ok(docs.includes("| `empty` |"), "the empty state is a row of the table");
});

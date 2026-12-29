// The nodes apart (#346): a phone waited for 24,000 rows, 23,000 of them ore, scrap and plant nodes. A page may now ask for the places without them
// (with a count of each kind) and for the nodes on their own. Without the question the answer is what it always was: a pinned page gets everything.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { gunzipSync } from "node:zlib";
import { createResourceSource } from "../src/map/resourceSource.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { MAPS } from "../src/map/catalog.js";

const HAGGA = MAPS.HaggaBasin;
const at = (k) => ({ x: HAGGA.minX + 50_000 + k * 97, y: HAGGA.minY + 50_000 + k * 53 });
const feed = (n, t, s, sp = () => 0) => Array.from({ length: n }, (_, k) => ({ i: `${t}${k}`, t, s, ...at(k), z: 1, sp: sp(k) }));
const LIVE = [...feed(30, "ore", "BasaltOre", (k) => (k < 4 ? 1 : 0)), ...feed(20, "flora", "PrimroseField"), ...feed(10, "scrap", "ScrapMetalWreckage")];
const CONSOLE = [
  { id: "poi-1", type: "poi", name: "Cave", subtype: "Cave", ...at(1) },
  { id: "ship-1", type: "scrap", name: "Shipwreck", subtype: "Shipwreck", ...at(2) },
  { id: "t-1", type: "trainer", name: "TrainerMentat", subtype: "TrainerMentat", ...at(3) }
];
const list = (rows) => ({ map: "HaggaBasin", seed: "s", readAt: 0, complete: true, omitted: 0, rows });

async function liveStore(rows = LIVE) {
  const clock = { t: 1_000_000 };
  const queue = [{ body: list(rows), etag: '"t1"' }];
  const source = createResourceSource({ client: { async getJsonConditional() { return queue.shift(); } }, now: () => clock.t });
  const client = { async getJson(path) { return path === "/api/map/poi" ? { rows: CONSOLE } : { rows: [], currentSeed: "s", nextCycleAt: null }; } };
  const store = createStaticStore({ client, publicTypes: new Set(["ore", "scrap", "flora", "poi", "spice", "trainer"]), now: () => clock.t, resources: source });
  await store.get("HaggaBasin");
  return { store, queue, clock };
}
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

const data = async (s, q = "", headers = {}) => { const r = await s.get(`/api/map/data?map=HaggaBasin${q}`, headers); return { ...r, body: r.text ? JSON.parse(r.text) : null }; };
const ids = (body) => body.rows.map((r) => r.id).sort();

test("nodes (346): without the question, or with another word, the answer holds every row and says nothing about nodes", async () => {
  const { store } = await liveStore();
  const s = await serve(store);
  try {
    for (const q of ["", "&nodes=banana"]) {
      const full = await data(s, q);
      assert.equal(full.body.rows.length, 63);
      assert.equal(full.body.nodes, undefined);
    }
  } finally { s.stop(); }
});

test("nodes (346): the config says the service splits them, so a page may ask for both at once", async () => {
  const { store } = await liveStore();
  const s = await serve(store);
  try {
    assert.equal(JSON.parse((await s.get("/api/map/config")).text).nodesApart, true);
  } finally { s.stop(); }
});

test("nodes (346): apart and only split the full answer in two, a wreck stays with the places, and each kind is counted", async () => {
  const { store } = await liveStore();
  const s = await serve(store);
  try {
    const full = await data(s);
    const apart = await data(s, "&nodes=apart");
    const only = await data(s, "&nodes=only");
    assert.deepEqual(ids(apart.body), ["poi-1", "ship-1", "t-1"]);
    assert.equal(only.body.rows.length, 60);
    assert.deepEqual([...ids(apart.body), ...ids(only.body)].sort(), ids(full.body));
    assert.equal(apart.body.nodes.count, 60);
    assert.equal(apart.body.nodes.tag, only.body.nodes.tag);
    const kinds = apart.body.nodes.kinds;
    assert.equal(kinds.reduce((a, k) => a + k.n, 0), 60);
    assert.equal(kinds.filter((k) => k.spent).reduce((a, k) => a + k.n, 0), 4);
    assert.ok(kinds.length <= 4, "one entry per kind, not per node");
    for (const k of kinds) assert.equal(k.x, undefined);
    assert.equal(apart.body.resources, "live");
    assert.ok(apart.text.length < full.text.length / 3);
  } finally { s.stop(); }
});

test("nodes (346): each answer has its own entity tag, answers 304 to it, and is compressed", async () => {
  const { store } = await liveStore();
  const s = await serve(store);
  try {
    const tags = [];
    for (const q of ["", "&nodes=apart", "&nodes=only"]) {
      const a = await data(s, q);
      tags.push(a.headers.etag);
      assert.equal((await s.get(`/api/map/data?map=HaggaBasin${q}`, { "if-none-match": a.headers.etag })).status, 304, q);
      const gz = await s.get(`/api/map/data?map=HaggaBasin${q}`, { "accept-encoding": "gzip" });
      assert.equal(gz.headers["content-encoding"], "gzip");
      assert.equal(JSON.parse(gz.text).rows.length, a.body.rows.length);
    }
    assert.equal(new Set(tags).size, 3);
  } finally { s.stop(); }
});

test("nodes (346): a node that is mined changes the nodes' tag, and so the tag of the places that carries the counts", async () => {
  const { store, queue, clock } = await liveStore();
  const before = await store.get("HaggaBasin", { nodes: "apart" });
  queue.push({ body: list(LIVE.map((r, k) => (k === 20 ? { ...r, sp: 1 } : r))), etag: '"t2"' });
  clock.t += 61_000;
  await store.get("HaggaBasin");
  await new Promise((r) => setTimeout(r, 40));
  const after = await store.get("HaggaBasin", { nodes: "apart" });
  assert.notEqual(after.nodes.tag, before.nodes.tag);
  assert.notEqual(after.etag, before.etag);
  assert.equal((await store.get("HaggaBasin", { nodes: "only" })).nodes.tag, after.nodes.tag);
});

// 0.5.1 was a patch release and left the embedding list alone; 0.6.0 is a minor one, and says that a proxy must pass the value on (#351).
test("nodes (346): the parameter is written down, and the embedding list says a proxy must pass it on", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  for (const word of ["nodes=apart", "nodes=only"]) assert.ok(read("docs/map.md").includes(word), word);
  for (const word of ["nodes=apart", "nodes=only"]) assert.ok(read("docs/embedding.md").includes(word), word);
});

// #351: the nodes' tag and counts are worked out once for a set of nodes, not at every rebuild of the map's view.
test("a rebuild with the same nodes reuses their counts and tag", async () => {
  const { store, queue, clock } = await liveStore();
  const first = await store.get("HaggaBasin", { nodes: "apart" });
  clock.t += 45_000; queue.push({ notModified: true });
  await store.get("HaggaBasin", { nodes: "apart" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const second = await store.get("HaggaBasin", { nodes: "apart" });
  assert.equal(second.nodes.tag, first.nodes.tag);
  assert.equal(second.nodes.kinds, first.nodes.kinds, "the same list, not one made again");
});

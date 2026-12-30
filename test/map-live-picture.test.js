// The shared live picture (#384): GET /api/map/live answers what the stream's "snap" event carries, built once per change and
// handed to everyone who asks, so what the service does no longer grows with the number of viewers behind a proxy.
import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const worm = (s, i, x) => ({ s, i, k: "worm", c: "BP_Crea_SandwormArrakis_C", x, y: 500, z: 0 });
const twoHagga = (x = 1000) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true, n: 1 }, { map: "Survival_1", partition: 37, ready: true, n: 1 }], objects: [worm(0, 100, x), worm(1, 200, 2000)] }) });

async function service(t, { clientIpHeader = "x-test-viewer" } = {}) {
  let clock = 1_000_000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field"], timers: noTimers, now: () => clock });
  let builds = 0;
  const counted = { ...hub, liveSnapshot: (...a) => { builds += 1; return hub.liveSnapshot(...a); } };
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, publicTypes: [], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, maxViewers: 1, maxViewersPerIp: 1, clientIpHeader };
  const app = createMapApp({ config, hub: counted, store: {}, now: () => clock });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const ask = (map = "HaggaBasin-1", headers = {}) => fetch(`${base}/api/map/live?map=${encodeURIComponent(map)}`, { headers });
  return { hub, base, ask, builds: () => builds, step: (ms) => { clock += ms; } };
}

test("live picture: the answer is the stream's snapshot with the connection status, for the sietch asked", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  s.hub.tick();
  const sent = [];
  s.hub.subscribe({ map: "HaggaBasin", pt: 1, send: (event, payload) => sent.push([event, payload]) });
  const res = await s.ask("HaggaBasin-1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-cache");
  assert.match(res.headers.get("content-type"), /^application\/json/);
  assert.ok(res.headers.get("etag"));
  assert.equal(res.headers.get("set-cookie"), null);
  const body = await res.json();
  assert.equal(body.v, 1);
  assert.deepEqual(body.status, { connected: true, reason: "ok", objects: 2 });
  assert.deepEqual(body.snap, JSON.parse(JSON.stringify(sent.find(([e]) => e === "snap")[1])));
  assert.deepEqual(body.snap.objects.map((o) => o.i), [100]);
});

test("live picture: built once per change however many ask; an unchanged one is a 304; a change or 5 s makes a new one", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  s.hub.tick();
  const first = await s.ask();
  const etag = first.headers.get("etag");
  await first.arrayBuffer();
  for (let n = 0; n < 20; n += 1) await (await s.ask()).arrayBuffer();
  assert.equal(s.builds(), 1);
  const same = await s.ask("HaggaBasin-1", { "if-none-match": etag });
  assert.equal(same.status, 304);
  assert.equal(same.headers.get("cache-control"), "no-cache");

  s.hub.tick(); // nothing changed: the tick alone does not make a new picture
  assert.equal((await s.ask("HaggaBasin-1", { "if-none-match": etag })).status, 304);

  s.hub.ingest(twoHagga(4321));
  s.hub.tick();
  const moved = await s.ask("HaggaBasin-1", { "if-none-match": etag });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).snap.objects[0].x, 4321);
  assert.equal(s.builds(), 2);

  const tag2 = moved.headers.get("etag");
  s.step(5000); // so that `t` keeps advancing on a quiet map, and a page can tell a live service from a frozen copy
  const later = await s.ask("HaggaBasin-1", { "if-none-match": tag2 });
  assert.equal(later.status, 200);
  assert.equal(s.builds(), 3);
});

test("live picture: a lost Console or feed is a new picture at once, never the old objects", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  s.hub.tick();
  await (await s.ask()).arrayBuffer();
  s.hub.setConnected(false, "agent-down");
  const down = await s.ask();
  assert.equal(down.status, 200);
  const body = await down.json();
  assert.deepEqual(body.status, { connected: false, reason: "agent-down", objects: 0 });
  assert.deepEqual(body.snap.objects, []);
});

test("live picture: each sietch has its own, and a type key is the default sietch's", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  s.hub.tick();
  const one = await (await s.ask("HaggaBasin-1")).json();
  const other = await (await s.ask("HaggaBasin-37")).json();
  const type = await (await s.ask("HaggaBasin")).json();
  assert.deepEqual(one.snap.objects.map((o) => o.i), [100]);
  assert.deepEqual(other.snap.objects.map((o) => o.i), [200]);
  assert.equal(type.snap.instance, s.hub.defaultPartition("HaggaBasin"));
});

test("live picture: an unknown map is a 400 that is not kept and does not echo the value; a write is refused", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  for (const bad of ["HaggaBasin-99", "<script>-1", "Overmap", ""]) {
    const res = await s.ask(bad);
    assert.equal(res.status, 400, bad);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("etag"), null);
    assert.ok(!bad || !(await res.text()).includes(bad));
  }
  assert.equal(s.builds(), 0);
  assert.equal((await fetch(`${s.base}/api/map/live?map=HaggaBasin`, { method: "POST" })).status, 405);
});

test("live picture: it has its own request limit, apart from the other map routes, and a refusal is not kept", async (t) => {
  const s = await service(t);
  s.hub.ingest(twoHagga());
  s.hub.tick();
  const from = { "x-test-viewer": "203.0.113.7" };
  const statuses = async (n) => { const out = new Map(); for (let i = 0; i < n; i += 100) for (const r of await Promise.all(Array.from({ length: Math.min(100, n - i) }, () => s.ask("HaggaBasin-1", from)))) { out.set(r.status, (out.get(r.status) || 0) + 1); await r.arrayBuffer(); } return out; };
  assert.deepEqual([...(await statuses(3000))], [[200, 3000]]); // far past the 240 a minute the other routes share
  const over = await s.ask("HaggaBasin-1", from);
  assert.equal(over.status, 429);
  assert.equal(over.headers.get("cache-control"), "no-store");
  assert.equal(over.headers.get("retry-after"), "30");
  assert.equal((await fetch(`${s.base}/api/map/status`, { headers: from })).status, 200); // and it used nothing of that budget
});

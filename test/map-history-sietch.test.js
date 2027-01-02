// The history answer names its sietch (#349): a page that shows another sietch by then drops it, so the old sietch's trails do not stay after the default
// sietch changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";

import { createStore } from "../src/map/web/js/store.js";
import { createMapApp } from "../src/map/server.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }];
const tick = () => new Promise((ok) => setImmediate(ok));
const settle = async () => { for (let i = 0; i < 30; i += 1) await tick(); };
const frame = (id) => ({ t: 1, o: [[id, "worm", 1, 1]] });

function rig() {
  const histories = [];
  const streams = [];
  const answer = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const fetchImpl = (url) => {
    if (url.includes("/config")) return Promise.resolve(answer({ maps: MAPS, historyMinutes: 60 }));
    if (url.includes("/history")) return new Promise((done) => histories.push((body) => done(answer(body))));
    return Promise.resolve(answer({ map: "HaggaBasin", rows: [] }));
  };
  class Stream {
    constructor() { this.on = {}; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() {}
  }
  const store = createStore({ fetchImpl, EventSourceImpl: Stream, now: () => 1_000_000 });
  const snap = (instance) => streams.at(-1).on.snap({ data: JSON.stringify({ objects: [], instance, serverT: 1_000_000 }) });
  const stop = () => { clearInterval(store.s.poll); clearInterval(store.s.framer); };
  return { store, histories, snap, stop, frames: () => store.s.frames.map((f) => f.o[0]?.[0]) };
}
async function opened() {
  const r = rig();
  await r.store.loadConfig();
  void r.store.openMap("HaggaBasin");
  await settle();
  return r;
}

test("a history of another sietch than the one shown is not used", async () => {
  const r = await opened();
  r.snap(37);
  r.histories[0]({ span: 60, instance: 1, frames: [frame("old")] });
  await settle();
  assert.deepEqual(r.frames(), []);
  r.stop();
});

test("a history that came first is dropped when the stream then shows another sietch, and read again", async () => {
  const r = await opened();
  r.histories[0]({ span: 60, instance: 1, frames: [frame("old")] });
  await settle();
  assert.deepEqual(r.frames(), ["old"]);
  r.snap(37);
  assert.deepEqual(r.frames(), [], "its trails go at once");
  await settle();
  assert.equal(r.histories.length, 2, "and the shown sietch's are read");
  r.histories[1]({ span: 60, instance: 37, frames: [frame("new")] });
  await settle();
  assert.deepEqual(r.frames(), ["new"]);
  r.snap(37); await settle();
  assert.equal(r.histories.length, 2, "once");
  r.stop();
});

test("a history of the shown sietch, or from a server that names none, is used as before", async () => {
  for (const body of [{ instance: 37 }, {}]) {
    const r = await opened();
    r.snap(37);
    r.histories[0]({ span: 60, ...body, frames: [frame("kept")] });
    await settle();
    assert.deepEqual(r.frames(), ["kept"]);
    r.stop();
  }
});

test("the history route names the sietch it answers for, where there is one", async (t) => {
  const hub = { status: () => ({}), history: () => [], historySpan: () => 60, defaultPartition: (type) => (type === "HaggaBasin" ? 37 : null), knows: () => true, singleInstance: () => false, untaggedOn: () => null, instances: () => [] };
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: [], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "" };
  const server = createServer(createMapApp({ config, hub, store: {} }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const get = (path) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve(JSON.parse(text)));
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal((await get("/api/map/history?map=HaggaBasin")).instance, 37);
  assert.equal((await get("/api/map/history?map=HaggaBasin-1")).instance, 1);
  assert.ok(!("instance" in (await get("/api/map/history?map=DeepDesert"))));
});

test("the service says since when a source has not been ready, and forgets it when it is ready again (#533)", () => {
  let clock = 5_000_000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, now: () => clock, log: () => {}, timers: { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} } });
  const sent = [];
  hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push(payload) });
  const snap = (ready) => hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "DeepDesert_1", partition: 0, ready, n: 0 }], objects: [] }) });
  const source = () => { sent.length = 0; hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push(payload) }); return sent.find((p) => p?.sources)?.sources[0]; };
  snap(false);
  assert.equal(source().since, 5_000_000);
  clock += 600_000; snap(false);
  assert.equal(source().since, 5_000_000, "the first sight of it, not the latest");
  snap(true);
  assert.equal(Object.hasOwn(source(), "since"), false);
  clock += 1000; snap(false);
  assert.equal(source().since, 5_601_000);
});

test("a source that left the snapshot while not ready starts its time anew when it comes back (#533)", () => {
  let clock = 5_000_000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, now: () => clock, log: () => {}, timers: { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} } });
  const snap = (sources) => hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects: [] }) });
  const down = [{ map: "DeepDesert_1", partition: 0, ready: false, n: 0 }];
  snap(down); snap([]);
  clock += 3_600_000; snap(down);
  const sent = [];
  hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push(payload) });
  assert.equal(sent.find((p) => p?.sources).sources[0].since, 8_600_000);
});

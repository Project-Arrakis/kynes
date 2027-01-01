// One running instance (sietch) per view (#213). A self-hosted server can run two or more copies of one map (two Hagga Basin sietches, several Deep
// Desert instances). Each is its own world: its own worms, storms, spice fields and ships. The page shows exactly one of them at a time, named by the
// sietch name the Console reports, and never draws or counts the objects of another one.
import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createInstanceNames, usableName } from "../src/map/instances.js";
import { parseMapParam, instanceKey } from "../src/map/catalog.js";
import { parseDefaultInstances } from "../src/map/config.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { startFakeConsole } from "../scripts/map-fake-console.js";
import * as sietchPage from "../src/map/web/js/sietch.js";
import * as hubModule from "../src/map/realtimeHub.js";
import { createStore } from "../src/map/web/js/store.js";
// namespace imports: a missing export fails its own test, not the whole file
const { resolveStart, linkMapKey, sietchLabel, apiMapKey } = sietchPage;
const afterStop = (...a) => sietchPage.afterStop(...a);

const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const hubOf = (opts = {}) => createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field", "ship", "worm", "storm-spawn", "roam"], timers: noTimers, ...opts });
function viewer(hub, map, pt) {
  const sent = [];
  hub.subscribe({ map, pt, send: (event, payload) => sent.push([event, payload]) });
  return { sent, snap: () => sent.filter(([e]) => e === "snap").at(-1)?.[1], pos: () => sent.filter(([e]) => e === "pos").map(([, p]) => p) };
}
// Two Hagga Basin sietches (partitions 1 and 37) of nine worms each, ids 100.. and 200.., as the live server showed (9 + 9 = 18 on one map before #213).
const worms = (s, base) => Array.from({ length: 9 }, (_, n) => ({ s, i: base + n, k: "worm", c: "BP_Crea_SandwormArrakis_C", x: 1000 * n, y: 500 * s, z: -100 }));
const twoHagga = (extra = []) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true, n: 9 }, { map: "Survival_1", partition: 37, ready: true, n: 9 }], objects: [...worms(0, 100), ...worms(1, 200), ...extra] }) });
const ids = (snap) => snap.objects.map((o) => o.i).sort((a, b) => a - b);
async function waitFor(cond, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail("condition not met in time");
}

// ---- the hub --------------------------------------------------------------------------
test("sietch hub: a viewer of one Hagga Basin sietch gets its nine worms, not both sietches' eighteen", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  const one = viewer(hub, "HaggaBasin", 1);
  const other = viewer(hub, "HaggaBasin", 37);
  assert.equal(one.snap().objects.length, 9);
  assert.deepEqual(ids(one.snap()), worms(0, 100).map((o) => o.i));
  assert.deepEqual(ids(other.snap()), worms(1, 200).map((o) => o.i));
  // the sources a viewer is told are its own sietch's only
  assert.deepEqual(one.snap().sources.map((s) => s.partition), [1]);
  assert.equal(one.snap().instance, 1);
});

test("sietch hub: a position update of the other sietch's worm never reaches a viewer", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  const one = viewer(hub, "HaggaBasin", 1);
  hub.tick();
  one.sent.length = 0;
  hub.ingest({ event: "pos", data: JSON.stringify({ d: [[200, 5, 6, 7], [100, 8, 9, 1]], r: [] }) });
  hub.tick();
  const d = one.pos().flatMap((p) => p.d);
  assert.deepEqual(d, [[100, 8, 9, 1]]);
});

test("sietch hub: the same agent id in two sietches is two objects, one in each view (K4)", () => {
  const hub = hubOf();
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true }, { map: "Survival_1", partition: 37, ready: true }], objects: [{ s: 0, i: 5, k: "worm", x: 1, y: 1 }, { s: 1, i: 5, k: "worm", x: 900, y: 900 }] }) });
  assert.equal(hub.status().objects, 2);
  assert.deepEqual(viewer(hub, "HaggaBasin", 1).snap().objects.map((o) => o.x), [1]);
  assert.deepEqual(viewer(hub, "HaggaBasin", 37).snap().objects.map((o) => o.x), [900]);
  // an id that is in two sietches cannot be placed by a position event (it names no sietch): it waits for the next snapshot, never moves the wrong worm
  hub.ingest({ event: "pos", data: JSON.stringify({ d: [[5, 2, 2, 0]], r: [] }) });
  assert.deepEqual(viewer(hub, "HaggaBasin", 1).snap().objects.map((o) => o.x), [1]);
});

test("sietch hub: an old link or the pinned portal page (map type only) sees the default sietch: the lowest running one, or the operator's", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  const typeOnly = viewer(hub, "HaggaBasin");
  assert.equal(typeOnly.snap().objects.length, 9);
  assert.equal(typeOnly.snap().instance, 1);
  assert.equal(hub.defaultPartition("HaggaBasin"), 1);
  const pinned = hubOf({ defaultInstances: { HaggaBasin: 37 } });
  pinned.ingest(twoHagga());
  assert.equal(pinned.defaultPartition("HaggaBasin"), 37);
  assert.deepEqual(ids(viewer(pinned, "HaggaBasin").snap()), worms(1, 200).map((o) => o.i));
  // the operator's default that is not running falls back to the lowest running one
  const gone = hubOf({ defaultInstances: { HaggaBasin: 99 } });
  gone.ingest(twoHagga());
  assert.equal(gone.defaultPartition("HaggaBasin"), 1);
});

test("sietch hub: the polled storms of one sietch never appear on the other", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  assert.equal(hub.ingestObjects({ sources: [{ map: "Survival_1", partition: 1, ready: true }, { map: "Survival_1", partition: 37, ready: true }], objects: [{ s: 1, i: "st1", k: "storm", x: 10, y: 10, yaw: 0 }] }), true);
  const one = viewer(hub, "HaggaBasin", 1);
  const other = viewer(hub, "HaggaBasin", 37);
  assert.equal(one.snap().objects.filter((o) => o.k === "storm").length, 0);
  assert.equal(other.snap().objects.filter((o) => o.k === "storm").length, 1);
});

test("sietch hub: a lost link clears every sietch, and the history is kept per sietch", () => {
  let t = 1_000_000;
  const hub = hubOf({ now: () => t });
  hub.ingest(twoHagga());
  hub.tick();
  const frames1 = hub.history("HaggaBasin-1", 0);
  const frames37 = hub.history("HaggaBasin-37", 0);
  assert.equal(frames1.at(-1).o.length, 9);
  assert.deepEqual(frames37.at(-1).o.map((r) => r[0]).sort((a, b) => a - b), worms(1, 200).map((o) => o.i));
  // the type key is the default sietch's history
  assert.deepEqual(hub.history("HaggaBasin", 0), frames1);
  hub.setConnected(false, "network");
  assert.equal(viewer(hub, "HaggaBasin", 1).snap().objects.length, 0);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().objects.length, 0);
});

test("sietch hub: feed objects without a sietch tag are drawn on no sietch while a map has two (operator, 2026-12-28); a one-copy map shows them", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5 }] });
  const def = viewer(hub, "HaggaBasin", 1).snap();
  assert.equal(def.objects.filter((o) => o.k === "field").length, 0, "not even on the default sietch");
  assert.equal(def.untaggedHere, false);
  assert.equal(def.multi, true, "and the page says they are not available per sietch");
  assert.equal(viewer(hub, "HaggaBasin").snap().objects.filter((o) => o.k === "field").length, 0, "a map-type view is the default sietch");
  const other = viewer(hub, "HaggaBasin", 37).snap();
  assert.equal(other.objects.filter((o) => o.k === "field").length, 0, "never on another sietch");
  assert.equal(other.untaggedHere, false);
  // a map with one running sietch shows them, as before
  const single = hubOf();
  single.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true }], objects: worms(0, 100) }) });
  single.ingestFeed({ objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5 }] });
  const s = viewer(single, "HaggaBasin", 1).snap();
  assert.equal(s.objects.filter((o) => o.k === "field").length, 1);
  assert.equal(s.untaggedHere, true);
  assert.equal(s.multi, false);
});

test("sietch hub: a feed object that carries its sietch (pt) is drawn on that sietch only; a malformed tag drops the object (delta review N9)", () => {
  const logged = [];
  const hub = hubOf({ log: (event) => logged.push(event) });
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5, pt: 37 }, { i: "field:2,2", k: "field", c: "large", map: "HaggaBasin", x: 6, y: 6, st: "pre", e: 0, f: 0.5, pt: "37x" }] });
  // a tag that is not a partition ("37x") may be another copy's: the object is shown on no copy, not as untagged on the default
  assert.deepEqual(viewer(hub, "HaggaBasin", 1).snap().objects.filter((o) => o.k === "field").map((o) => o.i), []);
  assert.deepEqual(viewer(hub, "HaggaBasin", 37).snap().objects.filter((o) => o.k === "field").map((o) => o.i), ["f:field:1,1"]);
  hub.ingestRoam?.({ id: "r1", map: "HaggaBasin", x: 1, y: 1, at: Date.now() / 1000, pt: -4 });
  assert.equal(logged.filter((e) => e === "map.feed.pt_malformed").length, 1, "logged once");
  assert.equal(hubModule.badPt("37x"), true);
  assert.equal(hubModule.badPt(undefined), false);
  assert.equal(hubModule.badPt(null), false);
  assert.equal(hubModule.badPt(37), false);
});

test("sietch hub: a storm-spawn request without a sietch is told on no sietch while a map has two; one with its sietch is told there only", () => {
  const t = 2_000_000_000_000;
  const hub = hubOf({ now: () => t });
  hub.ingest(twoHagga());
  hub.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 60 });
  assert.equal(viewer(hub, "HaggaBasin", 1).snap().stormSpawn, null);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().stormSpawn, null);
  hub.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 30, pt: 37 });
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().stormSpawn, t - 30_000);
});

// #340: while no copy is known (just after a restart, the Console unreachable), tagged game-log events of two copies are as much proof of two as tags on objects.
test("sietch hub: tagged storm requests of two copies make the map count as two while no copy is known; one copy's do not", () => {
  const t = 2_000_000_000_000;
  const one = hubOf({ now: () => t });
  one.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 60, pt: 37 });
  assert.equal(viewer(one, "HaggaBasin").snap().multi, false);
  one.ingestStormSpawn({ map: "DeepDesert", at: t / 1000 - 30, pt: 8 });
  assert.equal(viewer(one, "HaggaBasin").snap().multi, false, "another map's copy is no proof");
  one.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 10, pt: 1 });
  assert.equal(viewer(one, "HaggaBasin").snap().multi, true);
});

test("sietch hub: the list of sietches carries the Console's sietch names, numbers a map's unnamed ones by order, and never a marker count", () => {
  const names = { rows: (type) => (type === "HaggaBasin" ? [{ partition: 37, name: "Sietch Jacurutu", alive: true }, { partition: 1, name: null, alive: true }] : []) };
  const hub = hubOf({ names });
  hub.ingest(twoHagga());
  const list = viewer(hub, "HaggaBasin", 1).snap().instances;
  assert.deepEqual(list, [
    { key: "HaggaBasin-1", partition: 1, name: "Hagga Basin 1", named: false, default: true },
    { key: "HaggaBasin-37", partition: 37, name: "Sietch Jacurutu", named: true, default: false }
  ]);
  for (const entry of hub.instances("HaggaBasin")) assert.deepEqual(Object.keys(entry).sort(), ["default", "key", "name", "named", "partition"]); // nothing else, never a marker count
  // the Console lists a stopped sietch too: it is known (an open link keeps working) but not running, so it is not in the list
  const stopped = hubOf({ names: { rows: (type) => (type === "HaggaBasin" ? [{ partition: 1, name: null, alive: true }, { partition: 5, name: "Old", alive: false }, { partition: 37, name: null, alive: true }] : []), listed: () => true } });
  stopped.ingest(twoHagga());
  assert.deepEqual(stopped.instances("HaggaBasin").map((i) => i.partition), [1, 37]);
  assert.equal(stopped.knows("HaggaBasin", 5), true);
  assert.equal(stopped.knows("HaggaBasin", 6), false);
});

// #445: with host layers on, a stopped sietch is offered too (its saved bases and vehicles are still the host's to show)
const listedRows = (rows) => ({ rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => true });
const withStopped = [{ partition: 1, name: null, alive: true }, { partition: 5, name: "Old", alive: false }, { partition: 37, name: null, alive: true }];

test("sietch hub: listStopped offers the stopped listed copies too, marked stopped and not running; the running ones read as before", () => {
  const hub = hubOf({ listStopped: true, names: listedRows(withStopped) });
  hub.ingest(twoHagga());
  const list = hub.instances("HaggaBasin");
  assert.deepEqual(list.map((i) => [i.partition, i.name, i.running, i.stopped]), [[1, "Hagga Basin 1", undefined, undefined], [5, "Old", false, true], [37, "Hagga Basin 3", undefined, undefined]]);
  assert.equal(list.find((i) => i.default).partition, 1, "a stopped copy is never the default over a running one");
  assert.deepEqual(hub.instances("DeepDesert"), []);
});

test("sietch hub: listStopped keeps every running copy when the list is longer than the cap", () => {
  const rows = Array.from({ length: 14 }, (_, n) => ({ partition: n + 1, name: null, alive: n >= 6 }));
  const hub = hubOf({ listStopped: true, names: listedRows(rows) });
  const list = hub.instances("HaggaBasin");
  assert.equal(list.length, 8);
  assert.deepEqual(list.filter((i) => !i.stopped).map((i) => i.partition), [7, 8, 9, 10, 11, 12, 13, 14]);
});

test("sietch page: a stopped copy is offered only while the page is framed for host layers", () => {
  const list = [{ partition: 1 }, { partition: 5, running: false, stopped: true }, { partition: 37, running: false }];
  assert.deepEqual(sietchPage.offered(list, false).map((i) => i.partition), [1, 37]);
  assert.deepEqual(sietchPage.offered(list, true).map((i) => i.partition), [1, 5, 37]);
  assert.deepEqual(sietchPage.offered(undefined, false), []);
});

test("sietch page: the store drops stopped copies from what it reads unless the page is framed and host layers are on", async () => {
  const listed = [{ key: "HaggaBasin-1", partition: 1, name: "A" }, { key: "HaggaBasin-5", partition: 5, name: "B", running: false, stopped: true }];
  for (const [hostLayers, framed, want] of [[true, true, [1, 5]], [true, false, [1]], [undefined, true, [1]]]) {
    const config = { maps: [{ key: "HaggaBasin" }], instances: { HaggaBasin: listed }, ...(hostLayers ? { hostLayers } : {}) };
    const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => structuredClone(config), headers: { get: () => null } }), framed: () => framed });
    await store.loadConfig();
    assert.deepEqual(store.s.config.instances.HaggaBasin.map((i) => i.partition), want, `${hostLayers} ${framed}`);
  }
});

// ---- the Console's partitions route ---------------------------------------------------------
test("sietch names: the Console's partition list is read field by field; a placeholder name is no name; a failure keeps the last list", async () => {
  let answer = { rows: [
    { map: "HaggaBasin", partition_id: 1, name: "Sietch Tabr", marker_count: 31, alive: true, ready: true },
    { map: "HaggaBasin", partition_id: 37, name: "Survival_1", marker_count: 4, alive: true, ready: true },
    { map: "DeepDesert", partition_id: 8, name: "Partition 8", alive: false },
    { map: "PolarCap_1", partition_id: 12, name: "  Ice\u0007 Camp  ", alive: true },
    { map: "Overmap", partition_id: 3, name: "x", alive: true },
    { map: "HaggaBasin", partition_id: "1; drop", name: "bad", alive: true },
    { map: "HaggaBasin", partition_id: 0, name: "zero", alive: true }
  ] };
  const client = { getJson: async (path) => { assert.equal(path, "/api/map/partitions"); if (answer instanceof Error) throw answer; return answer; } };
  const names = createInstanceNames({ client, timers: noTimers });
  await names.refresh();
  assert.deepEqual(names.rows("HaggaBasin"), [{ partition: 1, name: "Sietch Tabr", alive: true }, { partition: 37, name: null, alive: true }]);
  assert.deepEqual(names.rows("DeepDesert"), [{ partition: 8, name: null, alive: false }]);
  assert.deepEqual(names.rows("PolarCap"), [{ partition: 12, name: "Ice Camp", alive: true }]);
  assert.ok(!JSON.stringify(names.rows("HaggaBasin")).includes("31"));
  answer = Object.assign(new Error("down"), { status: 503 });
  await names.refresh();
  assert.equal(names.rows("HaggaBasin").length, 2);
  assert.equal(usableName("Partition 37"), null);
  assert.equal(usableName("DeepDesert_1"), null);
  assert.equal(usableName("x".repeat(100)).length, 48);
});

// ---- what the public may ask for ----------------------------------------------------------
test("sietch keys: a map is its type key or <type>-<partition>; anything else is refused", () => {
  assert.deepEqual(parseMapParam("HaggaBasin"), { type: "HaggaBasin", partition: null });
  assert.deepEqual(parseMapParam("HaggaBasin-37"), { type: "HaggaBasin", partition: 37 });
  assert.deepEqual(parseMapParam("DeepDesert-999999"), { type: "DeepDesert", partition: 999999 });
  for (const bad of ["HaggaBasin-", "HaggaBasin-1x", "haggabasin-1", "HaggaBasin--1", "HaggaBasin-0", "HaggaBasin-01", "HaggaBasin-1234567", "Nope-1", "__proto__", "__proto__-1", "x".repeat(41), "", undefined, ["HaggaBasin"], "HaggaBasin-1 "]) {
    assert.equal(parseMapParam(bad), null, String(bad));
  }
  assert.equal(instanceKey("HaggaBasin", 37), "HaggaBasin-37");
});

test("sietch config: KYNES_DEFAULT_INSTANCE names one sietch per map; a bad entry is ignored and reported, never stops the service", () => {
  assert.deepEqual(parseDefaultInstances(""), { map: {}, ignored: false });
  assert.deepEqual(parseDefaultInstances("HaggaBasin-37, DeepDesert-8"), { map: { HaggaBasin: 37, DeepDesert: 8 }, ignored: false });
  assert.deepEqual(parseDefaultInstances("HaggaBasin-37,HaggaBasin,Nope-2,PolarCap-0"), { map: { HaggaBasin: 37 }, ignored: true });
});

test("sietch server: the stream, history and data routes take a running sietch's key, refuse an unknown one without echoing it, and keep the type key working", async (t) => {
  const fake = await startFakeConsole({ port: 0, tickMs: 50, twoSietches: true });
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
  const names = createInstanceNames({ client, timers: noTimers });
  await names.refresh();
  const hub = createRealtimeHub({ client, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field"], pushHz: 10, names });
  const store = createStaticStore({ client, publicTypes: new Set(["ore", "spice_active", "flour_sand"]) });
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: { kinds: ["field"] }, publicTypes: ["ore"], pushHz: 10, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 20, maxViewersPerIp: 20, clientIpHeader: "" };
  const app = createMapApp({ config, hub, store });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { hub.stop(); server.closeAllConnections?.(); server.close(); await fake.close(); });
  hub.start();
  await waitFor(async () => (await (await fetch(`${base}/api/map/config`)).json()).instances.HaggaBasin.length === 2);

  const cfg = await (await fetch(`${base}/api/map/config`)).json();
  assert.deepEqual(cfg.maps.map((m) => m.key), ["HaggaBasin", "DeepDesert", "PolarCap"]); // the three map types, as before
  assert.deepEqual(cfg.instances.HaggaBasin.map((i) => [i.key, i.name, i.default]), [["HaggaBasin-1", "Sietch Tabr", false], ["HaggaBasin-37", "Sietch Jacurutu", true]]); // the first by name is the default
  assert.ok(!JSON.stringify(cfg).includes("marker_count"));

  for (const bad of ["HaggaBasin-99", "HaggaBasin-1x", "<script>-1"]) {
    for (const route of ["stream", "history", "data"]) {
      const r = await fetch(`${base}/api/map/${route}?map=${encodeURIComponent(bad)}`);
      assert.equal(r.status, 400, `${route} ${bad}`);
      assert.ok(!(await r.text()).includes(bad.slice(0, 8)), `${route} echoes ${bad}`);
    }
  }
  const h37 = await fetch(`${base}/api/map/history?map=HaggaBasin-37`);
  assert.equal(h37.status, 200);

  // the spice rows are per sietch: each view has its own sietch's fields and none of the other's
  const rowsOf = async (key) => (await (await fetch(`${base}/api/map/data?map=${key}`)).json()).rows.filter((r) => r.type === "spice_active");
  const s1 = await rowsOf("HaggaBasin-1");
  const s37 = await rowsOf("HaggaBasin-37");
  assert.ok(s1.length > 0 && s37.length > 0);
  assert.ok(s1.every((r) => r.pt === 1) && s37.every((r) => r.pt === 37));
  assert.deepEqual(await rowsOf("HaggaBasin"), s37); // the type key is the default sietch: Jacurutu, the first by name
  // flour sand carries its sietch as the blooming fields do (the fake sends partition_id on both, as the Console does)
  const flourOf = async (key) => (await (await fetch(`${base}/api/map/data?map=${key}`)).json()).rows.filter((r) => r.type === "flour_sand");
  const f1 = await flourOf("HaggaBasin-1");
  assert.ok(f1.length > 0 && f1.every((r) => r.pt === 1), "flour sand rows of sietch 1 carry pt 1");

  // a stream of one sietch: its own worms only (the fake puts two in sietch 1 and two in sietch 37)
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/map/stream?map=HaggaBasin-37`, { signal: ctl.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  let text = "";
  while (!text.includes("event: snap")) text += new TextDecoder().decode((await reader.read()).value);
  ctl.abort();
  const snap = JSON.parse(text.split("event: snap\ndata: ")[1].split("\n")[0]);
  assert.equal(snap.instance, 37);
  assert.deepEqual(snap.objects.filter((o) => o.k === "worm").map((o) => o.i).sort(), fake.world.filter((o) => o.sietch === 37 && o.k === "worm").map((o) => o.i).sort());
  assert.ok(!/player|BP_Player|vehicle/i.test(text));
});

test("sietch data: the feed's live resource list (one unnamed sietch) is not used on a map with two sietches; the Console's places are shown and the answer says why", async () => {
  const client = { getJson: async (path) => (path === "/api/map/poi"
    ? { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] }
    : { rows: [{ id: "a1", type: "spice_active", subtype: "large", x: 1, y: 1, partition_id: 1 }, { id: "a2", type: "spice_active", subtype: "large", x: 2, y: 2, partition_id: 37 }, { id: "a3", type: "spice_active", subtype: "large", x: 3, y: 3 }] }) }; // a3: an older Console does not say which copy it is on (#514)
  const feedRows = [{ i: "n1", t: "ore", s: "IronOre", x: 20, y: 20, z: 0, sp: 1 }];
  let copy = { rows: feedRows, omitted: 0 };
  const resources = { due: () => false, ensure: async () => {}, peek: () => ({ state: "live", copy }), inspect: () => ({ state: "live" }) };
  const store = createStaticStore({ client, publicTypes: new Set(["ore", "spice_active"]), resources });
  // one sietch (or none known): as before, the feed's list and every field
  const one = await store.get("HaggaBasin", { partition: 1, untagged: true });
  assert.equal(one.resources, "live");
  assert.deepEqual(one.rows.filter((r) => r.type === "ore").map((r) => r.id), ["rn1"]);
  assert.deepEqual(one.rows.filter((r) => r.type === "spice_active").map((r) => r.id).sort(), ["a1", "a3"]);
  // two sietches: the Console's ore places, no live state, the untagged field nowhere, and a word for the page
  const two = await store.get("HaggaBasin", { partition: 37, untagged: false });
  assert.equal(two.resources, null);
  assert.equal(two.resourcesHere, "not-per-sietch");
  assert.deepEqual(two.rows.filter((r) => r.type === "ore").map((r) => r.id), ["c1"]);
  assert.deepEqual(two.rows.filter((r) => r.type === "spice_active").map((r) => r.id), ["a2"]);
  assert.notEqual(one.etag, two.etag);
  // a list the feed tags with its sietch is used on that sietch only
  copy = { rows: feedRows, omitted: 0, pt: 37 };
  const tagged37 = await store.get("HaggaBasin", { partition: 37, untagged: false });
  assert.equal(tagged37.resources, "live");
  const tagged1 = await store.get("HaggaBasin", { partition: 1, untagged: false });
  assert.equal(tagged1.resources, null);
});

// ---- the page -----------------------------------------------------------------------------
const CFG = { maps: [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "The Deep Desert" }], instances: { HaggaBasin: [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Tabr", default: true }, { key: "HaggaBasin-37", partition: 37, name: "Sietch Jacurutu", default: false }], DeepDesert: [{ key: "DeepDesert-8", partition: 8, name: "Deep Desert 1", default: true }] } };

test("sietch page: an old #map=HaggaBasin link opens the default sietch; a sietch link opens it; a stopped one opens the default with a notice", () => {
  // a type link stays the type key: the server's default (H1), never a partition pinned by the page
  assert.deepEqual(resolveStart(CFG, "HaggaBasin"), { type: "HaggaBasin", partition: null, notice: "" });
  assert.deepEqual(resolveStart(CFG, "HaggaBasin-37"), { type: "HaggaBasin", partition: 37, notice: "" });
  assert.deepEqual(resolveStart(CFG, "HaggaBasin-5"), { type: "HaggaBasin", partition: null, notice: "That sietch is not running now. Showing Sietch Tabr." });
  assert.deepEqual(resolveStart(CFG, "Nope"), { type: "HaggaBasin", partition: null, notice: "" });
  assert.deepEqual(resolveStart(CFG, null), { type: "HaggaBasin", partition: null, notice: "" });
  // a server that lists no sietches (an older Console, a stream that is down) opens the map type, as before
  assert.deepEqual(resolveStart({ maps: CFG.maps }, "HaggaBasin-37"), { type: "HaggaBasin", partition: null, notice: "" });
});

test("sietch page: the link names the sietch only where there is a choice; labels are the sietch names", () => {
  assert.equal(linkMapKey(CFG, "HaggaBasin", 37), "HaggaBasin-37");
  assert.equal(linkMapKey(CFG, "DeepDesert", 8), "DeepDesert"); // one running instance: the link stays the type, so a restart cannot break it
  assert.equal(linkMapKey(CFG, "HaggaBasin", null), "HaggaBasin");
  assert.equal(sietchLabel(CFG, "HaggaBasin", 37), "Sietch Jacurutu");
  assert.equal(sietchLabel(CFG, "HaggaBasin", 5), "");
});

test("sietch history: the number of rings is bounded; the one recorded into longest ago goes first", async () => {
  const { createHistory } = await import("../src/map/history.js");
  const h = createHistory({ maxKeys: 2 });
  h.record("DeepDesert-1", [], 1);
  h.record("DeepDesert-2", [], 2);
  h.record("DeepDesert-1", [], 3);
  h.record("DeepDesert-3", [], 4);
  assert.equal(h.since("DeepDesert-2").length, 0);
  assert.equal(h.since("DeepDesert-1").length, 2);
  assert.equal(h.since("DeepDesert-3").length, 1);
});

// ---- review findings (PR 214) -----------------------------------------------------------------
test("sietch review H1: a map with one copy is asked for by its type key exactly, for data, stream and history, whatever the link says", async () => {
  assert.deepEqual(resolveStart(CFG, "DeepDesert"), { type: "DeepDesert", partition: null, notice: "" });
  assert.deepEqual(resolveStart(CFG, "DeepDesert-8"), { type: "DeepDesert", partition: null, notice: "" });
  assert.equal(apiMapKey("DeepDesert", null), "DeepDesert");
  const { createStore } = await import("../src/map/web/js/store.js");
  const cfg = { maps: [{ key: "DeepDesert", name: "The Deep Desert", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [], instances: { DeepDesert: [{ key: "DeepDesert-8", partition: 8, name: "Deep Desert 1", default: true }] } };
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith("/api/map/config")) return new Response(JSON.stringify(cfg), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ rows: [], frames: [] }), { status: 200, headers: { "content-type": "application/json", etag: "x" } });
  };
  class FakeSource { constructor(url) { asked.push(String(url)); this.close = () => {}; } addEventListener() {} }
  const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: () => 0 });
  try {
    await store.loadConfig();
    await store.openMap("DeepDesert", resolveStart(store.s.config, "DeepDesert-8").partition);
    await waitFor(() => asked.some((u) => u.includes("/history")));
    for (const route of ["data", "stream", "history"]) assert.ok(asked.includes(`/api/map/${route}?map=DeepDesert${route === "data" ? "&nodes=apart" : ""}`), `${route}: ${asked.join(", ")}`);
    assert.ok(!asked.some((u) => u.includes("DeepDesert-")), asked.join(", "));
  } finally { clearInterval(store.s.poll); clearInterval(store.s.framer); }
});

const field = (extra = {}) => ({ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5, ...extra });
const oneHagga = (pt) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: pt, ready: true }], objects: [] }) });
const fieldsOf = (snap) => snap.objects.filter((o) => o.k === "field").length;

test("sietch review M1: once a map has run two copies, untagged feed objects stay off while one restarts or the stream is down", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [field()] });
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 37, ready: true }], objects: [] }) }); // sietch 1 (the default) restarts: the stream shows one
  assert.equal(fieldsOf(viewer(hub, "HaggaBasin", 37).snap()), 0, "the other sietch does not get them for a moment");
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().untaggedHere, false);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().multi, true);
  hub.setConnected(false, "network"); // the stream is down and there is no partition list: nothing is known to be single
  hub.ingestFeed({ objects: [field()] });
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().untaggedHere, false);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().multi, true);
  // with the Console's list: two rows (alive or not, alive unknown) keep the map multi; a list of one makes it single again
  let rows = [{ partition: 1, name: null, alive: false }, { partition: 37, name: null, alive: false }];
  const listed = hubOf({ names: { rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => true } });
  listed.ingest(twoHagga());
  listed.ingestFeed({ objects: [field()] });
  listed.ingest(oneHagga(1));
  assert.equal(viewer(listed, "HaggaBasin", 1).snap().multi, true);
  assert.equal(viewer(listed, "HaggaBasin", 37).snap().untaggedHere, false);
  rows = [{ partition: 1, name: null, alive: true }];
  assert.equal(viewer(listed, "HaggaBasin", 1).snap().untaggedHere, true);
  assert.equal(fieldsOf(viewer(listed, "HaggaBasin", 1).snap()), 1);
  assert.equal(viewer(listed, "HaggaBasin", 1).snap().multi, false);
});

test("sietch review M1: the rule for untagged objects on a map with two copies is one switch: none (the operator's choice) or the default copy", () => {
  // the other setting of the switch: the default copy shows them, another copy does not
  const plain = hubOf({ untaggedOnMulti: "default" });
  plain.ingest(twoHagga());
  plain.ingestFeed({ objects: [field()] });
  assert.equal(fieldsOf(viewer(plain, "HaggaBasin", 1).snap()), 1);
  assert.equal(fieldsOf(viewer(plain, "HaggaBasin", 37).snap()), 0);
  const hub = hubOf(); // the service's own setting
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [field()] });
  for (const pt of [1, 37]) {
    assert.equal(fieldsOf(viewer(hub, "HaggaBasin", pt).snap()), 0, `sietch ${pt}`);
    assert.equal(viewer(hub, "HaggaBasin", pt).snap().untaggedHere, false);
  }
});

test("sietch review M2: a view of a copy that is not running gets no untagged objects; the page says so and goes to the default copy", () => {
  const hub = hubOf();
  hub.ingest(oneHagga(1));
  hub.ingestFeed({ objects: [field()] });
  assert.equal(fieldsOf(viewer(hub, "HaggaBasin", 1).snap()), 1);
  assert.equal(fieldsOf(viewer(hub, "HaggaBasin", 37).snap()), 0);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().untaggedHere, false);
  // the page: a pinned copy that left the list, even when one copy is left
  const left = [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Tabr", default: true }];
  assert.deepEqual(afterStop(left, 37), { partition: null, notice: "That sietch is not running now. Showing Sietch Tabr." });
  assert.equal(afterStop(left, 1), null);
  assert.equal(afterStop(left, null), null);
  assert.deepEqual(afterStop([], 37), { partition: null, notice: "That sietch is not running now." });
  // the held default copy is still on the list (marked not running): a page on it stays, and says once that it is not running
  const held = [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Tabr", default: true, running: false }, { key: "HaggaBasin-37", partition: 37, name: "Sietch Jacurutu", default: false }];
  assert.equal(afterStop(held, 1), null);
  assert.equal(sietchPage.heldNotice(held, 1, 1), "This sietch is not running now. Its live layers are empty until it is back.");
  assert.equal(sietchPage.heldNotice(held, null, 1), "This sietch is not running now. Its live layers are empty until it is back.");
  assert.equal(sietchPage.heldNotice(held, 37, 37), "");
});

test("sietch review M3: a map-type viewer keeps its default copy while that copy is briefly down, rather than switching to another world", () => {
  let t = 1_000_000;
  const hub = hubOf({ now: () => t, defaultGraceMs: 600_000 });
  hub.ingest(twoHagga());
  const typeOnly = viewer(hub, "HaggaBasin");
  assert.equal(typeOnly.snap().instance, 1);
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 37, ready: true }], objects: worms(0, 200) }) });
  t += 60_000;
  assert.equal(hub.defaultPartition("HaggaBasin"), 1);
  assert.equal(viewer(hub, "HaggaBasin").snap().objects.length, 0, "nothing live rather than sietch 37's worms");
  t += 600_001;
  assert.equal(hub.defaultPartition("HaggaBasin"), 37);
});

test("sietch review M4: with the Console's list, a stream partition the list does not have is not a copy; the mismatch is logged once", () => {
  const logged = [];
  const names = { rows: (type) => (type === "HaggaBasin" ? [{ partition: 1, name: "Sietch Tabr", alive: true }] : []), listed: () => true };
  const hub = hubOf({ names, log: (event, fields) => logged.push([event, fields]) });
  hub.ingest(twoHagga());
  hub.ingest(twoHagga());
  hub.tick(); hub.tick();
  assert.deepEqual(hub.instances("HaggaBasin").map((i) => i.partition), [1]);
  assert.equal(logged.filter(([e]) => e === "map.instance.not_listed").length, 1);
  // without a list (an older Console) the stream is believed
  const plain = hubOf();
  plain.ingest(twoHagga());
  assert.deepEqual(plain.instances("HaggaBasin").map((i) => i.partition), [1, 37]);
});

test("sietch review L4: names are unique, fallback numbers follow the Console's list and do not shift, and long names keep whole characters", () => {
  let rows = [{ partition: 1, name: "Sietch Tabr", alive: true }, { partition: 37, name: "Sietch Tabr", alive: true }];
  const listedNames = { rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => true };
  const hub = hubOf({ names: listedNames });
  hub.ingest(twoHagga());
  const names = hub.instances("HaggaBasin").map((i) => i.name);
  assert.equal(new Set(names).size, 2, names.join(" / "));
  rows = [{ partition: 1, name: "Hagga Basin 2", alive: true }, { partition: 37, name: null, alive: true }];
  assert.equal(new Set(hub.instances("HaggaBasin").map((i) => i.name)).size, 2);
  // numbered by the Console's list: sietch 37 keeps "Hagga Basin 3" when sietch 5 (listed, stopped) does not run
  rows = [{ partition: 1, name: null, alive: true }, { partition: 5, name: null, alive: false }, { partition: 37, name: null, alive: true }];
  assert.deepEqual(hub.instances("HaggaBasin").map((i) => i.name), ["Hagga Basin 1", "Hagga Basin 3"]);
  const long = usableName("\u{1F3DC}".repeat(60));
  assert.equal(Array.from(long).length, 48);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(long), "no half of a character at the end");
});

test("sietch review L5: a partition answer without a rows list is logged once and keeps the last list", async () => {
  const logged = [];
  let answer = { rows: [{ map: "HaggaBasin", partition_id: 1, name: "Sietch Tabr", alive: true }] };
  const names = createInstanceNames({ client: { getJson: async () => answer }, timers: noTimers, log: (e) => logged.push(e) });
  await names.refresh();
  answer = { nothing: true };
  await names.refresh();
  await names.refresh();
  assert.equal(names.rows("HaggaBasin").length, 1);
  assert.equal(logged.filter((e) => e === "map.partitions.unexpected").length, 1);
  assert.equal(names.listed(), true);
});

test("sietch review L6: a server with one copy per map and the Console's list shows no choice and keeps every live layer", () => {
  const names = { rows: (type) => (type === "HaggaBasin" ? [{ partition: 1, name: "Sietch Tabr", alive: true }] : []), listed: () => true };
  const hub = hubOf({ names });
  hub.ingest(oneHagga(1));
  hub.ingestFeed({ objects: [field()] });
  const s = viewer(hub, "HaggaBasin").snap();
  assert.equal(s.instances.length, 1);
  assert.equal(s.untaggedHere, true);
  assert.equal(fieldsOf(s), 1);
});

test("sietch review L8: a feed tag that names no running copy is logged once", () => {
  const logged = [];
  const hub = hubOf({ log: (event) => logged.push(event) });
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [field({ pt: 99 })] });
  hub.ingestFeed({ objects: [field({ pt: 99 })] });
  assert.equal(logged.filter((e) => e === "map.feed.pt_unknown").length, 1);
  assert.equal(fieldsOf(viewer(hub, "HaggaBasin", 1).snap()), 0);
});

test("sietch rule: the default copy shows one line that live things may be from another sietch; another copy says they are not available per sietch", () => {
  const { feedNotes, FEED_STALE, MAY_BE_OTHER_SIETCH, NOT_PER_SIETCH, RESOURCES_NOT_PER_SIETCH } = sietchPage;
  assert.equal(MAY_BE_OTHER_SIETCH, "Live spice, ships, worms and harvest status may be from a different sietch.");
  const base = { untaggedHere: true, multi: true, feedLayers: true };
  assert.deepEqual(feedNotes({ ...base, resourcesHere: "from-one-sietch" }), { live: MAY_BE_OTHER_SIETCH, resources: null }, "both apply: the line is said once");
  assert.deepEqual(feedNotes(base), { live: MAY_BE_OTHER_SIETCH, resources: null }, "only the live layers");
  assert.deepEqual(feedNotes({ ...base, multi: false, resourcesHere: "from-one-sietch" }), { live: MAY_BE_OTHER_SIETCH, resources: null }, "only the harvest state");
  assert.deepEqual(feedNotes({ ...base, feedLayers: false, resourcesHere: "from-one-sietch" }), { live: MAY_BE_OTHER_SIETCH, resources: null });
  assert.deepEqual(feedNotes({ ...base, feedStale: true, resourcesHere: "from-one-sietch" }), { live: FEED_STALE, resources: MAY_BE_OTHER_SIETCH }, "paused layers keep their own line; the harvest state still says it may differ");
  assert.deepEqual(feedNotes({ ...base, untaggedHere: false, resourcesHere: "not-per-sietch" }), { live: NOT_PER_SIETCH, resources: RESOURCES_NOT_PER_SIETCH });
  assert.deepEqual(feedNotes({ ...base, multi: false, resourcesHere: null }), { live: null, resources: null }, "one copy: no line");
  assert.deepEqual(feedNotes({ ...base, feedLayers: false, resourcesHere: null }), { live: null, resources: null }, "no feed layers on this server: no line");
  assert.doesNotMatch(NOT_PER_SIETCH + RESOURCES_NOT_PER_SIETCH, /\bfeed\b/i, "a player is not told about the feed");
});

// ---- the delta review (91a3818..2a7494b) -----------------------------------------------------------
test("sietch delta N1: a one-copy map whose partition id changes (8, then 84) switches at once, stays single and carries no note", () => {
  let t = 1_000_000;
  const hub = hubOf({ now: () => t, defaultGraceMs: 600_000 });
  hub.ingest(oneHagga(8));
  hub.ingestFeed({ objects: [field()] });
  assert.equal(viewer(hub, "HaggaBasin").snap().instance, 8);
  t += 30_000;
  hub.ingest(oneHagga(84));
  const s = viewer(hub, "HaggaBasin").snap();
  assert.equal(s.instance, 84, "no ten-minute hold on a map that never ran two copies");
  assert.equal(s.multi, false);
  assert.equal(s.untaggedHere, true);
  assert.equal(fieldsOf(s), 1);
  assert.deepEqual(hub.instances("HaggaBasin").map((i) => i.partition), [84]);
  assert.equal(hub.singleInstance("HaggaBasin"), true);
});

test("sietch delta N2: a one-copy map whose stream drops shows the whole map, not a held copy, and the page says nothing is down", () => {
  const hub = hubOf();
  hub.ingest(oneHagga(1));
  assert.equal(viewer(hub, "HaggaBasin").snap().instance, 1);
  hub.setConnected(false, "network");
  assert.equal(hub.defaultPartition("HaggaBasin"), null);
  assert.deepEqual(hub.instances("HaggaBasin"), []);
  assert.equal(sietchPage.heldNotice([], null, 1), "", "an empty list is not 'not running'");
});

test("sietch delta N3: while the default copy is held, the other copy stays on the list and its link opens it", () => {
  let t = 1_000_000;
  const hub = hubOf({ now: () => t, defaultGraceMs: 600_000 });
  hub.ingest(twoHagga());
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 37, ready: true }], objects: worms(0, 200) }) });
  t += 60_000;
  const list = hub.instances("HaggaBasin");
  assert.deepEqual(list.map((i) => [i.partition, i.default, i.running]), [[1, true, false], [37, false, undefined]]);
  assert.equal(hub.knows("HaggaBasin", 1), true);
  assert.equal(hub.knows("HaggaBasin", 37), true);
  const cfg = { maps: [{ key: "HaggaBasin" }], instances: { HaggaBasin: list } };
  assert.equal(resolveStart(cfg, "HaggaBasin-37").partition, 37, "the running copy is reachable by its link");
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().objects.filter((o) => o.k === "worm").length, 9);
  t += 600_001;
  assert.deepEqual(hub.instances("HaggaBasin").map((i) => [i.partition, i.running]), [[37, undefined]], "after the grace time the held copy leaves the list");
});

test("sietch delta N4: the from-one-sietch word is in the data's entity tag, so a 304 never keeps a stale note", async (t) => {
  const client = { getJson: async (path) => (path === "/api/map/poi" ? { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] } : { rows: [] }) };
  const copy = { rows: [{ i: "n1", t: "ore", s: "IronOre", x: 20, y: 20, z: 0, sp: 1 }], omitted: 0 };
  const resources = { due: () => false, ensure: async () => {}, peek: () => ({ state: "live", copy }), inspect: () => ({ state: "live" }) };
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]), resources });
  let multi = false;
  const hub = { knows: () => true, defaultPartition: () => 1, untaggedOn: () => true, singleInstance: () => !multi, instances: () => [], status: () => ({}), subscribe: () => () => {}, history: () => [], historySpan: () => 0 };
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: { kinds: [] }, publicTypes: ["ore"], pushHz: 10, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 20, maxViewersPerIp: 20, clientIpHeader: "" };
  const app = createMapApp({ config, hub, store });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/api/map/data?map=HaggaBasin`;
  const first = await fetch(url, { headers: { "accept-encoding": "identity" } });
  const tag1 = first.headers.get("etag");
  assert.equal((await first.json()).resourcesHere, undefined, "one copy: no note");
  multi = true; // a second copy starts; the default copy's own data did not change
  const second = await fetch(url, { headers: { "accept-encoding": "identity", "if-none-match": tag1 } });
  assert.equal(second.status, 200, "not a 304: the answer now carries the note");
  const tag2 = second.headers.get("etag");
  assert.notEqual(tag2, tag1);
  assert.equal((await second.json()).resourcesHere, "from-one-sietch");
  multi = false;
  const third = await fetch(url, { headers: { "accept-encoding": "identity", "if-none-match": tag2 } });
  assert.equal(third.status, 200, "and back: the note goes");
  assert.equal((await third.json()).resourcesHere, undefined);
});

test("sietch delta N5: one empty partition answer after a list of copies is not believed; a second one is", async () => {
  let rows = [{ map: "HaggaBasin", partition_id: 1, name: "Sietch Tabr", alive: true }, { map: "HaggaBasin", partition_id: 37, name: "Sietch Jacurutu", alive: true }];
  const names = createInstanceNames({ client: { getJson: async () => ({ rows }) }, timers: noTimers });
  await names.refresh();
  assert.equal(names.rows("HaggaBasin").length, 2);
  rows = [];
  await names.refresh();
  assert.equal(names.listed(), true);
  assert.equal(names.rows("HaggaBasin").length, 2, "kept after one empty answer");
  await names.refresh();
  assert.equal(names.listed(), false, "two empty answers in a row: no list");
});

test("sietch delta N6: the data cache is bounded and keeps the slots asked for most recently", async (t) => {
  const client = { getJson: async () => ({ rows: [] }) };
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]) });
  const hub = { knows: () => true, defaultPartition: () => null, untaggedOn: () => true, singleInstance: () => true, instances: () => [], status: () => ({}), subscribe: () => () => {}, history: () => [], historySpan: () => 0 };
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: { kinds: [] }, publicTypes: ["ore"], pushHz: 10, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 20, maxViewersPerIp: 20, clientIpHeader: "" };
  const app = createMapApp({ config, hub, store, dataCacheSlots: 2 });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const get = (map) => fetch(`http://127.0.0.1:${server.address().port}/api/map/data?map=${map}`, { headers: { "accept-encoding": "identity" } }).then((r) => r.text());
  await get("HaggaBasin");
  await get("DeepDesert");
  await get("HaggaBasin"); // used again: now the newest
  await get("PolarCap");
  const slots = app.locals.kynesDataCache();
  assert.equal(slots.length, 2);
  assert.ok(slots.some((k) => k.startsWith("HaggaBasin|")) && slots.some((k) => k.startsWith("PolarCap|")), slots.join(", "));
  // the real bound covers every legitimate slot: 3 maps x (8 copies + the type key) x (full, area)
  const big = createMapApp({ config, hub, store });
  assert.ok(big.locals.kynesDataCache && 3 * (8 + 1) * 2 <= 64);
});

test("sietch delta N7 and N8: the not-listed log is bounded, and a feed message works out the running copies once", () => {
  let lookups = 0;
  const rows = [{ partition: 1, name: null, alive: true }];
  const hub = hubOf({ names: { rows: (type) => { if (type === "HaggaBasin") lookups += 1; return type === "HaggaBasin" ? rows : []; }, listed: () => true }, log: () => {} });
  hub.ingest(twoHagga());
  const objects = Array.from({ length: 50 }, (_, n) => field({ i: `field:${n},1`, pt: 1 }));
  lookups = 0;
  hub.ingestFeed({ objects });
  assert.ok(lookups < 10, `the running copies of a map were worked out ${lookups} times for 50 tagged objects`);
  const logged = [];
  const capped = hubOf({ names: { rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => true }, log: (event) => logged.push(event) });
  capped.ingest({ event: "snap", data: JSON.stringify({ sources: Array.from({ length: 300 }, (_, n) => ({ map: "Survival_1", partition: n + 2, ready: true })), objects: [] }) });
  capped.instances("HaggaBasin");
  const n = logged.filter((e) => e === "map.instance.not_listed").length;
  assert.ok(n > 0 && n <= 256, `${n} not-listed lines`);
});

test("sietch review M3: a map-type view whose copy changed says so once on the page", () => {
  const list = [{ partition: 37, name: "Sietch Jacurutu", default: true }];
  assert.equal(sietchPage.defaultMovedNotice(list, null, 1, 37), "Now showing Sietch Jacurutu: the sietch shown before is not running.");
  const back = [{ partition: 1, name: "Sietch Tabr", default: true }, { partition: 37, name: "Sietch Jacurutu", default: false }];
  assert.equal(sietchPage.defaultMovedNotice(back, null, 37, 1), "Now showing Sietch Tabr.", "the other one still runs: nothing is said to be 'again'");
  assert.equal(sietchPage.defaultMovedNotice(back, 37, 1, 37), "", "a view that names its copy moves only when asked");
  assert.equal(sietchPage.defaultMovedNotice(back, null, 1, 1), "");
});

// ---- a link to a sietch that has stopped (#217) --------------------------------------------------------------------------------------------
// The sietch list a page reads may be a few minutes old (a proxy cache, a tab left open), so a link can name a copy that has just stopped. The server
// refuses that copy with a 400 (data and stream); the page used to stay on an empty map. It now says so and shows the map's default sietch.
test("sietch #217: afterRefused goes back to the type key with the notice that names the default sietch", () => {
  const list = [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Tabr", default: true }, { key: "HaggaBasin-37", partition: 37, name: "Sietch Jacurutu", default: false }];
  assert.deepEqual(sietchPage.afterRefused(list), { partition: null, notice: "That sietch is not running now. Showing Sietch Tabr." });
  assert.deepEqual(sietchPage.afterRefused([]), { partition: null, notice: "That sietch is not running now." });
  assert.deepEqual(sietchPage.afterRefused(undefined), { partition: null, notice: "That sietch is not running now." });
});

test("sietch #217: the store says so once when the data request for a named copy is refused with a 400, and never for a map-type view or another status", async () => {
  const { createStore } = await import("../src/map/web/js/store.js");
  const cfg = { maps: [{ key: "HaggaBasin", name: "Hagga Basin", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [], instances: { HaggaBasin: [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Tabr", default: true }, { key: "HaggaBasin-37", partition: 37, name: "Sietch Jacurutu", default: false }, { key: "HaggaBasin-38", partition: 38, name: "Sietch Gone", default: false }] } };
  const asked = [];
  let dataStatus = 400;
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith("/api/map/config")) return new Response(JSON.stringify(cfg), { status: 200, headers: { "content-type": "application/json" } });
    if (String(url).includes("/api/map/data")) return dataStatus === 200 ? new Response(JSON.stringify({ rows: [] }), { status: 200, headers: { "content-type": "application/json", etag: "x" } }) : new Response(JSON.stringify({ error: "unknown map" }), { status: dataStatus, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ frames: [] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  class FakeSource { constructor(url) { asked.push(String(url)); this.close = () => {}; } addEventListener() {} }
  const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: () => 0 });
  const refused = [];
  store.on("refused", (s) => refused.push([s.mapKey, s.instance]));
  const settle = async (n) => { await waitFor(() => asked.filter((u) => u.includes("/api/map/history")).length >= n); await new Promise((r) => setTimeout(r, 30)); };
  try {
    await store.loadConfig();
    await store.openMap("HaggaBasin", 38);
    await settle(1);
    assert.deepEqual(refused, [["HaggaBasin", 38]], "a 400 for the named copy is reported, once");
    await store.openMap("HaggaBasin", null); // the map's default copy: a refusal there is not about a stopped copy
    await settle(2);
    assert.equal(refused.length, 1, "no report for a map-type view");
    dataStatus = 500;
    await store.openMap("HaggaBasin", 38);
    await settle(3);
    assert.equal(refused.length, 1, "no report for a server error: the copy may be fine");
  } finally { clearInterval(store.s.poll); clearInterval(store.s.framer); }
});

test("sietch #217: the browser check exists, makes the stale list in the page, and fails without the notice, the default sietch or a good link left alone", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/map-sietch-stopped-check.py", import.meta.url), "utf8");
  assert.match(src, /HaggaBasin-38/);
  assert.match(src, /\*\*\/api\/map\/config/, "the page's own config request is answered with a stale list");
  assert.match(src, /no notice that the sietch is not running/);
  assert.match(src, /does not show the default sietch/);
  assert.match(src, /the page stays on an empty map/);
  assert.match(src, /a link to a running sietch got the not-running notice/);
  assert.match(readFileSync(new URL("../scripts/README.md", import.meta.url), "utf8"), /map-sietch-stopped-check\.py/);
});

// ---- on the Hagga Basin the default is the first sietch by name (operator, 2026-12-28); with two copies, feed data naming none is on neither ------
const named = (a, b) => ({ rows: (type) => (type === "HaggaBasin" ? [{ partition: 1, name: a, alive: true }, { partition: 37, name: b, alive: true }] : []), listed: () => true });
const oneField = { objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5 }] };
const fieldsIn = (snap) => snap.objects.filter((o) => o.k === "field").length;

test("sietch default by name: with no operator's choice a map-type view shows the first sietch A to Z, and the feed's unnamed fields are on neither", () => {
  let t = 1_000_000;
  const hub = hubOf({ names: named("Sietch Tabr", "Sietch Jacurutu"), now: () => t });
  hub.ingest(twoHagga());
  hub.ingestFeed(oneField);
  assert.equal(hub.defaultPartition("HaggaBasin"), 37, "Jacurutu is before Tabr");
  assert.deepEqual(hub.instances("HaggaBasin").map((i) => [i.partition, i.default]), [[1, false], [37, true]]);
  const typeOnly = viewer(hub, "HaggaBasin").snap();
  assert.equal(typeOnly.instance, 37);
  assert.equal(fieldsIn(typeOnly), 0, "the feed does not say whose field it is");
  assert.equal(typeOnly.untaggedHere, false, "and the page says so");
  assert.equal(fieldsIn(viewer(hub, "HaggaBasin", 1).snap()), 0);
  hub.tick();
  assert.deepEqual(hub.history("HaggaBasin", 0), hub.history("HaggaBasin-37", 0), "the type key's history is the shown sietch's");
});

test("sietch default by name: KYNES_DEFAULT_INSTANCE still wins, whatever the names", () => {
  const hub = hubOf({ names: named("Sietch Tabr", "Sietch Jacurutu"), defaultInstances: { HaggaBasin: 1 } });
  hub.ingest(twoHagga());
  assert.equal(hub.defaultPartition("HaggaBasin"), 1);
  assert.equal(viewer(hub, "HaggaBasin").snap().instance, 1);
  const other = hubOf({ names: named("Sietch Jacurutu", "Sietch Tabr"), defaultInstances: { HaggaBasin: 37 } });
  other.ingest(twoHagga());
  assert.equal(other.defaultPartition("HaggaBasin"), 37);
});

// The name order is the Hagga Basin's alone: the Deep Desert's copies are "PvE" and "PvP", and a link that names the map only opened the lower
// partition before the one Map list. Nobody asked for that to change.
test("sietch default by name: the other maps still open on their lowest running partition", () => {
  const rows = [{ partition: 8, name: "PvP", alive: true }, { partition: 87, name: "PvE", alive: true }];
  const hub = hubOf({ names: { rows: (type) => (type === "DeepDesert" ? rows : []), listed: () => true } });
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "DeepDesert_1", partition: 8, ready: true }, { map: "DeepDesert_1", partition: 87, ready: true }], objects: [] }) });
  assert.equal(hub.defaultPartition("DeepDesert"), 8);
});

test("sietch default by name: case is ignored, numbers count as numbers, and copies with no name keep partition order", () => {
  // by code points "Beta" would come before "alpha": only a comparison that ignores case puts alpha first (#345)
  const lower = hubOf({ names: named("Beta", "alpha") });
  lower.ingest(twoHagga());
  assert.equal(lower.defaultPartition("HaggaBasin"), 37);
  // the same name in two cases is a tie, broken by partition: a comparison that sees case would put the lower case one first
  const same = hubOf({ names: named("Sietch", "sietch") });
  same.ingest(twoHagga());
  assert.equal(same.defaultPartition("HaggaBasin"), 1);
  const numbered = hubOf({ names: named("Sietch 10", "Sietch 9") });
  numbered.ingest(twoHagga());
  assert.equal(numbered.defaultPartition("HaggaBasin"), 37);
  const unnamed = hubOf();
  unnamed.ingest(twoHagga());
  assert.equal(unnamed.defaultPartition("HaggaBasin"), 1);
});

test("sietch default by name: the shown default is held while it is down", () => {
  let t = 1_000_000;
  const rows = [{ partition: 1, name: "Sietch Tabr", alive: true }, { partition: 37, name: "Sietch Jacurutu", alive: true }];
  const hub = hubOf({ names: { rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => true }, now: () => t, defaultGraceMs: 600_000 });
  hub.ingest(twoHagga());
  assert.equal(hub.defaultPartition("HaggaBasin"), 37);
  rows[1].alive = false;
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true }], objects: [] }) });
  t += 60_000;
  assert.equal(hub.defaultPartition("HaggaBasin"), 37, "held");
  t += 600_000;
  assert.equal(hub.defaultPartition("HaggaBasin"), 1, "then the one that runs");
});

test("sietch default by name: an open map-type view is sent the new sietch when only the names change (the list arrives, a rename)", () => {
  let rows = [];
  const hub = hubOf({ names: { rows: (type) => (type === "HaggaBasin" ? rows : []), listed: () => rows.length > 0 } });
  hub.ingest(twoHagga());
  const typeOnly = viewer(hub, "HaggaBasin");
  const picked = viewer(hub, "HaggaBasin", 1);
  hub.tick();
  assert.equal(typeOnly.snap().instance, 1, "no names yet: the lowest partition");
  rows = named("Sietch Tabr", "Sietch Jacurutu").rows("HaggaBasin");
  typeOnly.sent.length = 0; picked.sent.length = 0;
  hub.tick();
  assert.equal(typeOnly.snap()?.instance, 37);
  assert.deepEqual(ids(typeOnly.snap()), worms(1, 200).map((o) => o.i));
  assert.equal(picked.snap().instance, 1, "a view that names its sietch stays on it (its list gets the names)");
  typeOnly.sent.length = 0;
  hub.tick();
  assert.equal(typeOnly.snap(), undefined, "and it is sent once");
});

test("sietch default by name: the Deep Desert is labelled as the reference map labels it", async () => {
  const { MAPS } = await import("../src/map/catalog.js");
  assert.equal(MAPS.DeepDesert.label, "Deep Desert");
});

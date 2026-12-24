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

test("sietch hub: feed objects without a sietch tag are drawn on the default sietch only while a map has two (from one sietch, not named yet)", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5 }] });
  const def = viewer(hub, "HaggaBasin", 1).snap();
  assert.equal(def.objects.filter((o) => o.k === "field").length, 1, "the default sietch shows them");
  assert.equal(def.untaggedHere, true);
  assert.equal(def.multi, true, "and the page notes they are from one sietch, not named yet");
  assert.equal(viewer(hub, "HaggaBasin").snap().objects.filter((o) => o.k === "field").length, 1, "a map-type view is the default sietch");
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

test("sietch hub: a feed object that carries its sietch (pt) is drawn on that sietch only, ready for the feed's tag", () => {
  const hub = hubOf();
  hub.ingest(twoHagga());
  hub.ingestFeed({ objects: [{ i: "field:1,1", k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "pre", e: 0, f: 0.5, pt: 37 }, { i: "field:2,2", k: "field", c: "large", map: "HaggaBasin", x: 6, y: 6, st: "pre", e: 0, f: 0.5, pt: "37x" }] });
  // sietch 1 (the default) shows only the object whose tag is not a partition (it counts as untagged), sietch 37 only its own
  assert.deepEqual(viewer(hub, "HaggaBasin", 1).snap().objects.filter((o) => o.k === "field").map((o) => o.i), ["f:field:2,2"]);
  assert.deepEqual(viewer(hub, "HaggaBasin", 37).snap().objects.filter((o) => o.k === "field").map((o) => o.i), ["f:field:1,1"]);
});

test("sietch hub: a storm-spawn request without a sietch is told on the default sietch only while a map has two; one with its sietch is told there only", () => {
  const t = 2_000_000_000_000;
  const hub = hubOf({ now: () => t });
  hub.ingest(twoHagga());
  hub.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 60 });
  assert.equal(viewer(hub, "HaggaBasin", 1).snap().stormSpawn, t - 60_000);
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().stormSpawn, null);
  hub.ingestStormSpawn({ map: "HaggaBasin", at: t / 1000 - 30, pt: 37 });
  assert.equal(viewer(hub, "HaggaBasin", 37).snap().stormSpawn, t - 30_000);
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
  assert.deepEqual(cfg.instances.HaggaBasin.map((i) => [i.key, i.name, i.default]), [["HaggaBasin-1", "Sietch Tabr", true], ["HaggaBasin-37", "Sietch Jacurutu", false]]);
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
  assert.deepEqual(await rowsOf("HaggaBasin"), s1); // the type key is the default sietch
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
    : { rows: [{ id: "a1", type: "spice_active", subtype: "large", x: 1, y: 1, partition_id: 1 }, { id: "a2", type: "spice_active", subtype: "large", x: 2, y: 2, partition_id: 37 }, { id: "a3", type: "spice_active", subtype: "large", x: 3, y: 3, partition_id: null }] }) };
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
    for (const route of ["data", "stream", "history"]) assert.ok(asked.includes(`/api/map/${route}?map=DeepDesert`), `${route}: ${asked.join(", ")}`);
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

test("sietch review M1: the rule for untagged objects on a map with two copies is one switch: the default copy (the operator's choice) or none", () => {
  assert.equal(hubModule.UNTAGGED_ON_MULTI, "default");
  const hub = hubOf({ untaggedOnMulti: "none" });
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

test("sietch rule (operator, 2026-12-24): the page notes the default copy's feed layers as from one sietch, not named yet; the other copies as not available per sietch", async () => {
  assert.match(sietchPage.FROM_ONE_SIETCH, /from one sietch, not named yet/);
  assert.match(sietchPage.RESOURCES_FROM_ONE_SIETCH, /from one sietch, not named yet/);
  assert.match(sietchPage.NOT_PER_SIETCH, /not available per sietch yet/);
  const fs = await import("node:fs");
  const panels = fs.readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  assert.match(panels, /fromOneSietch\(\)\) liveGrp\.append\(h\("p", \{ class: "grp-note" \}, FROM_ONE_SIETCH\)\)/, "a visible line under Live layers, not a blocking notice");
  assert.match(panels, /s\.resourcesHere === "from-one-sietch"\) grp\.append\(h\("p", \{ class: "grp-note" \}, RESOURCES_FROM_ONE_SIETCH\)\)/);
});

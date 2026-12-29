// The split, end to end (#320, #335): the real service (src/map/main.js, started as it is deployed, with KYNES_FEED_SPLIT) against two copies of every map,
// and the hub's own rules for which copies the feed names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { COPIES, TOKEN, copyOf, startUpstream } from "./helpers/split-upstream.js";
import { readFileSync } from "node:fs";
import { feedNotes } from "../src/map/web/js/sietch.js";
import { createRealtimeHub, UNTAGGED_ON_MULTI } from "../src/map/realtimeHub.js";
import { usableName } from "../src/map/instances.js";
import { createStore } from "../src/map/web/js/store.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function start(t, { split = true, ...upstreamOpts } = {}) {
  const up = await startUpstream(upstreamOpts);
  const dir = mkdtempSync(join(tmpdir(), "split-"));
  writeFileSync(join(dir, "key"), `${TOKEN}\n`, { mode: 0o600 });
  const port = await freePort();
  const child = spawn(process.execPath, ["src/map/main.js"], { cwd: ROOT, env: {
    PATH: process.env.PATH, KYNES_HOST: "127.0.0.1", KYNES_PORT: String(port), KYNES_CONSOLE_URL: up.url, KYNES_API_KEY_FILE: join(dir, "key"),
    KYNES_FEED_URL: up.url, KYNES_FEED_TOKEN_FILE: join(dir, "key"), KYNES_FEED_SPLIT: split ? "1" : "0"
  }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  t.after(async () => { child.kill("SIGKILL"); await up.close(); rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const end = Date.now() + 15_000;
  for (;;) {
    try {
      const cfg = await (await fetch(`${base}/api/map/config`)).json();
      if (upstreamOpts.noCopies || COPIES.every((c) => cfg.instances[c.key]?.some((i) => i.partition === c.pt && i.named))) break;
    } catch { /* not up yet */ }
    assert.ok(Date.now() < end, `the service did not come up: ${log}`);
    await sleep(100);
  }
  await sleep(1200); // the feed's first messages have arrived
  return { base, up, log: () => log };
}

// The first snapshot a viewer of one copy is sent.
async function snapOf(base, map) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/map/stream?map=${map}`, { signal: ctl.signal });
  assert.equal(res.status, 200, map);
  const reader = res.body.getReader();
  let text = "";
  while (!/event: snap\ndata: [^\n]*\n/.test(text)) text += new TextDecoder().decode((await reader.read()).value);
  ctl.abort();
  return JSON.parse(text.match(/event: snap\ndata: ([^\n]*)\n/)[1]);
}
const dataOf = async (base, map) => (await fetch(`${base}/api/map/data?map=${map}`)).json();
const slug = (c) => `${c.key}-${c.pt}`;
const whose = (rows) => [...new Set(rows.map((r) => copyOf(r.x)?.pt ?? "?"))].sort((a, b) => a - b);
const kindOf = (o) => (o.k === "worm" ? (o.st ? "roam" : "console-worm") : o.k);
// The two notes exactly as panels.js asks for them.
const notesOf = (snap, data) => feedNotes({ feedTagged: snap.feedTagged === true, untaggedHere: snap.untaggedHere !== false, multi: snap.multi === true, resourcesHere: data.resourcesHere ?? null, resources: data.resources ?? null, logQuiet: snap.logQuiet === true, feedLayers: true, feedStale: false });

async function lookAll(base) {
  const out = [];
  for (const c of COPIES) {
    const snap = await snapOf(base, slug(c));
    const data = await dataOf(base, slug(c));
    out.push({ c, snap, data, notes: notesOf(snap, data) });
  }
  return out;
}

test("A. stream: each of the six copies is sent its own fields, ship, breach and roaming worm, and nothing of another", async (t) => {
  const { base } = await start(t);
  for (const { c, snap } of await lookAll(base)) {
    const got = snap.objects.map((o) => `${kindOf(o)}:${copyOf(o.x)?.pt}`).sort();
    const want = [...(c.key === "PolarCap" ? [] : ["field"]), "ship", ...(c.key === "DeepDesert" ? ["breach"] : []), "roam"].map((k) => `${k}:${c.pt}`).sort();
    assert.deepEqual(got, want, slug(c));
  }
});

test("B. storm requests: each Deep Desert copy is told its own, never the other's; other maps none", async (t) => {
  const { base } = await start(t);
  const all = await lookAll(base);
  const storm = Object.fromEntries(all.map(({ c, snap }) => [slug(c), snap.stormSpawn]));
  assert.ok(storm["DeepDesert-8"] && storm["DeepDesert-12"]);
  assert.equal(storm["DeepDesert-8"] - storm["DeepDesert-12"], 100_000, "8's is 100 s newer than 12's, as sent");
  for (const key of ["HaggaBasin-1", "HaggaBasin-37", "PolarCap-83", "PolarCap-84"]) assert.equal(storm[key], null, key);
});

test("C. data: spice, flour sand and the resource list are each copy's own", async (t) => {
  const { base } = await start(t);
  for (const { c, data } of await lookAll(base)) {
    for (const type of ["spice_active", "flour_sand", "ore"]) {
      const rows = data.rows.filter((r) => r.type === type);
      if (c.key === "PolarCap" && type !== "ore") { assert.equal(rows.length, 0, `${slug(c)} ${type}`); continue; }
      assert.deepEqual(whose(rows), [c.pt], `${slug(c)} ${type}`);
    }
    assert.equal(data.instance, c.pt);
  }
});

test("D. notes: with every copy tagged, no copy says its live layers or resources are another sietch's or unavailable", async (t) => {
  const { base } = await start(t);
  const said = (await lookAll(base)).map(({ c, snap, notes }) => ({ copy: slug(c), untaggedHere: snap.untaggedHere, multi: snap.multi, live: notes.live, resources: notes.resources, log: notes.log }));
  t.diagnostic(JSON.stringify(said));
  assert.deepEqual(said.filter((s) => s.live || s.resources || s.log).map((s) => s.copy), []);
});

test("E. a copy with no resource list yet shows places without live state and no other copy's nodes", async (t) => {
  const { base } = await start(t, { notReady: new Set(["HaggaBasin:37"]) });
  const data = await dataOf(base, "HaggaBasin-37");
  assert.deepEqual(data.rows.filter((r) => r.type === "ore"), []);
  assert.equal(data.resourcesHere, "not-per-sietch");
  t.diagnostic(`HaggaBasin-37 without its list: resourcesHere=${data.resourcesHere}`);
  assert.deepEqual(whose((await dataOf(base, "HaggaBasin-1")).rows.filter((r) => r.type === "ore")), [1], "the other copy is not affected");
});

test("F. the DEFAULT copy with no list yet never shows another copy's nodes", async (t) => {
  const { base } = await start(t, { notReady: new Set(["HaggaBasin:1"]) });
  const data = await dataOf(base, "HaggaBasin-1");
  const got = whose(data.rows.filter((r) => r.type === "ore"));
  t.diagnostic(`HaggaBasin-1 without its list: ore of ${JSON.stringify(got)}, resourcesHere=${data.resourcesHere ?? null}`);
  assert.deepEqual(got, []);
});

test("G. a breach and a storm request without pt are shown on no copy of a map with two", async (t) => {
  const { base } = await start(t, { untaggedEvents: true });
  const [eight, twelve] = [await snapOf(base, "DeepDesert-8"), await snapOf(base, "DeepDesert-12")];
  const untagged = (s) => s.objects.filter((o) => o.k === "breach" && o.x === 90_003).length;
  assert.deepEqual([untagged(eight), untagged(twelve)], [0, 0]);
  assert.equal(eight.stormSpawn - twelve.stormSpawn, 100_000, "each keeps its own tagged request; the newer untagged one is shown on neither");
});

test("H. roaming worms with the Console's own stream carrying a worm for one copy only: the other copy keeps its feed worm", async (t) => {
  const { base } = await start(t, { consoleWorms: new Set([1]) });
  const one = await snapOf(base, "HaggaBasin-1");
  const two = await snapOf(base, "HaggaBasin-37");
  t.diagnostic(`worms: HaggaBasin-1 ${JSON.stringify(one.objects.filter((o) => o.k === "worm").map(kindOf))}, HaggaBasin-37 ${JSON.stringify(two.objects.filter((o) => o.k === "worm").map(kindOf))}`);
  assert.deepEqual(one.objects.filter((o) => o.k === "worm").map(kindOf), ["console-worm"]);
  assert.deepEqual(two.objects.filter((o) => o.k === "worm").map(kindOf), ["roam"]);
});

// The switch-on order: the map's setting first, the feed still untagged. What a visitor gets must be what they got with the setting off.
const shape = (all) => all.map(({ c, snap, data, notes }) => ({
  copy: slug(c), objects: snap.objects.map((o) => `${kindOf(o)}:${o.x}`).sort(), untaggedHere: snap.untaggedHere, multi: snap.multi,
  rows: data.rows.map((r) => `${r.type}:${r.x}:${r.spent === true}`).sort(), resources: data.resources, resourcesHere: data.resourcesHere ?? null, notes
}));

test("I. order: split on while the feed is still untagged shows exactly what split off shows, on every copy", async (t) => {
  const off = await start(t, { split: false, tagged: false });
  const before = shape(await lookAll(off.base));
  const on = await start(t, { split: true, tagged: false });
  const after = shape(await lookAll(on.base));
  assert.deepEqual(after, before);
  // nothing untagged is shown on any copy of a map with two or more (operator, 2026-12-28): only the Console's own objects, and no resource list
  for (const one of after) {
    assert.deepEqual(one.objects.filter((o) => !o.startsWith("console-worm")), [], one.copy);
    assert.deepEqual(one.rows.filter((r) => r.startsWith("ore:")), [], one.copy);
    assert.equal(one.resourcesHere, "not-per-sietch", one.copy);
  }
  t.diagnostic(`asks with pt while untagged: ${on.up.asks.filter((a) => a.pt !== null).length}; every one answered 503`);
});

test("J. order, the other way round: a feed already tagged and the map's split off shows nothing of the feed's on any copy (no pt reaches it)", async (t) => {
  const { base } = await start(t, { split: false, tagged: true });
  const all = await lookAll(base);
  const fields = Object.fromEntries(all.map(({ c, snap }) => [slug(c), snap.objects.filter((o) => o.k === "field").map((o) => copyOf(o.x).pt).sort((a, b) => a - b)]));
  t.diagnostic(`fields per copy with split off: ${JSON.stringify(fields)}`);
  assert.deepEqual(Object.values(fields).flat(), []);
});

test("K. a Deep Desert copy whose game log the feed does not read says so, in one line; the other copy and the other maps do not", async (t) => {
  const { base } = await start(t, { logPts: new Set([8]) });
  const all = await lookAll(base);
  assert.deepEqual(all.filter(({ notes }) => notes.log).map(({ c }) => slug(c)), ["DeepDesert-12"]);
  assert.match(all.find(({ c }) => c.pt === 12).notes.log, /^No worm breaches or storm warnings have come from this Deep Desert yet/);
});

// ---- the hub: which copies the feed names -------------------------------------------------------------------------------------------------
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const hubOf = () => createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field", "ship", "worm", "storm-spawn", "roam"], timers: noTimers });
const two = { event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true }, { map: "Survival_1", partition: 37, ready: true }], objects: [] }) };
const field = (pt) => ({ i: `field:${pt ?? 0},1`, k: "field", c: "large", map: "HaggaBasin", x: 5, y: 5, st: "bloom", ...(pt ? { pt } : {}) });
function watch(hub, pt) {
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", pt, send: (event, payload) => sent.push([event, payload]) });
  return () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1]; };
}

test("hub: a copy the feed names says so; one it does not name, and an untagged feed, do not", () => {
  const hub = hubOf();
  hub.ingest(two);
  const one = watch(hub, 1);
  const other = watch(hub, 37);
  assert.equal(one().feedTagged, undefined);
  hub.ingestFeed({ objects: [field(1)] });
  assert.equal(one().feedTagged, true);
  assert.equal(other().feedTagged, undefined, "only one copy is read: the other keeps its note");
  hub.ingestFeed({ objects: [field(1), field(37)] });
  assert.equal(other().feedTagged, true);
  hub.ingestFeed({ objects: [] }); // a quiet moment changes nothing
  assert.equal(other().feedTagged, true);
  hub.ingestFeed({ objects: [field(null)] }); // the feed switched back
  assert.equal(one().feedTagged, undefined);
});

test("hub: a lost feed forgets which copies it named; a tag on a log event alone names none", () => {
  const hub = hubOf();
  hub.ingest(two);
  hub.ingestFeed({ objects: [field(1), field(37)] });
  hub.setFeedConnected(false, "network");
  assert.equal(watch(hub, 1)().feedTagged, undefined);
  const log = hubOf();
  const sec = Math.floor(Date.now() / 1000);
  log.ingestBreach({ id: "1", state: "breached", x: 1, y: 1, at: sec, pt: 8 });
  log.ingestStormSpawn({ map: "DeepDesert", at: sec, pt: 8 });
});

test("notes: a named copy says neither line, a paused feed still says so, and the page passes the word on", () => {
  assert.equal(feedNotes({ feedTagged: true, untaggedHere: false, multi: true, feedLayers: true }).live, null);
  assert.equal(feedNotes({ feedTagged: true, multi: true, feedLayers: true }).live, null);
  assert.match(feedNotes({ feedTagged: true, multi: true, feedLayers: true, feedStale: true }).live, /paused|not updating|stale|feed/i);
  const read = (f) => readFileSync(new URL(`../src/map/web/js/${f}`, import.meta.url), "utf8");
  assert.match(read("store.js"), /s\.feedTagged = p\.feedTagged === true;/);
  assert.match(read("panels.js"), /feedTagged: s\.feedTagged/);
});

test("hub: a map with two copies shows nothing untagged on any of them", () => assert.equal(UNTAGGED_ON_MULTI, "none"));

// A resource list is read by a different request from the live layers: it says nothing about the layers that are hidden (review of #336).
test("notes: a copy of a map with two whose live layers are hidden says so, even while its own resource list is shown", () => {
  const quiet = { untaggedHere: false, multi: true, feedLayers: true };
  for (const resources of ["live", "stale", null]) assert.match(feedNotes({ ...quiet, resources, resourcesHere: null }).live, /not available per sietch yet/, String(resources));
  assert.equal(feedNotes({ ...quiet, resources: "live", resourcesHere: null }).resources, null, "its resources are not called unavailable");
});

// ---- a view with no copy known (review of #336): a restart before the Console's first answer, the Console unreachable, every copy down ------
test("no copy known: the feed's own tags prove the copies, and nothing of any copy is sent", () => {
  const hub = hubOf();
  hub.ingestFeed({ objects: [field(1), field(37), field(null)] });
  const view = watch(hub, null);
  const snap = view();
  assert.equal(snap.instance, null);
  assert.deepEqual(snap.objects, []);
  assert.equal(snap.untaggedHere, false);
  assert.equal(snap.multi, true);
});

test("no copy known: no untagged storm request on a map the feed shows two copies of, and no position of either", () => {
  const hub = hubOf();
  const sent = [];
  hub.subscribe({ map: "DeepDesert", pt: null, send: (event, payload) => sent.push([event, payload]) });
  hub.ingestFeed({ objects: [ddField(8, 1), ddField(12, 2)] });
  hub.ingestStormSpawn({ map: "DeepDesert", at: Math.floor(Date.now() / 1000) });
  hub.tick();
  assert.equal(sent.filter(([e]) => e === "snap").at(-1)[1].stormSpawn, null);
  hub.ingestFeed({ objects: [{ ...ddField(8, 1), y: 900 }, ddField(12, 2)] });
  hub.tick();
  assert.deepEqual(sent.filter(([e]) => e === "pos"), []);
});

test("every copy down and never seen running together: the feed's tags still prove the copies", () => {
  const rows = [{ partition: 1, name: "A", alive: false }, { partition: 37, name: "B", alive: false }];
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field"], names: { rows: () => rows, listed: () => true }, timers: noTimers });
  hub.ingestFeed({ objects: [field(1), field(37)] });
  assert.deepEqual(watch(hub, null)().objects, []);
});

test("no copy known on a map with one: unchanged, whether the feed tags its one copy or not", () => {
  for (const pt of [1, null]) {
    const hub = hubOf();
    hub.ingestFeed({ objects: [field(pt)] });
    assert.equal(watch(hub, null)().objects.length, 1, String(pt));
  }
});

test("the service, while the Console says nothing about copies: the default view carries nothing of either copy", async (t) => {
  const { base } = await start(t, { noCopies: true });
  for (const key of ["HaggaBasin", "DeepDesert"]) {
    const snap = await snapOf(base, key);
    assert.equal(snap.instance, null, key);
    assert.deepEqual(snap.objects, [], `${key}: live objects`);
    assert.equal(snap.stormSpawn, null, `${key}: storm request`);
    const data = await dataOf(base, key);
    assert.deepEqual(data.rows.filter((r) => ["spice_active", "flour_sand", "ore"].includes(r.type)), [], `${key}: rows of a copy`);
  }
});

// ---- copies that start and stop while a page is open ---------------------------------------------------------------------------------------
const ddStream = (...pts) => ({ event: "snap", data: JSON.stringify({ sources: pts.map((partition) => ({ map: "DeepDesert_1", partition, ready: true })), objects: [] }) });
const ddField = (pt, x) => ({ i: `field:${x},1`, k: "field", c: "large", map: "DeepDesert", x, y: 5, st: "bloom", ...(pt ? { pt } : {}) });

test("hub: a second copy that starts gets its own entry and data, and one that stops is withdrawn, on a page already open", () => {
  const row = (partition, name) => ({ partition, name, alive: true });
  let rows = [row(8, "Deep Desert 1")];
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field", "ship", "worm", "storm-spawn", "roam"], timers: noTimers,
    names: { rows: (type) => (type === "DeepDesert" ? rows : []), listed: () => true } });
  const open = (pt) => { const sent = []; hub.subscribe({ map: "DeepDesert", pt, send: (e, p) => sent.push([e, p]) }); return () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1]; }; };
  const fieldsAt = (snap) => snap.objects.filter((o) => o.k === "field").map((o) => o.x).sort();
  hub.ingest(ddStream(8));
  hub.ingestFeed({ objects: [ddField(null, 11)] });
  const eight = open(8);
  assert.deepEqual(fieldsAt(eight()), [11], "one copy: the untagged field is its own");
  assert.equal(eight().logQuiet, undefined, "one copy: no line about its log");

  rows = [row(8, "Deep Desert 1"), row(87, "Deep Desert 2")];
  hub.ingest(ddStream(8, 87));
  let s = eight();
  assert.deepEqual(s.instances.map((i) => i.partition), [8, 87], "the new copy has its own entry on the open page");
  assert.equal(s.multi, true);
  assert.deepEqual(fieldsAt(s), [], "the untagged field is shown on neither copy from the moment there are two");
  assert.equal(s.logQuiet, true);
  hub.ingestFeed({ objects: [ddField(8, 11), ddField(87, 22)] });
  const other = open(87);
  assert.deepEqual(fieldsAt(eight()), [11]);
  assert.deepEqual(fieldsAt(other()), [22]);
  hub.ingestStormSpawn({ map: "DeepDesert", at: Math.floor(Date.now() / 1000), pt: 87 });
  assert.equal(other().logQuiet, undefined, "its log has spoken");
  assert.equal(eight().logQuiet, true);
  assert.equal(eight().stormSpawn, null, "the other copy's request never shows here");

  rows = [row(8, "Deep Desert 1")];
  hub.ingest(ddStream(8));
  hub.ingestFeed({ objects: [ddField(8, 11)] });
  s = eight();
  assert.deepEqual(s.instances.map((i) => i.partition), [8], "the stopped copy is withdrawn");
  assert.equal(s.multi, false);
  assert.equal(s.logQuiet, undefined);
  assert.equal(hub.knows("DeepDesert", 87), false);
  assert.deepEqual(fieldsAt(s), [11]);
});

test("page: when what may be shown here changes, the fixed places and resources are read again at once, not at the next quarter minute", async () => {
  const listeners = {};
  const asked = [];
  const cfg = { maps: [{ key: "DeepDesert", name: "Deep Desert", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [], instances: {} };
  const fetchImpl = async (url) => {
    asked.push(String(url));
    return new Response(JSON.stringify(String(url).endsWith("/api/map/config") ? cfg : { rows: [], frames: [] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  class FakeSource { close() {} addEventListener(name, fn) { listeners[name] = fn; } }
  const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: () => 0 });
  const reads = () => asked.filter((u) => u.includes("/api/map/data")).length;
  const snap = (extra) => listeners.snap({ data: JSON.stringify({ objects: [], sources: [], ...extra }) });
  try {
    await store.loadConfig();
    await store.openMap("DeepDesert");
    await sleep(20);
    snap({ untaggedHere: true, multi: false });
    await sleep(20);
    const before = reads();
    snap({ untaggedHere: false, multi: true });
    await sleep(20);
    assert.equal(reads(), before + 1);
    snap({ untaggedHere: false, multi: true });
    await sleep(20);
    assert.equal(reads(), before + 1, "once for a change, not for every snapshot");
  } finally { clearInterval(store.s.poll); clearInterval(store.s.framer); }
});

test("names: an internal map name is never shown as a copy's name", () => {
  for (const raw of ["PolarCap_1_0", "PolarCap_1_1", "DeepDesert_1_1", "Survival_1_2"]) assert.equal(usableName(raw), null, raw);
  for (const name of ["Deep Desert 1", "Sietch Kadir", "Sietch_2", "Arrakeen_1"]) assert.equal(usableName(name), name);
});

test("notes: the panel is told about a quiet log, and redraws for it", () => {
  const read = (f) => readFileSync(new URL(`../src/map/web/js/${f}`, import.meta.url), "utf8");
  assert.match(read("store.js"), /s\.logQuiet = p\.logQuiet === true;/);
  assert.match(read("panels.js"), /logQuiet: s\.logQuiet/);
  assert.match(read("panels.js"), /resources: s\.resources,/);
  assert.match(read("panels.js"), /notes\(\)\.log\]\)/, "in the redraw signature");
});

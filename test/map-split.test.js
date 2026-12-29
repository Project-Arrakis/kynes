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
import { createRealtimeHub } from "../src/map/realtimeHub.js";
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
      if (COPIES.every((c) => cfg.instances[c.key]?.some((i) => i.partition === c.pt && i.named))) break;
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
const notesOf = (snap, data) => feedNotes({ feedTagged: snap.feedTagged === true, untaggedHere: snap.untaggedHere !== false, multi: snap.multi === true, resourcesHere: data.resourcesHere ?? null, feedLayers: true, feedStale: false });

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
  const said = (await lookAll(base)).map(({ c, snap, notes }) => ({ copy: slug(c), untaggedHere: snap.untaggedHere, multi: snap.multi, live: notes.live, resources: notes.resources }));
  t.diagnostic(JSON.stringify(said));
  assert.deepEqual(said.filter((s) => s.live || s.resources).map((s) => s.copy), []);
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

test("G. a breach and a storm request without pt are shown on the default copy only", async (t) => {
  const { base } = await start(t, { untaggedEvents: true });
  const [eight, twelve] = [await snapOf(base, "DeepDesert-8"), await snapOf(base, "DeepDesert-12")];
  const untagged = (s) => s.objects.filter((o) => o.k === "breach" && o.x === 90_003).length;
  assert.deepEqual([untagged(eight), untagged(twelve)], [1, 0]);
  t.diagnostic(`storm with an untagged newer request: DD-8 ${eight.stormSpawn}, DD-12 ${twelve.stormSpawn}`);
  assert.ok(eight.stormSpawn < twelve.stormSpawn + 100_001, "DD-8 keeps its own tagged request; the untagged one does not replace it");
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
  t.diagnostic(`asks with pt while untagged: ${on.up.asks.filter((a) => a.pt !== null).length}; every one answered 503`);
});

test("J. order, the other way round: a feed already tagged and the map's split off shows the old merged view (no pt reaches it)", async (t) => {
  const { base } = await start(t, { split: false, tagged: true });
  const all = await lookAll(base);
  const fields = Object.fromEntries(all.map(({ c, snap }) => [slug(c), snap.objects.filter((o) => o.k === "field").map((o) => copyOf(o.x).pt).sort((a, b) => a - b)]));
  t.diagnostic(`fields per copy with split off: ${JSON.stringify(fields)}`);
  assert.deepEqual(fields["HaggaBasin-37"], []);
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
  assert.equal(hub.feedApart("HaggaBasin"), false);
  hub.ingestFeed({ objects: [field(1), field(37)] });
  assert.equal(other().feedTagged, true);
  assert.equal(hub.feedApart("HaggaBasin"), true);
  hub.ingestFeed({ objects: [] }); // a quiet moment changes nothing
  assert.equal(other().feedTagged, true);
  assert.equal(hub.feedApart("HaggaBasin"), true);
  hub.ingestFeed({ objects: [field(null)] }); // the feed switched back
  assert.equal(one().feedTagged, undefined);
  assert.equal(hub.feedApart("HaggaBasin"), false);
});

test("hub: a lost feed forgets which copies it named; a tag on a log event alone names none", () => {
  const hub = hubOf();
  hub.ingest(two);
  hub.ingestFeed({ objects: [field(1), field(37)] });
  hub.setFeedConnected(false, "network");
  assert.equal(watch(hub, 1)().feedTagged, undefined);
  assert.equal(hub.feedApart("HaggaBasin"), false);
  const log = hubOf();
  const sec = Math.floor(Date.now() / 1000);
  log.ingestBreach({ id: "1", state: "breached", x: 1, y: 1, at: sec, pt: 8 });
  log.ingestStormSpawn({ map: "DeepDesert", at: sec, pt: 8 });
  assert.equal(log.feedApart("DeepDesert"), false);
});

test("notes: a named copy says neither line, a paused feed still says so, and the page passes the word on", () => {
  assert.equal(feedNotes({ feedTagged: true, untaggedHere: false, multi: true, feedLayers: true }).live, null);
  assert.equal(feedNotes({ feedTagged: true, multi: true, feedLayers: true }).live, null);
  assert.match(feedNotes({ feedTagged: true, multi: true, feedLayers: true, feedStale: true }).live, /paused|not updating|stale|feed/i);
  const read = (f) => readFileSync(new URL(`../src/map/web/js/${f}`, import.meta.url), "utf8");
  assert.match(read("store.js"), /s\.feedTagged = p\.feedTagged === true;/);
  assert.match(read("panels.js"), /feedTagged: s\.feedTagged/);
});

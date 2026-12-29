// #273 part 2: the feed's resource list for each running sietch (KYNES_FEED_SPLIT, default off).
// With the setting off nothing changes (the request, the answer, the page). With it on, the list for a sietch is asked with `pt=<n>`, the answer must
// echo that `pt`, and any failure (the feed does not serve it, an untagged or other-tagged answer, too many rows, too many bytes, the feed down)
// falls back to today's single list and says so, at most once a minute.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { ConsoleError } from "../src/map/consoleClient.js";
import {
  createResourceSource, RESOURCE_TTL_MS, RESOURCE_MAX_BYTES, RESOURCE_MAX_ROWS,
  RESOURCE_PT_MAX_ROWS, RESOURCE_PT_MAX_BYTES, RESOURCE_PT_COPIES, RESOURCE_PT_OFF_MS
} from "../src/map/resourceSource.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { recordAnswers } from "./helpers/resource-answers.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const T0 = 1_796_618_507_000;
const POI_TTL_MS = 5 * 60_000; // staticStore.js

// ---- a feed that serves lists by `pt` ---------------------------------------------------------------------------------------------
const ore = (id, x = 20, y = 20) => ({ i: id, t: "ore", s: "IronOre", x, y, z: 0, sp: 0 });
// `serve(query)` answers one ask: a body, or throws a ConsoleError (the status says what the feed answered)
function feedClient(serve) {
  const asks = [];
  return {
    asks,
    getJsonConditional: async (path, query, opts = {}) => {
      asks.push({ path, query: { ...query }, maxBytes: opts.maxBytes, etag: opts.etag });
      const body = await serve(query);
      return { body, etag: `"e${asks.length}"` };
    }
  };
}
const byPt = (lists) => (query) => {
  if (query.pt === undefined) return { map: query.map, rows: lists.untagged ?? [ore("u1")], complete: true, omitted: 0 };
  const rows = lists[query.pt];
  if (!rows) throw new ConsoleError("404", { status: 404, route: "/feed/v1/resources" });
  return { map: query.map, pt: query.pt, rows, complete: true, omitted: 0 };
};
function sourceWith(serve, { split = true, now } = {}) {
  let t = T0;
  const logs = [];
  const client = feedClient(serve);
  const source = createResourceSource({ client, now: now || (() => t), log: (...a) => logs.push(a), split });
  return { source, client, logs, advance: (ms) => { t += ms; } };
}

// ---- the source: the request ----------------------------------------------------------------------------------------------------
test("#273 source: with the setting off a sietch is never asked for: no request, never due, the plain ask is exactly as before", async () => {
  const { source, client } = sourceWith(byPt({}), { split: false });
  assert.equal(source.perSietch, false);
  assert.equal(source.due("HaggaBasin", 37), false);
  await source.ensure("HaggaBasin", 37);
  assert.equal(client.asks.length, 0);
  await source.ensure("HaggaBasin");
  assert.deepEqual(client.asks.map((a) => a.query), [{ map: "HaggaBasin" }], "the plain ask carries the map only");
  assert.equal(client.asks[0].maxBytes, RESOURCE_MAX_BYTES);
  assert.equal(source.peek("HaggaBasin", 37).copy, null);
});

test("#273 source: with the setting on the ask carries pt, the answer must echo it, and the plain list is a copy of its own", async () => {
  const { source, client } = sourceWith(byPt({ 37: [ore("a37")], 1: [ore("a1")], untagged: [ore("u1")] }));
  assert.equal(source.perSietch, true);
  await source.ensure("HaggaBasin", 37);
  await source.ensure("HaggaBasin", 1);
  await source.ensure("HaggaBasin");
  assert.deepEqual(client.asks.map((a) => a.query), [{ map: "HaggaBasin", pt: 37 }, { map: "HaggaBasin", pt: 1 }, { map: "HaggaBasin" }]);
  assert.equal(source.peek("HaggaBasin", 37).copy.rows[0].i, "a37");
  assert.equal(source.peek("HaggaBasin", 37).copy.pt, 37);
  assert.equal(source.peek("HaggaBasin", 1).copy.rows[0].i, "a1");
  assert.equal(source.peek("HaggaBasin").copy.rows[0].i, "u1");
  assert.equal(source.peek("HaggaBasin", 2).copy, null, "a sietch nobody asked for costs nothing");
});

test("#273 source: a tagged ask is bounded tighter than the plain one: 40,000 rows and 8 MiB, over that is refused whole", async () => {
  assert.equal(RESOURCE_PT_MAX_ROWS, 40_000);
  assert.equal(RESOURCE_PT_MAX_BYTES, 8 * 1024 * 1024);
  assert.ok(RESOURCE_PT_MAX_ROWS < RESOURCE_MAX_ROWS && RESOURCE_PT_MAX_BYTES < RESOURCE_MAX_BYTES);
  const rows = Array.from({ length: RESOURCE_PT_MAX_ROWS + 1 }, (_, i) => ore(`n${i}`));
  const { source, client, logs } = sourceWith(byPt({ 37: rows }));
  await source.ensure("HaggaBasin", 37);
  assert.equal(client.asks[0].maxBytes, RESOURCE_PT_MAX_BYTES, "the byte ceiling goes to the client");
  assert.equal(source.peek("HaggaBasin", 37).copy, null);
  assert.deepEqual(source.inspect("HaggaBasin", 37), { state: "failed", status: 0, reason: "too many rows" });
  assert.equal(logs[0][0], "map.resources.refresh_failed");
  assert.equal(logs[0][1].pt, 37);
  const ok = sourceWith(byPt({ 37: rows.slice(0, RESOURCE_PT_MAX_ROWS) }));
  await ok.source.ensure("HaggaBasin", 37);
  assert.equal(ok.source.peek("HaggaBasin", 37).copy.rows.length, RESOURCE_PT_MAX_ROWS, "exactly the limit is kept");
});

test("#273 source: an answer too large for the byte ceiling is refused and says so", async () => {
  const { source } = sourceWith(() => { throw new ConsoleError("big", { reason: "too large", route: "/feed/v1/resources" }); });
  await source.ensure("HaggaBasin", 37);
  assert.deepEqual(source.inspect("HaggaBasin", 37), { state: "failed", status: 0, reason: "too large" });
});

// ---- the source: answers that do not belong to the sietch asked for ----------------------------------------------------------
test("#273 source: the tag is checked before the size: an older feed that ignores pt and sends its plain list, however big, holds tagged asks back", async () => {
  const big = Array.from({ length: RESOURCE_PT_MAX_ROWS + 1 }, (_, i) => ore(`n${i}`));
  const rows = sourceWith((q) => ({ map: q.map, rows: big, complete: true }));
  await rows.source.ensure("HaggaBasin", 37);
  assert.equal(rows.source.inspect("HaggaBasin", 37).reason, "untagged answer");
  assert.equal(rows.source.perSietchAvailable("HaggaBasin"), false, "40,001 rows without a tag: held");
  const bytes = sourceWith(() => { throw new ConsoleError("big", { reason: "too large", route: "/feed/v1/resources" }); });
  await bytes.source.ensure("HaggaBasin", 37);
  assert.equal(bytes.source.perSietchAvailable("HaggaBasin"), false, "too large on a tagged ask: held, so a feed that ignores pt is not downloaded from every 30 seconds");
  bytes.advance(RESOURCE_PT_OFF_MS + 1);
  assert.equal(bytes.source.perSietchAvailable("HaggaBasin"), true);
  // a tagged list that is over the row limit is the feed's own list of that sietch: not held (it serves pt)
  const own = sourceWith((q) => ({ map: q.map, pt: q.pt, rows: big, complete: true }));
  await own.source.ensure("HaggaBasin", 37);
  assert.equal(own.source.inspect("HaggaBasin", 37).reason, "too many rows");
  assert.equal(own.source.perSietchAvailable("HaggaBasin"), true);
});

test("#273 source: an answer tagged with another sietch is refused, so one sietch's list is never kept for another", async () => {
  const { source } = sourceWith((q) => ({ map: q.map, pt: 1, rows: [ore("wrong")], complete: true }));
  await source.ensure("HaggaBasin", 37);
  assert.equal(source.peek("HaggaBasin", 37).copy, null);
  assert.deepEqual(source.inspect("HaggaBasin", 37), { state: "failed", status: 0, reason: "pt mismatch" });
});

test("#273 source: an untagged answer to a tagged ask is refused (it is the default sietch's list, the plain ask gets it), and nobody asks again for ten minutes", async () => {
  const { source, client, advance } = sourceWith((q) => ({ map: q.map, rows: [ore("plain")], complete: true }));
  await source.ensure("HaggaBasin", 37);
  assert.equal(source.peek("HaggaBasin", 37).copy, null);
  assert.equal(source.inspect("HaggaBasin", 37).reason, "untagged answer");
  assert.equal(source.perSietchAvailable("HaggaBasin"), false);
  advance(RESOURCE_TTL_MS * 2);
  assert.equal(source.due("HaggaBasin", 1), false, "not for another sietch either: the feed does not serve pt");
  await source.ensure("HaggaBasin", 1);
  assert.equal(client.asks.length, 1, "one ask in all");
  advance(RESOURCE_PT_OFF_MS);
  assert.equal(source.perSietchAvailable("HaggaBasin"), true);
  assert.equal(source.due("HaggaBasin", 1), true);
});

test("#273 source: a 404 (the feed has no such parameter or route) is 'route off', and holds the tagged asks back the same way", async () => {
  const { source, client, advance } = sourceWith(() => { throw new ConsoleError("404", { status: 404, route: "/feed/v1/resources" }); });
  await source.ensure("HaggaBasin", 37);
  assert.equal(source.inspect("HaggaBasin", 37).state, "route off");
  await source.ensure("HaggaBasin", 1);
  assert.equal(client.asks.length, 1);
  advance(RESOURCE_PT_OFF_MS + 1);
  await source.ensure("HaggaBasin", 1);
  assert.equal(client.asks.length, 2, "tried again after the wait");
});

test("#273 source: a feed that is down (a timeout) is retried after thirty seconds, as the plain list is, and does not switch the tagged asks off", async () => {
  let down = true;
  const { source, client, advance } = sourceWith((q) => { if (down) throw new ConsoleError("timeout", { route: "/feed/v1/resources" }); return { map: q.map, pt: q.pt, rows: [ore("a")], complete: true }; });
  await source.ensure("HaggaBasin", 37);
  assert.equal(source.inspect("HaggaBasin", 37).state, "failed");
  assert.equal(source.perSietchAvailable("HaggaBasin"), true);
  assert.equal(source.due("HaggaBasin", 37), false);
  advance(31_000);
  down = false;
  await source.ensure("HaggaBasin", 37);
  assert.equal(client.asks.length, 2);
  assert.equal(source.peek("HaggaBasin", 37).state, "live");
});

test("#273 source: a failed ask for one sietch leaves the others, and the plain list, as they were", async () => {
  const { source } = sourceWith(byPt({ 1: [ore("a1")], untagged: [ore("u1")] }));
  await source.ensure("HaggaBasin", 1);
  await source.ensure("HaggaBasin");
  await source.ensure("HaggaBasin", 37); // 404: the feed has no list for 37
  assert.equal(source.peek("HaggaBasin", 1).copy.rows[0].i, "a1");
  assert.equal(source.peek("HaggaBasin").copy.rows[0].i, "u1");
});

// ---- the source: how many copies are kept ---------------------------------------------------------------------------------------
test("#273 source: at most four sietch copies are kept, the one asked for least recently goes first, and drop() lets one go at once", async () => {
  assert.equal(RESOURCE_PT_COPIES, 4);
  const lists = {};
  for (const pt of [1, 2, 3, 4, 5]) lists[pt] = [ore(`a${pt}`)];
  const { source, advance } = sourceWith(byPt(lists));
  for (const pt of [1, 2, 3, 4]) { await source.ensure("HaggaBasin", pt); advance(1_000); }
  advance(RESOURCE_TTL_MS);
  await source.ensure("HaggaBasin", 1); // 1 is asked again: now 2 is the oldest
  await source.ensure("HaggaBasin", 5);
  assert.equal(source.peek("HaggaBasin", 2).copy, null, "the least recently asked went");
  for (const pt of [1, 3, 4, 5]) assert.ok(source.peek("HaggaBasin", pt).copy, `copy ${pt} stays`);
  source.drop("HaggaBasin", 3);
  assert.equal(source.peek("HaggaBasin", 3).copy, null);
  assert.ok(source.peek("HaggaBasin", 5).copy);
});

test("#273 source: more sietches than copies, looked at in turn, never ask the feed for one list more than once in thirty seconds (no thrashing)", async () => {
  const lists = {};
  for (const pt of [1, 2, 3, 4, 5, 6]) lists[pt] = [ore(`a${pt}`)];
  const { source, client, advance } = sourceWith(byPt(lists));
  for (let round = 0; round < 3; round += 1) for (const pt of [1, 2, 3, 4, 5, 6]) await source.ensure("HaggaBasin", pt);
  assert.equal(client.asks.length, 6, "one ask for each sietch, however often they are looked at in turn");
  advance(RESOURCE_TTL_MS + 1);
  for (const pt of [1, 2, 3, 4, 5, 6]) await source.ensure("HaggaBasin", pt);
  assert.equal(client.asks.length, 12, "and again after thirty seconds");
});

test("#273 source: the plain copy never counts against the four, and two sietches of two maps are four in all", async () => {
  const lists = { 1: [ore("a")], 2: [ore("b")], untagged: [ore("u")] };
  const { source } = sourceWith(byPt(lists));
  await source.ensure("HaggaBasin");
  await source.ensure("DeepDesert");
  for (const [map, pt] of [["HaggaBasin", 1], ["HaggaBasin", 2], ["DeepDesert", 1], ["DeepDesert", 2]]) await source.ensure(map, pt);
  assert.ok(source.peek("HaggaBasin").copy && source.peek("DeepDesert").copy);
  for (const [map, pt] of [["HaggaBasin", 1], ["HaggaBasin", 2], ["DeepDesert", 1], ["DeepDesert", 2]]) assert.ok(source.peek(map, pt).copy, `${map} ${pt}`);
});

test("#273 source: one ask at a time for one sietch, and a second look at it within thirty seconds asks nothing", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { source, client } = sourceWith(async (q) => { await gate; return { map: q.map, pt: q.pt, rows: [ore("a")], complete: true }; });
  const a = source.ensure("HaggaBasin", 37);
  const b = source.ensure("HaggaBasin", 37);
  release();
  await Promise.all([a, b]);
  assert.equal(client.asks.length, 1);
  await source.ensure("HaggaBasin", 37);
  assert.equal(client.asks.length, 1);
});

test("#273 source: a second ask sends the entity tag of the sietch's own copy, and a 304 keeps it", async () => {
  let n = 0;
  const asks = [];
  const client = {
    getJsonConditional: async (path, query, opts) => {
      asks.push({ query: { ...query }, etag: opts.etag });
      n += 1;
      return n === 1 ? { body: { map: query.map, pt: query.pt, rows: [ore("a")], complete: true }, etag: '"v1"' } : { notModified: true };
    }
  };
  let t = T0;
  const source = createResourceSource({ client, now: () => t, split: true });
  await source.ensure("HaggaBasin", 37);
  t += RESOURCE_TTL_MS + 1;
  await source.ensure("HaggaBasin", 37);
  assert.deepEqual(asks.map((a) => a.etag), ["", '"v1"']);
  assert.equal(source.peek("HaggaBasin", 37).copy.rows[0].i, "a");
});

// ---- the store ------------------------------------------------------------------------------------------------------------------------
const TYPES = new Set(["ore", "spice_active"]);
function storeWith({ serve, split = true, extra = {} }) {
  let t = T0;
  const logs = [];
  const feed = feedClient(serve);
  const resources = createResourceSource({ client: feed, now: () => t, log: (...a) => logs.push(a), split });
  const consoleAsks = [];
  const client = {
    getJson: async (path) => (consoleAsks.push(path), path === "/api/map/poi"
      ? { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] }
      : { rows: [{ id: "a1", type: "spice_active", subtype: "large", x: 1, y: 1, partition_id: 1 }, { id: "a2", type: "spice_active", subtype: "large", x: 2, y: 2, partition_id: 37 }] })
  };
  const store = createStaticStore({ client, publicTypes: TYPES, now: () => t, log: (...a) => logs.push(a), resources, ...extra });
  return { store, resources, feed, logs, consoleAsks, advance: (ms) => { t += ms; } };
}
const oreIds = (answer) => answer.rows.filter((r) => r.type === "ore").map((r) => r.id).sort();
const TWO = { multi: true, untagged: false };

test("#273 store: each sietch shows its own list, and the list asked for one is never shown on another", async () => {
  const { store } = storeWith({ serve: byPt({ 1: [ore("a1")], 37: [ore("a37"), ore("b37", 30, 30)] }) });
  const one = await store.get("HaggaBasin", { partition: 1, ...TWO });
  const two = await store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.equal(one.resources, "live");
  assert.equal(two.resources, "live");
  assert.deepEqual(oreIds(one), ["ra1"]);
  assert.deepEqual(oreIds(two), ["ra37", "rb37"]);
  assert.equal("resourcesHere" in one, false, "the list is of this sietch: no 'one sietch, not named' note, no 'not per sietch' word");
  assert.equal("resourcesHere" in two, false);
  assert.deepEqual(two.rows.filter((r) => r.type === "spice_active").map((r) => r.id), ["a2"], "the fields stay per sietch as before");
  assert.notEqual(one.etag, two.etag);
  // asked again: the same
  assert.deepEqual(oreIds(await store.get("HaggaBasin", { partition: 1, ...TWO })), ["ra1"]);
});

test("#273 store (#312): one Console list that keeps failing while the other is held does not make every sietch look wait for a new attempt", async () => {
  let t = T0;
  let hang = false;
  const feed = feedClient(byPt({ 1: [ore("a1")] }));
  const resources = createResourceSource({ client: feed, now: () => t, split: true });
  const client = { getJson: async (path) => {
    if (hang) await new Promise(() => {}); // a Console call that never returns
    if (path === "/api/map/spice") throw new ConsoleError("down", { status: 503, route: path });
    return { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] };
  } };
  const store = createStaticStore({ client, publicTypes: TYPES, now: () => t, resources });
  const first = await store.get("HaggaBasin", { partition: 1, ...TWO }); // places load, fields never do: the first look waits, as it does without the setting
  assert.ok(first.rows.length > 0);
  await store.get("HaggaBasin", {}); // the map's own entry has its first look too (it waits once for the plain list)
  hang = true;
  t += 1_000;
  const resolves = (p) => Promise.race([p.then(() => true), new Promise((r) => setImmediate(() => setImmediate(() => r(false))))]);
  assert.equal(await resolves(store.get("HaggaBasin", { partition: 1, ...TWO })), true, "a sietch look answers at once from the view it holds");
  assert.equal(await resolves(store.get("HaggaBasin", {})), true, "and so does the map's own entry");
});

test("#273 store (#312): a places refresh asked for by the map's own entry and by a sietch at once is one Console ask", async () => {
  const consoleAsks = [];
  let t = T0;
  let gate = null;
  const feed = feedClient(byPt({ 1: [ore("a1")] }));
  const resources = createResourceSource({ client: feed, now: () => t, split: true });
  const client = { getJson: async (path) => {
    consoleAsks.push(path);
    if (gate) await gate;
    return path === "/api/map/poi" ? { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] } : { rows: [] };
  } };
  const store = createStaticStore({ client, publicTypes: TYPES, now: () => t, resources });
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  await store.get("HaggaBasin", {});
  t += POI_TTL_MS + 1;
  consoleAsks.length = 0;
  let release;
  gate = new Promise((r) => { release = r; });
  const plain = store.get("HaggaBasin", {});
  const sietch = store.get("HaggaBasin", { partition: 1, ...TWO });
  release();
  await Promise.all([plain, sietch]);
  assert.equal(consoleAsks.filter((p) => p === "/api/map/poi").length, 1, "one places ask");
  assert.equal(consoleAsks.filter((p) => p === "/api/map/spice").length, 1, "one fields ask");
});

test("#273 store (#316): a look at the map's own entry that joins a sietch's places refresh still gets the plain list refreshed once it is due", async () => {
  let t = T0;
  let gate = null;
  const feed = feedClient(byPt({ 1: [ore("a1")], untagged: [ore("u1")] }));
  const resources = createResourceSource({ client: feed, now: () => t, split: true });
  const client = { getJson: async (path) => {
    if (gate) await gate;
    return path === "/api/map/poi" ? { rows: [{ id: "c1", type: "ore", subtype: "IronOre", x: 10, y: 10 }] } : { rows: [] };
  } };
  const store = createStaticStore({ client, publicTypes: TYPES, now: () => t, resources });
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  await store.get("HaggaBasin", {}); // the plain list is asked for once
  const plainAsks = () => feed.asks.filter((a) => a.query.pt === undefined).length;
  assert.equal(plainAsks(), 1);
  t += POI_TTL_MS + 1; // places, fields and the plain list are all due
  let release;
  gate = new Promise((r) => { release = r; });
  const sietch = store.get("HaggaBasin", { partition: 1, ...TWO }); // starts the refresh that does not ask the feed
  const plain = store.get("HaggaBasin", {}); // joins it
  release();
  await Promise.all([sietch, plain]);
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  assert.equal(plainAsks(), 2, "the plain list was asked for again, after the places refresh");
});

test("#273 store (#312): a sietch pushed out of the kept copies and looked at again within 30 seconds says why 'none', not 'held'; 'held' only while the feed is held back", async () => {
  const lists = {};
  for (const pt of [1, 2, 3, 4, 5]) lists[pt] = [ore(`a${pt}`)];
  const { store, logs, advance } = storeWith({ serve: byPt(lists) });
  for (const pt of [1, 2, 3, 4, 5]) await store.get("HaggaBasin", { partition: pt, ...TWO });
  advance(1_000);
  await store.get("HaggaBasin", { partition: 1, ...TWO }); // pushed out by the fifth, asked for less than 30 s ago
  const said = logs.filter(([n, f]) => n === "map.resources.sietch_fallback" && f.partition === 1);
  assert.equal(said.length, 1);
  assert.equal(said[0][1].why, "none", JSON.stringify(said[0][1]));
});

test("#273 changelog (#316): the plain list refresh has its line under Unreleased", () => {
  assert.match(text("CHANGELOG.md").split("\n## [0.4.2]")[0], /#316\b/);
});

test("#273 changelog (#312): the follow-up has its line under Unreleased", () => {
  assert.match(text("CHANGELOG.md").split("\n## [0.4.2]")[0], /#312\b/);
});

test("#273 recorder (#316): the committed recorder reproduces the committed fixture from this tree, and stops with status 2 without its arguments", () => {
  const dir = mkdtempSync(join(tmpdir(), "kynes-rec-"));
  try {
    const out = join(dir, "answers.json");
    execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/record-resource-answers.mjs", import.meta.url)), "--src", fileURLToPath(new URL("..", import.meta.url)), "--out", out, "--label", "v0.4.2 (f7ec52a)"], { stdio: "pipe", timeout: 30_000 });
    assert.equal(readFileSync(out, "utf8"), text("test/fixtures/resource-answers-0.4.2.json"));
    assert.equal(spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/record-resource-answers.mjs", import.meta.url))], { stdio: "pipe", timeout: 30_000 }).status, 2, "without its arguments it says how to use it and stops");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("#273 recorder (#312): the fixture is labelled with its tag, and the recorder, the helper and the scripts list say how it is made again from the tag and what it covers", () => {
  const recorded = JSON.parse(text("test/fixtures/resource-answers-0.4.2.json"));
  assert.match(recorded.recordedFrom, /^v0\.4\.2 \(f7ec52a\)/);
  const script = text("scripts/record-resource-answers.mjs");
  assert.match(script, /--src/);
  assert.match(script, /--out/);
  assert.match(script, /--label/);
  const helper = text("test/helpers/resource-answers.js");
  assert.match(helper, /git archive v0\.4\.2/);
  assert.match(helper, /first load only/i);
  assert.match(helper, /freshness cadences/);
  assert.match(text("scripts/README.md"), /record-resource-answers\.mjs/);
});

test("#273 store: five sietches looked at in turn, ten times over, ask the Console once for places and once for fields, and the feed for the plain list at most once", async () => {
  const lists = {};
  for (const pt of [1, 2, 3, 4, 5]) lists[pt] = [ore(`a${pt}`)];
  const { store, consoleAsks, feed, advance } = storeWith({ serve: byPt(lists) });
  for (let round = 0; round < 10; round += 1) { for (const pt of [1, 2, 3, 4, 5]) await store.get("HaggaBasin", { partition: pt, ...TWO }); advance(1_000); }
  assert.equal(consoleAsks.filter((p) => p === "/api/map/poi").length, 1, "one places ask");
  assert.equal(consoleAsks.filter((p) => p === "/api/map/spice").length, 1, "one fields ask");
  assert.ok(feed.asks.filter((a) => a.query.pt === undefined).length <= 1, "the plain list, the fallback of a sietch pushed out, is asked for at most once in thirty seconds");
});

test("#273 store: a new sietch entry builds on the map's places and fields: it makes no Console ask, and a refresh of them reaches every sietch", async () => {
  const { store, consoleAsks, advance } = storeWith({ serve: byPt({ 1: [ore("a1")], 37: [ore("a37")] }) });
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  const before = consoleAsks.length;
  await store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.equal(consoleAsks.length, before, "the second sietch asks the Console nothing");
  advance(6 * 60_000); // past the places freshness: the next look refreshes them once
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  await new Promise((r) => setImmediate(r));
  await store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.equal(consoleAsks.filter((p) => p === "/api/map/poi").length, 2);
});

test("#273 store: only the sietch somebody looks at is asked for, and the plain list is not asked for at all while the sietch lists are served", async () => {
  const { store, feed } = storeWith({ serve: byPt({ 1: [ore("a1")], 37: [ore("a37")] }) });
  await store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.deepEqual(feed.asks.map((a) => a.query), [{ map: "HaggaBasin", pt: 37 }]);
});

test("#273 store: a map with no sietch named (partition null) is asked for as before, with no pt", async () => {
  const { store, feed } = storeWith({ serve: byPt({ 37: [ore("a37")], untagged: [ore("u1")] }) });
  const all = await store.get("HaggaBasin", {});
  assert.deepEqual(feed.asks.map((a) => a.query), [{ map: "HaggaBasin" }]);
  assert.deepEqual(oreIds(all), ["ru1"]);
});

test("#273 store: with the setting off the answers are exactly the recorded answers of 0.4.2 (main f7ec52a), and no ask carries pt", async () => {
  const recorded = JSON.parse(text("test/fixtures/resource-answers-0.4.2.json"));
  for (const mode of ["plain", "down"]) {
    const now = await recordAnswers({ createStaticStore, createResourceSource, feedMode: mode });
    assert.equal(JSON.stringify(now), JSON.stringify(recorded[mode]), `${mode}: the same bytes as the version before this change`);
    for (const ask of now.asks) assert.deepEqual(ask.query, { map: "HaggaBasin" }, "never a pt");
  }
  // and the same with the setting off given explicitly, and a feed that would serve pt
  const asks = [];
  const feed = { getJsonConditional: async (path, query) => { asks.push({ ...query }); return { body: { map: query.map, pt: query.pt, rows: [ore("x")], complete: true }, etag: '"v"' }; } };
  const resources = createResourceSource({ client: feed, now: () => T0, split: false });
  const client = { getJson: async (path) => (path === "/api/map/poi" ? { rows: [] } : { rows: [] }) };
  const store = createStaticStore({ client, publicTypes: TYPES, now: () => T0, resources });
  await store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.deepEqual(asks, [{ map: "HaggaBasin" }]);
  assert.equal("sietches" in store.resourceStates().HaggaBasin, false);
});

test("#273 store: the feed does not serve pt (404): the sietch gets what it got before, from the single list, and the fallback is said once a minute", async () => {
  const lists = { untagged: [ore("u1")] };
  const on = storeWith({ serve: byPt(lists) });
  const before = storeWith({ serve: byPt(lists), split: false });
  for (let i = 0; i < 3; i += 1) {
    const a = await on.store.get("HaggaBasin", { partition: 37, ...TWO });
    const b = await before.store.get("HaggaBasin", { partition: 37, ...TWO });
    assert.equal(JSON.stringify(a), JSON.stringify(b), "the same answer as the setting off");
    assert.equal(a.resourcesHere, "not-per-sietch");
  }
  const said = on.logs.filter(([n]) => n === "map.resources.sietch_fallback");
  assert.equal(said.length, 1, "three looks, one line");
  assert.equal(said[0][1].map, "HaggaBasin");
  assert.equal(said[0][1].partition, 37);
  assert.equal(said[0][1].why, "route off");
  on.advance(61_000);
  await on.store.get("HaggaBasin", { partition: 37, ...TWO });
  assert.equal(on.logs.filter(([n]) => n === "map.resources.sietch_fallback").length, 2, "said again a minute later");
});

test("#273 store: when the hold starts the sietch lists are let go with it (memory), and the fallback is still said with the reason held", async () => {
  let n404 = false;
  const serve = (q) => { if (q.pt === undefined) return { map: q.map, rows: [ore("u1")], complete: true }; if (n404 && q.pt === 37) throw new ConsoleError("404", { status: 404 }); return { map: q.map, pt: q.pt, rows: [ore(`a${q.pt}`)], complete: true }; };
  const { store, resources, logs, advance } = storeWith({ serve });
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  assert.ok(resources.peek("HaggaBasin", 1).copy);
  n404 = true;
  await store.get("HaggaBasin", { partition: 37, ...TWO }); // the feed turns out not to serve it: held
  await store.get("HaggaBasin", { partition: 1, ...TWO }); // next look: the held state lets every sietch's list go
  assert.equal(resources.peek("HaggaBasin", 1).copy, null, "the source's copy went with the store's entry");
  assert.equal("sietches" in store.resourceStates().HaggaBasin, false);
  advance(61_000);
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  const said = logs.filter(([name]) => name === "map.resources.sietch_fallback");
  assert.ok(said.length >= 2 && said.at(-1)[1].why === "held", JSON.stringify(said.map((s) => s[1])));
});

test("#273 store: the fallback log keeps at most 64 sietches in mind", async () => {
  const { store, logs } = storeWith({ serve: () => { throw new ConsoleError("down", {}); } });
  for (let pt = 1; pt <= 70; pt += 1) await store.get("HaggaBasin", { partition: pt, ...TWO });
  const before = logs.filter(([n]) => n === "map.resources.sietch_fallback").length;
  assert.equal(before, 70);
  await store.get("HaggaBasin", { partition: 1, ...TWO }); // the oldest was forgotten: said again within the minute
  assert.equal(logs.filter(([n]) => n === "map.resources.sietch_fallback").length, 71);
  await store.get("HaggaBasin", { partition: 70, ...TWO }); // a recent one is still remembered
  assert.equal(logs.filter(([n]) => n === "map.resources.sietch_fallback").length, 71);
});

test("#273 store: every way a tagged list can fail falls back to the single list: untagged, other tag, too many rows, too large, a feed that is down", async () => {
  const cases = {
    "untagged answer": (q) => ({ map: q.map, rows: [ore("u1")], complete: true }),
    "pt mismatch": (q) => (q.pt === undefined ? { map: q.map, rows: [ore("u1")], complete: true } : { map: q.map, pt: 1, rows: [ore("x")], complete: true }),
    "too many rows": (q) => (q.pt === undefined ? { map: q.map, rows: [ore("u1")], complete: true } : { map: q.map, pt: q.pt, rows: Array.from({ length: RESOURCE_PT_MAX_ROWS + 1 }, (_, i) => ore(`n${i}`)), complete: true }),
    "too large": (q) => { if (q.pt === undefined) return { map: q.map, rows: [ore("u1")], complete: true }; throw new ConsoleError("big", { reason: "too large" }); },
    failed: (q) => { if (q.pt === undefined) return { map: q.map, rows: [ore("u1")], complete: true }; throw new ConsoleError("down", {}); }
  };
  for (const [why, serve] of Object.entries(cases)) {
    const on = storeWith({ serve });
    const a = await on.store.get("HaggaBasin", { partition: 37, ...TWO });
    assert.equal(a.resourcesHere, "not-per-sietch", why);
    assert.deepEqual(oreIds(a), ["c1"], `${why}: the Console's own places, nothing of another sietch's list`);
    assert.equal(a.resources, null, why);
    const said = on.logs.filter(([n]) => n === "map.resources.sietch_fallback")[0][1];
    assert.equal(said.why, "failed", why);
    if (why !== "failed") assert.equal(said.reason, why);
    assert.ok(!JSON.stringify(on.logs).includes("secret"), "counts and words only");
  }
});

test("#273 store: a map with one running sietch whose tagged ask fails still shows the single untagged list there, as before", async () => {
  const on = storeWith({ serve: byPt({ untagged: [ore("u1")] }) });
  const a = await on.store.get("HaggaBasin", { partition: 1, untagged: true, multi: false });
  assert.equal(a.resources, "live", "one sietch running: the untagged list is the default sietch's, as before");
  assert.deepEqual(oreIds(a), ["ru1"]);
});

test("#273 store: at most four sietch entries are kept, the fifth lets the least recently asked go and the source forgets its copy", async () => {
  const lists = {};
  for (const pt of [1, 2, 3, 4, 5]) lists[pt] = [ore(`a${pt}`)];
  const { store, resources, advance } = storeWith({ serve: byPt(lists) });
  for (const pt of [1, 2, 3, 4]) { await store.get("HaggaBasin", { partition: pt, ...TWO }); advance(1_000); }
  await store.get("HaggaBasin", { partition: 1, ...TWO });
  await store.get("HaggaBasin", { partition: 5, ...TWO });
  assert.equal(resources.peek("HaggaBasin", 2).copy, null, "the source dropped it with the store's entry");
  const states = store.resourceStates();
  assert.deepEqual(Object.keys(states.HaggaBasin.sietches).sort(), ["1", "3", "4", "5"]);
});

test("#273 store: the status says, for each sietch asked for, its state in words and counts and nothing else; with no sietch asked for it has no such key", async () => {
  const { store } = storeWith({ serve: byPt({ 37: [ore("a37")] }) });
  assert.equal("sietches" in store.resourceStates().HaggaBasin, false);
  await store.get("HaggaBasin", { partition: 37, ...TWO });
  const s = store.resourceStates().HaggaBasin.sietches["37"];
  assert.equal(s.state, "live");
  assert.equal(s.rows, 1);
  assert.deepEqual(Object.keys(s).sort(), ["ageSeconds", "complete", "omitted", "rows", "state", "used"]);
});

test("#273 store: the plants of a sietch come from its own list", async () => {
  const flora = (id, x, y) => ({ i: id, t: "flora", s: "Saguaro", x, y, z: 0, sp: 0 });
  const types = new Set(["ore", "spice_active", "flora"]);
  const client = { getJson: async (path) => (path === "/api/map/poi" ? { rows: [] } : { rows: [] }) };
  let t = T0;
  const resources = createResourceSource({ client: feedClient(byPt({ 1: [flora("p1", 5000, 5000)], 37: [flora("p2", 6000, 6000), flora("p3", 7000, 7000)] })), now: () => t, split: true });
  const s2 = createStaticStore({ client, publicTypes: types, now: () => t, resources });
  const one = await s2.plants("HaggaBasin", { partition: 1, ...TWO });
  const two = await s2.plants("HaggaBasin", { partition: 37, ...TWO });
  assert.equal(one?.count, 1);
  assert.equal(two?.count, 2);
  assert.notEqual(one.tag, two.tag);
});

// ---- the wiring, the docs ---------------------------------------------------------------------------------------------------------
test("#273 wiring: main.js gives the resource source the setting; the docs and the changelog say what it does and that it is off by default", () => {
  assert.match(text("src/map/main.js"), /createResourceSource\([^;]*split: config\.feed\.split/s);
  const doc = text("docs/map.md");
  assert.match(doc, /KYNES_FEED_SPLIT[^\n]*resource lists?/i);
  assert.match(doc, /pt=<n>|`pt`/);
  assert.match(doc, /map\.resources\.sietch_fallback/);
  assert.match(doc, /both the Cave row and its size row are on/);
  assert.match(text("CHANGELOG.md").split("\n## [0.4.2]")[0], /#273/);
  assert.match(text(".env.example"), /^# KYNES_FEED_SPLIT=/m);
  assert.match(doc, /404, an untagged list or another tag, for the whole map/);
  assert.match(doc, /503/);
  assert.match(doc, /may fall back for 30 seconds/);
  assert.match(doc, /a cave with no size shows whenever the Cave row is on/);
  assert.doesNotMatch(doc, /a cave with no size is always shown/);
  assert.match(text("docs/KNOWN-ISSUES.md"), /with `KYNES_FEED_SPLIT` on and a feed that serves `pt`/);
});

// #343: a request that got no answer said only `status: 0`; it now says whether it timed out or could not connect.
test("a list that got no answer is logged with why: a time-out or the network", async () => {
  const { createConsoleClient } = await import("../src/map/consoleClient.js");
  for (const [thrown, why] of [[Object.assign(new Error("x"), { name: "TimeoutError" }), "timeout"], [new Error("ECONNREFUSED 10.0.0.1"), "network"]]) {
    const client = createConsoleClient({ baseUrl: "http://127.0.0.1:1", apiKey: "k".repeat(20), fetchImpl: async () => { throw thrown; } });
    const logs = [];
    const source = createResourceSource({ client, log: (e, f) => logs.push([e, f]) });
    await source.ensure("HaggaBasin");
    assert.deepEqual(logs, [["map.resources.refresh_failed", { map: "HaggaBasin", status: 0, reason: why }]]);
  }
});

// #343: a list nobody had looked at for a while was logged as `empty`, as seen (cause not confirmed) on a live server. Past its grace the copy is not used, the store answered at
// once with the single list and said `empty`. The first look after a quiet spell waits for the new read, as the first look at a sietch does.
test("#343 store: a sietch's list past its grace is read again before the answer, not answered without", async () => {
  const { store, logs, advance } = storeWith({ serve: byPt({ "": [ore("u1")], 37: [ore("b1")] }) });
  assert.equal((await store.get("HaggaBasin", { partition: 37 })).resources, "live");
  advance(11 * 60_000);
  const again = await store.get("HaggaBasin", { partition: 37 });
  assert.equal(again.resources, "live");
  assert.ok(oreIds(again).some((id) => id.includes("b1")), oreIds(again).join(" "));
  assert.equal(logs.filter(([e]) => e === "map.resources.sietch_fallback").length, 0);
});

test("#343 store: the map's single list past its grace is read again before the answer too", async () => {
  const { store, advance } = storeWith({ serve: byPt({ "": [ore("u1")] }), split: false });
  assert.equal((await store.get("HaggaBasin")).resources, "live");
  advance(11 * 60_000);
  assert.equal((await store.get("HaggaBasin")).resources, "live");
});

test("#343 store: a feed that stopped answering holds no visitor back, and the fallback says the list expired", async () => {
  let down = false;
  const good = byPt({ "": [ore("u1")], 37: [ore("b1")] });
  const { store, logs, advance } = storeWith({ serve: (query) => (down && query.pt !== undefined ? new Promise(() => {}) : good(query)) });
  await store.get("HaggaBasin", { partition: 37 });
  down = true;
  advance(11 * 60_000);
  const late = new Promise((ok) => setTimeout(() => ok("held"), 8_000));
  const answer = await Promise.race([store.get("HaggaBasin", { partition: 37 }), late]);
  assert.notEqual(answer, "held", "the wait for a list is bounded");
  assert.equal(logs.find(([e]) => e === "map.resources.sietch_fallback")?.[1].why, "expired");
});

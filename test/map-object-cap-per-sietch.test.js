// kynes#233: the object limit (KYNES_MAX_OBJECTS) is each sietch's own, the same for every sietch, and is not added into one limit for the map. A crowded sietch is cut at the
// limit and never takes the room of another sietch's objects. Objects that carry no sietch count as one.
import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";

const NOW = 1_796_618_507_000;
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const hubOf = (opts = {}) => createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => NOW, timers: noTimers, ...opts });
const worm = (s, i) => ({ s, i, k: "worm", c: "BP_Crea_SandwormArrakis_C", x: i, y: s, z: 0 });
const snap = (objects) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "Survival_1", partition: 1, ready: true }, { map: "Survival_1", partition: 37, ready: true }], objects }) });
const field = (i, pt, extra = {}) => ({ i, k: "field", map: "HaggaBasin", c: "large", x: 1000, y: 2000, z: 0, st: "pre", ...(pt ? { pt } : {}), ...extra });
function viewerOf(hub, pt) {
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", pt, send: (event, payload) => sent.push([event, payload]) });
  return () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects; };
}

test("the stream: a crowded sietch is cut at the limit and another sietch keeps all of its objects", () => {
  const hub = hubOf({ maxObjects: 50 });
  const one = viewerOf(hub, 1);
  const other = viewerOf(hub, 37);
  // the crowded sietch (partition 1) comes first in the message, so one limit for all would leave nothing for the second
  const crowded = Array.from({ length: 80 }, (_, n) => worm(0, 1000 + n));
  const quiet = Array.from({ length: 10 }, (_, n) => worm(1, 2000 + n));
  hub.ingest(snap([...crowded, ...quiet]));
  assert.equal(one().length, 50, "the crowded sietch is cut at its own limit");
  assert.equal(other().length, 10, "the other sietch has all ten");
  assert.equal(hub.status().objects, 60);
});

test("the stream: two sietches that each fill the limit are both whole", () => {
  const hub = hubOf({ maxObjects: 40 });
  const one = viewerOf(hub, 1);
  const other = viewerOf(hub, 37);
  hub.ingest(snap([...Array.from({ length: 40 }, (_, n) => worm(0, 1000 + n)), ...Array.from({ length: 40 }, (_, n) => worm(1, 2000 + n))]));
  assert.equal(one().length, 40);
  assert.equal(other().length, 40);
});

test("the feed: a crowded sietch is cut at the limit and another sietch keeps all of its fields", () => {
  const hub = hubOf({ maxObjects: 30 });
  const one = viewerOf(hub, 1);
  const other = viewerOf(hub, 37);
  const crowded = Array.from({ length: 45 }, (_, n) => field(`field:${n},1`, 1));
  const quiet = Array.from({ length: 12 }, (_, n) => field(`field:${n},2`, 37));
  assert.equal(hub.ingestFeed({ t: NOW, objects: [...crowded, ...quiet] }), true);
  const feedOf = (list) => list.filter((o) => typeof o.i === "string" && o.i.startsWith("f:"));
  assert.equal(feedOf(one()).length, 30, "the crowded sietch is cut at its own limit");
  assert.equal(feedOf(other()).length, 12, "the other sietch has all twelve");
});

test("the feed: objects with no sietch count as one, cut at the limit as before", () => {
  const hub = hubOf({ maxObjects: 30 });
  const all = viewerOf(hub, null);
  hub.ingestFeed({ t: NOW, objects: Array.from({ length: 45 }, (_, n) => field(`field:${n},1`, 0)) });
  assert.equal(all().filter((o) => typeof o.i === "string" && o.i.startsWith("f:")).length, 30);
});

// ---- review of PR 236 --------------------------------------------------------------------------------------------------------------------------------------------------
const feedOf = (list) => list.filter((o) => typeof o.i === "string" && o.i.startsWith("f:"));
const MAP_COUNT = 3;

// M1: a sietch is a partition id of 1 to 999999, so one message can name far more than the 8 a map can run. The distinct sietches of one map in one message are bounded at MAX_INSTANCES (8):
// the objects of a ninth and later are left out.
test("the feed: at most 8 sietches of one map are held from one message, the objects of a ninth and later are left out", () => {
  const hub = hubOf({ maxObjects: 10 });
  const objects = [];
  for (let pt = 1; pt <= 9; pt += 1) for (let n = 0; n < 10; n += 1) objects.push(field(`field:${n},${pt}`, pt));
  assert.equal(hub.ingestFeed({ t: NOW, objects }), true);
  assert.equal(hub.status().objects, 80, "8 sietches of 10: the ninth is left out");
  const ninth = viewerOf(hub, 9);
  assert.equal(feedOf(ninth()).length, 0);
});

test("the stream: at most 8 sietches of one map are held from one message", () => {
  const hub = hubOf({ maxObjects: 10 });
  const sources = Array.from({ length: 9 }, (_, n) => ({ map: "Survival_1", partition: n + 1, ready: true }));
  const objects = [];
  for (let s = 0; s < 9; s += 1) for (let n = 0; n < 10; n += 1) objects.push(worm(s, 1000 * s + n));
  hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) });
  assert.equal(hub.status().objects, 80);
});

// M3: the bound of a whole message (the limit of every sietch a map can run, on every map), on both paths, with a message that names many sietches on every map.
test("the feed: a message naming 30 sietches on every map holds at most limit x 8 x maps", () => {
  const hub = hubOf({ maxObjects: 2 });
  const objects = [];
  for (const map of ["HaggaBasin", "DeepDesert", "PolarCap"]) for (let pt = 1; pt <= 30; pt += 1) for (let n = 0; n < 5; n += 1) objects.push(field(`field:${n},${pt}`, pt, { map }));
  hub.ingestFeed({ t: NOW, objects });
  assert.ok(hub.status().objects <= 2 * 8 * MAP_COUNT, `${hub.status().objects} held`);
  assert.ok(hub.status().objects > 0);
});

test("the stream: a message naming 30 sietches on every map holds at most limit x 8 x maps", () => {
  const hub = hubOf({ maxObjects: 2 });
  const maps = ["Survival_1", "DeepDesert_1", "PolarCap_1"];
  const sources = [];
  for (const map of maps) for (let pt = 1; pt <= 30; pt += 1) sources.push({ map, partition: pt, ready: true });
  const objects = [];
  for (let s = 0; s < sources.length; s += 1) for (let n = 0; n < 5; n += 1) objects.push(worm(s, 100 * s + n));
  hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) });
  assert.ok(hub.status().objects <= 2 * 8 * MAP_COUNT, `${hub.status().objects} held`);
});

// M2: a view that knows no instance (a map-type key, before any instance runs or is named) is sent the objects of every sietch; it is bounded to the limit of each source, as before sietches had
// their own: at most maxObjects feed objects and at most maxObjects from the stream, in the order the hub holds them (the order they arrived).
test("a view with no instance known is sent at most the limit of feed objects, whatever the number of sietches", () => {
  const hub = hubOf({ maxObjects: 20 });
  const all = viewerOf(hub, null);
  const objects = [];
  for (let pt = 1; pt <= 8; pt += 1) for (let n = 0; n < 20; n += 1) objects.push(field(`field:${n},${pt}`, pt));
  hub.ingestFeed({ t: NOW, objects });
  assert.equal(hub.status().objects, 160, "all eight sietches are held");
  assert.ok(feedOf(all()).length <= 20, `${feedOf(all()).length} sent`);
  assert.ok(feedOf(all()).length > 0);
});

// L1: copies of one id are one object: they do not use up the limit (the old check counted unique ids).
test("the feed: 30 copies of one id and then 30 distinct ids (one of them the same) keeps all 30 at a limit of 30", () => {
  const hub = hubOf({ maxObjects: 30 });
  hub.ingestFeed({ t: NOW, objects: [...Array.from({ length: 30 }, () => field("field:0,1", 1)), ...Array.from({ length: 30 }, (_, n) => field(`field:${n},1`, 1))] });
  assert.equal(hub.status().objects, 30, "30 distinct ids: the copies count once");
});

test("the stream: 30 copies of one id and then 30 distinct ids (one of them the same) keeps all 30 at a limit of 30", () => {
  const hub = hubOf({ maxObjects: 30 });
  hub.ingest(snap([...Array.from({ length: 30 }, () => worm(0, 0)), ...Array.from({ length: 30 }, (_, n) => worm(0, n))]));
  assert.equal(hub.status().objects, 30);
});

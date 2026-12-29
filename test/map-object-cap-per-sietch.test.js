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

// M2: a view that knows no instance (a map-type key, before any instance runs or is named) is bounded to the limit of each source, as before sietches had their own: at most maxObjects feed
// objects and at most maxObjects from the stream, in the order the hub holds them (the order they arrived). Objects tagged for two or more sietches prove the copies and are sent to no
// such view (review of #336), so what can exceed the limit there is one sietch's beside the untagged ones.
test("a view with no instance known is sent at most the limit of feed objects", () => {
  const hub = hubOf({ maxObjects: 20 });
  const all = viewerOf(hub, null);
  const objects = [];
  for (let n = 0; n < 20; n += 1) objects.push(field(`field:${n},0`), field(`field:${n},1`, 1));
  hub.ingestFeed({ t: NOW, objects });
  assert.equal(hub.status().objects, 40, "both buckets are held");
  assert.equal(feedOf(all()).length, 20, `${feedOf(all()).length} sent`);
});

test("a view with no instance known is sent nothing of eight sietches' tagged objects", () => {
  const hub = hubOf({ maxObjects: 20 });
  const all = viewerOf(hub, null);
  const objects = [];
  for (let pt = 1; pt <= 8; pt += 1) for (let n = 0; n < 20; n += 1) objects.push(field(`field:${n},${pt}`, pt));
  hub.ingestFeed({ t: NOW, objects });
  assert.equal(hub.status().objects, 160, "all eight sietches are held");
  assert.deepEqual(feedOf(all()), []);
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

// N1 of the delta review: WHICH 8 sietches are held must not depend on the order of the message. running() offers the lowest 8 ids, so the held set is the lowest 8 named, however they come; and
// the objects that carry no sietch are not one of the 8.
test("the feed: the same nine sietches in two orders hold the same eight (the lowest ids)", () => {
  const heldIn = (order) => {
    const hub = hubOf({ maxObjects: 10 });
    const objects = [];
    for (const pt of order) for (let n = 0; n < 3; n += 1) objects.push(field(`field:${n},${pt}`, pt));
    hub.ingestFeed({ t: NOW, objects });
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 40].map((pt) => feedOf(viewerOf(hub, pt)()).length);
  };
  const forward = heldIn([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const reverse = heldIn([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  const shuffled = heldIn([5, 9, 1, 8, 3, 7, 2, 6, 4]);
  assert.deepEqual(forward, [3, 3, 3, 3, 3, 3, 3, 3, 0, 0], "the lowest eight are held, the ninth is left out");
  assert.deepEqual(reverse, forward);
  assert.deepEqual(shuffled, forward);
});

test("the stream: the same nine sietches in two orders hold the same eight (the lowest ids)", () => {
  const heldIn = (order) => {
    const hub = hubOf({ maxObjects: 10 });
    const sources = order.map((pt) => ({ map: "Survival_1", partition: pt, ready: true }));
    const objects = [];
    for (let s = 0; s < order.length; s += 1) for (let n = 0; n < 3; n += 1) objects.push(worm(s, 1000 * order[s] + n));
    hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) });
    return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((pt) => viewerOf(hub, pt)().length);
  };
  const forward = heldIn([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(forward, [3, 3, 3, 3, 3, 3, 3, 3, 0]);
  assert.deepEqual(heldIn([9, 8, 7, 6, 5, 4, 3, 2, 1]), forward);
  assert.deepEqual(heldIn([4, 9, 2, 7, 1, 8, 5, 3, 6]), forward);
});

test("the feed: eight sietches and an object with no sietch keep all nine (the untagged group is not one of the eight), whatever the order", () => {
  for (const untaggedFirst of [true, false]) {
    const hub = hubOf({ maxObjects: 10 });
    const objects = [];
    for (let pt = 1; pt <= 8; pt += 1) objects.push(field(`field:0,${pt}`, pt));
    const plain = field("field:9,9", 0);
    if (untaggedFirst) objects.unshift(plain); else objects.push(plain);
    hub.ingestFeed({ t: NOW, objects });
    assert.equal(hub.status().objects, 9, `untagged ${untaggedFirst ? "first" : "last"}`);
  }
});

// N2: a position event names the agent's id; an object the snapshot left out (a ninth sietch) is not in byAgent, so a delta can neither move it nor bring it back.
test("the stream: a position event for an object the snapshot left out changes nothing", () => {
  const hub = hubOf({ maxObjects: 10 });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const sources = Array.from({ length: 9 }, (_, n) => ({ map: "Survival_1", partition: n + 1, ready: true }));
  const objects = [];
  for (let s = 0; s < 9; s += 1) objects.push(worm(s, 5000 + s));
  hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) });
  assert.equal(hub.status().objects, 8);
  hub.ingest({ event: "pos", data: JSON.stringify({ d: [[5008, 1, 2, 3], [5000, 7, 8, 9]], r: [5008] }) });
  hub.tick();
  assert.equal(hub.status().objects, 8, "the left-out object did not come back");
  const moved = sent.filter(([e]) => e === "pos").flatMap(([, p]) => p.d.map((d) => d[0]));
  assert.ok(!moved.includes(5008), "no delta names it");
});

// #247: a sietch is picked by the objects that are kept. An object that is left out (wrong kind, bad position, bad state) names no sietch, so junk on a low id never takes one of the 8 places.
test("the stream: junk objects on the lowest sietch do not take one of the 8 places (nine sietches, the first holds only junk)", () => {
  const hub = hubOf({ maxObjects: 10 });
  const sources = Array.from({ length: 9 }, (_, n) => ({ map: "Survival_1", partition: n + 1, ready: true }));
  const objects = [{ s: 0, i: 1, k: "nonsense", c: "x", x: 1, y: 1 }, { s: 0, i: 2, k: "worm", c: "x", x: "far", y: 1 }];
  for (let s = 1; s < 9; s += 1) for (let n = 0; n < 3; n += 1) objects.push(worm(s, 1000 * s + n));
  hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) });
  assert.equal(hub.status().objects, 24, "the eight sietches that hold real objects are all held, the ninth included");
  assert.equal(viewerOf(hub, 9)().length, 3);
});

test("the feed: junk objects on the lowest sietch do not take one of the 8 places (nine sietches, the first holds only junk)", () => {
  const hub = hubOf({ maxObjects: 10 });
  const objects = [field("field:0,1", 1, { st: "nonsense" }), field("field:1,1", 1, { x: "far" }), field("field:2,1", 1, { k: "nonsense" })];
  for (let pt = 2; pt <= 9; pt += 1) for (let n = 0; n < 3; n += 1) objects.push(field(`field:${n},${pt}`, pt));
  assert.equal(hub.ingestFeed({ t: NOW, objects }), true);
  assert.equal(hub.status().objects, 24, "the eight sietches that hold real objects are all held, the ninth included");
  assert.equal(viewerOf(hub, 9)().filter((o) => typeof o.i === "string" && o.i.startsWith("f:")).length, 3);
});

test("the feed: a bad sietch tag on the lowest sietch does not take a place either, and is still reported as malformed", () => {
  const logs = [];
  const hub = hubOf({ maxObjects: 10, log: (event) => logs.push(event) });
  const objects = [field("field:0,1", 7000000)];
  for (let pt = 2; pt <= 10; pt += 1) objects.push(field(`field:0,${pt}`, pt));
  hub.ingestFeed({ t: NOW, objects });
  assert.equal(hub.status().objects, 8, "the bad tag names no sietch; eight valid ones are held");
  assert.ok(logs.includes("map.feed.pt_malformed"), "the malformed tag is still reported");
});

// #247: the stream pre-pass is guarded like the feed's: an entry whose reading throws (a source whose map is an object with its own toString: JSON can carry that) is skipped alone.
test("the stream: an entry whose reading throws is skipped alone, the rest of the snapshot is used, and the log says only the error's name", () => {
  const logs = [];
  const hub = hubOf({ log: (event, fields) => logs.push({ event, fields }) });
  const sources = [{ map: { toString: 1, secret: "SOURCE-TEXT" }, partition: 1, ready: true }, { map: "Survival_1", partition: 37, ready: true }];
  const objects = [worm(0, 1), worm(1, 2), worm(1, 3)];
  assert.doesNotThrow(() => hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) }));
  assert.equal(hub.status().objects, 2, "the two readable objects are kept");
  const line = logs.find((l) => l.event === "map.stream.object_unreadable");
  assert.ok(line, "one line says so");
  assert.equal(line.fields.skipped, 2, "the one entry and the one source that could not be read");
  assert.equal(line.fields.error, "TypeError");
  assert.ok(!JSON.stringify(logs).includes("SOURCE-TEXT"), "nothing of the entry's text is logged");
});

// #247 review F2: an entry whose class or height cannot be read (JSON can carry {"toString":1}) is skipped, and it must not have named its sietch first.
test("the stream: entries that throw when read name no sietch (nine sietches, the first holds only such entries)", () => {
  const hub = hubOf({ maxObjects: 10 });
  const sources = Array.from({ length: 9 }, (_, n) => ({ map: "Survival_1", partition: n + 1, ready: true }));
  const objects = [{ s: 0, i: 1, k: "worm", c: { toString: 1 }, x: 1, y: 1 }, { s: 0, i: 2, k: "worm", c: "x", x: 1, y: 1, z: { toString: 1, valueOf: 1 } }];
  for (let s = 1; s < 9; s += 1) for (let n = 0; n < 3; n += 1) objects.push(worm(s, 1000 * s + n));
  assert.doesNotThrow(() => hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects }) }));
  assert.equal(hub.status().objects, 24, "the eight sietches that hold readable objects are all held, the ninth included");
  assert.equal(viewerOf(hub, 9)().length, 3);
});

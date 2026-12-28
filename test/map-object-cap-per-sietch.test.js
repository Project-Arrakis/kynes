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

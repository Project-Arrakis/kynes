// #226: a feed that stays connected but sends only snapshots the service refuses (no `objects` list) must not keep its old marks for ever. The bytes still arrive, so the feed's
// watchdog is satisfied and `status().feed` stays connected; the marks are withdrawn once no snapshot has been accepted for FEED_SNAPSHOT_MAX_AGE_MS.
import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub, FEED_SNAPSHOT_MAX_AGE_MS } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";

const NOW = 1_796_618_507_000;
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
function hubWith() {
  const logs = [];
  let t = NOW;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => t, log: (...a) => logs.push(a), timers: noTimers });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const feedObjects = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => typeof o.i === "string" && o.i.startsWith("f:")); };
  return { hub, logs, feedObjects, advance: (ms) => { t += ms; } };
}
const ship = (i) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st: "falling" });

test("feed age #226: only refused messages for longer than the limit withdraw the feed's objects, once, and the feed stays connected", () => {
  const { hub, logs, feedObjects, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a"), ship("b")] });
  assert.equal(feedObjects().length, 2);
  advance(FEED_SNAPSHOT_MAX_AGE_MS - 1000);
  assert.equal(hub.ingestFeed({ t: NOW, objects: null }), false);
  assert.equal(feedObjects().length, 2, "just inside the limit: the marks stay");
  advance(2000);
  assert.equal(hub.ingestFeed({ t: NOW, objects: null }), false);
  assert.equal(feedObjects().length, 0, "past the limit with no accepted snapshot: withdrawn");
  assert.equal(hub.status().feed.connected, true, "the link itself is still up: only the objects are withdrawn");
  assert.equal(logs.filter(([n]) => n === "map.feed.snapshot_expired").length, 1, "said once");
  advance(60_000);
  hub.tick();
  assert.equal(logs.filter(([n]) => n === "map.feed.snapshot_expired").length, 1, "still once");
});

test("feed age #226: a good snapshot inside the limit keeps the marks, and one after the drop brings them back", () => {
  const { hub, feedObjects, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  for (let n = 0; n < 5; n += 1) { advance(FEED_SNAPSHOT_MAX_AGE_MS - 5000); hub.ingestFeed({ t: NOW, objects: [ship("a")] }); assert.equal(feedObjects().length, 1, `round ${n}`); }
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000);
  assert.equal(feedObjects().length, 0);
  hub.ingestFeed({ t: NOW, objects: [ship("b")] });
  assert.deepEqual(feedObjects().map((o) => o.i), ["f:b"]);
});

// L5 of the review: the limit is exact. Exactly FEED_SNAPSHOT_MAX_AGE_MS after the last accepted snapshot is not expired; one millisecond more is.
test("feed age #226: exactly 60,000 ms since the last accepted snapshot keeps the marks, 60,001 ms withdraws them", () => {
  assert.equal(FEED_SNAPSHOT_MAX_AGE_MS, 60_000);
  const { hub, feedObjects, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(60_000);
  assert.equal(feedObjects().length, 1, "60,000 ms: not expired");
  advance(1);
  assert.equal(feedObjects().length, 0, "60,001 ms: expired");
});

// #241: the age of the last accepted snapshot is measured with a monotonic clock, not the wall clock: a step of the wall clock (a correction, a machine waking up) neither
// withdraws the marks early nor keeps them longer. The wall clock stays what stamps the data (`serverT`, history).
function hubWithTwoClocks() {
  let wall = NOW;
  let mono = 1000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => wall, monotonic: () => mono, timers: noTimers });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const feedObjects = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => typeof o.i === "string" && o.i.startsWith("f:")); };
  return { hub, feedObjects, stepWall: (ms) => { wall += ms; }, advance: (ms) => { wall += ms; mono += ms; } };
}

test("feed age #241: a forward step of the wall clock does not withdraw the marks, and a backward step does not keep them", () => {
  const { hub, feedObjects, stepWall, advance } = hubWithTwoClocks();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  assert.equal(feedObjects().length, 1);
  stepWall(10 * 60_000); // the wall clock jumps forward ten minutes in a second: no time has passed
  assert.equal(feedObjects().length, 1, "a forward step of the wall clock withdraws nothing");
  stepWall(-20 * 60_000); // and back again, further
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000); // the real age is now past the limit, whatever the wall clock reads
  assert.equal(feedObjects().length, 0, "a backward step of the wall clock does not keep the marks past the real age");
});

test("feed age #241: with no monotonic clock given, the injected `now` is used for the age (the other tests)", () => {
  const { hub, feedObjects, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000);
  assert.equal(feedObjects().length, 0);
});

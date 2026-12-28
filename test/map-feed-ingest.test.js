// The feed's `snap` ingest is parsing of input from another program (#210): one odd object must cost only itself, and a message that is not a snapshot at all
// must not be read as "the feed reports nothing". Failure injection: bad objects among good ones, a missing, null or wrongly typed list, a huge list, wrong types
// in every field, and the whole path from the stream's text to the hub.
import test from "node:test";
import assert from "node:assert/strict";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createFeedSource } from "../src/map/feedSource.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";

const NOW = 1_796_618_507_000;
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };

function hubWith(opts = {}) {
  const logs = [];
  let t = NOW;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => t, log: (...a) => logs.push(a), timers: noTimers, ...opts });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const feedObjects = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => typeof o.i === "string" && o.i.startsWith("f:")); };
  return { hub, logs, feedObjects, advance: (ms) => { t += ms; } };
}
const field = (i, st = "pre", extra = {}) => ({ i, k: "field", map: "HaggaBasin", c: "large", x: 1000, y: 2000, z: 0, st, ...extra });
const ship = (i, st = "falling", extra = {}) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st, ...extra });
const ids = (list) => list.map((o) => o.i).sort();

// ---- one object must not drop the frame ----------------------------------------------------------------------------
test("feed ingest #210: an object of a kind with no state list costs only itself (roam, storm-spawn in a snapshot)", () => {
  const { hub, feedObjects } = hubWith();
  assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [ship("a"), { i: "r1", k: "roam", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "moving" }, field("b"), { i: "s1", k: "storm-spawn", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "x" }] }));
  assert.deepEqual(ids(feedObjects()), ["f:a", "f:b"], "the ship and the field are kept, the two odd objects are skipped");
});

test("feed ingest #210: wrong types in any field skip that object only, and never throw", () => {
  const { hub, feedObjects } = hubWith();
  const bad = [
    null, undefined, 0, 1, "ship", true, [], [1, 2], {}, { k: "ship" },
    ship("n1", { toString: 1 }), ship(7), ship(null), ship(""), ship("x".repeat(65)), ship("c1", "falling", { c: { a: 1 } }), ship("c2", "falling", { c: "UPPER lower!" }),
    ship("m1", "falling", { map: null }), ship("m2", "falling", { map: { a: 1 } }), ship("m3", "falling", { map: 12 }), ship("m4", "falling", { map: "Nowhere" }),
    ship("x1", "falling", { x: "abc" }), ship("x3", "falling", { x: {} }), ship("x5", "falling", { y: Infinity }), ship("x6", "falling", { y: NaN }),
    ship("s1", ["falling"]), ship("s2", { a: 1 }), ship("s3", null), ship("s4", 5), ship("s5", "FALLING"), ship("s6", "x"),
    { ...ship("k1"), k: { a: 1 } }, { ...ship("k2"), k: ["ship"] }, { ...ship("k3"), k: "__proto__" }, { ...ship("k4"), k: "constructor" }, { ...ship("k5"), k: "toString" }, { ...ship("k6"), k: 5 }, { ...ship("k7"), k: null },
    ship("p1", "falling", { pt: "x" }), ship("p2", "falling", { pt: -1 }), ship("p3", "falling", { pt: {} }), ship("p4", "falling", { pt: [1] }),
    ship("e1", "falling", { e: {} }), ship("f1", "falling", { f: [] }), ship("p5", "falling", { p: "0.5" })
  ];
  const good = [field("g1"), ship("g2", "landed"), field("g3", "bloom", { f: 0.5 })];
  assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [...bad.slice(0, 20), good[0], ...bad.slice(20), good[1], good[2]] }));
  const kept = ids(feedObjects());
  for (const g of ["f:g1", "f:g2", "f:g3"]) assert.ok(kept.includes(g), `${g} is kept: ${kept.join(",")}`);
  // the odd objects whose only fault is a field the page does not read (e, f, a string p) are kept as the sanitising code always did; none of the others is
  for (const b of ["n1", "c1", "c2", "m1", "m2", "m3", "m4", "x1", "x3", "x5", "x6", "s1", "s2", "s3", "s4", "s5", "s6", "k1", "k2", "k3", "k4", "k5", "k6", "k7", "p1", "p2", "p3", "p4"]) assert.ok(!kept.includes(`f:${b}`), `${b} is skipped`);
});

test("feed ingest #210: a kind that is allowed but has no state list never reaches the states table (every allowed kind is safe)", () => {
  for (const kind of FEED_KINDS) {
    const { hub, feedObjects } = hubWith();
    assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [{ i: "o1", k: kind, map: "HaggaBasin", c: "large", x: 1, y: 2, z: 0, st: "zzz" }, ship("keep")] }), kind);
    assert.ok(ids(feedObjects()).includes("f:keep"), `${kind}: the ship in the same snapshot is kept`);
  }
});

// ---- a message that is not a snapshot must not clear the map -----------------------------------------------------
const NOT_SNAPSHOTS = { "no objects key": { t: NOW }, "objects null": { t: NOW, objects: null }, "objects an object": { t: NOW, objects: { a: ship("z") } }, "objects a string": { t: NOW, objects: "[]" }, "objects a number": { t: NOW, objects: 3 }, "objects true": { t: NOW, objects: true }, "payload null": null, "payload a list": [ship("z")], "payload a string": "snap", "payload a number": 7 };
for (const [name, payload] of Object.entries(NOT_SNAPSHOTS)) {
  test(`feed ingest #210: ${name}: refused, logged, and the feed's objects stay`, () => {
    const { hub, logs, feedObjects } = hubWith();
    hub.ingestFeed({ t: NOW, objects: [ship("keep"), field("keep2")] });
    assert.deepEqual(ids(feedObjects()), ["f:keep", "f:keep2"]);
    const before = hub.status().feed.lastEventAt;
    assert.equal(hub.status().objects, 2);
    assert.equal(hub.ingestFeed(payload), false, "reported as not accepted");
    assert.deepEqual(ids(feedObjects()), ["f:keep", "f:keep2"], "the marks stay until a real snapshot replaces them");
    assert.equal(hub.status().objects, 2, "the hub still holds both: nothing was withdrawn");
    assert.equal(hub.status().feed.lastEventAt, before, "a refused message does not count as a fresh snapshot");
    assert.ok(logs.some(([n]) => n === "map.feed.snapshot_refused"), "it is logged");
  });
}

test("feed ingest #210: a refused snapshot is logged at most once a minute, with a running count", () => {
  const { hub, logs, advance } = hubWith();
  for (let n = 0; n < 30; n += 1) hub.ingestFeed({ t: NOW });
  assert.equal(logs.filter(([n]) => n === "map.feed.snapshot_refused").length, 1);
  advance(61_000);
  hub.ingestFeed({ t: NOW });
  const entries = logs.filter(([n]) => n === "map.feed.snapshot_refused");
  assert.equal(entries.length, 2);
  assert.equal(entries[1][1].refused, 31, "the count is the total since the service started");
});

test("feed ingest #210: an explicit empty list still clears the feed's objects (what the feed sends when its data is stale) and a good snapshot is accepted", () => {
  const { hub, feedObjects } = hubWith();
  assert.equal(hub.ingestFeed({ t: NOW, objects: [ship("a"), field("b")] }), true);
  assert.equal(feedObjects().length, 2);
  assert.equal(hub.ingestFeed({ t: NOW + 1, objects: [] }), true);
  assert.equal(feedObjects().length, 0, "[] withdraws every field and ship");
});

// ---- a huge list -----------------------------------------------------------------------------------------------------
test("feed ingest #210: a huge list is bounded: maxObjects kept, odd entries cost nothing, no crash", () => {
  const { hub, feedObjects } = hubWith({ maxObjects: 50 });
  const junk = Array.from({ length: 200_000 }, (_, n) => (n % 3 === 0 ? {} : n % 3 === 1 ? { k: "roam", i: String(n) } : null));
  const valid = Array.from({ length: 200 }, (_, n) => field(`v${n}`));
  assert.equal(hub.ingestFeed({ t: NOW, objects: [...junk, ...valid] }), true, "a list of 200,000 odd entries is read to the end");
  assert.equal(feedObjects().length, 50, "the first 50 valid objects are kept");
  assert.equal(hub.status().objects, 50, "and nothing else is held");
});

// ---- the whole path: the stream's text, a bad frame, a good one ---------------------------------------------------------
test("feed source #210: a snapshot with a roam object and a later snapshot without a list; the ship from the good frame stays", async () => {
  const { hub, logs, feedObjects } = hubWith();
  const frames = [
    `event: snap\ndata: ${JSON.stringify({ t: NOW, objects: [ship("a"), { i: "r", k: "roam", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "moving" }] })}\n\n`,
    `event: snap\ndata: ${JSON.stringify({ t: NOW + 1 })}\n\n`,
    `event: snap\ndata: ${JSON.stringify({ t: NOW + 2, objects: null })}\n\n`
  ];
  const client = { openStream: async (_p, { signal }) => ({ body: (async function* body() {
    for (const f of frames) yield Buffer.from(f);
    await new Promise((resolve) => { if (signal?.aborted) resolve(); else signal?.addEventListener("abort", resolve); });
  })() }) };
  const source = createFeedSource({ client, hub, now: () => NOW, timers: noTimers });
  source.start();
  for (let i = 0; i < 80; i += 1) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids(feedObjects()), ["f:a"], "the ship survives the roam object's frame and the two lists that are not lists");
  assert.ok(logs.some(([n]) => n === "map.feed.snapshot_refused"));
  source.stop();
});

// ---- a value that cannot be turned into text or a number must not kill the frame (review M1) ------------------------
// JSON can give an object with an own, non-callable toString: String() and Number() of it throw a TypeError. Every field is read without coercing a value of
// the wrong type, and one object can never end the frame.
const WEIRD = { "an object with a toString that is not a function": { toString: 1 }, "an object with toString and valueOf that are not functions": { toString: 1, valueOf: 1 }, "a null prototype object": Object.assign(Object.create(null), { a: 1 }), "an array": [1, 2], "an array holding an object": [{ toString: 1 }], null: null, "a boolean": true };
// What becomes of the odd object itself (#227): a wrong type in the map, class, place, id, state, kind or partition tag skips it; a wrong type in the height, the eruption time, the
// remaining share or the fall progress keeps it and leaves that value out. A `null` partition tag is no tag (kept).
const SKIPPED_KEYS = ["map", "c", "x", "y", "i", "st", "k"];
const KEPT_KEYS = ["z", "e", "f", "p"];
for (const key of ["map", "c", "x", "y", "z", "e", "f", "p", "i", "pt", "st", "k"]) {
  for (const [what, value] of Object.entries(WEIRD)) {
    test(`feed ingest #210 M1: ${key} set to ${what}: no throw, the good ship in the same snapshot is kept`, () => {
      const { hub, feedObjects } = hubWith();
      const odd = { ...ship("odd"), [key]: value };
      assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [ship("good1"), odd, key === "k" ? ship("x") : ship("odd2", "falling", { [key]: value }), ship("good2", "landed")] }));
      const kept = ids(feedObjects());
      assert.ok(kept.includes("f:good1") && kept.includes("f:good2"), `${key}: ${kept.join(",")}`);
      if (SKIPPED_KEYS.includes(key)) assert.ok(!kept.includes("f:odd"), `${key} of the wrong type skips the object`);
      if (KEPT_KEYS.includes(key)) assert.ok(kept.includes("f:odd"), `${key} of the wrong type keeps the object and leaves the value out`);
      if (key === "pt") assert.equal(kept.includes("f:odd"), value === null, "a null tag is no tag; any other wrong tag skips the object");
    });
  }
}

// #227: `f` (the yield left) that is null, true or an empty text is not a number: the object is kept and the share reads -1 (unknown), never 0.
test("feed ingest #227: a bloom field with f null, true, an empty text or a list reads f -1; a number is kept", () => {
  const { hub, feedObjects } = hubWith();
  const odd = [null, true, "", " ", [], {}].map((f, n) => field(`n${n}`, "bloom", { f }));
  hub.ingestFeed({ t: NOW, objects: [...odd, field("ok", "bloom", { f: 0.5 }), field("zero", "bloom", { f: 0 })] });
  const byId = new Map(feedObjects().map((o) => [o.i, o]));
  for (let n = 0; n < odd.length; n += 1) assert.equal(byId.get(`f:n${n}`)?.f, -1, `f of ${JSON.stringify(odd[n].f)} reads -1`);
  assert.equal(byId.get("f:ok").f, 0.5);
  assert.equal(byId.get("f:zero").f, 0, "a real zero stays 0");
});

// #227: the log line of a skipped object names the kind of error (its name, never its message: a message may carry the object's text).
test("feed ingest #227: map.feed.object_unreadable names the error's type and never its message", () => {
  const { hub, logs } = hubWith();
  const getter = Object.defineProperty({ i: "g", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "falling" }, "k", { get() { throw new RangeError("secret-text-in-the-message"); } });
  hub.ingestFeed({ t: NOW, objects: [ship("good"), getter] });
  const line = logs.find(([n]) => n === "map.feed.object_unreadable");
  assert.ok(line, "it is logged");
  assert.equal(line[1].skipped, 1);
  assert.equal(line[1].error, "RangeError", "the error's name is there");
  assert.ok(!JSON.stringify(line).includes("secret-text-in-the-message"), "its message is not");
});

test("feed ingest #210 M1: one object can never end the frame, whatever it does when it is read (a getter that throws)", () => {
  const { hub, logs, feedObjects } = hubWith();
  const hostile = new Proxy({}, { get() { throw new Error("boom"); }, has() { throw new Error("boom"); } });
  const getter = Object.defineProperty({ i: "g", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "falling" }, "k", { get() { throw new Error("boom"); } });
  assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [ship("good1"), hostile, getter, ship("good2")] }));
  assert.deepEqual(ids(feedObjects()), ["f:good1", "f:good2"]);
  assert.ok(logs.some(([n, d]) => n === "map.feed.object_unreadable" && d.skipped === 2), "it is logged, with the count");
});

test("feed source #210 M1: a frame with a toString-less object next to a good ship reaches the hub with the ship kept", async () => {
  const { hub, feedObjects } = hubWith();
  const frames = [`event: snap\ndata: ${JSON.stringify({ t: NOW, objects: [ship("good"), { i: "a", k: "ship", st: "falling", map: { toString: 1 }, c: "x", x: 1, y: 2 }] })}\n\n`];
  const client = { openStream: async (_p, { signal }) => ({ body: (async function* body() {
    for (const f of frames) yield Buffer.from(f);
    await new Promise((resolve) => { if (signal?.aborted) resolve(); else signal?.addEventListener("abort", resolve); });
  })() }) };
  const source = createFeedSource({ client, hub, now: () => NOW, timers: noTimers });
  source.start();
  for (let i = 0; i < 80; i += 1) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids(feedObjects()), ["f:good"]);
  source.stop();
});

// L8 of the review: the catch that names the error is total. A thrown null or undefined, a thrown value whose name is a getter that throws, a name that is not text or is very long never end the
// frame; the object alone is skipped and the line says "unknown" (or the name cut to 40 characters).
test("feed ingest #227: whatever an object throws when it is read, the frame goes on and the line names it safely", () => {
  const thrower = (what) => Object.defineProperty({ i: "g", map: "HaggaBasin", c: "x", x: 1, y: 2, st: "falling" }, "k", { get() { throw what(); } });
  const badName = () => Object.defineProperty({}, "name", { get() { throw new Error("name getter"); } });
  const cases = [[() => null, "unknown"], [() => undefined, "unknown"], [badName, "unknown"], [() => ({ name: 5 }), "unknown"], [() => ({ name: "" }), "unknown"], [() => ({ name: "E".repeat(100) }), "E".repeat(40)], [() => "a string", "unknown"]];
  for (const [what, want] of cases) {
    const { hub, logs, feedObjects } = hubWith();
    assert.doesNotThrow(() => hub.ingestFeed({ t: NOW, objects: [ship("good1"), thrower(what), ship("good2")] }));
    assert.deepEqual(ids(feedObjects()), ["f:good1", "f:good2"], `the good objects stay (${want})`);
    const line = logs.find(([n]) => n === "map.feed.object_unreadable");
    assert.ok(line, "it is logged");
    assert.equal(line[1].error, want);
  }
});

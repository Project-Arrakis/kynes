// #275: the Console's polled objects (storms and the Coriolis storm) are read under the same guard as the stream's snapshot (#247) and the feed's (#210): a source or an entry whose
// reading throws is skipped alone, counted, and logged once a minute with the error's name only; the good storms of the same answer are kept.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
function setup() {
  let t = 1_000_000;
  const logs = [];
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, timers: noTimers, now: () => t, log: (n, d) => logs.push([n, d]) });
  const sent = [];
  hub.subscribe({ map: "DeepDesert", send: (event, payload) => sent.push([event, payload]) });
  return { hub, sent, logs, advance: (ms) => { t += ms; } };
}
const storm = (i, extra = {}) => ({ i, k: "storm", c: "BP_SandStorm_C", x: 120000, y: -340000, z: 0, s: 0, yaw: 90, ...extra });
const sources = [{ map: "deepdesert_1", partition: 1, ready: true, n: 1 }, { map: "survival_1", partition: 2, ready: true, n: 1 }];
const bomb = { toString: 1 }; // JSON can carry it; String() and Number() of it throw
const lastSnap = (sent) => sent.filter(([e]) => e === "snap").at(-1)[1];
const stormIds = (sent) => lastSnap(sent).objects.filter((o) => o.k === "storm").map((o) => o.i).sort();

test("an entry whose field cannot be converted is skipped alone; the good storm of the same answer is kept and one line is logged", () => {
  const { hub, sent, logs } = setup();
  assert.equal(hub.ingestObjects({ sources, objects: [storm(1), storm(2, { c: bomb }), storm(3, { x: bomb }), storm(4, { z: bomb }), storm(5, { i: bomb })] }), true, "an answer with bad entries is still an answer");
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1"]);
  const lines = logs.filter(([n]) => n === "map.polled.object_unreadable");
  assert.equal(lines.length, 1);
  assert.equal(lines[0][1].skipped, 4);
  assert.equal(lines[0][1].error, "TypeError");
  assert.ok(!JSON.stringify(lines).includes("toString"), "the entry's text is never logged");
});

test("a source whose map cannot be converted is skipped alone: its objects go, the other source's storms stay, and the poll does not fail", () => {
  const { hub, sent, logs } = setup();
  const src = [{ map: bomb, partition: 1, ready: true }, { map: "deepdesert_1", partition: 2, ready: true }];
  assert.equal(hub.ingestObjects({ sources: src, objects: [storm(1, { s: 0 }), storm(2, { s: 1 })] }), true);
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.2:2"]);
  assert.ok(logs.some(([n, d]) => n === "map.polled.object_unreadable" && d.skipped >= 1));
});

test("a bad entry does not drop the storms the poll already held (the old behaviour dropped them all after the allowed misses)", () => {
  const { hub, sent } = setup();
  hub.ingestObjects({ sources, objects: [storm(1), storm(2)] });
  for (let n = 0; n < 6; n += 1) hub.ingestObjects({ sources, objects: [storm(1), storm(2), storm(9, { c: bomb })] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1", "p:deepdesert_1.1:2"]);
});

test("one line a minute at most, and a later bad answer after the minute logs again", () => {
  const { hub, logs, advance } = setup();
  const bad = { sources, objects: [storm(1), storm(2, { c: bomb })] };
  hub.ingestObjects(bad); hub.ingestObjects(bad); advance(30_000); hub.ingestObjects(bad);
  assert.equal(logs.filter(([n]) => n === "map.polled.object_unreadable").length, 1);
  advance(31_000); hub.ingestObjects(bad);
  assert.equal(logs.filter(([n]) => n === "map.polled.object_unreadable").length, 2);
});

test("a good answer logs nothing, and the answer that is not a snapshot is still refused", () => {
  const { hub, logs } = setup();
  assert.equal(hub.ingestObjects({ sources, objects: [storm(1)] }), true);
  assert.equal(logs.filter(([n]) => n === "map.polled.object_unreadable").length, 0);
  assert.equal(hub.ingestObjects({ sources }), false);
  assert.equal(hub.ingestObjects(null), false);
});

test("a source that says it is not ready still keeps its last storms, and its sietch is not listed (unchanged by the guard)", () => {
  const { hub, sent } = setup();
  hub.ingestObjects({ sources, objects: [storm(1)] });
  hub.ingestObjects({ sources: [{ ...sources[0], ready: false }, sources[1]], objects: [] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1"], "kept for the allowed misses");
});

// F1 of the independent read: `info[o.s]` took any value as an index, so s = "__proto__" reached Array.prototype and half-built an entry.
test("a source index that is not a whole number inside the list is no source: the entry is skipped and nothing half-built is stored", () => {
  for (const bad of ["__proto__", "constructor", "length", "1", -1, 1.5, 99, null, {}, [0]]) {
    const { hub, sent } = setup();
    assert.equal(hub.ingestObjects({ sources, objects: [storm(1), storm(7, { s: bad })] }), true, String(bad));
    hub.tick();
    const objs = lastSnap(sent).objects;
    assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1"], `s = ${JSON.stringify(bad)}`);
    assert.ok(objs.every((o) => typeof o.m === "string" && !String(o.i).includes("undefined")), `nothing half-built for s = ${JSON.stringify(bad)}`);
  }
});

// F2 of the independent read: before the guard a failed poll kept every storm for the allowed misses; an unreadable entry or source must not drop a HELD storm at once either.
test("a held storm whose entry turns unreadable is kept for the allowed misses, then goes; a storm that is gone stays gone after the same grace", () => {
  const { hub, sent } = setup();
  hub.ingestObjects({ sources, objects: [storm(1), storm(2)] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1", "p:deepdesert_1.1:2"]);
  hub.ingestObjects({ sources, objects: [storm(1, { c: bomb }), storm(2)] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1", "p:deepdesert_1.1:2"], "kept after one unreadable poll");
  hub.ingestObjects({ sources, objects: [storm(1, { c: bomb }), storm(2)] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1", "p:deepdesert_1.1:2"], "kept after two");
  hub.ingestObjects({ sources, objects: [storm(1, { c: bomb }), storm(2)] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:2"], "gone after the third, as for a source that is not ready");
});

test("a held storm whose source turns unreadable gets the same grace", () => {
  const { hub, sent } = setup();
  hub.ingestObjects({ sources, objects: [storm(1)] });
  hub.tick();
  hub.ingestObjects({ sources: [{ map: bomb, partition: 1 }, sources[1]], objects: [storm(1)] });
  hub.tick();
  assert.deepEqual(stormIds(sent), ["p:deepdesert_1.1:1"], "kept after one poll with an unreadable source");
});

test("docs: the known issue is gone and the changelog says it", () => {
  assert.doesNotMatch(text("docs/KNOWN-ISSUES.md"), /\(#275\)/);
  assert.match(text("CHANGELOG.md").split("\n## [0.4.0]")[0], /#275\b/);
});

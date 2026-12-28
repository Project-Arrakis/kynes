// #306: what the feed snapshot expiry says, what a snapshot that throws leaves behind, and a late tick that must not expire anything.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createRealtimeHub, FEED_SNAPSHOT_MAX_AGE_MS } from "../src/map/realtimeHub.js";
import { createFeedSource } from "../src/map/feedSource.js";
import { createLoopDelay } from "../src/map/loopDelay.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";

const NOW = 1_796_618_507_000;
const idle = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const enc = new TextEncoder();
const frame = (event, data) => enc.encode(`event: ${event}\ndata: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);
const ship = (i) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st: "falling" });
const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---- the feed source: a snapshot that throws is counted and logged, never silent -------------------------------------------------
async function runSource({ frames, ingestFeed, clock }) {
  clock.m ??= 5_000; // the monotonic clock, apart from the wall clock
  const logs = [];
  let diag = null;
  const hub = { setFeedConnected() {}, ingestFeed, ingestBreach() {}, ingestStormSpawn() {}, ingestRoam() {}, setFeedDiagnostics: (fn) => { diag = fn; } };
  const client = { openStream: async () => ({ body: (async function* body() { for (const f of frames) yield f; await new Promise(() => {}); })() }) };
  const source = createFeedSource({ client, hub, now: () => clock.t, monotonic: () => clock.m, log: (...a) => logs.push(a), timers: idle });
  source.start();
  for (let i = 0; i < 60; i += 1) await new Promise((r) => setImmediate(r));
  source.stop();
  return { logs, diag: () => diag?.() };
}

test("#306 feedSource: a snapshot whose reading throws is counted and logged by the error's name only, at most once a minute, and the stream carries on", async () => {
  const clock = { t: NOW };
  const applied = [];
  let n = 0;
  const ingestFeed = (b) => { n += 1; if (n <= 2) throw new TypeError("secret object text 12345"); applied.push(b); };
  const frames = [frame("snap", { objects: [] }), frame("snap", { objects: [] }), frame("snap", "{not json"), frame("snap", { objects: [ship("ok")] })];
  const { logs, diag } = await runSource({ frames, ingestFeed, clock });
  assert.equal(applied.length, 1, "the snapshot after the throwing ones is still applied");
  const threw = logs.filter(([name]) => name === "map.feed.snapshot_threw");
  assert.equal(threw.length, 1, "once a minute: three throws, one line");
  assert.equal(threw[0][1].event, "snap");
  assert.equal(threw[0][1].error, "TypeError");
  assert.ok(!JSON.stringify(logs).includes("secret object text"), "the error's message never reaches the log");
  assert.equal(diag().framesThrew, 3, "two thrown by the hub and one by JSON.parse, all counted: " + JSON.stringify(diag()));
});

test("#306 feedSource: a bad JSON frame is counted under its error name, and the next minute logs again", async () => {
  const clock = { t: NOW };
  const logs = [];
  const hub = { setFeedConnected() {}, ingestFeed() {}, ingestBreach() {}, ingestStormSpawn() {}, ingestRoam() {} };
  let release;
  const gate = new Promise((r) => { release = r; });
  const client = { openStream: async () => ({ body: (async function* body() { yield frame("snap", "{not json"); await gate; yield frame("snap", "{still not json"); await new Promise(() => {}); })() }) };
  const source = createFeedSource({ client, hub, now: () => clock.t, log: (...a) => logs.push(a), timers: idle });
  source.start();
  for (let i = 0; i < 30; i += 1) await new Promise((r) => setImmediate(r));
  clock.t += 61_000; release();
  for (let i = 0; i < 30; i += 1) await new Promise((r) => setImmediate(r));
  source.stop();
  const threw = logs.filter(([name]) => name === "map.feed.snapshot_threw");
  assert.equal(threw.length, 2, "a minute later it is said again");
  assert.equal(threw[0][1].error, "SyntaxError");
  assert.equal(threw[1][1].threw, 2, "the line carries the running count");
});

test("#306 feedSource: a bad frame of any kind (worm, storm-spawn, roam) is counted too, as a frame, and the log line names its event", async () => {
  const clock = { t: NOW };
  const { logs, diag } = await runSource({ frames: [frame("worm", "{not json"), frame("roam", "{nor this")], ingestFeed() {}, clock });
  assert.equal(diag().framesThrew, 2);
  assert.equal(logs.filter(([n]) => n === "map.feed.snapshot_threw")[0][1].event, "worm");
  assert.equal("snapsThrew" in diag(), false, "the old name is gone");
});

test("#306 feedSource: registers a diagnostics reader on the hub: the age of the last bytes and the count of throws", async () => {
  const clock = { t: NOW };
  const { diag } = await runSource({ frames: [frame("snap", { objects: [] })], ingestFeed() {}, clock });
  clock.m += 7_000;
  clock.t += 3_600_000; // the wall clock stepped an hour (a clock change): the age is read on the monotonic clock
  const d = diag();
  assert.equal(d.bytesAgeMs, 7_000);
  assert.equal(d.framesThrew, 0);
});

// ---- the hub: the expiry line, and a late tick -------------------------------------------------------------------------------------
function hubWith(extra = {}) {
  const logs = [];
  let t = NOW;
  let tickFn = null;
  const timers = { setInterval: (fn) => { tickFn = fn; return 7; }, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => t, log: (...a) => logs.push(a), timers, ...extra });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const feedCount = () => sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => typeof o.i === "string" && o.i.startsWith("f:")).length;
  return { hub, logs, sent, feedCount, advance: (ms) => { t += ms; }, tick: () => tickFn(), expired: () => logs.filter(([n]) => n === "map.feed.snapshot_expired") };
}

test("#306 hub: the expiry line says how old the last snapshot and the last bytes are, how many threw or were refused, and the longest event-loop delay", () => {
  const loopDelay = { start() {}, stop() {}, takeMaxMs: () => 1234 };
  const { hub, logs, advance, expired } = hubWith({ loopDelay });
  hub.setFeedDiagnostics(() => ({ bytesAgeMs: 4_000, framesThrew: 2 }));
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  assert.equal(hub.ingestFeed({ t: NOW, objects: null }), false);
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1);
  hub.tick();
  assert.equal(expired().length, 1);
  const f = expired()[0][1];
  assert.equal(f.maxAgeMs, FEED_SNAPSHOT_MAX_AGE_MS);
  assert.equal(f.snapshotAgeMs, FEED_SNAPSHOT_MAX_AGE_MS + 1);
  assert.equal(f.bytesAgeMs, 4_000);
  assert.equal(f.framesThrew, 2);
  assert.equal(f.snapsRefused, 1);
  assert.equal(f.loopDelayMaxMs, 1234);
  assert.equal(logs.filter(([n]) => n === "map.feed.late_tick").length, 0, "manual ticks are never late");
});

test("#306 hub: a diagnostics reader that throws, or none at all, never stops the expiry", () => {
  const a = hubWith();
  a.hub.setFeedConnected(true); a.hub.ingestFeed({ t: NOW, objects: [ship("a")] }); a.advance(FEED_SNAPSHOT_MAX_AGE_MS + 1); a.hub.tick();
  assert.equal(a.expired().length, 1, "no reader, no loop delay");
  assert.equal(a.expired()[0][1].bytesAgeMs, null);
  assert.equal(a.expired()[0][1].loopDelayMaxMs, null);
  const b = hubWith({ loopDelay: { start() {}, stop() {}, takeMaxMs() { throw new Error("x"); } } });
  b.hub.setFeedDiagnostics(() => { throw new Error("y"); });
  b.hub.setFeedConnected(true); b.hub.ingestFeed({ t: NOW, objects: [ship("a")] }); b.advance(FEED_SNAPSHOT_MAX_AGE_MS + 1); b.hub.tick();
  assert.equal(b.expired().length, 1, "readers that throw");
  assert.equal(b.feedCount(), 0, "and the marks are withdrawn");
});

test("#306 hub: a late tick (more than two push intervals since the previous one) skips the expiry once and says so; the next on-time tick decides", () => {
  const { hub, logs, advance, tick, feedCount, expired } = hubWith();
  hub.start();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick();
  assert.equal(feedCount(), 1);
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 5_000); tick(); // the loop was away for over a minute: this tick is late
  assert.equal(expired().length, 0, "a late tick expires nothing");
  assert.equal(feedCount(), 1, "the marks stay for this tick");
  const late = logs.filter(([n]) => n === "map.feed.late_tick");
  assert.equal(late.length, 1);
  assert.equal(late[0][1].gapMs, FEED_SNAPSHOT_MAX_AGE_MS + 5_000);
  assert.equal(late[0][1].tickMs, 500);
  assert.ok(late[0][1].snapshotAgeMs > FEED_SNAPSHOT_MAX_AGE_MS);
  advance(500); tick(); // on time, and still no snapshot: now it is withdrawn
  assert.equal(expired().length, 1);
  assert.equal(feedCount(), 0);
  hub.stop();
});

test("#306 hub: the late-tick skip is bounded: every tick late (a loaded service) still expires, after one skipped tick", () => {
  const { hub, advance, tick, feedCount, expired, logs } = hubWith();
  hub.start();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick();
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 5_000); tick(); // late: skipped
  assert.equal(expired().length, 0);
  advance(5_000); tick(); // late again (10 times the interval): the bound is reached, it expires now
  assert.equal(expired().length, 1, "exactly one expiry");
  assert.equal(feedCount(), 0);
  advance(5_000); tick(); advance(5_000); tick();
  assert.equal(expired().length, 1, "said once");
  const late = logs.filter(([n]) => n === "map.feed.late_tick");
  assert.equal(late[0][1].skippedExpiry, true, "the first late tick says it skipped");
  hub.stop();
});

test("#306 hub: a late tick while nothing is expired does not use up the skip", () => {
  const { hub, advance, tick, expired } = hubWith();
  hub.start();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick();
  advance(5_000); tick(); // late, not expired
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick(); // on time: the skip is available again
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 5_000); tick(); // late and expired: skipped once
  assert.equal(expired().length, 0);
  advance(500); tick();
  assert.equal(expired().length, 1);
  hub.stop();
});

test("#306 hub: a snapshot that arrives after a late tick keeps the marks, and an on-time tick finding no snapshot still expires at once", () => {
  const { hub, advance, tick, feedCount, expired } = hubWith();
  hub.start();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick();
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 5_000); tick(); // late
  hub.ingestFeed({ t: NOW, objects: [ship("a")] }); // the data that was waiting is read
  advance(500); tick();
  assert.equal(expired().length, 0);
  assert.equal(feedCount(), 1);
  advance(FEED_SNAPSHOT_MAX_AGE_MS - 500); tick(); // 60,000 ms since the last accepted snapshot: not past the limit yet
  advance(1_000); tick(); // on time (1,000 ms is two intervals: not late), past the limit
  assert.equal(expired().length, 1);
  hub.stop();
});

test("#306 hub: the late-tick line is said at most once a minute", () => {
  const { hub, logs, advance, tick } = hubWith();
  hub.start(); hub.setFeedConnected(true); hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(500); tick();
  for (let i = 0; i < 4; i += 1) { advance(5_000); tick(); }
  assert.equal(logs.filter(([n]) => n === "map.feed.late_tick").length, 1);
  advance(61_000); tick();
  assert.equal(logs.filter(([n]) => n === "map.feed.late_tick").length, 2);
  hub.stop();
});

test("#306 hub: starting and stopping the hub starts and stops the event-loop delay monitor", () => {
  const calls = [];
  const { hub } = hubWith({ loopDelay: { start: () => calls.push("start"), stop: () => calls.push("stop"), takeMaxMs: () => 0 } });
  hub.start(); hub.stop();
  assert.deepEqual(calls, ["start", "stop"]);
});

// ---- the event-loop delay reader, and the wiring ------------------------------------------------------------------------------------
test("#306 loopDelay: reads whole milliseconds, never negative, and resets after each reading; the meter does not keep the process alive", async () => {
  const d = createLoopDelay();
  d.start();
  await new Promise((r) => setTimeout(r, 30));
  const first = d.takeMaxMs();
  assert.ok(Number.isInteger(first) && first >= 0, `a whole, non-negative number: ${first}`);
  const second = d.takeMaxMs();
  assert.ok(Number.isInteger(second) && second >= 0 && second <= first, `reset after a reading: ${second} <= ${first}`);
  d.stop();
});

test("#306 loopDelay: a process that starts the meter and does nothing else exits by itself", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", "import { createLoopDelay } from './src/map/loopDelay.js'; const d = createLoopDelay(); d.start(); setTimeout(() => {}, 20);"], { cwd: new URL("..", import.meta.url), timeout: 10_000 });
  assert.equal(r.status, 0, "exits without stop(): " + String(r.error || r.stderr));
});

test("#306 wiring: main.js gives the hub the loop delay reader; docs and changelog say what the line carries", () => {
  assert.match(text("src/map/main.js"), /createRealtimeHub\(\{[^}]*loopDelay: createLoopDelay\(\)/s);
  assert.match(text("docs/map.md"), /snapshotAgeMs/);
  assert.match(text("docs/map.md"), /map\.feed\.snapshot_threw/);
  assert.match(text("docs/map.md"), /map\.feed\.late_tick/);
  assert.match(text("CHANGELOG.md").split("\n## [0.4.1]")[0], /#306/);
});

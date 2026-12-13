// Storms reach the map (issue 73): the Console's objects route is polled next to the live stream, because the stream holds no storm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub, STORM_YAW_OFFSET_DEG } from "../src/map/realtimeHub.js";
import { createObjectsSource, POLL_MS, REQUEST_TIMEOUT_MS } from "../src/map/objectsSource.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { ELLIPSE_LONG, ELLIPSE_WIDE, circleShape, createStormCloud, ellipseShape, shapeFor } from "../src/map/web/js/stormCloud.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
function setup({ map = "DeepDesert" } = {}) {
  let t = 1_000_000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, timers: noTimers, now: () => t });
  const sent = [];
  hub.subscribe({ map, send: (event, payload) => sent.push([event, payload]) });
  return { hub, sent, at: (ms) => { t = ms; }, now: () => t };
}
// What the Console's objects route answers: every kind it may, each object with the index of its source.
const snapshot = (objects, maps = ["deepdesert_1", "survival_1"]) => ({ sources: maps.map((map, i) => ({ map, partition: i, ready: true, n: 1 })), objects });
const storm = (extra = {}) => ({ i: 17, k: "storm", c: "BP_SandStorm_C", x: 120000, y: -340000, z: 0, s: 0, yaw: 90, ...extra });
const lastSnap = (sent) => sent.filter(([e]) => e === "snap").at(-1)[1];

test("storm feed: a storm in the Console's objects answer reaches the map's snapshot on the right map, with its heading from the yaw", () => {
  const { hub, sent } = setup();
  hub.ingestObjects(snapshot([storm()]));
  hub.tick();
  const snap = lastSnap(sent);
  const s = snap.objects.find((o) => o.k === "storm");
  assert.ok(s, "the storm is in the snapshot the viewer gets");
  assert.deepEqual([s.x, s.y, s.h], [120000, -340000, 90]);
  assert.equal(s.i, "p:deepdesert_1.0:17", "an id carries its source");
  assert.ok(!("src" in s) && !("pm" in s), "the bookkeeping is not sent");
  assert.equal(hub.status().objects, 1);
  // another map's viewer does not get it
  const hagga = [];
  hub.subscribe({ map: "HaggaBasin", send: (e, p) => hagga.push([e, p]) });
  assert.equal(lastSnap(hagga).objects.filter((o) => o.k === "storm").length, 0);
});

test("storm feed: heading is the yaw in degrees (any turn, 0 to 360); no yaw or a bad one means no heading, so the page draws the circle", () => {
  const { hub, sent } = setup();
  const h = (extra) => { hub.ingestObjects(snapshot([storm(extra)])); hub.tick(); return lastSnap(sent).objects.find((o) => o.k === "storm"); };
  assert.equal(h({ yaw: -90 }).h, 270);
  assert.equal(h({ yaw: 450 }).h, 90);
  assert.equal(h({ yaw: 12.34 }).h, 12.3);
  for (const bad of [{ yaw: undefined }, { yaw: null }, { yaw: "north" }, { yaw: NaN }, { yaw: Infinity }, { yaw: "" }, { yaw: " " }, { yaw: [] }, { yaw: [5] }, { yaw: true }, { yaw: {} }]) {
    assert.ok(!("h" in h(bad)), JSON.stringify(bad));
  }
});

test("storm feed: only storms and the Coriolis storm are taken from the answer; other kinds, other maps, bad numbers and overflow are dropped", () => {
  const { hub, sent } = setup();
  const objs = [
    storm({ i: 1 }),
    { i: 2, k: "coriolis", c: "BP_Coriolis_C", x: 5, y: 6, z: 0, s: 0 },
    { i: 3, k: "worm", c: "SandwormArrakis", x: 1, y: 1, z: 0, s: 0 },
    { i: 4, k: "npc", c: "Guard", x: 1, y: 1, z: 0, s: 0 },
    { i: 5, k: "player", c: "Alice", x: 1, y: 1, z: 0, s: 0 },
    storm({ i: 6, x: "far" }), storm({ i: 7, s: 5 }), storm({ i: null }),
    storm({ i: 9, s: 2 }) // a map this page does not show
  ];
  hub.ingestObjects(snapshot(objs, ["deepdesert_1", "survival_1", "somewhere_else"]));
  hub.tick();
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.i).sort(), ["p:deepdesert_1.0:1", "p:deepdesert_1.0:2"]);
  assert.ok(!JSON.stringify(sent).includes("Alice"));
  const many = Array.from({ length: 500 }, (_, i) => storm({ i: 1000 + i }));
  hub.ingestObjects(snapshot(many));
  assert.ok(hub.status().objects <= 200, `at most 200 polled objects, got ${hub.status().objects}`);
});

test("storm feed: the polled objects and the stream's never touch each other (a stream snapshot keeps the storm; a poll keeps the worm)", () => {
  const { hub, sent } = setup();
  const streamSnap = (objects) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }], objects: objects.map((o) => ({ s: 0, ...o })) }) });
  hub.ingest(streamSnap([{ i: 3, k: "worm", c: "SandwormArrakis", x: 100, y: 200, z: 0 }]));
  hub.ingestObjects(snapshot([storm()]));
  hub.tick();
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.k).sort(), ["storm", "worm"]);
  hub.ingest(streamSnap([{ i: 3, k: "worm", c: "SandwormArrakis", x: 150, y: 250, z: 0 }]));
  hub.tick();
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.k).sort(), ["storm", "worm"], "a stream snapshot leaves the polled storm alone");
  hub.ingestObjects(snapshot([]));
  hub.tick();
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.k), ["worm"], "an empty poll removes the storm and keeps the worm");
  hub.ingestObjects(snapshot([storm()]));
  hub.ingest({ event: "pos", data: JSON.stringify({ d: [[3, 1, 2, 0]] }) });
  hub.tick();
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.k).sort(), ["storm", "worm"]);
  // the stream going down drops the stream's objects, not the storm
  hub.setConnected(false, "network");
  hub.tick();
  assert.ok(lastSnap(sent).objects.some((o) => o.k === "storm"), "the stream going down leaves the polled storm");
  assert.ok(!lastSnap(sent).objects.some((o) => o.k === "worm"), "and takes the worm");
});

test("storm feed: a storm that moves is sent as a position delta, not a new snapshot; one that appears or ends is a snapshot", () => {
  const { hub, sent } = setup();
  hub.ingestObjects(snapshot([storm()])); hub.tick();
  const before = sent.length;
  hub.ingestObjects(snapshot([storm({ x: 125000, y: -340000 })])); hub.tick();
  const after = sent.slice(before);
  assert.ok(after.some(([e, p]) => e === "pos" && p.d.some((d) => d[0] === "p:deepdesert_1.0:17" && d[1] === 125000)), "a position delta for the storm");
  assert.ok(!after.some(([e]) => e === "snap"), "no snapshot for a move");
  hub.ingestObjects(snapshot([storm({ x: 125000, y: -340000, yaw: 200 })])); hub.tick(); // a turn of more than 2 degrees is told in a snapshot
  assert.equal(lastSnap(sent).objects.find((o) => o.k === "storm").h, 200);
});

test("storm feed: the Chronicle tells a storm gathering and blowing itself out, from the polled objects alone", () => {
  const { hub, sent, at } = setup();
  const chron = () => sent.filter(([e]) => e === "chron").map(([, p]) => p.type);
  at(1_000_000); hub.ingestObjects(snapshot([])); hub.tick(); // the first pass only learns
  at(1_005_000); hub.ingestObjects(snapshot([storm()])); hub.tick();
  assert.deepEqual(chron(), ["storm-gathers"]);
  for (let i = 0; i < 3; i++) { at(1_010_000 + i * 5000); hub.ingestObjects(snapshot([])); hub.tick(); }
  assert.deepEqual(chron(), ["storm-gathers", "storm-dies"]);
});

test("storm feed: the source asks the objects route for storms and the Coriolis storm, never opens the stream, and a failing route drops the storm after three misses", async () => {
  const { hub, sent } = setup();
  const asked = [];
  let fail = false;
  const client = new Proxy({}, {
    get(_, name) {
      if (name !== "getJson") throw new Error(`the poll must not use client.${String(name)}`);
      return async (path, query) => { asked.push([path, query]); if (fail) throw Object.assign(new Error("down"), { status: 503, route: path }); return snapshot([storm()]); };
    }
  });
  const timers = { setTimeout: (fn, ms) => { if (ms === REQUEST_TIMEOUT_MS) return 2; timers.next = [fn, ms]; return 1; }, clearTimeout: (id) => { if (id === 1) timers.cleared = true; } };
  const src = createObjectsSource({ client, hub, timers, log: () => {} });
  src.start();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(asked[0], ["/api/realtime/objects", { kinds: "storm,coriolis" }]);
  assert.equal(timers.next[1], POLL_MS);
  assert.ok(POLL_MS >= 5000 && POLL_MS <= 10000, "a poll every 5 to 10 seconds");
  hub.tick();
  assert.ok(lastSnap(sent).objects.some((o) => o.k === "storm"), "the storm is there after one poll");
  fail = true;
  await src.poll(); await src.poll();
  hub.tick();
  assert.ok(lastSnap(sent).objects.some((o) => o.k === "storm"), "two misses keep the last answer");
  await src.poll();
  hub.tick();
  assert.ok(!lastSnap(sent).objects.some((o) => o.k === "storm"), "the third miss drops the storm: never a frozen storm shown as live");
  fail = false; await src.poll(); hub.tick();
  assert.ok(lastSnap(sent).objects.some((o) => o.k === "storm"), "it comes back with the route");
  src.stop();
  assert.equal(timers.cleared, true, "stop clears the timer");
  hub.tick();
  assert.ok(!lastSnap(sent).objects.some((o) => o.k === "storm"), "and takes its objects away");
  const n = asked.length; timers.next[0](); await new Promise((r) => setImmediate(r));
  assert.equal(asked.length, n, "a timer that fires after stop asks nothing");
});

test("storm feed: main starts the poll next to the stream and stops it on shutdown", () => {
  const main = text("src/map/main.js");
  assert.match(main, /createObjectsSource\(\{ client, hub, log \}\)/);
  assert.match(main, /objectsSource\.start\(\)/);
  assert.match(main, /objectsSource\.stop\(\)/);
});

test("storm shape: with a heading the storm is an ellipse along it (same area as the circle); without one it is the circle", () => {
  const R = 400000;
  const e = ellipseShape(R, 90);
  assert.ok(Math.abs(e.ux) < 1e-9 && Math.abs(e.uy - 1) < 1e-9, "heading 90 degrees points along +y");
  assert.ok(Math.abs(e.vx + 1) < 1e-9 && Math.abs(e.vy) < 1e-9, "across is perpendicular");
  assert.equal(e.zones.length, 1);
  assert.equal(e.zones[0].halfLength, R * ELLIPSE_LONG); assert.equal(e.zones[0].halfWidth, R * ELLIPSE_WIDE);
  assert.ok(Math.abs(ELLIPSE_LONG * ELLIPSE_WIDE - 1) < 0.01, "the area of the circle");
  for (const bad of [undefined, null, NaN, Infinity, "90"]) assert.deepEqual(shapeFor(R, bad), circleShape(R), String(bad));
  assert.deepEqual(shapeFor(R, 0), ellipseShape(R, 0));
});

test("storm shape: the drawing gets the heading's shape in both looks, and a new heading makes a new picture", () => {
  const seen = [];
  const base = { LOOK: {}, drawCloud(ctx, sh) { seen.push(sh); return { seen: true }; }, setSheets() {} };
  const mk = (w, h) => ({ width: w, height: h, getContext: () => ({ calls: [], canvas: { width: w, height: h }, globalAlpha: 1, setTransform() {}, clearRect() {}, fillRect() {}, drawImage() {}, save() {}, restore() {}, beginPath() {}, arc() {}, clip() {}, createPattern() { return "p"; }, createImageData: (a, b) => ({ data: new Uint8ClampedArray(a * b * 4) }), putImageData() {} }) });
  const main = mk(800, 600).getContext("2d");
  for (const skin of ["survey", "thumper"]) {
    seen.length = 0;
    const c = createStormCloud({ makeCanvas: mk, storm: base });
    c.draw(main, { key: "k", sx: 400, sy: 300, R: 100, Ruu: 1000, heading: 0, t: 5, skin, reduced: true, width: 800, height: 600 });
    c.draw(main, { key: "k", sx: 400, sy: 300, R: 100, Ruu: 1000, heading: 180, t: 5, skin, reduced: true, width: 800, height: 600 });
    c.draw(main, { key: "k", sx: 400, sy: 300, R: 100, Ruu: 1000, t: 5, skin, reduced: true, width: 800, height: 600 });
    assert.deepEqual(seen.map((s) => [Math.round(s.ux), Math.round(s.uy), s.zones[0].halfLength]), [[1, 0, 850], [-1, 0, 850], [1, 0, 1000]], `${skin}: heading 0, heading 180, no heading (circle)`);
  }
});

test("storm feed: the page takes the heading from the snapshot and hands it to the drawing", () => {
  assert.match(text("src/map/web/js/store.js"), /typeof o\.h === "number"\) fresh\.h = o\.h; else delete fresh\.h/);
  assert.match(text("src/map/web/js/render.js"), /heading: d\.item\.h,/);
});

test("storm feed: a slow turn is told once it adds up (compared with the heading last sent, not the last poll)", () => {
  const { hub, sent } = setup();
  const poll = (yaw) => { hub.ingestObjects(snapshot([storm({ yaw })])); hub.tick(); };
  poll(10);
  for (const yaw of [11.5, 13, 14.5, 16, 17.5, 19]) poll(yaw);
  assert.ok(Math.abs(lastSnap(sent).objects.find((o) => o.k === "storm").h - 19) <= 2, "the viewers' heading never lags the real one by more than 2 degrees");
});

test("storm feed: a stream that is down is not read as every worm gone, and a failed poll not as every storm gone", () => {
  const { hub, sent, at } = setup();
  const chron = () => sent.filter(([e]) => e === "chron").map(([, p]) => p.type);
  const streamSnap = (objects) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }], objects: objects.map((o) => ({ s: 0, ...o })) }) });
  const worm = { i: 3, k: "worm", c: "SandwormArrakis", x: 100, y: 200, z: 0 };
  at(1_000_000); hub.ingest(streamSnap([worm])); hub.ingestObjects(snapshot([storm()])); hub.tick();
  // the stream drops, the poll stays up: 20 s of passes say nothing about the worm
  const before = chron().length;
  hub.setConnected(false, "network"); // the live stream drops: its worms are dropped with it
  for (let i = 1; i <= 5; i++) { at(1_000_000 + i * 5000); hub.ingestObjects(snapshot([storm()])); hub.tick(); }
  assert.ok(!chron().slice(before).some((t) => t === "worm-sinks"));
  // the poll fails while the stream is up: no storm line
  const { hub: h2, sent: s2, at: at2 } = setup();
  at2(2_000_000); h2.ingest(streamSnap([worm])); h2.ingestObjects(snapshot([storm()])); h2.tick();
  h2.dropPolled();
  for (let i = 1; i <= 5; i++) { at2(2_000_000 + i * 5000); h2.ingest(streamSnap([worm])); h2.tick(); }
  assert.ok(!s2.filter(([e]) => e === "chron").some(([, p]) => p.type === "storm-dies"));
});

test("storm feed: a poll that was in flight when the source stopped does not land", async () => {
  const { hub, sent } = setup();
  let release;
  const client = { getJson: () => new Promise((r) => { release = () => r(snapshot([storm()])); }) };
  const timers = { setTimeout: () => 1, clearTimeout() {} };
  const src = createObjectsSource({ client, hub, timers, log: () => {} });
  src.start();
  src.stop();
  release(); await new Promise((r) => setImmediate(r));
  hub.tick();
  assert.ok(!(sent.filter(([e]) => e === "snap").at(-1)[1].objects.some((o) => o.k === "storm")));
});

// ---- review round: what counts as a failed poll, and what a source's silence means ------------------------------------
function fakeTimers() {
  const list = [];
  let id = 0;
  return {
    list,
    setTimeout(fn, ms) { id += 1; list.push({ id, fn, ms, live: true }); return id; },
    clearTimeout(i) { const t = list.find((x) => x.id === i); if (t) t.live = false; },
    fire(ms) { const t = list.find((x) => x.live && x.ms === ms); assert.ok(t, `a pending timer of ${ms} ms`); t.live = false; t.fn(); }
  };
}
const settle = () => new Promise((r) => setImmediate(r));
const stormsIn = (sent) => lastSnap(sent).objects.filter((o) => o.k === "storm");

test("storm feed: an answer that is not a snapshot is a miss, never 'no storms' (and never storm-dies)", async () => {
  const { hub, sent, at } = setup();
  const answers = [snapshot([storm()]), {}, null, { objects: "none", sources: [] }, { ready: false }, { objects: [] }, []];
  const logs = [];
  let n = 0;
  const client = { getJson: async () => answers[n++] };
  const src = createObjectsSource({ client, hub, timers: fakeTimers(), log: (e, f) => logs.push([e, f]) });
  at(1_000_000); await src.poll(); hub.tick();
  assert.equal(stormsIn(sent).length, 1);
  for (let i = 1; i <= 2; i++) { at(1_000_000 + i * 5000); await src.poll(); hub.tick(); assert.equal(stormsIn(sent).length, 1, `miss ${i} keeps the last answer`); }
  at(1_015_000); await src.poll(); hub.tick();
  assert.equal(stormsIn(sent).length, 0, "the third miss drops it");
  assert.ok(logs.some(([e, f]) => e === "map.objects.dropped" && f.why === "malformed" && f.misses === 3), "the drop is logged with its reason");
  assert.equal(hub.ingestObjects({}), false);
  assert.equal(hub.ingestObjects({ objects: [], sources: [] }), true, "an empty but well-formed snapshot is a real 'no storms'");
});

test("storm feed: a source that says it is not ready keeps its storms for two polls; the other source is unaffected", () => {
  const { hub, sent, at } = setup();
  const two = (readyA, objects) => ({ sources: [{ map: "deepdesert_1", partition: 0, ready: readyA, n: 1 }, { map: "survival_1", partition: 1, ready: true, n: 1 }], objects });
  at(1_000_000); hub.ingestObjects(two(true, [storm({ s: 0 }), storm({ s: 1, i: 5 })])); hub.tick();
  for (let i = 1; i <= 2; i++) { at(1_000_000 + i * 5000); hub.ingestObjects(two(false, [storm({ s: 1, i: 5 })])); hub.tick(); assert.equal(stormsIn(sent).length, 1, `poll ${i}: the not-ready source's storm is kept`); }
  const ddHub = [];
  hub.subscribe({ map: "HaggaBasin", send: (e, p) => ddHub.push([e, p]) });
  assert.equal(stormsIn(ddHub).length, 1, "the other source's storm is untouched");
  at(1_015_000); hub.ingestObjects(two(false, [storm({ s: 1, i: 5 })])); hub.tick();
  assert.equal(stormsIn(sent).length, 0, "after two polls of silence it goes");
});

test("storm feed: two partitions that number their objects alike never overwrite each other", () => {
  const { hub, sent } = setup();
  const both = { sources: [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }, { map: "deepdesert_1", partition: 1, ready: true, n: 1 }], objects: [storm({ s: 0, x: 1000 }), storm({ s: 1, x: 2000 })] };
  hub.ingestObjects(both); hub.tick();
  assert.deepEqual(stormsIn(sent).map((o) => o.x).sort((a, b) => a - b), [1000, 2000]);
  assert.equal(new Set(stormsIn(sent).map((o) => o.i)).size, 2);
});

test("storm feed: a request that never answers is a miss; the next poll is still scheduled and three of them drop the storm", async () => {
  const { hub, sent } = setup();
  const timers = fakeTimers();
  const logs = [];
  let hang = false;
  const client = { getJson: () => (hang ? new Promise(() => {}) : Promise.resolve(snapshot([storm()]))) };
  const src = createObjectsSource({ client, hub, timers, log: (e, f) => logs.push([e, f]) });
  src.start(); await settle(); hub.tick();
  assert.equal(stormsIn(sent).length, 1);
  hang = true;
  for (let i = 0; i < 3; i++) {
    timers.fire(POLL_MS); await settle(); // the next poll starts and never gets an answer
    timers.fire(REQUEST_TIMEOUT_MS); await settle(); // our own limit ends it
    hub.tick();
    assert.ok(timers.list.some((t) => t.live && t.ms === POLL_MS), `after hung request ${i + 1} the next poll is scheduled`);
  }
  assert.equal(stormsIn(sent).length, 0, "three hung requests drop the storm");
  assert.ok(logs.some(([e, f]) => e === "map.objects.dropped" && f.why === "timeout"));
  assert.ok(logs.some(([e, f]) => e === "map.objects.failed" && f.why === "timeout"));
});

test("storm feed: the log says why a poll failed (status, timeout, bad JSON, network) and names the route without its query", async () => {
  const { hub } = setup();
  const logs = [];
  const errors = [
    Object.assign(new Error("Console /api/realtime/objects returned HTTP 502."), { status: 502, route: "/api/realtime/objects?kinds=storm" }),
    Object.assign(new Error("Console /api/realtime/objects failed (timeout)."), { route: "/api/realtime/objects" }),
    Object.assign(new Error("Console /api/realtime/objects sent invalid JSON."), { route: "/api/realtime/objects" }),
    Object.assign(new Error("Console /api/realtime/objects failed (network)."), { route: "/api/realtime/objects" })
  ];
  let n = 0;
  const client = { getJson: async () => { throw errors[n++]; } };
  const src = createObjectsSource({ client, hub, timers: fakeTimers(), log: (e, f) => logs.push([e, f]) });
  for (let i = 0; i < 4; i++) await src.poll();
  const failed = logs.filter(([e]) => e === "map.objects.failed").map(([, f]) => f);
  assert.deepEqual(failed.map((f) => f.why), ["http 502", "timeout", "bad json", "network"]);
  for (const f of failed) assert.ok(!String(f.route).includes("?"), `route is the path only: ${f.route}`);
  assert.equal(failed[0].status, 502);
});

test("storm feed: the stream never brings storms in a second time (not drawn, not in the Chronicle)", () => {
  const { hub, sent, at } = setup();
  const streamSnap = (objects) => ({ event: "snap", data: JSON.stringify({ sources: [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }], objects: objects.map((o) => ({ s: 0, ...o })) }) });
  at(1_000_000); hub.ingest(streamSnap([])); hub.ingestObjects(snapshot([])); hub.tick();
  at(1_005_000); hub.ingest(streamSnap([{ i: 17, k: "storm", c: "BP_SandStorm_C", x: 120000, y: -340000, z: 0 }])); hub.ingestObjects(snapshot([storm()])); hub.tick();
  assert.equal(stormsIn(sent).length, 1, "one storm on the map");
  assert.deepEqual(sent.filter(([e]) => e === "chron").map(([, p]) => p.type), ["storm-gathers"], "one line in the Chronicle");
});

test("storm feed: the yaw unit and zero direction (checked against a recorded storm: its yaw is atan2(dy, dx) of its own movement, in degrees, 0 along +x)", () => {
  // three polls of one storm 20 s apart, as the Console's objects route answered them (storm objects only; no player data)
  const polls = [{ x: -97302, y: 333013 }, { x: -92451, y: 282921 }, { x: -87641, y: 233243 }];
  const yaw = -84.5;
  for (let i = 1; i < polls.length; i += 1) {
    const deg = (Math.atan2(polls[i].y - polls[i - 1].y, polls[i].x - polls[i - 1].x) * 180) / Math.PI;
    assert.ok(Math.abs(deg - yaw) < 0.3, `movement ${deg.toFixed(2)} against yaw ${yaw}`);
  }
  const { hub, sent } = setup();
  hub.ingestObjects(snapshot([storm({ i: 176883, ...polls[0], yaw })])); hub.tick();
  const h = lastSnap(sent).objects.find((o) => o.k === "storm").h;
  assert.equal(h, 275.5, "the page's heading is the yaw turned into 0 to 360");
  const e = ellipseShape(400000, h);
  const move = [polls[1].x - polls[0].x, polls[1].y - polls[0].y]; const len = Math.hypot(...move);
  assert.ok(Math.abs(e.ux - move[0] / len) < 0.01 && Math.abs(e.uy - move[1] / len) < 0.01, "the drawn long axis points the way the storm travels");
  assert.equal(STORM_YAW_OFFSET_DEG, 0);
});

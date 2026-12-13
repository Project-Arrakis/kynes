// Storms reach the map (issue 73): the Console's objects route is polled next to the live stream, because the stream holds no storm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createObjectsSource, POLL_MS } from "../src/map/objectsSource.js";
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
  assert.equal(s.i, "p:17");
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
  for (const bad of [{ yaw: undefined }, { yaw: null }, { yaw: "north" }, { yaw: NaN }, { yaw: Infinity }]) {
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
  assert.deepEqual(lastSnap(sent).objects.map((o) => o.i).sort(), ["p:1", "p:2"]);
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
  hub.setFeedConnected(false);
  hub.ingest({ event: "snap", data: JSON.stringify({ sources: [], objects: [] }) });
  hub.tick();
  assert.ok(lastSnap(sent).objects.some((o) => o.k === "storm"));
});

test("storm feed: a storm that moves is sent as a position delta, not a new snapshot; one that appears or ends is a snapshot", () => {
  const { hub, sent } = setup();
  hub.ingestObjects(snapshot([storm()])); hub.tick();
  const before = sent.length;
  hub.ingestObjects(snapshot([storm({ x: 125000, y: -340000 })])); hub.tick();
  const after = sent.slice(before);
  assert.ok(after.some(([e, p]) => e === "pos" && p.d.some((d) => d[0] === "p:17" && d[1] === 125000)), "a position delta for the storm");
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
  const timers = { setTimeout: (fn, ms) => { timers.next = [fn, ms]; return 1; }, clearTimeout: () => { timers.cleared = true; } };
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
  void n;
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

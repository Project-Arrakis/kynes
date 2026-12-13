// A storm moves smoothly between polls (#85): it is carried along its measured speed, snaps on a jump, and a replay follows the carried line.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createStore, STORM_MOTION } from "../src/map/web/js/store.js";

const NOW = 1_796_618_507_000;
const SPEED = 5000; // uu a second
const CONFIG = { maps: [{ key: "DeepDesert", label: "The Deep Desert", grid: true, bounds: { minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 } }], pushHz: 2, historyMinutes: 60, rows: [], frames: [], events: [] };

async function harness({ keepFramer = false } = {}) {
  let clock = NOW;
  const listeners = new Map();
  class FakeEventSource { addEventListener(name, fn) { listeners.set(name, fn); } close() {} }
  const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => CONFIG }), EventSourceImpl: FakeEventSource, now: () => clock });
  await store.loadConfig();
  await store.openMap("DeepDesert");
  clearInterval(store.s.poll);
  if (!keepFramer) clearInterval(store.s.framer);
  const send = (name, payload) => listeners.get(name)({ data: JSON.stringify(payload) });
  const storm = (x, y, h = 0) => ({ i: "p:DeepDesert_1.8:1", k: "storm", c: "BP_SandStorm_C", x, y, z: 0, ...(h === null ? {} : { h }) });
  const snap = (objects) => send("snap", { t: clock, serverT: clock, objects, sources: [], live: true, feed: true });
  const at = (id = "p:DeepDesert_1.8:1") => { const e = store.s.live.get(id); return e ? store.livePos(e, clock) : null; };
  const item = (id = "p:DeepDesert_1.8:1") => store.s.live.get(id);
  return { store, send, snap, storm, at, item, advance: (ms) => { clock += ms; }, clock: () => clock };
}

// a storm travelling east at SPEED, polled every `gap` ms; returns the drawn x at every `step` ms for `total` ms after the first poll
async function run({ gap = 7000, total = 30000, step = 100, jitter = () => 0 } = {}) {
  const h = await harness();
  const xs = [];
  let x = -400000;
  h.snap([h.storm(x, 0, 0)]);
  let nextPoll = gap;
  for (let el = 0; el <= total; el += step) {
    if (el >= nextPoll) {
      x = -400000 + SPEED * (nextPoll / 1000);
      h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", Math.round(x), 0, 0]] });
      nextPoll += gap + jitter();
    }
    xs.push(h.at()[0]);
    h.advance(step);
  }
  return { xs, h };
}

test("storm motion (85): between polls a storm keeps moving; there is no stop and no lurch", async () => {
  const { xs } = await run();
  const steps = xs.slice(1).map((v, i) => v - xs[i]);
  const per = SPEED * 0.1; // what 100 ms of travel is
  // the first gap has no measured speed yet (one position only), so judge from the second poll on
  const later = steps.slice(Math.floor(14000 / 100));
  assert.ok(Math.min(...later) > per * 0.8, `never stands still: the smallest step ${Math.min(...later)} is near ${per}`);
  assert.ok(Math.max(...later) < per * 1.25, `never lurches: the largest step ${Math.max(...later)} is near ${per}`);
});

test("storm motion (85): the old behaviour is what it replaces: without a measured speed a storm stands still between polls", async () => {
  const h = await harness();
  h.snap([h.storm(0, 0, 0)]);
  h.advance(7000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] });
  h.advance(3000);
  const a = h.at()[0];
  h.advance(2000);
  assert.ok(h.at()[0] > a, "from the first measured move on, it goes on moving");
  assert.ok(h.item().speed > 0, "and the speed is on the object");
});

test("storm motion (85): the speed is measured from the last two positions", async () => {
  const h = await harness();
  h.snap([h.storm(0, 0, 0)]);
  h.advance(7000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] });
  assert.ok(Math.abs(h.item().speed - 5000) < 1, `5000 uu/s, got ${h.item().speed}`);
  h.advance(8000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000 + 20000, 0, 0]] });
  assert.ok(Math.abs(h.item().speed - 2500) < 1, `the newest pair counts: 2500 uu/s, got ${h.item().speed}`);
});

test("storm motion (85): a late or early poll shows no kink (the drawn position blends onto the carried line)", async () => {
  const jit = [900, -700, 1200, -1000, 600]; let n = 0;
  const { xs } = await run({ total: 60000, jitter: () => jit[n++ % jit.length] });
  const steps = xs.slice(1).map((v, i) => v - xs[i]);
  const per = SPEED * 0.1;
  const later = steps.slice(Math.floor(14000 / 100));
  assert.ok(Math.min(...later) > per * 0.3 && Math.max(...later) < per * 2.2, `steps stay near ${per}: ${Math.min(...later)} .. ${Math.max(...later)}`);
});

test("storm motion (85): when polls stop it is carried only a few gaps, then held", async () => {
  const h = await harness();
  h.snap([h.storm(0, 0, 0)]);
  h.advance(7000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] });
  h.advance(3000); h.advance(1000);
  const reach = h.item().vmax;
  assert.equal(reach, 7000 * STORM_MOTION.REACH, "carried 2.5 gaps");
  h.advance(reach + 1000);
  const x1 = h.at()[0];
  h.advance(10000);
  assert.equal(h.at()[0], x1, "held after that: a lost feed does not send a storm across the map");
  assert.ok(x1 <= 35000 + 5.0 * reach + 1, "and never further than the reach");
});

test("storm motion (85): a jump too big to be travel snaps at once", async () => {
  const h = await harness();
  h.snap([h.storm(0, 0, 0)]);
  h.advance(7000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", STORM_MOTION.SNAP_UU * 3, 0, 0]] });
  assert.deepEqual(h.at(), [STORM_MOTION.SNAP_UU * 3, 0], "shown at the new place at once, not sliding across the map");
  assert.equal(h.item().vx, undefined, "and no speed is taken from a jump");
});

test("storm motion (85): guards: positions too close in time, too fast, or against the reported heading give no speed", async () => {
  const h1 = await harness(); // 400 ms apart
  h1.snap([h1.storm(0, 0, 0)]); h1.advance(400);
  h1.send("pos", { t: h1.clock(), d: [["p:DeepDesert_1.8:1", 2000, 0, 0]] });
  assert.equal(h1.item().vx, undefined, "too close in time");
  const h2 = await harness(); // 100000 uu in 7 s = 14286 uu/s is allowed; 140000 is not
  h2.snap([h2.storm(0, 0, 0)]); h2.advance(7000);
  h2.send("pos", { t: h2.clock(), d: [["p:DeepDesert_1.8:1", 140000, 0, 0]] });
  assert.equal(h2.item().vx, undefined, "too fast");
  const h3 = await harness(); // heading east, moved north
  h3.snap([h3.storm(0, 0, 0)]); h3.advance(7000);
  h3.send("pos", { t: h3.clock(), d: [["p:DeepDesert_1.8:1", 0, 35000, 0]] });
  assert.equal(h3.item().vx, undefined, "against the heading");
  const h4 = await harness(); // no heading reported: the move alone decides
  h4.snap([h4.storm(0, 0, null)]); h4.advance(7000);
  h4.send("pos", { t: h4.clock(), d: [["p:DeepDesert_1.8:1", 0, 35000, 0]] });
  assert.ok(h4.item().vx !== undefined, "without a heading, nothing to disagree with");
  const h5 = await harness(); // 61 s apart
  h5.snap([h5.storm(0, 0, 0)]); h5.advance(61000);
  h5.send("pos", { t: h5.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] });
  assert.equal(h5.item().vx, undefined, "too far apart in time");
});

test("storm motion (85): a snapshot that repeats the same position does not restart the carried line", async () => {
  const h = await harness();
  h.snap([h.storm(0, 0, 0)]); h.advance(7000);
  h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] });
  h.advance(4000);
  const before = h.at()[0];
  h.snap([h.storm(35000, 0, 0)]); // the service re-sends everything, the storm has not moved since the last poll
  const after = h.at()[0];
  assert.ok(Math.abs(after - before) < 1, `still where it was carried to (${before} -> ${after})`);
  h.advance(1000);
  assert.ok(h.at()[0] > after + 4000, "and it keeps going");
});

test("storm motion (85): worms are untouched: they are still eased over the stream interval", async () => {
  const h = await harness();
  const worm = (x) => ({ i: "w1", k: "worm", c: "", x, y: 0, z: 0 });
  h.snap([worm(0)]); h.advance(2000);
  h.send("pos", { t: h.clock(), d: [["w1", 10000, 0, 0]] });
  assert.equal(h.item("w1").vx, undefined);
  assert.equal(h.at("w1")[0], 0, "starts from where it was drawn");
  h.advance(1000);
  assert.equal(h.at("w1")[0], 10000, "and is there within the ease");
});

test("storm motion (85): a replay moves along the carried line (frames hold the carried position, interpolated by time)", async () => {
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const h = await harness({ keepFramer: true });
    h.send("status", { connected: true });
    h.snap([h.storm(0, 0, 0)]);
    h.advance(7000);
    h.send("pos", { t: h.clock(), d: [["p:DeepDesert_1.8:1", 35000, 0, 0]] }); // the speed is now known
    for (let i = 0; i < 3; i++) { h.advance(5000); mock.timers.tick(5000); } // 5, 10 and 15 s after the update: inside the 17.5 s the storm is carried
    const frames = h.store.s.frames.filter((f) => f.o.some((r) => r[1] === "storm")).map((f) => f.o.find((r) => r[1] === "storm")[2]);
    assert.ok(frames.length >= 3, "frames were recorded");
    const steps = frames.slice(1).map((v, i) => v - frames[i]);
    assert.ok(steps.every((d) => d > 0), "every frame is further along: no repeated position");
    const spread = Math.max(...steps) - Math.min(...steps);
    assert.ok(spread < 0.3 * SPEED * 5, `and the steps are even (${steps.join(", ")})`);
  } finally { mock.timers.reset(); }
});

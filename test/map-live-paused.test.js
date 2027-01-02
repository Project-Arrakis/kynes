// The live worms and sandstorms of a map whose server has just restarted are paused (kynes#517): the Console's source is there but says it is
// not ready. The page says so; it says nothing while the source is ready, on a map without worms, or while the whole stream is down.
import { test } from "node:test";
import assert from "node:assert/strict";

import * as sietch from "../src/map/web/js/sietch.js";
import { createStore } from "../src/map/web/js/store.js";

const BOTH = "Live worms and sandstorms are paused, which usually follows a restart of this map's server. They come back by themselves, usually within 30 minutes.";
const STORMS = "Live sandstorms are paused, which usually follows a restart of this map's server. They come back by themselves, usually within 30 minutes.";
const WORMS = "Live worms are paused, which usually follows a restart of this map's server. They come back by themselves, usually within 30 minutes.";
const src = (ready, partition = 2) => ({ partition, ready, n: 0 });
const state = (over = {}) => sietch.pausedLive({ mapKey: "DeepDesert", connected: true, upstream: true, sources: [src(false)], live: [], switchedOff: new Set(), kinds: ["worm", "storm"], ...over });
const NOTHING = { worms: false, storms: false, words: "" };

test("a source that is not ready, with neither worms nor storms held: both are said to be paused", () => {
  assert.deepEqual(state(), { worms: true, storms: true, words: BOTH });
});

test("the feed's worms are on the map while the Console's source is not ready: nothing is said of worms", () => {
  assert.deepEqual(state({ live: [{ cat: "worm" }] }), { worms: false, storms: true, words: STORMS });
});

test("a storm still held: nothing is said of storms", () => {
  assert.deepEqual(state({ live: [{ cat: "storm" }] }), { worms: true, storms: false, words: WORMS });
  assert.deepEqual(state({ live: [{ cat: "coriolis" }, { cat: "worm" }] }), NOTHING);
});

test("nothing is said while the source is ready, with or without worms, or while one of several sources is", () => {
  assert.deepEqual(state({ sources: [src(true)] }), NOTHING);
  assert.deepEqual(state({ sources: [src(false, 1), src(true, 2)] }), NOTHING);
  assert.deepEqual(state({ sources: [] }), NOTHING, "no source of the copy: nothing is claimed");
  assert.deepEqual(state({ sources: undefined }), NOTHING, "a server that sends none");
});

test("nothing is said on a map without worms or without live layers, or while the whole stream is down (it has its own words)", () => {
  assert.deepEqual(state({ mapKey: "PolarCap" }), NOTHING);
  assert.deepEqual(state({ mapKey: "Overmap" }), NOTHING);
  assert.deepEqual(state({ connected: false }), NOTHING);
  assert.deepEqual(state({ upstream: false }), NOTHING);
});

test("what the deployment does not publish is not said to be paused", () => {
  assert.deepEqual(state({ switchedOff: new Set(["worms"]) }), { worms: false, storms: true, words: STORMS });
  assert.deepEqual(state({ kinds: ["worm"] }), { worms: true, storms: false, words: WORMS });
  assert.deepEqual(state({ switchedOff: new Set(["worms", "storms"]) }), NOTHING);
});

test("the store keeps what the snapshot says of the sources, and forgets it when another map is opened", async () => {
  let stream;
  class Stream { constructor() { stream = this; this.on = {}; } addEventListener(n, f) { this.on[n] = f; } close() {} }
  const answer = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const store = createStore({ fetchImpl: async (url) => answer(url.includes("/config") ? { maps: [{ key: "DeepDesert" }, { key: "HaggaBasin" }] } : { rows: [], frames: [] }), EventSourceImpl: Stream });
  await store.loadConfig();
  store.openMap("DeepDesert");
  stream.on.snap({ data: JSON.stringify({ objects: [], sources: [src(false)], live: true }) });
  assert.deepEqual(store.s.sources, [src(false)]);
  assert.equal(store.s.upstreamLive, true);
  store.openMap("HaggaBasin");
  assert.deepEqual(store.s.sources, []);
});

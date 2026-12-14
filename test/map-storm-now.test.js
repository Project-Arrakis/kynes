// A sandstorm "now" line per map (issue 72, first step): blowing now, none now, or unknown. Never a countdown: the time of the next ordinary storm is not in the data the map receives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { weatherLine } from "../src/map/web/js/weather.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
function setup({ map = "DeepDesert", kinds = DEFAULT_PUBLIC_KINDS } = {}) {
  let t = 1_000_000;
  const hub = createRealtimeHub({ client: {}, allowedKinds: kinds, timers: noTimers, now: () => t });
  const sent = [];
  hub.subscribe({ map, send: (event, payload) => sent.push([event, payload]) });
  return { hub, sent, tick: () => { t += 1000; hub.tick(); } };
}
const answer = (objects, sources = [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }]) => ({ sources, objects });
const storm = { i: 17, k: "storm", c: "BP_SandStorm_C", x: 120000, y: -340000, z: 0, s: 0, yaw: 90 };
const snaps = (sent) => sent.filter(([e]) => e === "snap").map(([, p]) => p);

test("storm now: the snapshot says whether the map's storms are known; before the first poll they are not", () => {
  const { sent } = setup();
  assert.equal(snaps(sent).at(-1).storms, false, "nothing polled yet: unknown, not 'none'");
});

test("storm now: a ready source for the map with no storm in it makes 'none now' known, and a viewer is told when that changes", () => {
  const { hub, sent, tick } = setup();
  hub.ingestObjects(answer([]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, true);
  hub.dropPolled();
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "the poll failed for a while: unknown again, though there was no object to take away");
});

test("storm now: a source that is not ready, or a source of another map, is not 'none'; and a kind that is switched off is never known", () => {
  let { hub, sent, tick } = setup();
  hub.ingestObjects(answer([], [{ map: "deepdesert_1", partition: 0, ready: false, n: 0 }]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "not ready");
  ({ hub, sent, tick } = setup());
  hub.ingestObjects(answer([], [{ map: "survival_1", partition: 0, ready: true, n: 1 }]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "only another map answered");
  ({ hub, sent, tick } = setup({ kinds: DEFAULT_PUBLIC_KINDS.filter((k) => k !== "storm") }));
  hub.ingestObjects(answer([]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "the storm kind is off: the map does not know");
});

const live = (...cats) => cats.map((cat, i) => ({ id: `s${i}`, cat }));
test("storm now: the line says now, none now or unknown, in the words of the map, and nothing else", () => {
  assert.equal(weatherLine({ known: true, live: live("storm"), mapKey: "HaggaBasin" }), "Sandstorm blowing now");
  assert.equal(weatherLine({ known: true, live: live("worm"), mapKey: "HaggaBasin" }), "No sandstorm now");
  assert.equal(weatherLine({ known: true, live: live("coriolis"), mapKey: "DeepDesert" }), "Coriolis storm blowing now");
  assert.equal(weatherLine({ known: false, live: [], mapKey: "HaggaBasin" }), "Sandstorm: unknown");
  assert.equal(weatherLine({ known: true, live: live("storm"), mapKey: "PolarCap" }), "Blizzard blowing now");
  assert.equal(weatherLine({ known: true, live: [], mapKey: "PolarCap" }), "No blizzard now");
  assert.equal(weatherLine({ known: false, live: [], mapKey: "PolarCap" }), "Blizzard: unknown");
  assert.equal(weatherLine({ known: true, live: [], mapKey: "HaggaBasin", scrubbing: true }), "", "a replay is not 'now'");
  for (const known of [true, false]) for (const l of [[], live("storm")]) assert.ok(!/\d|\bin\b|next|due|soon/i.test(weatherLine({ known, live: l, mapKey: "HaggaBasin" })), "never a countdown or a promise");
});

test("storm now: the page has the line in the HUD (phone and desktop), it is kept up to date, and its text is not below the floor", () => {
  assert.match(text("src/map/web/index.html"), /<div class="hud-main">[\s\S]*id="weather"[\s\S]*<\/div>\s*<\/div>\s*\n\s*<div class="hint"/, "inside the HUD");
  assert.match(text("src/map/web/js/panels.js"), /function refreshWeather/);
  assert.match(text("src/map/web/js/main.js"), /refreshWeather/);
  assert.match(text("src/map/web/js/store.js"), /stormsKnown/);
  const css = text("src/map/web/map.css");
  assert.match(css, /\.weather\s*\{[^}]*font-size:\s*0\.75rem/, "12px");
  assert.doesNotMatch(css, /\.weather\s*\{[^}]*display:\s*none/);
});

// ---- review of the first version (Copilot, PR 97) ------------------------------------------------------------------------------------------------
test("storm now: a map with two partitions is known only when every partition that reported is ready", () => {
  let { hub, sent, tick } = setup();
  hub.ingestObjects(answer([], [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }, { map: "deepdesert_1", partition: 1, ready: false, n: 0 }]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "one partition is not ready: its storms are missing, so 'none' is not known");
  ({ hub, sent, tick } = setup());
  hub.ingestObjects(answer([], [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }, { map: "deepdesert_1", partition: 1, ready: true, n: 1 }]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, true, "every partition is ready");
  hub.ingestObjects(answer([], [{ map: "deepdesert_1", partition: 0, ready: true, n: 1 }, { map: "deepdesert_1", partition: 1, ready: false, n: 0 }]));
  tick();
  assert.equal(snaps(sent).at(-1).storms, false, "and when one falls back to not ready, viewers are told");
});

test("storm now: the Coriolis storm wins over a sandstorm, and on the Polar Sink the Coriolis-category object is a blizzard too", () => {
  assert.equal(weatherLine({ known: true, live: live("storm", "coriolis"), mapKey: "DeepDesert" }), "Coriolis storm blowing now", "both present: the Coriolis storm is the one said");
  assert.equal(weatherLine({ known: true, live: live("coriolis", "storm"), mapKey: "DeepDesert" }), "Coriolis storm blowing now", "whatever the order");
  assert.equal(weatherLine({ known: true, live: live("coriolis"), mapKey: "PolarCap" }), "Blizzard blowing now", "the same word as the object's other labels (names.js)");
  assert.equal(weatherLine({ known: true, live: live("storm", "coriolis"), mapKey: "PolarCap" }), "Blizzard blowing now");
});

test("storm now: an outage of the page's own stream makes the storms unknown again until a fresh snapshot says otherwise", async () => {
  const { createStore } = await import("../src/map/web/js/store.js");
  const CONFIG = { maps: [{ key: "DeepDesert", label: "The Deep Desert", grid: true, bounds: { minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 } }], pushHz: 2, historyMinutes: 60, rows: [], frames: [], events: [] };
  const listeners = new Map(); let es = null;
  class FakeEventSource { constructor() { es = this; } addEventListener(name, fn) { listeners.set(name, fn); } close() {} }
  const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => CONFIG }), EventSourceImpl: FakeEventSource, now: () => 1_796_618_507_000 });
  await store.loadConfig(); await store.openMap("DeepDesert");
  clearInterval(store.s.poll); clearInterval(store.s.framer);
  const events = []; store.on("live", () => events.push("live"));
  const send = (name, payload) => listeners.get(name)({ data: JSON.stringify(payload) });
  send("snap", { t: 1, serverT: 1, objects: [], sources: [], live: true, feed: true, storms: true });
  assert.equal(store.s.stormsKnown, true);
  es.onerror();
  assert.equal(store.s.stormsKnown, false, "the stream is down: the page must not keep saying 'none now'");
  assert.ok(events.length > 0, "the HUD is told at once");
  send("snap", { t: 2, serverT: 2, objects: [], sources: [], live: true, feed: true, storms: true });
  assert.equal(store.s.stormsKnown, true, "known again from a fresh snapshot");
  store.close?.(); clearInterval(store.s.poll); clearInterval(store.s.framer);
});

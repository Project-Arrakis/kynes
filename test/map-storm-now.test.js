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

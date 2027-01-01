// Spice fields and fallen ships (#169): exact states only. A ship is shown while it falls, waits to land (#207) or has landed; an erupted field never
// carries an end time; a bubbling field's time is said to be an estimate; falling and landed ships have a row in the Prescience card, with no time.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS, FEED_STATES } from "../src/map/config.js";
import { feedSnap } from "../scripts/map-fake-console.js";
import { prescienceRows, leftText } from "../src/map/web/js/prescience.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const panels = read("src/map/web/js/panels.js");
const NOW = 1_796_618_507_000;
const MIN = 60_000;

function hubWith() {
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: ["field", "ship"], now: () => NOW, timers: { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} } });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const objects = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1].objects; };
  return { hub, objects };
}
const field = (i, st, extra = {}) => ({ i, k: "field", map: "HaggaBasin", c: "large", x: 1000, y: 2000, z: 0, st, ...extra });
const ship = (i, st, extra = {}) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st, ...extra });

test("ships: falling, landed and waiting are accepted (waiting since #207, the operator's word); any other state is dropped at ingest", () => {
  assert.deepEqual([...FEED_STATES.ship], ["falling", "landed", "waiting"]);
  const { hub, objects } = hubWith();
  hub.ingestFeed({ objects: [ship("a", "falling"), ship("b", "landed"), ship("c", "waiting"), ship("d", "anything")] });
  assert.equal(objects().filter((o) => o.k === "ship").length, 3);
  const states = objects().filter((o) => o.k === "ship").map((o) => o.st).sort();
  assert.deepEqual(states, ["falling", "landed", "waiting"]);
});

test("ships: no time is carried, whatever the feed sends (a landing time would be derived from who is near)", () => {
  const { hub, objects } = hubWith();
  hub.ingestFeed({ objects: [ship("a", "falling", { e: NOW + 5000 }), ship("b", "landed", { e: NOW + 90_000, f: 0.5 })] });
  for (const o of objects().filter((x) => x.k === "ship")) assert.equal(o.e, 0, `${o.st} has no time`);
});

test("fields: a bubbling field keeps the time the feed measured; a bloom keeps its end only when the feed sends one (#180, a time left is never made up here)", () => {
  const { hub, objects } = hubWith();
  hub.ingestFeed({ objects: [field("p", "pre", { e: NOW + 4 * MIN }), field("b", "bloom", { e: NOW + 3 * MIN, f: 0.62 })] });
  const byState = Object.fromEntries(objects().filter((o) => o.k === "field").map((o) => [o.st, o]));
  assert.equal(byState.pre.e, NOW + 4 * MIN);
  assert.equal(byState.bloom.e, NOW + 3 * MIN, "a bloom end the feed sent is kept (test/map-bloom-time-left.test.js: without one it has none)");
  assert.equal(byState.bloom.f, 0.62, "the yield left is a measurement and stays");
});

test("the fake feed sends no waiting ship", () => {
  const seen = new Set();
  for (let at = 0; at < 900_000; at += 5000) for (const o of feedSnap(at).objects) seen.add(`${o.k}:${o.st}`);
  assert.ok(seen.has("ship:falling") && seen.has("ship:landed"));
  assert.ok(!seen.has("ship:waiting"));
});

test("prescience rows: a falling or landed ship has a row with its place and words, no time; other ship states and ships with no place give none", () => {
  const items = [
    { cat: "ship", st: "falling", uid: "s1", x: 10, y: 20 },
    { cat: "ship", st: "landed", uid: "s2", x: 30, y: 40 },
    { cat: "ship", st: "hovering", uid: "s3", x: 50, y: 60 },
    { cat: "ship", st: "landed", uid: "s4" }
  ];
  const rows = prescienceRows({ nextCycleAt: null, now: NOW, items });
  assert.deepEqual(rows.map((r) => r.key).sort(), ["ship-s1", "ship-s2"]);
  const falling = rows.find((r) => r.key === "ship-s1");
  const landed = rows.find((r) => r.key === "ship-s2");
  assert.equal(falling.kind, "ship");
  assert.equal(falling.name, "Ship falling");
  assert.equal(landed.name, "Ship crashed");
  for (const r of rows) { assert.equal(r.left, null, "no time"); assert.ok(Number.isFinite(r.x) && Number.isFinite(r.y)); assert.doesNotMatch(`${r.text ?? ""} ${r.title}`, /\d|min|expire|waiting|despawn/i); }
  assert.deepEqual(prescienceRows({ nextCycleAt: null, now: NOW, connected: false, items }), [], "a frozen snapshot is not a forecast");
});

test("prescience rows: ships never push the timed rows out, and a timed row comes first", () => {
  const items = [{ cat: "ship", st: "landed", uid: "s", x: 1, y: 2 }, { cat: "field", st: "pre", uid: "f", x: 5, y: 6, e: NOW + 2 * MIN }];
  const rows = prescienceRows({ nextCycleAt: null, now: NOW, items });
  assert.deepEqual(rows.map((r) => r.kind), ["spice", "ship"]);
  assert.equal(leftText(rows[0].left), "2 min");
});

test("the page: no waiting words, no 'Expires in', an eruption time is an estimate, the card has an icon for a ship row", () => {
  assert.doesNotMatch(panels, /Waiting for a traveller/);
  assert.doesNotMatch(panels, /Expires in/);
  assert.match(panels, /"Erupts in"[^\n]*bubbleAbout\(left\)/, "an eruption time is an estimate: the words are in bubbling.js, \"about N min\" (test/map-bubbling-words.test.js)");
  assert.match(panels, /PRESC_ICON = \{[^}]*ship:/);
});

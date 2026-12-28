// A bloom's "Time left" row (#180): shown only when the feed sends a bloom's end `e`, never guessed, never rounded up to look exact. The feed sends none today (kynes-feed#85 waits for a check
// on a server), so with a feed as it is now nothing here changes: that is pinned too.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { bloomTimeLeft } from "../src/map/web/js/bubbling.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";

const NOW = 1_796_618_507_000;
const MIN = 60_000;
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");

function feedObjects(objects) {
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => NOW, log: () => {}, timers: noTimers });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  hub.ingestFeed({ t: NOW, objects });
  hub.tick();
  return sent.filter(([e]) => e === "snap").at(-1)[1].objects.filter((o) => typeof o.i === "string" && o.i.startsWith("f:"));
}
const field = (i, st, extra = {}) => ({ i, k: "field", map: "HaggaBasin", c: "large", x: 1000, y: 2000, z: 0, st, ...extra });

test("words: a bloom with an end in the future says how long is left, whole minutes rounded down, never up", () => {
  assert.equal(bloomTimeLeft(NOW + 25 * MIN, NOW), "25 min");
  assert.equal(bloomTimeLeft(NOW + 25 * MIN + 59_000, NOW), "25 min", "59 s over is not rounded up to 26");
  assert.equal(bloomTimeLeft(NOW + 59 * MIN, NOW), "59 min");
  assert.equal(bloomTimeLeft(NOW + 60 * MIN, NOW), "1 h");
  assert.equal(bloomTimeLeft(NOW + 135 * MIN, NOW), "2 h 15 min");
  assert.equal(bloomTimeLeft(NOW + 30_000, NOW), "under 1 min");
});

test("words: no row for a bloom without a time, a past one, or a value that is not a time (flour and pre fields never call it)", () => {
  for (const e of [0, -1, null, undefined, NaN, Infinity, "1796618807000", {}, [], NOW, NOW - 1, NOW - 10 * MIN]) assert.equal(bloomTimeLeft(e, NOW), "", String(e));
  assert.equal(bloomTimeLeft(NOW + MIN, NaN), "", "a clock that is not a number");
});

test("the card: a 'Time left' row for a bloom field only, from bloomTimeLeft, and 'Erupts in' and 'Yield left' stay as they were", () => {
  assert.match(panels, /item\.cat === "field" && item\.st === "bloom"[^\n]*bloomTimeLeft\(item\.e, store\.serverNow\(\)\)/);
  assert.match(panels, /"Time left"/);
  assert.match(panels, /"Erupts in"[^\n]*bubbleAbout\(left\)/);
  assert.match(panels, /"Yield left"/);
});

test("the hub: a bloom's end is carried when the feed sends one; a bubbling field's is as before; flour, a settled field and a ship carry none", () => {
  const out = feedObjects([
    field("b1", "bloom", { e: NOW + 20 * MIN }), field("b2", "bloom"), field("b3", "bloom", { c: "flour", e: NOW + 20 * MIN }),
    field("p1", "pre", { e: NOW + 200_000 }), field("o1", "post", { e: NOW + 20 * MIN }),
    { i: "s1", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st: "landed", e: NOW + 20 * MIN }
  ]);
  const e = (id) => out.find((o) => o.i === `f:${id}`)?.e;
  assert.equal(e("b1"), NOW + 20 * MIN, "a bloom with an end keeps it");
  assert.equal(e("b2"), 0, "a bloom without one has none (the feed's way today)");
  assert.equal(e("b3"), 0, "flour has no time");
  assert.equal(e("p1"), NOW + 200_000, "a bubbling field keeps its eruption time");
  assert.equal(e("o1"), 0, "a settled field has none");
  assert.equal(e("s1"), 0, "a ship's landing time is never carried");
});

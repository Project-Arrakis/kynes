// The words and the zoom of a bubbling spice field's time (kynes#176), as in the reference map: "N min" (minutes rounded up, with 5 s of slack, never "0 min"),
// "now" in the last 10 s, the same words on the field's mark, in the dossier and in the Prescience card, and the time on the mark at every zoom.
// Not here, on purpose: "under 5 min" (the reference map says it when it joined the phase part way; the feed sends a time only when it measured one, so the page has no such state) and any time the feed did not send.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { BUBBLE_NOW_MS, bubbleMins, bubbleShort, bubbleAbout, bubbleLabelShown } from "../src/map/web/js/bubbling.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const render = read("src/map/web/js/render.js");
const panels = read("src/map/web/js/panels.js");
const NOW = 1_796_618_507_000;
const S = 1000;

test("minutes: rounded up with 5 s of slack, never below 1 (the phase is 302 s, so it starts at 5 min)", () => {
  assert.equal(bubbleMins(302 * S), 5, "the start of the phase");
  assert.equal(bubbleMins(240 * S), 4);
  assert.equal(bubbleMins(180 * S), 3);
  assert.equal(bubbleMins(185 * S), 3, "5 s of slack: 185 s is still 3 min");
  assert.equal(bubbleMins(186 * S), 4);
  assert.equal(bubbleMins(65 * S), 1);
  assert.equal(bubbleMins(40 * S), 1, "never 0 min while there is time left");
});

test("short words on the mark: 'N min', 'now' in the last 10 s, nothing without a time", () => {
  assert.equal(BUBBLE_NOW_MS, 10_000);
  assert.equal(bubbleShort(302 * S), "5 min");
  assert.equal(bubbleShort(180 * S), "3 min");
  assert.equal(bubbleShort(10_001), "1 min");
  assert.equal(bubbleShort(10_000), "now");
  assert.equal(bubbleShort(9 * S), "now");
  assert.equal(bubbleShort(0), "now");
  assert.equal(bubbleShort(-5 * S), "now", "a time a little behind the clock is not a negative number");
  for (const none of [null, undefined, NaN]) assert.equal(bubbleShort(none), "", `no time: ${none}`);
});

test("dossier words: 'about N min' (an estimate), 'now', and 'soon' when the feed sent no time", () => {
  assert.equal(bubbleAbout(240 * S), "about 4 min");
  assert.equal(bubbleAbout(302 * S), "about 5 min");
  assert.equal(bubbleAbout(10_000), "now");
  assert.equal(bubbleAbout(-1), "now");
  assert.equal(bubbleAbout(null), "soon");
  assert.equal(bubbleAbout(undefined), "soon");
});

test("zoom: the time shows on the mark at every zoom when there is one, and never when there is none", () => {
  for (const ratio of [0.1, 0.5, 1, 1.4, 1.41, 3, 40]) {
    assert.equal(bubbleLabelShown(120 * S, ratio), true, `zoom ${ratio} times the fitted zoom`);
    assert.equal(bubbleLabelShown(0, ratio), true, `due now at ${ratio}`);
    assert.equal(bubbleLabelShown(null, ratio), false, `no time at ${ratio}`);
  }
});

test("the page draws the mark's time with these words and without a zoom gate; the old m:ss and the 1.4 gate are gone", () => {
  assert.match(render, /bubbleLabelShown\(left, cam\.zoom \/ cam\.fitZoom\)/);
  assert.match(render, /bubbleShort\(left\)/);
  assert.doesNotMatch(render, /fitZoom > 1\.4/);
  assert.doesNotMatch(render, /\$\{m\}:\$\{sec\}/);
});

test("the dossier says 'Erupts in' with these words, and 'any moment' and the clock are gone", () => {
  assert.match(panels, /"Erupts in"[^\n]*bubbleAbout\(left\)/);
  assert.doesNotMatch(panels, /any moment/);
  assert.doesNotMatch(panels, /about \$\{clock\(left\)\}/);
});

test("the Prescience card's spice row says the same short words, and 'soon' when there is no time", () => {
  const field = (extra = {}) => ({ cat: "field", st: "pre", uid: "f1", x: 100, y: 200, ...extra });
  const row = (f) => prescienceRows({ nextCycleAt: null, now: NOW, items: [f] })[0];
  assert.equal(row(field({ e: NOW + 4 * 60_000 })).text, "4 min");
  assert.equal(row(field({ e: NOW + 5_000 })).text, "now");
  assert.equal(row(field({ e: NOW - 30_000 })).text, "now", "a little overdue: now");
  const unknown = row(field());
  assert.equal(unknown.left, null);
  assert.equal(unknown.text, undefined, "no time: the card's own 'soon' stands");
});

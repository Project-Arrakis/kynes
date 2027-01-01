// The Alerts strip (kynes#175): one line that names the soonest spice field about to erupt, as the reference map's Alerts strip does.
// Only the field alert: the reference map's worm, storm-over-you and giant worm alerts are about a player or are not in the feed, so they are not here.
// The strip is absent unless a field in the feed has a time (`e`); it never guesses one.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fieldAlert } from "../src/map/web/js/alerts.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { bubbleShort } from "../src/map/web/js/bubbling.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const panels = read("src/map/web/js/panels.js");
const NOW = 1_796_618_507_000;
const MIN = 60_000;

const spice = (key, left, x = 100, y = 200, extra = {}) => ({ key, kind: "spice", name: "Spice field erupts", left, x, y, ...extra });

test("alert: no rows, or no spice row, or only a spice row without a time, gives no alert (the strip is absent, never a guess)", () => {
  assert.equal(fieldAlert([]), null);
  assert.equal(fieldAlert(undefined), null);
  assert.equal(fieldAlert([{ key: "coriolis", kind: "coriolis", name: "Coriolis storm", left: 9 * MIN }, { key: "ship", kind: "ship", name: "Ship crashed", left: null, x: 1, y: 2 }]), null, "a storm or a ship is not a field alert");
  assert.equal(fieldAlert([spice("a", null), spice("b", NaN), spice("c", undefined)]), null, "a field with no time says nothing here (the card says 'soon')");
});

test("alert: the soonest field with a time, in the reference map's words, with its square where the map has squares", () => {
  const a = fieldAlert([spice("a", 8 * MIN, 1, 2), spice("b", 3 * MIN, 30, 40), spice("c", 5 * MIN, 5, 6)], () => "H4");
  assert.equal(a.text, "Spice field in H4 erupts in 3 min");
  assert.equal(a.key, "b");
  assert.deepEqual([a.x, a.y], [30, 40], "it knows where the field is, to take the map there");
  assert.equal(fieldAlert([spice("b", 3 * MIN)], () => null).text, "Spice field erupts in 3 min", "a map without squares names none");
  assert.equal(fieldAlert([spice("b", 3 * MIN)]).text, "Spice field erupts in 3 min", "and so does a call without a square finder");
});

test("alert: a field with a time is chosen over a nearer-sorted one without a time, and the order of the rows does not matter", () => {
  const rows = [spice("none", null), spice("late", 9 * MIN), spice("soon", 2 * MIN)];
  assert.equal(fieldAlert(rows).key, "soon");
  assert.equal(fieldAlert([...rows].reverse()).key, "soon");
});

test("alert: the last seconds read 'erupting now', never 'erupts in now'", () => {
  assert.equal(fieldAlert([spice("a", 0)], () => "H4").text, "Spice field in H4 erupting now");
  assert.equal(fieldAlert([spice("a", -20_000)]).text, "Spice field erupting now", "a little overdue is still now");
  assert.equal(fieldAlert([spice("a", 4 * MIN, 1, 2, { text: "now" })]).text, "Spice field erupting now", "the row's own words win");
  assert.equal(fieldAlert([spice("a", 4 * MIN, 1, 2, { text: "4 min" })]).text, "Spice field erupts in 4 min");
});

test("alert: the screen reader text is the sentence and what pressing does", () => {
  const a = fieldAlert([spice("a", 3 * MIN)], () => "H4");
  assert.equal(a.label, "Spice field in H4 erupts in 3 min. Press to go to the field on the map.");
});

test("alert: from the Prescience rows, a field with a time from the feed gives one, a field without a time or a stopped feed gives none", () => {
  const field = (extra = {}) => ({ cat: "field", st: "pre", uid: "f1", x: 100, y: 200, ...extra });
  const alert = (items, connected = true) => fieldAlert(prescienceRows({ nextCycleAt: null, now: NOW, items, connected }), () => "E5");
  assert.equal(alert([field({ e: NOW + 4 * MIN })]).text, "Spice field in E5 erupts in 4 min");
  assert.equal(alert([field()]), null, "no `e`: the feed's own state today, and the strip is absent");
  assert.equal(alert([field({ e: NOW + 4 * MIN })], false), null, "a frozen snapshot is not a forecast");
  assert.equal(alert([field({ st: "bloom", e: NOW + 4 * MIN })]), null, "an erupted field is not about to erupt");
  assert.equal(alert([field({ uid: "f2", e: NOW + 9 * MIN }), field({ e: NOW + 2 * MIN })]).key, "spice-f1", "the soonest of two");
});

test("alert: the time is said in the words of the mark and the card (bubbling.js), at every distance, so the strip reads the same as the mark", () => {
  for (const ms of [0, 9_000, 10_000, 10_001, 30_000, 5 * MIN, 5 * MIN - 4_000, 3 * MIN, 90 * MIN]) {
    const word = bubbleShort(ms);
    const want = word === "now" ? "Spice field in H4 erupting now" : `Spice field in H4 erupts in ${word}`;
    assert.equal(fieldAlert([spice("a", ms)], () => "H4").text, want, `${ms} ms`);
    const field = { cat: "field", st: "pre", uid: "f1", x: 1, y: 2, e: NOW + ms };
    const row = prescienceRows({ nextCycleAt: null, now: NOW, items: [field], connected: true })[0];
    assert.equal(row.text, word, "the card's row carries the same word");
    assert.equal(fieldAlert([row], () => "H4").text, want, "and so does the strip made from it");
  }
  assert.equal(fieldAlert([spice("a", 3 * MIN)], () => "H4").text, "Spice field in H4 erupts in 3 min");
  assert.equal(fieldAlert([spice("a", 5 * MIN - 3_000)]).text, "Spice field erupts in 5 min", "the start of the 302 s phase reads 5 min");
});

test("markup: a labelled Alerts region, hidden to start, with one button that has an icon slot, the sentence, and screen reader text; no inline script or style", () => {
  const strip = html.match(/<section class="alerts" id="alerts" aria-label="Alerts" hidden>[\s\S]*?<\/section>/);
  assert.ok(strip, "the strip is in the page, hidden to start");
  assert.match(strip[0], /<button type="button" class="alert" id="alert-go"/);
  assert.match(strip[0], /id="alert-ico"[^>]*aria-hidden="true"/, "the picture is decoration");
  assert.match(strip[0], /id="alert-text"/);
  assert.match(strip[0], /<span class="sr">[^<]*Press to go to the field on the map\.<\/span>/);
  assert.doesNotMatch(strip[0], /style=|onclick=|<script/i, "the page's CSP forbids inline script and style");
  assert.doesNotMatch(strip[0], /aria-live|role="alert"|role="status"/, "a countdown is not a live region: it would be read again at every change");
});

test("style: the strip sits over the map, under the panels, wide enough to read and as tall as a tap on a phone", () => {
  assert.match(css, /\.alerts \{[^}]*position: fixed;[^}]*z-index: 3;/);
  assert.match(css, /\.alert \{[^}]*min-height: var\(--tap\);/);
  assert.match(css, /\.alerts \{[^}]*left: calc\(var\(--side-w\) \+ var\(--gap\) \+ 34px\);[^}]*max-width: min\(30rem, calc\(100vw - 2 \* var\(--side-w\) - 4 \* var\(--gap\) - 34px\)\)/, "the width allowed counts the 34 px the strip is set in from the Atlas, so it never reaches the details card");
  assert.match(css, /\.alert-ico /);
  assert.match(css, /max-height: 26em\) and \(orientation: landscape\) \{[^}]*\.maptools \{[^}]*\}\s*\.map-notes \{ right: calc\(var\(--gap\) \+ 170px \+ env\(safe-area-inset-right, 0px\)\);[^}]*\}/, "in a short window held wide the strip (in its holder, #199) stops short of the zoom card");
  assert.doesNotMatch(css.match(/\.alerts? \{[^}]*\}/g).join("\n"), /!important/);
});

test("page: the card's refresh paints the alert from the same rows, only when it changes, from text and never from markup", () => {
  assert.match(panels, /import \{ fieldAlert \} from "\.\/alerts\.js";/);
  assert.match(panels, /paintAlert\(fieldAlert\(rows, /);
  assert.match(panels, /\$\("alert-text"\)\.textContent = /);
  assert.doesNotMatch(panels.slice(panels.indexOf("function paintAlert")), /innerHTML/);
  assert.match(panels, /app\.flyTo\(alertAt\.x, alertAt\.y, null, \{ zoomBoost: 4 \}\)/, "pressing it takes the map to the field, as a row of the card does");
});

test("scope: only the field alert; no worm, storm or giant worm alert and no player words in the module", () => {
  const source = read("src/map/web/js/alerts.js");
  assert.doesNotMatch(source.replace(/^\s*\/\/.*$/gm, ""), /worm|storm|giant|player|character/i);
});

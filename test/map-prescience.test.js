// The Prescience card (what is coming, and when) replaces the Chronicle: always there, fixed height, soonest first, at most eight rows, rows only from sources the page really has.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { PRESC_MAX, leftText, prescienceRows, prescienceView } from "../src/map/web/js/prescience.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
const panels = read("src/map/web/js/panels.js");

const NOW = Date.parse("2026-12-21T12:00:00Z");
const iso = (ms) => new Date(NOW + ms).toISOString();

test("left text: now, under a minute, minutes, hours and minutes, days and hours", () => {
  assert.equal(leftText(0), "now");
  assert.equal(leftText(-5000), "now");
  assert.equal(leftText(30_000), "under 1 min");
  assert.equal(leftText(60_000), "1 min");
  assert.equal(leftText(14 * 60_000 + 20_000), "14 min");
  assert.equal(leftText(59 * 60_000 + 40_000), "1 h 0 min", "rounds to the minute, then to the hour");
  assert.equal(leftText(3 * 3600_000 + 5 * 60_000), "3 h 5 min");
  assert.equal(leftText(50 * 3600_000), "2 d 2 h");
  assert.equal(leftText(null), "soon");
});

test("rows: the Coriolis storm from the next cycle time; nothing when it is not known or already past", () => {
  const rows = prescienceRows({ nextCycleAt: iso(90 * 60_000), items: [], now: NOW });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "coriolis");
  assert.equal(rows[0].name, "Coriolis storm");
  assert.equal(rows[0].left, 90 * 60_000);
  assert.equal(rows[0].x, undefined, "no place, no click: the storm has no point");
  assert.deepEqual(prescienceRows({ nextCycleAt: null, items: [], now: NOW }), []);
  assert.deepEqual(prescienceRows({ nextCycleAt: iso(-1000), items: [], now: NOW }), []);
  assert.deepEqual(prescienceRows({ nextCycleAt: "not a date", items: [], now: NOW }), []);
});

test("rows: the Polar Sink names its big storm its own way, never Coriolis", () => {
  const rows = prescienceRows({ nextCycleAt: iso(60_000), items: [], now: NOW, stormName: "Blizzard" });
  assert.equal(rows[0].name, "Blizzard");
  assert.doesNotMatch(rows[0].title, /coriolis/i);
});

test("rows: a spice field that is bubbling gives a row with its place; a field in any other state, and ships, ore and worms give none", () => {
  const field = (st, extra = {}) => ({ cat: "field", st, uid: `f-${st}`, x: 100, y: 200, ...extra });
  const rows = prescienceRows({ nextCycleAt: null, now: NOW, items: [field("pre", { e: NOW + 4 * 60_000 }), field("bloom", { e: NOW + 60_000 }), field("post"), { cat: "ship", st: "falling", x: 1, y: 2, e: NOW + 5000 }, { cat: "resource", spent: true, x: 1, y: 2 }, { cat: "breach", x: 1, y: 2 }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "spice");
  assert.equal(rows[0].name, "Spice field erupts");
  assert.equal(rows[0].left, 4 * 60_000);
  assert.deepEqual([rows[0].x, rows[0].y], [100, 200], "a row with a place centres the map on it");
  const unknown = prescienceRows({ nextCycleAt: null, now: NOW, items: [field("pre")] });
  assert.equal(unknown[0].left, null, "no time known: the row says soon and sorts last");
});

test("rows: soonest first, ties in a fixed order; the view keeps eight and counts the rest", () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => ({ cat: "field", st: "pre", uid: `f${i}`, x: i, y: i, e: NOW + (11 - i) * 60_000 }));
  const rows = prescienceRows({ nextCycleAt: iso(5.5 * 60_000), items, now: NOW });
  assert.equal(rows.length, 11);
  const lefts = rows.map((r) => (r.left === null ? Infinity : r.left));
  assert.deepEqual([...lefts].sort((a, b) => a - b), lefts, "soonest first");
  assert.equal(PRESC_MAX, 8);
  const view = prescienceView(rows);
  assert.equal(view.shown.length, 8);
  assert.equal(view.more, "and 3 more, later");
  assert.equal(prescienceView(rows.slice(0, 8)).more, "");
  assert.deepEqual(prescienceView([]), { shown: [], more: "" });
  const tie = prescienceRows({ nextCycleAt: iso(60_000), items: [{ cat: "field", st: "pre", uid: "a", x: 1, y: 1, e: NOW + 60_000 }], now: NOW });
  assert.deepEqual(tie.map((r) => r.kind), ["coriolis", "spice"], "ties: the storm first, then fields");
});

test("markup: the card is always there with its heading, sub-line, empty line, list and more line; a phone sheet head and close button; the Chronicle is gone", () => {
  assert.match(html, /<section class="presc" id="prescience" aria-label="Prescience">/);
  assert.match(html, /<h2 class="presc-head">Prescience<\/h2>/);
  assert.match(html, /<p class="presc-sub">What is coming, and when<\/p>/);
  assert.match(html, /<p class="muted" id="presc-empty">Nothing is coming\.<\/p>/);
  assert.match(html, /<ul id="presc-list" class="presc-list" aria-live="polite" hidden><\/ul>/);
  assert.match(html, /<p class="muted" id="presc-more" hidden><\/p>/);
  assert.match(html, /data-close="presc"/);
  assert.match(html, /<button type="button" data-sheet="presc" aria-expanded="false">Prescience<\/button>/);
  assert.doesNotMatch(html, /chron|Chronicle|Mentat's/i);
});

test("script: the card is placed as the first card of the Atlas (a sheet on a phone), refreshed every second and on a change of the items; every Chronicle hook is gone", () => {
  assert.match(main, /\$\("prescience"\)/);
  assert.match(main, /panels\.refreshPrescience\(\)/);
  assert.match(panels, /function refreshPrescience\(\)/);
  assert.match(panels, /prescienceRows\(\{ nextCycleAt: s\.nextCycleAt, items: \[\.\.\.s\.live\.values\(\)\], now: store\.serverNow\(\), stormName: stormWords\(mapKey\(\)\)\?\.title \}\)/);
  assert.match(panels, /app\.flyTo\(row\.x, row\.y/);
  for (const [name, src] of [["main", main], ["panels", panels], ["store", read("src/map/web/js/store.js")]]) assert.doesNotMatch(src, /chron|Chronicle/i, `${name}.js`);
  assert.match(main, /sheet-presc/);
});

test("look: a fixed height with the list scrolling inside it, so the Atlas does not jump; the same hover and focus as the other rows; no .chron rule left", () => {
  assert.match(css, /\.atlas > \.presc \.presc-body \{[^}]*height: 8\.5rem/);
  assert.match(css, /\.presc-list li \{[^}]*display: grid/);
  assert.match(css, /\.presc-list li\.go:hover/);
  assert.match(css, /\.presc-list li:focus-visible/);
  assert.doesNotMatch(css, /chron/i);
});

test("the Chronicle is gone from the server: no module, no route, no stream event, no hub wiring", () => {
  assert.equal(existsSync(new URL("../src/map/chronicle.js", import.meta.url)), false);
  for (const f of ["src/map/server.js", "src/map/realtimeHub.js", "src/map/main.js", "src/map/staticStore.js"]) assert.doesNotMatch(read(f), /chronicle|"chron"/i, f);
  assert.doesNotMatch(read("src/map/web/js/icons.js"), /chronicleKind/);
  assert.doesNotMatch(read("src/map/web/js/breach.js"), /breachLine|breachDigestLine/);
});

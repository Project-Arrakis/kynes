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

test("rows: where the map has no Coriolis storm (the Polar Sink) the cycle time is not shown as a storm: no row, no guess", () => {
  assert.deepEqual(prescienceRows({ nextCycleAt: iso(60_000), items: [], now: NOW, coriolis: false }), []);
  assert.equal(prescienceRows({ nextCycleAt: iso(60_000), items: [], now: NOW })[0].kind, "coriolis", "the default is the Coriolis row");
  assert.doesNotMatch(prescienceRows({ nextCycleAt: iso(60_000), items: [], now: NOW })[0].title, /places on the map change/i, "the hover text claims nothing the page does not know");
});

test("rows: a time further away than a week is not believed; a place that is not a number gives no clickable row", () => {
  assert.deepEqual(prescienceRows({ nextCycleAt: "9999-12-31T00:00:00Z", items: [], now: NOW }), []);
  assert.equal(prescienceRows({ nextCycleAt: iso(6 * 86400_000), items: [], now: NOW }).length, 1);
  const bad = prescienceRows({ nextCycleAt: null, now: NOW, items: [{ cat: "field", st: "pre", uid: "n", x: NaN, y: 2, e: NOW + 1000 }, { cat: "field", st: "pre", uid: "u", e: NOW + 1000 }] });
  assert.deepEqual(bad, [], "no place, no row");
});

test("rows: while the stream is down no spice row is shown (a frozen snapshot is not a forecast); a row overdue by more than a minute is dropped, one overdue by less reads now", () => {
  const f = (e) => ({ cat: "field", st: "pre", uid: `f${e}`, x: 1, y: 2, e });
  assert.deepEqual(prescienceRows({ nextCycleAt: null, now: NOW, connected: false, items: [f(NOW + 1000)] }), []);
  assert.equal(prescienceRows({ nextCycleAt: null, now: NOW, connected: false, items: [] }).length, 0);
  assert.equal(prescienceRows({ nextCycleAt: iso(60_000), now: NOW, connected: false, items: [f(NOW + 1000)] }).length, 1, "the Coriolis time is an absolute time: it stays");
  assert.equal(prescienceRows({ nextCycleAt: null, now: NOW, items: [f(NOW - 30_000)] })[0].left, -30_000);
  assert.equal(leftText(-30_000), "now");
  assert.deepEqual(prescienceRows({ nextCycleAt: null, now: NOW, items: [f(NOW - 61_000)] }), []);
});

test("rows: a spice field that is bubbling gives a row with its place; a field in any other state, ore and worms give none (a falling or landed ship has its own row: test/map-spice-ship-states.test.js)", () => {
  const field = (st, extra = {}) => ({ cat: "field", st, uid: `f-${st}`, x: 100, y: 200, ...extra });
  const rows = prescienceRows({ nextCycleAt: null, now: NOW, items: [field("pre", { e: NOW + 4 * 60_000 }), field("bloom", { e: NOW + 60_000 }), field("post"), { cat: "ship", st: "hovering", x: 1, y: 2, e: NOW + 5000 }, { cat: "resource", spent: true, x: 1, y: 2 }, { cat: "breach", x: 1, y: 2 }] });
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
  assert.equal(view.more, "and 3 more");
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
  assert.match(html, /<ul id="presc-list" class="presc-list" hidden><\/ul>/);
  assert.doesNotMatch(html, /id="presc-list"[^>]*aria-live/, "a countdown list is not a live region: it would be read again every minute");
  assert.match(html, /<p class="muted" id="presc-more" hidden><\/p>/);
  assert.match(html, /data-close="presc"/);
  assert.match(html, /<button type="button" data-sheet="presc" aria-expanded="false">Prescience<\/button>/);
  assert.doesNotMatch(html, /chron|Chronicle|Mentat's/i);
});

test("script: the card is placed as the first card of the Atlas (a sheet on a phone), refreshed every second; every Chronicle hook is gone", () => {
  assert.match(main, /\$\("prescience"\)/);
  assert.match(main, /panels\.refreshPrescience\(\)/);
  assert.match(panels, /function refreshPrescience\(\)/);
  assert.match(panels, /prescienceRows\(\{ nextCycleAt: s\.nextCycleAt, items: \[\.\.\.s\.live\.values\(\)\], now: store\.serverNow\(\), coriolis: mapKey\(\) !== "PolarCap", mapKey: mapKey\(\), connected: s\.status\.connected, stormSpawnAt: s\.stormSpawn, feedLive: s\.feedLive, off: dynamicsOff\(\), rowsOff: view\.off \}\)/);
  assert.doesNotMatch(panels, /stormName/, "the Polar Sink has no Coriolis row to name");
  assert.match(panels, /h\("button", \{ type: "button", class: "presc-go"/, "a row with a place holds a real button");
  assert.doesNotMatch(panels, /setAttribute\("role", "button"\)/, "no role=button on a list item");
  assert.match(panels, /data-key="\$\{CSS\.escape\(focusKey\)\}"|focusKey/, "focus is put back on its row after a rewrite");
  assert.match(panels, /prescSig = sig; \/\/ after the rows are built/, "the signature is stored after the rows are built");
  assert.match(panels, /app\.flyTo\(row\.x, row\.y/);
  for (const [name, src] of [["main", main], ["panels", panels], ["store", read("src/map/web/js/store.js")]]) assert.doesNotMatch(src, /chron|Chronicle/i, `${name}.js`);
  assert.match(main, /sheet-presc/);
});

test("look: a fixed height with the list scrolling inside it, so the Atlas does not jump; the same hover and focus as the other rows; no .chron rule left", () => {
  assert.match(css, /\.atlas > \.presc \.presc-body \{[^}]*height: 8\.5rem/);
  assert.match(css, /\.presc-list li:not\(\.go\), \.presc-list \.presc-go \{[^}]*display: grid/, "the grid is a plain row's list item and the button of a row with a place, never the list item that holds the button (159)");
  assert.match(css, /\.presc-list li\.go:hover/);
  assert.match(css, /\.presc-list \.presc-go:focus-visible/);
  assert.doesNotMatch(css, /chron/i);
});

test("the Chronicle is gone from the server: no module, no route, no stream event, no hub wiring", () => {
  assert.equal(existsSync(new URL("../src/map/chronicle.js", import.meta.url)), false);
  for (const f of ["src/map/server.js", "src/map/realtimeHub.js", "src/map/main.js", "src/map/staticStore.js"]) assert.doesNotMatch(read(f), /chronicle|"chron"/i, f);
  assert.doesNotMatch(read("src/map/web/js/icons.js"), /chronicleKind/);
  assert.doesNotMatch(read("src/map/web/js/breach.js"), /breachLine|breachDigestLine/);
});

test("the replay bar is gone, so nothing on the page is called a Prescience bar", () => {
  assert.doesNotMatch(html, /Prescience: scrub/);
  assert.doesNotMatch(html, /<b>Prescience<\/b> \(the bar/);
  assert.doesNotMatch(html, /for="scrub"|\(the bar at the bottom\) scrubs/, "the scrubber is gone from the page (form B)");
  assert.doesNotMatch(read("docs/map.md"), /Prescience (timeline|scrubber)|"Prescience" scrubber/);
});

test("the Coriolis time reads the same everywhere: the dock and the dossier use the server clock like the card", () => {
  assert.doesNotMatch(panels, /Date\.parse\(s\.nextCycleAt\) - Date\.now\(\)/);
});

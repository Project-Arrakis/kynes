// The bottom of the map (#135): the zoom buttons are a small card at the lower right and one slim status bar runs along the bottom, with the Cursor (the grid square first,
// then the position in metres), the Sector (what the shown places of that square are, by kind) and the scale bar. There is no readout box at the lower left any more.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cursorText, sectorTally, sectorText } from "../src/map/web/js/strip.js";
import { sectorForWorldPoint } from "../src/map/web/js/place.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
// the body of the first rule whose selector is exactly `sel` (plain string search: no pattern is built from the selector)
const rule = (sel, from = 0) => { const at = css.indexOf(`\n${sel} {`, from); assert.ok(at >= 0, `rule ${sel}`); const b = at + sel.length + 3; return css.slice(b, css.indexOf("}", b)); };
// the block of the first @media rule that starts with `head`
const media = (head) => { const at = css.indexOf(head); assert.ok(at >= 0, head); let depth = 0; for (let i = css.indexOf("{", at); i < css.length; i++) { if (css[i] === "{") depth++; if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1); } return ""; };

// a point in the middle of a Deep Desert square, from the square's name (the grid's own function, so the test does not repeat its numbers)
function pointIn(sector) {
  for (let x = -450000; x <= 450000; x += 2500) for (let y = -450000; y <= 450000; y += 2500) if (sectorForWorldPoint(x, y) === sector) return { x, y };
  assert.fail(`no point in ${sector}`);
}

test("markup: the zoom card holds the three buttons with names a screen reader reads; the readout box and the old group are gone", () => {
  const card = /<div class="maptools" id="maptools"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(card, "the zoom card");
  for (const [id, name] of [["zoom-in", "Zoom in"], ["zoom-out", "Zoom out"], ["zoom-fit", "Fit the whole map"]]) assert.match(card[1], new RegExp(`id="${id}"[^>]*aria-label="${name}"`), id);
  assert.doesNotMatch(html, /id="readout"|class="hud"|id="hud"|class="zoomctl"/);
  assert.match(html, /<div class="maptools" id="maptools" role="group" aria-label="Map view">/);
});

test("markup: the status bar is a labelled group with Cursor, Sector and the scale, in that order; no live region on the pointer values", () => {
  const strip = /<div class="strip" id="strip"([^>]*)>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(strip, "the status bar");
  assert.match(strip[1], /role="group" aria-label="[^"]+"/);
  const body = strip[2];
  const order = ["id=\"cursor\"", "id=\"sector-read\"", "id=\"scale\""].map((k) => body.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1] && order[1] < order[2], "Cursor, then Sector, then the scale");
  assert.match(body, />Cursor</);
  assert.match(body, />Sector</);
  assert.doesNotMatch(strip[0], /aria-live/, "the pointer values change at every move: no live region");
  assert.doesNotMatch(body, /Region/, "Region waits for a source (#58)");
});

test("cursor text: the grid square first, then metres; no square on a map without a grid; a dash off the map", () => {
  assert.equal(cursorText(true, "E5", -41400, -82200), "E5 · -414 m, -822 m");
  assert.equal(cursorText(true, null, 5000, -5000), "50 m, -50 m");
  assert.equal(cursorText(true, "", 5000, -5000), "50 m, -50 m");
  assert.equal(cursorText(false, "E5", 0, 0), "—");
});

test("sector text: the shown places of the square by kind, most first, at most eight kinds then '+N more'; nothing shown; a dash off the grid", () => {
  const p = pointIn("E5"); const q = pointIn("D4");
  const mk = (pt, kindLabel, extra = {}) => ({ x: pt.x, y: pt.y, kindLabel, kk: kindLabel.toLowerCase(), cat: "poi", ...extra });
  const items = [mk(p, "Sietch"), mk(p, "Spice field", { sz: "spice-large" }), mk(p, "Spice field", { sz: "spice-large" }), mk(p, "Sietch"), mk(p, "Sietch"), mk(q, "Cave")];
  const t = sectorTally(items, () => true);
  assert.equal(sectorText("E5", t), "E5: Sietch 3 · Spice field (large) 2");
  assert.equal(sectorText("D4", t), "D4: Cave 1");
  assert.equal(sectorText("A1", t), "A1: nothing shown");
  assert.equal(sectorText(null, t), "—");
  // a place that is hidden (its kind is off, or the search does not match) is not counted
  const only = sectorTally(items, (i) => i.kindLabel !== "Sietch");
  assert.equal(sectorText("E5", only), "E5: Spice field (large) 2");
  // ties are in name order, so the line does not change between two moves inside the square
  const tie = sectorTally([mk(p, "Bravo"), mk(p, "Alpha")], () => true);
  assert.equal(sectorText("E5", tie), "E5: Alpha 1 · Bravo 1");
  // ten kinds: eight are named, the rest are counted
  const ten = sectorTally("ABCDEFGHIJ".split("").map((k) => mk(p, `Kind ${k}`)), () => true);
  assert.equal(sectorText("E5", ten), "E5: Kind A 1 · Kind B 1 · Kind C 1 · Kind D 1 · Kind E 1 · Kind F 1 · Kind G 1 · Kind H 1 · +2 more");
  // a place on no square (outside the grid) is in no row
  assert.equal(sectorTally([mk({ x: 9e9, y: 9e9 }, "Far")], () => true).size, 0);
});

test("script: the pointer writes the Cursor and the Sector, the Sector table is rebuilt only when the shown places change, and the old readout is gone", () => {
  assert.match(main, /\$\("cursor"\)\.textContent = cursorText\(inside, sector, wx, wy\)/);
  assert.match(main, /const cell = \$\("sector-read"\);\n\s*if \(cell\.textContent !== line\)/, "the Sector cell is written only when its words change");
  assert.match(main, /sectorText\(sector, sectorTable\(\)\)/);
  assert.match(main, /sectorTally\(/);
  assert.doesNotMatch(main, /readoutText|\$\("readout"\)|\$\("hud"\)/);
});

test("look: the status bar spans the bottom above the dock at the text floor (12 px) in readable colours; no faded labels", () => {
  const r = rule(".strip");
  assert.match(r, /position: fixed/);
  assert.match(r, /bottom: var\(--dock-h\)/);
  assert.match(r, /left: 0; right: 0/);
  assert.match(r, /height: var\(--strip-h\)/);
  assert.match(r, /font-size: 0\.75rem/);
  assert.match(css, /--strip-h: 2\.125rem/);
  assert.doesNotMatch(rule(".strip .sk"), /opacity/, "a faded label fell under the 4.5:1 contrast");
  assert.match(rule(".strip .sk"), /color: var\(--ink-2\)/);
  assert.match(rule(".strip #cursor, .strip #sector-read"), /font-family: var\(--mono\)/);
  assert.match(rule(".strip #cursor"), /min-width: 22ch/, "a fixed width, so the next cell does not move as the digits change");
});

test("look: the zoom card sits at the lower right, never moves when a panel opens, and the panel on the right stops above it", () => {
  const r = rule(".maptools");
  assert.match(r, /position: fixed/);
  assert.match(r, /right: var\(--gap\)/);
  assert.match(r, /bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ var\(--gap\)\)/);
  assert.doesNotMatch(css, /:has\(\.dossier[^)]*\)[^{]*\.maptools/, "the card does not jump over the map when the dossier opens");
  assert.match(rule(".rail"), /bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ var\(--tools-h\) \+ 2 \* var\(--gap\)\)/, "the right-hand panel ends above the card");
  assert.match(css, /--tools-h: calc\(var\(--tap\) \+ 12px\)/);
  assert.match(rule(".atlas"), /bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ var\(--gap\)\)/, "the left panel ends above the bar");
});

test("touch: the card's buttons are 44 px wherever the pointer is coarse, and on a phone", () => {
  assert.match(rule(".maptools button"), /min-width: var\(--tap\); height: var\(--tap\)/);
  assert.match(css, /@media \(pointer: coarse\) \{[^}]*:root \{ --tap: 44px; \}/);
  assert.match(media("@media (max-width: 900px), (max-width: 56.25em) {"), /--tap: 44px/);
});

test("phone: the bar is dropped (it would hold only the scale) and the scale moves into the zoom card; a short window drops the scale too", () => {
  const small = media("@media (max-width: 900px), (max-width: 56.25em) {");
  assert.match(small, /--strip-h: 0px/);
  assert.match(small, /\.strip \{ display: none; \}/);
  assert.match(small, /\.maptools \.scale-card \{ display: flex; \}/);
  assert.match(html, /<div class="scale-card"[^>]*>\s*<i class="scale-bar"/);
  const card = rule(".maptools .scale-card");
  assert.match(card, /display: none/, "wide windows: the bar has the scale");
  const short = media("@media (max-width: 900px) and (max-height: 26em)");
  assert.match(short, /\.maptools \.scale-card \{ display: none; \}/);
  assert.match(main, /querySelectorAll\("\.scale-bar"\)/, "both scale bars are drawn");
});

test("map area: the free area ends at the status bar (the dock is under it), and on a phone above the zoom card", () => {
  assert.match(main, /const dock = \$\("strip"\)\.getBoundingClientRect\(\)/);
  assert.match(main, /bottom \+ 6 \+ \$\("maptools"\)\.offsetHeight \+ 8/);
});

test("no timeline (form B): the dock holds only the phone's sheet buttons; the Coriolis countdown is a cell of the status bar, just before the scale", () => {
  assert.doesNotMatch(html, /id="scrub"|id="live-btn"|id="play-btn"|dock-time|scrub-marks|scrub-ticks/);
  const dock = /<footer class="dock" id="dock">([\s\S]*?)<\/footer>/.exec(html);
  assert.ok(dock, "the dock is still there for the phone");
  assert.doesNotMatch(dock[1], /<input|id="future"/);
  assert.match(dock[1], /id="mobile-nav"/);
  const strip = /<div class="strip" id="strip"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html)[1];
  const order = ['id="cursor"', 'id="sector-read"', 'id="future"', 'id="scale"'].map((k) => strip.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], "Cursor, Sector, Coriolis, then the scale");
  assert.match(strip, /<span class="sk">Coriolis<\/span>/);
  assert.doesNotMatch(css, /\.scrub|\.dock-time|\n\.live[ .{]|\.live\.on|body\.replaying/);
  assert.match(css, /:root \{[^}]*--dock-h: 0px/, "no dock on a wide window: the bar is at the very bottom");
  assert.match(rule(".dock"), /display: none/, "wide windows: no dock");
  assert.match(media("@media (max-width: 900px), (max-width: 56.25em) {"), /\.dock \{ display: flex;/, "a phone has the dock with the sheet buttons");
});

test("no timeline (form B): the keys and the script lose it; the countdown is written by the bar", () => {
  const panels = read("src/map/web/js/panels.js");
  assert.doesNotMatch(panels, /\$\("scrub"\)|\$\("live-btn"\)|\$\("play-btn"\)|setLive|scrub-marks/);
  assert.doesNotMatch(main, /panels\.setLive|case "l": case "L"/);
  assert.match(panels, /\$\("future"\)/);
  assert.match(css, /\.strip #future/);
});

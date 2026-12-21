// The bottom of the map (#135): the zoom buttons are a small card at the lower right and one slim status bar runs along the bottom, with the Cursor (the grid square first,
// then the position in world units) and the scale bar, and nothing else. There is no Sector cell and no Coriolis cell (the operator left them out on 2026-12-21: the time to the next Coriolis storm is a row of the Prescience card). There is no readout box at the lower left any more.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cursorText } from "../src/map/web/js/strip.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
// the body of the first rule whose selector is exactly `sel` (plain string search: no pattern is built from the selector)
const rule = (sel, from = 0) => { const at = css.indexOf(`\n${sel} {`, from); assert.ok(at >= 0, `rule ${sel}`); const b = at + sel.length + 3; return css.slice(b, css.indexOf("}", b)); };
// the block of the first @media rule that starts with `head`
const media = (head) => { const at = css.indexOf(head); assert.ok(at >= 0, head); let depth = 0; for (let i = css.indexOf("{", at); i < css.length; i++) { if (css[i] === "{") depth++; if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1); } return ""; };

test("markup: the zoom card holds the three buttons with names a screen reader reads; the readout box and the old group are gone", () => {
  const card = /<div class="maptools" id="maptools"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(card, "the zoom card");
  for (const [id, name] of [["zoom-in", "Zoom in"], ["zoom-out", "Zoom out"], ["zoom-fit", "Fit the whole map"]]) assert.match(card[1], new RegExp(`id="${id}"[^>]*aria-label="${name}"`), id);
  assert.doesNotMatch(html, /id="readout"|class="hud"|id="hud"|class="zoomctl"/);
  assert.match(html, /<div class="maptools" id="maptools" role="group" aria-label="Map view">/);
  assert.doesNotMatch(html, /scale-card/, "one scale bar, in the status bar (the reference has no second one)");
});

test("markup: the status bar is a labelled group with Cursor and the scale, in that order, and no Sector cell (the operator left it out, 2026-12-21); no live region on the pointer values", () => {
  const strip = /<div class="strip" id="strip"([^>]*)>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(strip, "the status bar");
  assert.match(strip[1], /role="group" aria-label="[^"]+"/);
  const body = strip[2];
  const order = ["id=\"cursor\"", "id=\"scale\""].map((k) => body.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1], "Cursor, then the scale");
  assert.match(body, />Cursor</);
  assert.doesNotMatch(body, />Sector<|sector-read/, "no Sector cell: a square name adds nothing the Cursor does not show, and the Atlas has the per-kind counts");
  assert.equal((body.match(/class="sg sg-cur"/g) || []).length, 1, "the pointer cell carries sg-cur, so a touch screen can leave it out");
  assert.doesNotMatch(strip[0], /aria-live/, "the pointer values change at every move: no live region");
  assert.doesNotMatch(body, /Region/, "Region waits for a source (#58)");
});

test("cursor text: the grid square first, then x and y in world units (centimetres, as the reference map writes them); no square on a map without a grid; a dash off the map", () => {
  assert.equal(cursorText(true, "E5", -41400, -82200), "E5 · -41400, -82200");
  assert.equal(cursorText(true, null, 5000, -5000), "5000, -5000");
  assert.equal(cursorText(true, "", 5000, -5000), "5000, -5000");
  assert.equal(cursorText(true, "E5", -41400.4, 99.6), "E5 · -41400, 100");
  assert.equal(cursorText(false, "E5", 0, 0), "—");
});

test("script: the pointer writes the Cursor only (no Sector table), and the old readout is gone", () => {
  assert.match(main, /\$\("cursor"\)\.textContent = cursorText\(inside, sector, wx, wy\)/);
  assert.doesNotMatch(main, /sector-read|sectorTable|sectorTally|sectorText|strip\.js.*sector/);
  assert.doesNotMatch(read("src/map/web/js/strip.js"), /sectorTally|sectorText|MAX_KINDS/);
  assert.doesNotMatch(main, /readoutText|\$\("readout"\)|\$\("hud"\)/);
});

test("look: the status bar is one slim row under the map, beside the Atlas, as the reference's (28 px, 12 px text, 16 px between cells, a divider above)", () => {
  const r = rule(".strip");
  assert.match(r, /position: fixed/);
  assert.match(r, /bottom: var\(--dock-h\)/);
  assert.match(r, /left: calc\(var\(--side-w\) \+ var\(--gap\)\); right: 0/, "under the map, not under the Atlas");
  assert.match(r, /height: var\(--strip-h\)/);
  assert.match(r, /gap: 2px 16px/);
  assert.match(r, /padding: 4px 12px/);
  assert.match(r, /border-top: 1px solid var\(--line\)/);
  assert.match(r, /font-size: 0\.75rem/);
  assert.match(css, /--strip-h: 1\.75rem/);
  assert.match(rule("body.atlas-shut .strip"), /left: 0/, "with the Atlas shut the bar takes the whole width");
  assert.doesNotMatch(rule(".strip .sk"), /opacity/, "a faded label fell under the 4.5:1 contrast");
  assert.match(rule(".strip .sk"), /color: var\(--ink-2\)/);
  const cells = rule(".strip #cursor");
  assert.match(cells, /max-width: 24ch/, "room for the longest Deep Desert text in a monospace skin");
  assert.doesNotMatch(css, /sector-read/);
  assert.match(cells, /text-overflow: ellipsis/);
  assert.doesNotMatch(cells, /font-family/, "the values are in the page's own face, as the reference's, not in a fixed-width one");
  assert.doesNotMatch(css, /\.strip #scale \{[^}]*margin-left: auto/, "the scale follows the cells, left-aligned, as the reference's");
});

test("look: the zoom card is the reference's (32 px buttons, 5 px 6 px, 10 px from the right and from the bar, 'Fit' in plain case) and never moves when a panel opens", () => {
  const r = rule(".maptools");
  assert.match(r, /position: fixed/);
  assert.match(r, /right: 10px/);
  assert.match(r, /bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ 10px\)/);
  assert.match(r, /gap: 6px; padding: 5px 6px/);
  assert.match(rule(".maptools button"), /min-width: var\(--tool\); height: var\(--tool\)/);
  assert.match(css, /--tool: 32px/);
  assert.match(css, /--tools-h: calc\(var\(--tool\) \+ 12px\)/);
  assert.doesNotMatch(css, /\.maptools button\.fit \{[^}]*text-transform/, "'Fit', not 'FIT'");
  assert.doesNotMatch(css, /:has\(\.dossier[^)]*\)[^{]*\.maptools/, "the card does not jump over the map when the dossier opens");
  assert.match(rule(".rail"), /bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ var\(--tools-h\) \+ 2 \* var\(--gap\)\)/, "the right-hand panel ends above the card");
  assert.match(rule(".atlas"), /bottom: calc\(var\(--dock-h\) \+ var\(--gap\)\)/, "the Atlas runs down beside the bar, as the reference's side panel does");
});

test("touch: the card's buttons are 44 px wherever the pointer is coarse, and on a phone", () => {
  assert.match(css, /@media \(pointer: coarse\) \{[^}]*:root \{ --tap: 44px; --tool: 44px; \}/);
  assert.match(media("@media (max-width: 900px), (max-width: 56.25em) {"), /--tool: 44px/);
});

test("phone: the bar stays (the scale alone), without the pointer cell; the card sits above it; a short window keeps the zoom buttons alone", () => {
  const small = media("@media (max-width: 900px), (max-width: 56.25em) {");
  assert.doesNotMatch(small, /--strip-h: 0px/, "the bar is not dropped");
  assert.match(small, /\.strip \.sg-cur \{ display: none; \}/);
  assert.match(small, /\.strip \{ left: 0; flex-wrap: wrap; \}/);
  assert.match(small, /\.maptools \{ right: 8px; bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ 8px\)/);
  assert.match(main, /querySelectorAll\("\.scale-bar"\)/, "the scale bar is drawn");
});

test("map area: the free area ends at the status bar (the dock is under it), and on a phone above the zoom card", () => {
  assert.match(main, /const dock = \$\("strip"\)\.getBoundingClientRect\(\)/);
  assert.match(main, /bottom \+ 6 \+ \$\("maptools"\)\.offsetHeight \+ 8/);
});

test("no timeline (form B): the dock holds only the phone's sheet buttons; the status bar holds the Cursor and the scale and nothing else", () => {
  assert.doesNotMatch(html, /id="scrub"|id="live-btn"|id="play-btn"|dock-time|scrub-marks|scrub-ticks/);
  const dock = /<footer class="dock" id="dock">([\s\S]*?)<\/footer>/.exec(html);
  assert.ok(dock, "the dock is still there for the phone");
  assert.doesNotMatch(dock[1], /<input|id="future"/);
  assert.match(dock[1], /id="mobile-nav"/);
  const strip = /<div class="strip" id="strip"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html)[1];
  const order = ['id="cursor"', 'id="scale"'].map((k) => strip.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1], "the Cursor, then the scale");
  assert.doesNotMatch(strip, /Coriolis|id="future"/, "no Coriolis cell: the countdown is a row of the Prescience card");
  assert.equal((strip.match(/class="sg/g) || []).length, 2, "two cells only");
  assert.doesNotMatch(css, /\.scrub|\.dock-time|\n\.live[ .{]|\.live\.on|body\.replaying/);
  assert.match(css, /:root \{[^}]*--dock-h: 0px/, "no dock on a wide window: the bar is at the very bottom");
  assert.match(rule(".dock"), /display: none/, "wide windows: no dock");
  assert.match(media("@media (max-width: 900px), (max-width: 56.25em) {"), /\.dock \{ display: flex;/, "a phone has the dock with the sheet buttons");
});

test("no timeline (form B): the keys and the script lose it; no script writes a countdown into the bar", () => {
  const panels = read("src/map/web/js/panels.js");
  assert.doesNotMatch(panels, /\$\("scrub"\)|\$\("live-btn"\)|\$\("play-btn"\)|setLive|scrub-marks/);
  assert.doesNotMatch(main, /panels\.setLive|case "l": case "L"/);
  assert.doesNotMatch(panels, /\$\("future"\)|refreshCountdown/);
  assert.doesNotMatch(css, /#future/);
});

test("review: on a phone the sheets stand above the status bar too, so it never covers their last rows; the toast clears it", () => {
  const phone = media("@media (max-width: 900px), (max-width: 56.25em) {");
  assert.match(phone, /\.panel, \.rail > \.panel \{[^}]*bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\)\)/);
  assert.match(phone, /\.rail > \.presc \{[^}]*100vh - var\(--bar-h\) - var\(--dock-h\) - var\(--strip-h\) - 16px/);
  assert.match(phone, /\.rail > \.dossier \{[^}]*100vh - var\(--bar-h\) - var\(--dock-h\) - var\(--strip-h\) - 16px/);
  assert.match(phone, /\.toast \{ bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ 16px\)/);
});

test("review: the Cursor cell is wide enough for the longest text the Deep Desert can give, in a monospace skin too; it is reset when the pointer leaves the map", () => {
  const worst = cursorText(true, "A1", -1268450, -1261434);
  assert.equal(worst, "A1 · -1268450, -1261434");
  const cap = /#cursor \{[^}]*max-width: (\d+)ch/.exec(css);
  assert.ok(cap && Number(cap[1]) >= worst.length, `the cap of the Cursor cell (${cap && cap[1]}ch) holds ${worst.length} characters`);
  assert.match(main, /canvas\.addEventListener\("pointerleave", \(e\) => \{[^}]*\$\("cursor"\)\.textContent = cursorText\(false\)/);
  assert.equal(cursorText(false), "—");
});

test("review: the layout check covers the status bar against the sheets, opens the Atlas sheet and a filled dossier, and counts the bar as fixed chrome", () => {
  const py = read("scripts/map-layout-check.py");
  for (const pair of ['("strip", "presc")', '("strip", "rail")', '("strip", "look")']) assert.ok(py.includes(pair), pair);
  assert.match(py, /\("atlas-sheet-open", \["atlas"\]\)/);
  assert.match(py, /document\.querySelector\('\[data-sheet=atlas\]'\)\?\.click\(\)/);
  assert.match(py, /rects\["strip"\]/, "the strip's height is in the chrome sum");
  assert.match(py, /<div id=\\"fill\\"|createElement\('div'\)/, "the dossier is given real content so it reaches the card");
});

test("review: no sentence of the changelog or the guide describes the old layout", () => {
  const log = read("CHANGELOG.md"); const guide = read("docs/map.md");
  const unreleased = log.slice(0, log.indexOf("\n## ", log.indexOf("Unreleased") + 1));
  assert.doesNotMatch(unreleased, /one small group at the bottom left|position readout only|the scale bar is dropped|Prescience scrubber/);
  assert.doesNotMatch(guide, /position readout|the zoom buttons and the readout|drop the scale bar|Prescience timeline/);
  assert.match(unreleased, /\*\*Embedding contract:\*\*[^\n]*`hud`[^\n]*`readout`[^\n]*`future`[^\n]*`scrub`[^\n]*`live-btn`[^\n]*`strip`/, "the label names the removed and the new parts of the bottom");
  assert.match(unreleased, /--dock-h/, "the changed custom property is named");
});

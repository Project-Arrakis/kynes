// The bottom of the map (#135): the zoom buttons are a small card at the lower right and one slim status bar runs along the bottom, as the reference map's does: the Cursor (the grid square first,
// then the position in world units), the Sector (what the map shows in that square), the zoom percent and the scale bar. There is no Region cell yet (it needs named regions, #58) and no Coriolis cell
// (the time to the next Coriolis storm is a row of the Prescience card). The operator asked for the Sector and the zoom percent on 2026-12-21 (20:34 PST). There is no readout box at the lower left any more.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cursorText, sectorTally, sectorText, zoomPercent } from "../src/map/web/js/strip.js";
import { sectorForWorldPoint } from "../src/map/web/js/place.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
// a world point inside the named grid square
function pointIn(sector) {
  for (let x = -450000; x <= 450000; x += 2500) for (let y = -450000; y <= 450000; y += 2500) if (sectorForWorldPoint(x, y) === sector) return { x, y };
  assert.fail(`no point in ${sector}`);
}
// the body of the first rule whose selector is exactly `sel` (plain string search: no pattern is built from the selector)
const rule = (sel, from = 0) => { const at = css.indexOf(`\n${sel} {`, from); assert.ok(at >= 0, `rule ${sel}`); const b = at + sel.length + 3; return css.slice(b, css.indexOf("}", b)); };
// the block of the first @media rule that starts with `head`
const media = (head) => { const at = css.indexOf(head); assert.ok(at >= 0, head); let depth = 0; for (let i = css.indexOf("{", at); i < css.length; i++) { if (css[i] === "{") depth++; if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1); } return ""; };

test("markup: the zoom card holds the three buttons with names a screen reader reads; the readout box and the old group are gone", () => {
  const card = /<div class="maptools" id="maptools"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(card, "the zoom card");
  for (const [id, name] of [["zoom-in", "Zoom in"], ["zoom-out", "Zoom out"], ["zoom-fit", "Fit the whole map"]]) assert.ok(card[1].includes(`id="${id}"`) && card[1].includes(`aria-label="${name}"`), id);
  assert.doesNotMatch(html, /id="readout"|class="hud"|id="hud"|class="zoomctl"/);
  assert.doesNotMatch(html, /scale-card/, "one scale bar, in the status bar (the reference has no second one)");
});

// #154: the names agree. The group is named by what it does, and each button's hover text is its spoken name and then its key, so the two never say different things.
test("names (#154): the zoom card is the group 'Zoom', and each button's hover text is its name and its key", () => {
  assert.ok(html.includes('<div class="maptools" id="maptools" role="group" aria-label="Zoom">'), "the group is named by what it does");
  assert.ok(!html.includes('aria-label="Map view"'), "the old name is gone");
  const card = /<div class="maptools" id="maptools"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html)[1];
  const buttons = card.split("\n").filter((l) => l.includes("<button"));
  assert.equal(buttons.length, 3, "three buttons");
  for (const [id, key] of [["zoom-in", "+"], ["zoom-out", "-"], ["zoom-fit", "0"]]) {
    const line = buttons.find((l) => l.includes(`id="${id}"`));
    assert.ok(line, id);
    const label = /aria-label="([^"]*)"/.exec(line)[1];
    const title = /title="([^"]*)"/.exec(line)[1];
    assert.equal(title, `${label} (${key})`, `${id}: the hover text is the name and the key`);
  }
  const keys = /<div><dt><kbd>0<\/kbd><\/dt><dd>([^<]*)<\/dd><\/div>/.exec(html);
  assert.ok(keys, "the help lists the 0 key");
  assert.equal(keys[1], "Fit the whole map", "the help says what the Fit button says");
});

test("names (#154): the status bar is a plain element with its text: it holds no control, so it is no group and has no name of its own", () => {
  const open = /<div class="strip" id="strip"[^>]*>/.exec(html)[0];
  assert.equal(open, '<div class="strip" id="strip">');
});

test("guard (#154): the bar check drives the page in a browser: the names, the Cursor cell on and off the map with and without a grid, the zoom card and the contrast in each look", () => {
  const py = read("scripts/map-bar-check.py");
  assert.ok(py.includes("sys.exit(3)"), "no playwright: not run, never a pass");
  assert.ok(py.includes('get_by_role("group", name="Zoom", exact=True)') && py.includes('get_by_role("button", name=name, exact=True)'), "the names are read as a screen reader gets them");
  assert.ok(py.includes('("zoom-in", "Zoom in", "+"), ("zoom-out", "Zoom out", "-"), ("zoom-fit", "Fit the whole map", "0")'));
  assert.ok(py.includes('strip.get_attribute("role") is None'), "the status bar is no group");
  assert.ok(py.includes('maps.get("DeepDesert")') && py.includes('maps.get("HaggaBasin")'), "a map with a grid and one without");
  assert.ok(py.includes("off the map both cells are a dash") && py.includes("the pointer that leaves the map gives a dash in both cells"), "the pointer off the map and off the canvas");
  assert.ok(py.includes("lie inside the map's bounds") && py.includes("the Sector cell names the same square"));
  assert.ok(py.includes('pg.click("#zoom-in")') && py.includes('pg.click("#zoom-out")') && py.includes('pg.click("#zoom-fit")'), "the zoom card is pressed, not read");
  assert.ok(py.includes("Fit brings back the fitted view"));
  assert.ok(py.includes('LOOKS = [("survey", "light"), ("survey", "dark"), ("thumper", "dark"), ("thumper", "light")]'), "each of the four looks");
  assert.ok(py.includes("MIN_CONTRAST = 4.5"), "normal text under WCAG 1.4.3");
});

test("markup: the status bar holds Cursor, Sector, the zoom percent and the scale, in that order; no Region, no Coriolis; no live region on the pointer values", () => {
  const strip = /<div class="strip" id="strip"([^>]*)>([\s\S]*?)\n<\/div>\n/.exec(html);
  assert.ok(strip, "the status bar");
  const body = strip[2];
  const order = ["id=\"cursor\"", "id=\"sector-read\"", "id=\"zoom-read\"", "id=\"scale\""].map((k) => body.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], "Cursor, Sector, the zoom percent, then the scale");
  assert.match(body, />Cursor</);
  assert.match(body, />Sector</);
  assert.equal((body.match(/class="sg sg-cur"/g) || []).length, 2, "the Cursor and the Sector carry sg-cur, so a narrow window can leave both out together");
  assert.doesNotMatch(strip[0], /aria-live/, "the pointer values change at every move: no live region");
  assert.doesNotMatch(body, /Region/, "Region waits for named regions on the map (#58): no permanent dash");
  assert.doesNotMatch(body, /Coriolis|id="future"/, "no Coriolis cell: the countdown is a row of the Prescience card");
  assert.match(body, /id="zoom-read"[^>]*title="[^"]+"[^>]*>[^<]*</, "the zoom percent says what it is in its title");
  assert.equal((body.match(/class="sg/g) || []).length, 4, "four cells");
});

test("cursor text: the grid square first, then x and y in world units (centimetres, with thousands separators, as the reference map writes them); no square on a map without a grid; a dash off the map", () => {
  assert.equal(cursorText(true, "E5", -41400, -82200), "E5 · -41,400, -82,200");
  assert.equal(cursorText(true, null, 82481, 54966), "82,481, 54,966", "thousands separators, as the reference writes its numbers");
  assert.equal(cursorText(true, null, 5000, -5000), "5,000, -5,000");
  assert.equal(cursorText(true, "", 500, -50), "500, -50");
  assert.equal(cursorText(true, "E5", -41400.4, 99.6), "E5 · -41,400, 100");
  assert.equal(cursorText(true, "A1", -450000, 450000), "A1 · -450,000, 450,000");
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
  // exactly eight kinds: no "+N more"
  const eight = sectorTally("ABCDEFGH".split("").map((k) => mk(p, `Kind ${k}`)), () => true);
  assert.doesNotMatch(sectorText("E5", eight), /more/);
  // a place on no square (outside the grid) is in no row
  assert.equal(sectorTally([mk({ x: 9e9, y: 9e9 }, "Far")], () => true).size, 0);
  // a place with no kind name is not counted
  assert.equal(sectorTally([mk(p, "")], () => true).size, 0);
});

test("zoom percent: the picture's scale as the reference map shows it (screen pixels per picture pixel, as a percent); a dash while the map or its picture is not known", () => {
  // a picture 4096 px wide that spans 900000 world units, shown at 0.0004 screen px per unit: 900000 * 0.0004 = 360 screen px across, 360 / 4096 = 8.8%
  assert.equal(zoomPercent(0.0004, 900000, 4096), "9%");
  assert.equal(zoomPercent(0.00455, 900000, 4096), "100%", "one screen pixel per picture pixel");
  assert.equal(zoomPercent(0.0092, 900000, 4096), "202%");
  assert.equal(zoomPercent(0.00001, 900000, 4096), "0%");
  for (const bad of [[0, 9e5, 4096], [0.001, 0, 4096], [0.001, 9e5, 0], [NaN, 9e5, 4096], [0.001, 9e5, NaN], [Infinity, 9e5, 1], [-1, 9e5, 1], [undefined, undefined, undefined]]) assert.equal(zoomPercent(...bad), "—", String(bad));
});

test("script: the pointer writes the Cursor and the Sector, the Sector table is rebuilt only when the shown places change, a pointer that leaves resets both, and the old readout is gone", () => {
  assert.match(main, /\$\("cursor"\)\.textContent = cursorText\(inside, sector, wx, wy\)/);
  assert.match(main, /\$\("sector-read"\)\.textContent = /);
  assert.match(main, /sectorTally\(/);
  assert.match(main, /itemShown\(item, view\.off, view\.tokens\)/, "the table counts what the map draws now");
  assert.match(main, /pointerleave[^\n]*\$\("cursor"\)\.textContent = cursorText\(false\)[^\n]*\$\("sector-read"\)\.textContent = "—"/, "the pointer leaves: both cells go back to a dash");
  assert.doesNotMatch(main, /readoutText|\$\("readout"\)|\$\("hud"\)/);
});

test("script: the zoom percent is read from the picture's own size, each frame, and written only when it changes", () => {
  assert.match(main, /zoomPercent\(cam\.zoom, b\.maxX - b\.minX, renderer\?\.pictureWidth\(\)\)/);
  assert.match(main, /if \(zoomCell\.textContent !== z\) zoomCell\.textContent = z;/);
  assert.match(read("src/map/web/js/render.js"), /pictureWidth\(\)|pictureWidth: /, "the renderer says how wide the picture is");
  assert.doesNotMatch(read("src/map/web/js/camera.js"), /fitView/);
});

test("look: the status bar is one slim row under the map, beside the Atlas, as the reference's (28 px, 12 px text, 16 px between cells, a divider above)", () => {
  const r = rule(".strip");
  assert.match(r, /position: fixed/);
  assert.match(r, /bottom: var\(--dock-h\)/);
  assert.match(r, /left: calc\(var\(--side-w\) \+ var\(--gap\)\); right: 0/, "under the map, not under the Atlas");
  assert.match(r, /height: var\(--strip-h\)/);
  assert.match(r, /gap: 2px 16px/);
  assert.ok(r.includes("padding: 4px calc(12px + env(safe-area-inset-right, 0px)) 4px calc(12px + env(safe-area-inset-left, 0px))"), "12 px at each end, plus the safe area of a phone with a notch held wide (#155)");
  assert.match(r, /border-top: 1px solid var\(--line\)/);
  assert.match(r, /font-size: 0\.75rem/);
  assert.match(css, /--strip-h: 1\.75rem/);
  assert.match(rule("body.atlas-shut .strip"), /left: 0/, "with the Atlas shut the bar takes the whole width");
  assert.doesNotMatch(rule(".strip .sk"), /opacity/, "a faded label fell under the 4.5:1 contrast");
  assert.match(rule(".strip .sk"), /color: var\(--ink-2\)/);
  const cells = rule(".strip #cursor");
  assert.match(cells, /max-width: 28ch/, "room for the longest Deep Desert text (27 characters with the separators), in a monospace skin too");
  assert.doesNotMatch(cells, /(^|[^-])width: \d+ch/, "the cell is as wide as its text, as the reference's are (rendered, 2026-12-21): the cells after it follow the text");
  const sec = rule(".strip #sector-read");
  assert.match(sec, /max-width: 28ch/, "the reference cuts its Sector line at about 168 px; 28ch in this face is the same width; the title holds the whole line");
  assert.doesNotMatch(sec, /flex:|(^|[^-])width: \d+ch/, "as wide as its text, up to the cap");
  assert.match(sec, /text-overflow: ellipsis/);
  assert.match(sec, /overflow: hidden/);
  assert.doesNotMatch(css, /\.strip #zoom-read \{[^}]*(min-width|text-align)/, "the zoom percent is as wide as its text, as the reference's is");
  assert.match(cells, /text-overflow: ellipsis/);
  assert.doesNotMatch(cells, /font-family/, "the values are in the page's own face, as the reference's, not in a fixed-width one");
  assert.doesNotMatch(css, /\.strip #scale \{[^}]*margin-left: auto/, "the scale follows the cells, left-aligned, as the reference's");
});

test("look: the zoom card is the reference's (32 px buttons, 5 px 6 px, 10 px from the right and from the bar, 'Fit' in plain case) and never moves when a panel opens", () => {
  const r = rule(".maptools");
  assert.match(r, /position: fixed/);
  assert.ok(r.includes("right: calc(10px + env(safe-area-inset-right, 0px))"), "10 px from the right, plus the safe area (#155)");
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

test("phone: the bar stays (the zoom percent and the scale), the Cursor and the Sector leave together under 760 px as the reference's do; the card sits above it", () => {
  const small = media("@media (max-width: 900px), (max-width: 56.25em) {");
  assert.doesNotMatch(small, /--strip-h: 0px/, "the bar is not dropped");
  assert.doesNotMatch(small, /sg-cur/, "between 761 and 900 px the pointer cells still fit");
  const narrow = media("@media (max-width: 760px)");
  assert.match(narrow, /\.strip \.sg-cur \{ display: none; \}/, "the Cursor and the Sector carry the same class: they leave together");
  assert.match(small, /\.strip \{ left: 0; \}/);
  assert.doesNotMatch(small, /flex-wrap/, "between 761 and 900 px the four cells share one row (a wrapped bar overflowed its height at large text)");
  assert.match(media("@media (max-width: 760px)"), /\.strip \{ flex-wrap: wrap; \}/);
  assert.ok(small.includes(".maptools { right: calc(8px + env(safe-area-inset-right, 0px)); bottom: calc(var(--dock-h) + var(--strip-h) + 8px)"), "8 px from the right on a phone, plus the safe area (#155)");
  assert.match(main, /querySelectorAll\("\.scale-bar"\)/, "the scale bar is drawn");
});

test("map area: the free area ends at the status bar (the dock is under it), and on a phone above the zoom card", () => {
  assert.match(main, /const dock = \$\("strip"\)\.getBoundingClientRect\(\)/);
  assert.match(main, /bottom \+ 6 \+ \$\("maptools"\)\.offsetHeight \+ 8/);
});

test("no timeline (form B): the dock holds only the phone's sheet buttons; the status bar holds the Cursor, the Sector, the zoom percent and the scale and nothing else", () => {
  assert.doesNotMatch(html, /id="scrub"|id="live-btn"|id="play-btn"|dock-time|scrub-marks|scrub-ticks/);
  const dock = /<footer class="dock" id="dock">([\s\S]*?)<\/footer>/.exec(html);
  assert.ok(dock, "the dock is still there for the phone");
  assert.doesNotMatch(dock[1], /<input|id="future"/);
  assert.match(dock[1], /id="mobile-nav"/);
  const strip = /<div class="strip" id="strip"[^>]*>([\s\S]*?)\n<\/div>\n/.exec(html)[1];
  const order = ['id="cursor"', 'id="sector-read"', 'id="zoom-read"', 'id="scale"'].map((k) => strip.indexOf(k));
  assert.ok(order.every((n) => n >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], "the Cursor, the Sector, the zoom percent, then the scale");
  assert.doesNotMatch(strip, /Coriolis|id="future"/, "no Coriolis cell: the countdown is a row of the Prescience card");
  assert.equal((strip.match(/class="sg/g) || []).length, 4, "four cells only");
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
  assert.match(phone, /\.toast \{ bottom: calc\(var\(--dock-h\) \+ var\(--strip-h\) \+ var\(--tools-h\) \+ 18px\)/); // and the map tools (#482)
});

test("review: the Cursor cell is wide enough for the longest text the Deep Desert can give, in a monospace skin too; it is reset when the pointer leaves the map", () => {
  const worst = cursorText(true, "A1", -1268450, -1261434);
  assert.equal(worst, "A1 · -1,268,450, -1,261,434");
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
  const from = log.indexOf("## [0.2.0] - ");
  assert.ok(from >= 0, "the 0.2.0 section is there");
  const unreleased = log.slice(from, log.indexOf("\n## [", from + 1));
  assert.doesNotMatch(unreleased, /one small group at the bottom left|position readout only|the scale bar is dropped|Prescience scrubber/);
  assert.doesNotMatch(guide, /position readout|the zoom buttons and the readout|drop the scale bar|Prescience timeline/);
  assert.match(unreleased, /\*\*Embedding contract:\*\*[^\n]*`hud`[^\n]*`readout`[^\n]*`future`[^\n]*`scrub`[^\n]*`live-btn`[^\n]*`strip`/, "the label names the removed and the new parts of the bottom");
  assert.match(unreleased, /--dock-h/, "the changed custom property is named");
});

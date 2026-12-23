// The Prescience card, the compass-free map controls (the zoom card and the status bar), the Atlas and the Look panel stay clear of each other at every window size and text size (#127).
// The geometry itself is checked in a real browser by scripts/map-layout-check.py (a fixed list of sizes; run on a test host: this suite has no browser).
// These tests pin what that check needs to stay true: the breakpoints follow the text size, the Prescience card is a card in the Atlas (a sheet on a narrow window), it is
// always there (no fold), a short window keeps the controls between the bars, and the check's size list is kept.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
const html = read("src/map/web/index.html");
const check = read("scripts/map-layout-check.py");

test("breakpoints: the side-by-side layout and the sheet layout switch at 900 px AND at 56.25 em, so a larger browser text size gets the sheets earlier", () => {
  assert.match(css, /@media \(min-width: 901px\) and \(min-width: 56\.3125em\) \{/, "desktop: both");
  assert.match(css, /@media \(max-width: 900px\), \(max-width: 56\.25em\) \{/, "sheets: either");
  assert.match(main, /matchMedia\("\(max-width: 900px\), \(max-width: 56\.25em\)"\)/, "the script asks the same question as the stylesheet");
  assert.doesNotMatch(css, /@media \(min-width: 901px\) \{/, "no desktop rule left on the pixel width alone");
});

test("Prescience: a card in the Atlas on a wide window, always there (no fold, no stored choice), a sheet on a narrow one", () => {
  const atlas = /<aside class="panel atlas" id="atlas"[\s\S]*?\n<\/aside>\n/.exec(html)[0];
  assert.ok(atlas.includes('id="prescience"'), "the card is inside the Atlas");
  assert.ok(atlas.indexOf('id="prescience"') < atlas.indexOf('id="q"') && atlas.indexOf('id="prescience"') < atlas.indexOf('id="filters"'), "the reference map's slot: directly above the filters card, the first card");
  assert.match(atlas, /<h2 class="presc-head">Prescience<\/h2>\s*<p class="presc-sub">[^<]+<\/p>/, "heading, then a one-line subtitle");
  assert.ok(atlas.includes('id="presc-list"') && atlas.includes('id="presc-empty"'), "the list and its empty line");
  assert.doesNotMatch(html, /class="[^"]*collapsed/, "no fold");
  assert.match(main, /function placePrescience\(\)/, "the card moves to the rail (a sheet) on a narrow window and back");
  assert.match(main, /\$\("atlas"\)\.querySelector\("\.search"\)\.before\(prescCard\)/, "and back to the top of the Atlas, above the search");
  assert.match(main, /PHONE\.addEventListener\("change", placePrescience\)/);
  assert.match(css, /\.atlas > \.presc \{[^}]*flex: none/, "the card keeps its height: the panel does not jump");
  assert.doesNotMatch(css, /\.rail > \.presc \{[^}]*margin-top: auto/);
});

test("short window: the zoom card is one small row between the top bar and the status bar", () => {
  assert.ok(css.includes("(max-height: 26em)"), "a short-window rule exists");
  const rule = css.slice(css.indexOf("(max-height: 26em)"));
  assert.match(rule, /\.maptools \{[^}]*gap: 4px/);
});

test("Look panel: opening it closes the sheets, and opening a sheet closes it (a wide window has nothing under it any more)", () => {
  const look = /function setLookOpen\(open\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(look, /if \(open\) \{[^}]*closeSheets\(\)/);
  const toggle = /function toggleSheet\(name\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(toggle, /setLookOpen\(false\)/, "opening a sheet closes the Look");
});

test("guard: the layout check keeps its fixed list of sizes, text sizes and states, and says 'not run' (exit 3) when it cannot run", () => {
  for (const size of ["2560x1440", "1920x1080", "1366x768", "1280x720", "1024x768", "1000x600", "920x700", "768x1024", "390x844", "360x640", "844x390", "667x375", "640x360"]) assert.ok(check.includes(size), size);
  assert.match(check, /TEXT_PX = \[16, 20, 24\]/);
  for (const state of ["atlas-shut", "look-open", "prescience-sheet-open"]) assert.ok(check.includes(`"${state}"`), state);
  assert.match(check, /sys\.exit\(3\)/, "no playwright: not run, never a pass");
  for (const pair of ['("tools", "presc")', '("tools", "bar")', '("tools", "dock")', '("tools", "strip")', '("tools", "atlas")', '("tools", "rail")', '("strip", "atlas")', '("look", "presc")']) assert.ok(check.includes(pair), pair);
  assert.match(check, /pg\.mouse\.move\(/, "the pointer is over the map, so the bar is measured with its Cursor and Sector text");
  assert.match(check, /the status bar's cells do not fit in it/, "the bar's cells must fit its one row");
  assert.match(check, /presc_in_atlas/, "the Prescience card must lie inside the Atlas when it is in it");
  assert.match(check, /PRESC_ROWS/, "a Prescience row that has a place and one that has not are measured (159)");
  assert.match(check, /<li class="go"><button type="button" class="presc-go">/, "the row with a place is the shape panels.js builds");
  assert.match(check, /the Prescience row '/, "and a name squeezed into a sliver fails the check");
  assert.match(check, /row\["display"\] != "grid"/, "a row's own box (the button of a row with a place, the list item of a plain row) must be a grid");
  assert.match(check, /row\["offset"\] < PRESC_ICON_COLUMN_PX/, "and its name must sit to the right of the icon column");
  assert.doesNotMatch(check, /compass/i, "no compass to check");
});

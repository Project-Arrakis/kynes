// The Chronicle card, the compass-free map controls (the zoom card and the status bar), the Atlas and the Look panel stay clear of each other at every window size and text size (#127).
// The geometry itself is checked in a real browser by scripts/map-layout-check.py (a fixed list of sizes; run on a test host: this suite has no browser).
// These tests pin what that check needs to stay true: the breakpoints follow the text size, the Chronicle is a card in the Atlas (a sheet on a narrow window), it is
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

test("Chronicle: a card in the Atlas on a wide window, always there (no fold, no stored choice), a sheet on a narrow one", () => {
  const atlas = /<aside class="panel atlas" id="atlas"[\s\S]*?\n<\/aside>\n/.exec(html)[0];
  assert.ok(atlas.includes('id="chron"'), "the Chronicle is inside the Atlas");
  assert.ok(atlas.indexOf('id="chron"') < atlas.indexOf('id="q"') && atlas.indexOf('id="chron"') < atlas.indexOf('id="filters"'), "the reference map's slot: directly above the filters card (whose search is part of it), the first card of the panel");
  assert.match(atlas, /<h2 class="chron-head">The Chronicle<\/h2>\s*<p class="chron-sub">[^<]+<\/p>/, "heading, then a one-line subtitle");
  assert.ok(atlas.includes('id="chron-list"') && atlas.includes('id="chron-empty"'), "the log and its empty line");
  assert.doesNotMatch(html, /chron-toggle|chron-latest|class="[^"]*collapsed/, "no fold");
  assert.doesNotMatch(main, /CHRON_KEY|function setChron|arrakisSurvey\.chron/, "no stored fold choice");
  assert.doesNotMatch(css, /\.chron\.collapsed|\.chron:not\(\.collapsed\)|\.chron-latest|\.chev \{/, "no fold styles");
  assert.match(main, /function placeChronicle\(\)/, "the card moves to the rail (a sheet) on a narrow window and back");
  assert.match(main, /\$\("atlas"\)\.querySelector\("\.search"\)\.before\(chronCard\)/, "and back to the top of the Atlas, above the search");
  assert.match(main, /PHONE\.addEventListener\("change", placeChronicle\)/);
  assert.match(css, /\.atlas > \.chron \{[^}]*flex: none/, "the card keeps its height: the panel does not jump");
  assert.doesNotMatch(css, /\.rail > \.chron \{[^}]*margin-top: auto/);
});

test("short window: the zoom card is one small row between the top bar and the dock, without the scale", () => {
  assert.ok(css.includes("(max-height: 26em)"), "a short-window rule exists");
  const rule = css.slice(css.indexOf("(max-height: 26em)"));
  assert.match(rule, /\.maptools \.scale-card \{[^}]*display: none/, "the scale bar is dropped");
});

test("Look panel: opening it closes the sheets, and opening a sheet closes it (a wide window has nothing under it any more: the Chronicle left the right side)", () => {
  const look = /function setLookOpen\(open\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(look, /if \(open\) \{[^}]*closeSheets\(\)/);
  assert.doesNotMatch(look, /setChron/);
  const toggle = /function toggleSheet\(name\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(toggle, /setLookOpen\(false\)/, "opening a sheet closes the Look");
});

test("guard: the layout check keeps its fixed list of sizes, text sizes and states, and says 'not run' (exit 3) when it cannot run", () => {
  for (const size of ["2560x1440", "1920x1080", "1366x768", "1280x720", "1024x768", "1000x600", "920x700", "768x1024", "390x844", "360x640", "844x390", "667x375", "640x360"]) assert.ok(check.includes(size), size);
  assert.match(check, /TEXT_PX = \[16, 20, 24\]/);
  for (const state of ["atlas-shut", "look-open", "chronicle-sheet-open"]) assert.ok(check.includes(`"${state}"`), state);
  assert.match(check, /sys\.exit\(3\)/, "no playwright: not run, never a pass");
  for (const pair of ['("tools", "chron")', '("tools", "bar")', '("tools", "dock")', '("tools", "strip")', '("tools", "atlas")', '("tools", "rail")', '("strip", "atlas")', '("look", "chron")']) assert.ok(check.includes(pair), pair);
  assert.match(check, /chron_in_atlas/, "the Chronicle card must lie inside the Atlas when it is in it");
  assert.doesNotMatch(check, /compass/i, "no compass to check");
});

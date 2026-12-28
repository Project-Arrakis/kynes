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

// The sietch button and the maps in the top bar (#218): at about 1024 px the button took its width first and the second map's label was cut. The maps keep their width,
// the button gives up its own text (an ellipsis), and the check measures the maps' row at every size, with a long sietch name.
test("top bar: the map button never gives up width to the sietch button (#218, #321)", () => {
  const rule = (sel) => { const at = `\n${sel} {`; const i = css.indexOf(at); return i < 0 ? "" : css.slice(i + at.length, css.indexOf("}", i)); }; // plain text search: no pattern built from a variable
  assert.match(rule(".tabs"), /flex: 0 0 auto/, "the map button keeps the width its words need");
  assert.doesNotMatch(rule(".tabs"), /overflow/, "nothing clips the list that drops below the bar");
  assert.match(rule(".sietch"), /flex: 0 1 auto/, "the sietch button may shrink");
  assert.match(rule(".sietch"), /min-width: 0/);
  assert.match(rule(".bar-end"), /margin-left: auto/, "the right-hand items stay at the right without the map row stretching");
  assert.match(rule(".bar-end"), /flex: none/, "the status, Map style and Help keep their size: with a long name the sietch button is the one that gives way (the green run at 920 px found Map style squeezed)");
  assert.match(rule(".sietch-btn"), /max-width: 100%/, "the button never outgrows its box");
  assert.match(rule(".sietch-now"), /white-space: nowrap/, "its name is one line with an ellipsis");
  assert.match(rule(".sietch-now"), /min-width: 0/);
  assert.match(css, /@media \(max-width: 75em\) \{[^}]*\.brand-sub \{ display: none; \}/, "the strapline under the name goes on a bar that is not wide: it is what pushed the maps out");
});

test("layout check: the maps' row is measured at 375 px, with a long sietch name, and a cut label fails the run (#218)", () => {
  assert.match(check, /\("phone-375x667", 375, 667\)/, "375 px is in the size list");
  assert.match(check, /\("sietch-long-name", \["longname"\]\)/, "a state with a long sietch name");
  assert.match(check, /Sietch of the Deep Southern Wind Rock/);
  assert.match(check, /the map button is wider than its box/, "a map button that is cut fails");
  assert.match(check, /the map button is not wholly inside its box/);
  assert.match(check, /the map button "' \+ t\.textContent \+ '" is cut/);
  assert.match(check, /\("map-open", \["map"\]\)/, "the open list of maps is measured (#321)");
  assert.match(check, /320, 568/, "and at 320 px");
  assert.match(check, /the sietch button has no room for its name/);
});

// The phone layout of the sietch button (#222): #219 put max-width: 16rem on the container, so on a phone the button stopped at 256 px instead of filling its row.
test("phone layout: the sietch container fills its row, no cap (#222)", () => {
  const phone = css.slice(css.indexOf("@media (max-width: 900px), (max-width: 56.25em)"));
  assert.ok(phone.length < css.length, "the phone block is found");
  assert.ok(phone.includes("\n  .sietch { grid-area: 3 / 1 / 4 / 5; max-width: none; }"), "the phone block lifts the cap that the wide bar puts on the container");
  assert.ok(phone.includes("\n  .sietch-list { left: 0; right: 0; min-width: 0; max-width: none; }"), "the list keeps the row's width");
});

test("layout check: a phone layout fails when the sietch button does not fill its row (#222)", () => {
  assert.match(check, /it does not fill its row/);
  assert.match(check, /getComputedStyle\(bar\)\.display === 'grid'/, "only the grid (phone) layout is held to it");
});

// The first-visit card never hides the zoom card (#201): at 320 px wide with 150 % text the card sat under a two-line Alerts strip and covered the zoom card until "Got it".
test("#201 the layout check compares the first-visit card with the zoom card, and the page bounds the card's column above it", () => {
  assert.match(check, /\("tools", "hint"\)/, "the pair is in the list the check measures in every state");
  assert.match(check, /first-run card is a transient note: it is checked against the Alerts strip and the zoom card/, "the check's own description says so");
  const phone = css.slice(css.indexOf("@media (max-width: 900px), (max-width: 56.25em) {"), css.indexOf("/* A short window (a phone held wide"));
  const notes = /\.map-notes \{([^}]*max-height[^}]*)\}/.exec(phone);
  assert.ok(notes, "the phone's column of notes");
  assert.match(notes[1], /max-height: calc\(100% - var\(--bar-h\) - var\(--gap\) - var\(--dock-h\) - var\(--strip-h\) - var\(--tools-h\)/, "the column stops above the zoom card: the bar, the dock, the status bar and the card are taken off the window's height");
  assert.match(phone, /\.map-notes > \.hint \{[^}]*min-height: 0;[^}]*overflow-y: auto/, "squeezed, the card scrolls inside its box: the Alerts strip keeps its height");
});

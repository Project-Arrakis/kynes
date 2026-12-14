// The compass card, the Chronicle, the Atlas and the Look panel stay clear of each other at every window size and text size (#127).
// The geometry itself is checked in a real browser by scripts/map-layout-check.py (a fixed list of sizes; run on a test host: this suite has no browser).
// These tests pin what that check needs to stay true: the breakpoints follow the text size, a short window compacts the compass card, the Look
// panel and the Chronicle are never open together, and the check's size list is kept.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");
const check = read("scripts/map-layout-check.py");

test("breakpoints: the side-by-side layout and the sheet layout switch at 900 px AND at 56.25 em, so a larger browser text size gets the sheets earlier", () => {
  assert.match(css, /@media \(min-width: 901px\) and \(min-width: 56\.3125em\) \{/, "desktop: both");
  assert.match(css, /@media \(max-width: 900px\), \(max-width: 56\.25em\) \{/, "sheets: either");
  assert.match(main, /matchMedia\("\(max-width: 900px\), \(max-width: 56\.25em\)"\)/, "the script asks the same question as the stylesheet");
  assert.doesNotMatch(css, /@media \(min-width: 901px\) \{/, "no desktop rule left on the pixel width alone");
});

test("short window: a phone held wide compacts the compass card (a small compass, no scale), so it does not run into the top bar or the dock", () => {
  assert.ok(css.includes("(max-height: 26em)"), "a short-window rule exists");
  const rule = css.slice(css.indexOf("(max-height: 26em)"));
  assert.match(rule, /\.compass \{[^}]*width: 44px; height: 44px/, "the compass shrinks to 44 px");
  assert.match(rule, /\.scale \{[^}]*display: none/, "the scale bar is dropped");
});

test("Look and Chronicle: opening the Look panel closes the sheets and folds the Chronicle, and opening a sheet closes the Look panel, so they never cover each other", () => {
  const look = /function setLookOpen\(open\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(look, /if \(open\) \{[^}]*closeSheets\(\)[^}]*setChron\(false, true\)/, "opening the Look closes the sheets and folds the Chronicle");
  const toggle = /function toggleSheet\(name\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(toggle, /setLookOpen\(false\)/, "opening a sheet closes the Look");
  assert.match(main, /function setChron\(open, keepChoice = false\)/);
});

test("guard: the layout check keeps its fixed list of sizes, text sizes and states, and says 'not run' (exit 3) when it cannot run", () => {
  for (const size of ["2560x1440", "1920x1080", "1366x768", "1280x720", "1024x768", "1000x600", "920x700", "768x1024", "390x844", "360x640", "844x390", "667x375", "640x360"]) assert.ok(check.includes(size), size);
  assert.match(check, /TEXT_PX = \[16, 20, 24\]/);
  for (const state of ["chronicle-open", "atlas-shut", "look-open", "chronicle-open-and-look-open"]) assert.ok(check.includes(`"${state}"`), state);
  assert.match(check, /sys\.exit\(3\)/, "no playwright: not run, never a pass");
  assert.match(check, /\("look", "chron"\)/, "the Look panel is kept off the Chronicle");
  for (const pair of ['("hud", "chron")', '("hud", "bar")', '("chron", "atlas")', '("hud", "dock")']) assert.ok(check.includes(pair), pair);
});

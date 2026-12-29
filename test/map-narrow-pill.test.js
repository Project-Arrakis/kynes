// The status pill on the narrowest phones: it shared one narrow column with the version chip and was crushed to "Liv / 14 / obje".
// The geometry is checked in a real browser by scripts/map-layout-check.py (PILL_FIT); these tests pin what it needs to stay true.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("src/map/web/map.css");
const narrowest = () => {
  const at = css.indexOf("@media (max-width: 23em) {");
  assert.ok(at >= 0, "a rule for the narrowest phones, in em so that a larger text size gets it sooner");
  return css.slice(at, css.indexOf("\n}", at));
};

test("narrowest phones: the version chip leaves the bar and the status pill keeps its column", () => {
  const block = narrowest();
  assert.match(block, /#ver \{ display: none; \}/);
  assert.match(block, /\.bar:has\(#ver:not\(\[hidden\]\)\) #status \{ max-width: 100%; \}/);
});

test("narrowest phones: the pill's unit word is not drawn and a screen reader still reads it", () => {
  const block = narrowest();
  assert.match(block, /#status \.unit \{[^}]*position: absolute;[^}]*clip: rect\(0 0 0 0\)/);
  assert.doesNotMatch(block, /#status \.unit \{[^}]*display: none/);
});

test("the version is still findable: the Help dialog names it", () => {
  assert.match(read("src/map/web/index.html"), /<p class="muted fine" id="help-ver" hidden><\/p>/);
  assert.match(read("src/map/web/js/main.js"), /\$\("help-ver"\)/);
});

test("the layout check looks at the pill with a long count", () => {
  const check = read("scripts/map-layout-check.py");
  assert.match(check, /PILL_FIT = /);
  assert.match(check, /pg\.evaluate\(PILL_FIT\)/);
});

test("a phone held wide with two sietches: the sietch button spans the last two columns, so a long name does not squeeze the status pill", () => {
  assert.match(css, /\.bar:has\(#sietch:not\(\[hidden\]\)\) \.tabs \{ grid-area: 2 \/ 1 \/ 3 \/ 3; \}/);
  assert.match(css, /\.sietch \{ grid-area: 2 \/ 3 \/ 3 \/ 5; min-width: 0; max-width: 30vw; \}/);
});

test("the pill's words are one element, and the layout check builds it the same way", () => {
  const check = read("scripts/map-layout-check.py");
  assert.match(check, /const words = document\.createElement\('span'\); words\.append\('Live · 1234', unit\)/);
});

test("narrowest phones: a long count fits on two lines: the live dot goes and the pill's padding is small", () => {
  const at = css.indexOf("@media (max-width: 23em) {");
  const block = css.slice(at, css.indexOf("\n}", at));
  assert.match(block, /#status \{ position: relative; padding: 3px 6px; \}/);
  assert.match(block, /#status::before \{ display: none; \}/);
});

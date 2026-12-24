// The map style control is easy to find (kynes#126): the bar button is labelled "Map style" (not "Look"), shows the style in use on the button itself,
// is at least the page's tap size, and its sheet is titled the same. The ids and classes the embedding doc lists stay as they are.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { styleName, PAINT_KEYS } from "../src/map/web/js/look.js";

const web = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const button = () => /<button[^>]*id="look-btn"[^>]*>([\s\S]*?)<\/button>/.exec(web("index.html"));

test("the bar button says what it does: its visible label is Map style, not Look", () => {
  const m = button();
  assert.ok(m, "the button is in the page");
  assert.match(m[1], /<span class="look-btn-label">Map style<\/span>/);
  assert.doesNotMatch(m[1], />Look</, "the old one-word label is gone");
});

test("the button shows the style in use, and its accessible name is made of what it shows", () => {
  const m = button();
  assert.match(m[1], /<span class="look-btn-now" id="look-now"><\/span>/, "a cell for the current style, filled by main.js");
  assert.doesNotMatch(m[0], /aria-label=/, "no aria-label: the name is the visible text, so the two cannot disagree");
  assert.match(m[0], /aria-expanded="false"[^>]*aria-controls="look"|aria-controls="look"[^>]*aria-expanded="false"/, "still a disclosure button for the sheet");
  assert.match(m[0], /title="Map style:[^"]*"/, "the hover text starts with the same words");
});

test("styleName: every paint has a plain name made of the theme and the brightness", () => {
  assert.equal(styleName("survey"), "Survey, light");
  assert.equal(styleName("survey-dark"), "Survey, dark");
  assert.equal(styleName("thumper"), "Thumper, dark");
  assert.equal(styleName("thumper-light"), "Thumper, light");
  for (const k of PAINT_KEYS) assert.match(styleName(k), /^(Survey|Thumper), (light|dark)$/, k);
  assert.equal(styleName("nonsense"), "Survey, light", "an unknown paint falls back to the page's default look");
});

test("main.js fills the button's style from the paint every time the look is applied", () => {
  const main = web("js/main.js");
  assert.match(main, /import \{[^}]*styleName[^}]*\} from "\.\/look\.js"/);
  const apply = /function applyLook\(\) \{([\s\S]*?)\n\}/.exec(main)[1];
  assert.match(apply, /\$\("look-now"\)\.textContent = styleName\(look\.paint\)/);
});

test("the sheet it opens carries the same name", () => {
  const html = web("index.html");
  assert.match(html, /<div class="look" id="look" role="group" aria-label="Map style" hidden>/);
  assert.match(html, /<span class="look-title">Map style<\/span>/);
  assert.match(html, /id="look-close" aria-label="Close the map style choices"/);
  assert.doesNotMatch(html, /Appearance/);
});

test("the button is at least the tap size, both lines are at least 12px, and the style line gives way on the narrowest phones", () => {
  const css = web("map.css");
  const rule = /\n\.look-btn \{([^}]*)\}/.exec(css)[1];
  assert.match(rule, /min-height: var\(--tap\)/, "never smaller than the page's tap size");
  assert.match(rule, /flex-direction: column/, "the label over the style");
  const now = /\n\.look-btn-now \{([^}]*)\}/.exec(css)?.[1] || "";
  assert.match(now, /font-size: 0\.75rem/, "12px, the page's floor");
  assert.match(css.slice(css.indexOf("@media (max-width: 380px)")), /\.look-btn-now \{[^}]*display: none/, "the narrowest phones keep the label only, so the status pill keeps its room");
  assert.match(css, /\.look-btn \{[^}]*grid-area: 1 \/ 3/, "the phone bar cell is unchanged");
});

test("on a phone 380px wide or less the button's label is set tighter so the status pill keeps its room, and the button keeps its tap size and its label (#195)", () => {
  const css = web("map.css");
  const at = css.indexOf("@media (max-width: 380px)");
  assert.ok(at >= 0, "the narrow-phone rules are there");
  const block = css.slice(at, css.indexOf("\n}", at) + 2);
  const track = /\.look-btn-label \{[^}]*letter-spacing: (-?[\d.]+)em/.exec(block);
  assert.ok(track, "the label's letter-spacing is set for the narrowest phones (the 320 px bar left the status pill 3 px short with 150 percent text)");
  assert.ok(Number(track[1]) <= 0.02, `tracking ${track[1]}em is at most 0.02em (the label is 0.06em wide of tracking otherwise)`);
  assert.doesNotMatch(block, /\.look-btn-label \{[^}]*display: none/, "the label stays: it is what names the control");
  const pad = /\.look-btn \{[^}]*padding: 0 (\d+)px/.exec(block);
  assert.ok(pad && Number(pad[1]) >= 8, "the side padding is not cut further than the tap-size rule allows (at least 8px a side)");
  const phone = css.slice(css.indexOf("@media (max-width: 900px), (max-width: 56.25em) {"), at);
  assert.match(/\.look-btn \{[^}]*min-height: (\d+)px/.exec(phone)?.[0] ?? "", /min-height: (4[4-9]|[5-9]\d)px/, "on a phone the button is at least 44px tall");
  assert.doesNotMatch(block, /\.look-btn \{[^}]*min-height/, "the narrow rules never lower the height");
});

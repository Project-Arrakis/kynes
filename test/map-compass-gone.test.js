// The compass is gone (#127): the storm's drift arrow was the one thing it gave, and a storm's heading belongs on the storm (#133). The zoom buttons, the scale bar and the
// two-line position readout stay, as one small group that does not cover anything.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const main = read("src/map/web/js/main.js");

test("compass: no ring, no N E S W, no arrow, no card: not in the page, the script or the stylesheet", () => {
  assert.doesNotMatch(html, /compass/i);
  assert.doesNotMatch(css, /\.compass|\.pt\b|#wind/);
  assert.doesNotMatch(main, /buildCompass|updateCompass|id: "wind"|getElementById\("wind"\)|\$\("compass"\)/);
  assert.doesNotMatch(main, /NS = "http:\/\/www\.w3\.org\/2000\/svg"/, "the compass was the only SVG the script built");
});

test("map controls: the zoom buttons, the scale bar and the two-line position readout stay, in one small group", () => {
  const hud = /<div class="hud" id="hud">([\s\S]*?)\n<\/div>\n/.exec(html)[1];
  for (const id of ["zoom-in", "zoom-out", "zoom-fit", "scale", "readout"]) assert.ok(hud.includes(`id="${id}"`), id);
  assert.match(css, /\.readout \{[^}]*width: 22ch; height: 2\.4em; white-space: pre; overflow: hidden;/, "two lines, a fixed box");
  assert.match(css, /\.readout \{[^}]*pointer-events: none/, "no hover or click on the readout");
  assert.match(main, /\$\("readout"\)\.textContent = readoutText\(/, "the readout is still written");
});

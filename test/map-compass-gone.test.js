// The compass is gone (#127): the storm's drift arrow was the one thing it gave, and a storm's heading belongs on the storm (#133). The zoom buttons and the scale bar stay: the
// buttons as a small card at the lower right, the scale in the status bar under the map (#135; the bar and the card are checked in test/map-bottom-bar.test.js).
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

test("map controls: the zoom buttons are a card at the lower right and the scale is in the status bar (#135); no readout box", () => {
  for (const id of ["zoom-in", "zoom-out", "zoom-fit", "scale", "cursor", "sector-read"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.doesNotMatch(html, /id="readout"|class="hud"/);
});

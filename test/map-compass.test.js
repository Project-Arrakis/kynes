// The compass widget carries a degree ring: ticks every 10 degrees, N, E, S, W, and nothing else added (no radar frame, no readouts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8");
const body = main.slice(main.indexOf("function buildCompass()"), main.indexOf("function updateCompass()"));

test("compass: a degree ring (a tick every 10 degrees, longer every 30, longest at the four points) and N, E, S, W on the existing widget", () => {
  assert.match(body, /for \(let deg = 0; deg < 360; deg \+= 10\)/);
  assert.match(body, /deg % 90 === 0 \? 5 : deg % 30 === 0 \? 3\.5 : 2/);
  for (const letter of ["N", "E", "S", "W"]) assert.match(body, new RegExp('\\["' + letter + '", '));
  assert.match(body, /id: "wind"/, "the storm arrow is still there");
  assert.match(body, /aria-label", "Compass"/);
});

test("compass: the letters meet the text floor and the old CSS letter is gone; no radar frame, readouts or invented data", () => {
  assert.doesNotMatch(css, /\.compass::after/, "the N is drawn with the ring now");
  assert.match(css, /\.compass \.pt \{ font: 700 13px/);
  assert.match(css, /\.compass \{ width: 76px; height: 76px;/);
  assert.match(css, /\.compass \{ width: 68px; height: 68px; \}/, "a phone keeps the letters at 11 px or more");
  assert.doesNotMatch(body, /Radar|dBZ|Sonar|bearing/i);
});

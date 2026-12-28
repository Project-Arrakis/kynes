// #133: a storm shows which way it is heading with a small arrow on its marker, drawn above the cloud and the marks, in the direction the game reports as the storm's heading (degrees, 0 = east).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARROW, arrowPoints, drawStormArrow } from "../src/map/web/js/stormArrow.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const deg = (r) => ((r * 180) / Math.PI + 360) % 360;
const angleOf = (from, to) => deg(Math.atan2(to[1] - from[1], to[0] - from[0]));
const near = (a, b, eps = 1e-6) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < eps;

test("the arrow's angle is the reported heading, for every direction (0 = east, the way the cloud is laid)", () => {
  for (const h of [0, 30, 45, 90, 135, 180, 225, 270, 315, 359.5, -90, 450]) {
    const p = arrowPoints(500, 300, h);
    assert.ok(near(angleOf(p.tail, p.tip), ((h % 360) + 360) % 360), `heading ${h}: the shaft points ${angleOf(p.tail, p.tip)}`);
    // the two barbs sit behind the tip, symmetric about the shaft
    assert.ok(near(angleOf(p.tip, p.left), (angleOf(p.tail, p.tip) + 180 - ARROW.barbDeg + 360) % 360, 1e-6) || near(angleOf(p.tip, p.left), (angleOf(p.tail, p.tip) + 180 + ARROW.barbDeg) % 360, 1e-6));
  }
});

test("the arrow starts clear of the marker and has one fixed size on the screen, whatever the zoom", () => {
  const p = arrowPoints(10, 20, 0);
  assert.equal(Math.round(p.tail[0] - 10), ARROW.gap);
  assert.equal(Math.round(p.tip[0] - p.tail[0]), ARROW.length);
  assert.ok(ARROW.length >= 18 && ARROW.width >= 2, "big enough to read on a phone");
});

test("a storm with no reported heading gets no arrow (nothing is guessed from its trail)", () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (...a) => { calls.push(k); }, set: () => true });
  for (const h of [undefined, null, NaN, Infinity, "90", {}]) assert.equal(drawStormArrow(ctx, 5, 5, h), false, `heading ${String(h)}`);
  assert.deepEqual(calls, [], "nothing was drawn");
  assert.equal(drawStormArrow(ctx, 5, 5, 90), true);
  assert.ok(calls.includes("stroke"));
});

test("the arrow is drawn twice, a dark outline then a light line, so it reads on every skin and in both themes; it sets no pointer state", () => {
  const strokes = [];
  const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, save() {}, restore() {}, stroke() { strokes.push({ style: this.strokeStyle, width: this.lineWidth }); }, closePath() {} };
  drawStormArrow(ctx, 0, 0, 10);
  assert.equal(strokes.length, 2);
  assert.ok(strokes[0].width > strokes[1].width, "the outline is the wider one, underneath");
  assert.notEqual(strokes[0].style, strokes[1].style);
});

test("render.js draws the arrows after the marks, for storms and the Coriolis storm that carry a heading, and only once per storm", () => {
  const src = text("src/map/web/js/render.js");
  assert.match(src, /import \{[^}]*drawStormArrow[^}]*\} from "\.\/stormArrow\.js"/);
  const live = src.indexOf("drawLive(objects, S, perf, wall, storms, reduced, chips);");
  const arrows = src.indexOf("drawStormHeadings(storms);");
  const selection = src.indexOf("drawSelection(S, perf, objects, wall, reduced);");
  assert.ok(live > 0 && arrows > live && arrows < selection, "after the live marks, before the selection ring");
  const fn = src.slice(src.indexOf("function drawStormHeadings(storms)"));
  assert.match(fn.slice(0, 700), /d\.item\.h/);
  assert.match(fn.slice(0, 700), /visible\(d\.item\)/);
});

test("docs and the changelog say what the arrow is", () => {
  assert.match(text("docs/map.md"), /heading arrow/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#133/);
});

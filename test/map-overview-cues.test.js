// #29: the overview with every kind on is calmer: a lighter ring on the danger glyphs, a lighter ring round a live spice field, and a folded +N marker that shows it is a stack.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paintPlan } from "../src/map/web/js/icons.js";
import { FOLD_STACK, SPICE_RING, drawFoldStack } from "../src/map/web/js/overviewCues.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the ring of a danger glyph is lighter than before (7 to 5) and still the heaviest of the glyph rings, in both skins", () => {
  for (const skin of ["survey", "thumper"]) {
    const danger = paintPlan("hazard-hazardquicksand", skin);
    const plain = paintPlan("intel-intel", skin);
    assert.equal(danger.ringW, 5, `${skin}: danger ring width`);
    assert.ok(danger.ringW > plain.ringW, `${skin}: a danger is still told by its heavier ring`);
  }
});

test("the live spice ring is lighter (2.4 to 1.8) and its width comes from one named constant that render.js uses", () => {
  assert.equal(SPICE_RING.width, 1.8);
  const r = text("src/map/web/js/render.js");
  assert.match(r, /ctx\.lineWidth = SPICE_RING\.width/);
  assert.ok(!/ctx\.lineWidth = 2\.4;\s*ctx\.strokeStyle = colour/.test(r), "the old fixed width is gone");
});

test("the folded marker draws a two-step stack behind its picture, down and to the left, clear of the +N plate on the top right", () => {
  const arcs = [];
  let alpha = 1;
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, stroke() {},
    arc(x, y, r) { arcs.push({ x, y, r, alpha: this.globalAlpha }); },
    set lineWidth(v) {}, set strokeStyle(v) {}
  };
  const drew = drawFoldStack(ctx, 100, 200, 28, { base: "#000", accent: "#fff" });
  assert.equal(drew, true);
  // one dark and one light stroke per step
  const steps = [...new Set(arcs.map((a) => `${a.x},${a.y}`))];
  assert.equal(steps.length, FOLD_STACK.steps);
  assert.equal(FOLD_STACK.steps, 2);
  for (let k = 1; k <= FOLD_STACK.steps; k += 1) assert.ok(steps.includes(`${100 - FOLD_STACK.offset * k},${200 + FOLD_STACK.offset * k}`), `step ${k} sits down and left`);
  for (const a of arcs) assert.ok(a.r <= 14 && a.r > 8, "the stack stays inside the picture's footprint");
  assert.ok(alpha === 1 && ctx.globalAlpha === 1, "the alpha is left as found");
});

test("render.js draws the stack for a folded group only, before its picture", () => {
  const r = text("src/map/web/js/render.js");
  const fold = r.slice(r.indexOf("if (g.fold) {"), r.indexOf("if (g.n === 1) { single"));
  assert.ok(fold.indexOf("drawFoldStack(") !== -1, "the fold branch draws the stack");
  assert.ok(fold.indexOf("drawFoldStack(") < fold.indexOf("drawMark(g.topKk"), "the stack lies behind the picture");
  assert.equal((r.match(/drawFoldStack\(/g) || []).length, 1, "nowhere else");
});

test("the docs and changelog say so", () => {
  assert.match(text("docs/map.md"), /stack/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#29\b/);
  assert.ok(!/#29\)/.test(text("docs/KNOWN-ISSUES.md")), "no known-issues line is left for #29");
});

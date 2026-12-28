// #15: in the Thumper (radar) skin every marker is one phosphor colour, so places that differ by shape only (cave, shipwreck, testing station, sietch) were taken for one another at overview
// zoom. Each of the point-of-interest groups gets its own ring signature there, a shape cue that survives colour blindness; Survey keeps its group colours and is unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paintPlan, PAINT } from "../src/map/web/js/icons.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const signature = (kk, skin) => {
  const f = paintPlan(kk, skin)?.frame;
  return f ? `${f.double ? "double" : "single"}${f.dash ? `-dash${f.dash.join("/")}` : ""}` : "none";
};

test("Thumper: cave, sietch, testing station, buried station and wreck site each have a ring signature of their own", () => {
  const kinds = ["poi-cave", "poi-sietch", "poi-station", "poi-buriedstation", "poi-wreck"];
  const sigs = kinds.map((k) => signature(k, "thumper"));
  assert.equal(new Set(sigs).size, kinds.length, `signatures: ${sigs.join(", ")}`);
  assert.equal(signature("poi-cave", "thumper"), "none", "the cave is the plain one");
  assert.equal(signature("poi-sietch", "thumper"), "double");
  assert.equal(signature("poi-station", "thumper"), "single", "a solid ring");
});

test("Survey is unchanged by this: its testing stations keep no ring (group colours tell them), only the wreck site's dashed ring from #13 is there", () => {
  for (const kk of ["poi-cave", "poi-sietch", "poi-station", "poi-buriedstation"]) assert.equal(paintPlan(kk, "survey").frame, null, kk);
});

test("the rings are the phosphor colour that already passes contrast, and a danger still wins over a cue", () => {
  assert.equal(paintPlan("poi-station", "thumper").frame.color, PAINT.thumper.ring);
  assert.equal(paintPlan("poi-buriedstation", "thumper").frame.color, PAINT.thumper.ring);
  assert.equal(paintPlan("enemy-enemycamp", "thumper").frame.color, PAINT.thumper.hostile, "an enemy base keeps its amber ring");
});

test("the painter rounds the caps of a dotted ring, and the docs and the changelog say what the rings are", () => {
  assert.match(text("src/map/web/js/iconPaint.js"), /lineCap = f\.dash \? "round"/);
  assert.match(text("docs/map.md"), /ring signature/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#15\b/);
});

// #137 (part 2): the treatment of the map picture (the tint and blend steps drawn over it for each of the four paints) is read from CSS custom properties on the page, with today's
// values as the defaults, so an embedder's style sheet can make the picture neutral dark without a code change. With no variable set nothing changes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAP_TREATMENT, PAINT_KEYS, TREATMENT_OPS, treatPixel, treatmentFor, treatmentVar } from "../src/map/web/js/look.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const reader = (vars) => (name) => vars[name] ?? "";

test("no variable set: the steps of every paint are exactly today's (and an unknown paint is Survey)", () => {
  for (const paint of PAINT_KEYS) assert.deepEqual(treatmentFor(paint, reader({})), MAP_TREATMENT[paint], paint);
  assert.deepEqual(treatmentFor("nothing", reader({})), MAP_TREATMENT.survey);
  assert.deepEqual(treatmentFor("thumper"), MAP_TREATMENT.thumper, "no reader at all is no variables");
  assert.deepEqual(treatmentFor("thumper", () => "   "), MAP_TREATMENT.thumper, "blank values are no values");
});

test("the names: --map-treat-<paint>-<step>-<op|fill>, steps counted from 1", () => {
  assert.equal(treatmentVar("thumper", 2, "fill"), "--map-treat-thumper-2-fill");
  assert.equal(treatmentVar("survey-dark", 1, "op"), "--map-treat-survey-dark-1-op");
});

test("a fill set on one step changes that step only, and the picture's pixels follow: a neutral dark radar", () => {
  const vars = { "--map-treat-thumper-2-fill": "#303030", "--map-treat-thumper-3-fill": "#101010" };
  const steps = treatmentFor("thumper", reader(vars));
  assert.deepEqual(steps[0], MAP_TREATMENT.thumper[0], "step 1 untouched");
  assert.equal(steps[1].fill, "#303030");
  assert.equal(steps[1].op, MAP_TREATMENT.thumper[1].op, "the blend stays");
  assert.equal(steps[2].fill, "#101010");
  const before = treatPixel([200, 180, 90], MAP_TREATMENT.thumper);
  const after = treatPixel([200, 180, 90], steps);
  assert.notDeepEqual(after.map(Math.round), before.map(Math.round));
  assert.ok(Math.max(...after) - Math.min(...after) < 1e-6, "neutral grey in, neutral grey out: no green tint left");
  assert.deepEqual(treatmentFor("survey", reader(vars)), MAP_TREATMENT.survey, "another paint is not touched by thumper's variables");
});

test("an op can be replaced by a known blend, or removed with none; an unknown op is ignored", () => {
  const swapped = treatmentFor("survey", reader({ "--map-treat-survey-2-op": "overlay" }));
  assert.equal(swapped[1].op, "overlay");
  assert.equal(swapped[1].fill, MAP_TREATMENT.survey[1].fill);
  const removed = treatmentFor("thumper", reader({ "--map-treat-thumper-2-op": "none" }));
  assert.equal(removed.length, MAP_TREATMENT.thumper.length - 1);
  assert.deepEqual(removed.map((s) => s.fill), [MAP_TREATMENT.thumper[0].fill, MAP_TREATMENT.thumper[2].fill]);
  for (const bad of ["destination-out", "copy", "xor", "multiply; x", "", "Multiply "]) {
    const s = treatmentFor("survey", reader({ "--map-treat-survey-2-op": bad }));
    if (bad === "Multiply ") assert.equal(s[1].op, "multiply", "case and spaces are tidied");
    else assert.deepEqual(s, MAP_TREATMENT.survey, JSON.stringify(bad));
  }
  assert.ok(TREATMENT_OPS.includes("multiply") && !TREATMENT_OPS.includes("destination-out"), "only blends that keep the picture");
});

test("a fill that is not a plain colour is ignored (nothing else reaches the canvas)", () => {
  for (const bad of ["url(x)", "red; } body {", "var(--x)", "expression(1)", "#12", "#xyz", "rgb(", "javascript:1", "x".repeat(80), "calc(1px)"]) {
    assert.deepEqual(treatmentFor("thumper", reader({ "--map-treat-thumper-2-fill": bad })), MAP_TREATMENT.thumper, JSON.stringify(bad));
  }
  for (const good of ["#abc", "#aabbcc", "#aabbccdd", "rgb(10, 20, 30)", "rgba(10,20,30,.5)", "hsl(200, 10%, 20%)", "hsl(0 0% 50% / .5)"]) {
    assert.equal(treatmentFor("thumper", reader({ "--map-treat-thumper-2-fill": good }))[1].fill, good, good);
  }
});

test("a step past the defaults needs both its op and its fill, and there are at most six steps", () => {
  const only = { "--map-treat-survey-3-fill": "#223344" };
  assert.deepEqual(treatmentFor("survey", reader(only)), MAP_TREATMENT.survey, "a fill alone adds no step");
  const both = treatmentFor("survey", reader({ "--map-treat-survey-3-fill": "#223344", "--map-treat-survey-3-op": "multiply" }));
  assert.equal(both.length, 3);
  assert.deepEqual(both[2], { op: "multiply", fill: "#223344" });
  const all = {};
  for (let n = 1; n <= 12; n += 1) { all[`--map-treat-survey-${n}-fill`] = "#445566"; all[`--map-treat-survey-${n}-op`] = "multiply"; }
  assert.equal(treatmentFor("survey", reader(all)).length, 6);
});

test("render.js reads the steps through treatmentFor from the page's own style, not straight from the table; docs and changelog say so", () => {
  const r = text("src/map/web/js/render.js");
  assert.match(r, /treatmentFor\(paintName, /);
  assert.ok(!/for \(const step of MAP_TREATMENT\[/.test(r), "the loop no longer reads the fixed table");
  assert.match(text("docs/embedding.md"), /--map-treat-<paint>-<step>-fill/);
  assert.match(text("docs/map.md"), /--map-treat-/);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#137\b[^\n]*treatment|treatment[^\n]*#137\b/);
});

// The operator's decision (the coordinator, on the PR): today's values are DEFINED in map.css as the variables' defaults, so the table is visible in one place and the embedding contract
// check finds the variables; reading them back through the page gives the same steps as the code's own table, so not one byte of output changes when nothing is set.
test("map.css defines every default step as a variable, equal to the code's own table (and defines nothing the table does not have)", () => {
  const css = text("src/map/web/map.css");
  const defined = new Map([...css.matchAll(/(--map-treat-[a-z-]+-\d-(?:op|fill)):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const expected = new Map();
  for (const paint of PAINT_KEYS) MAP_TREATMENT[paint].forEach((step, i) => { expected.set(treatmentVar(paint, i + 1, "op"), step.op); expected.set(treatmentVar(paint, i + 1, "fill"), step.fill); });
  assert.deepEqual([...defined].sort(), [...expected].sort());
});

test("read back through the page's own reader, map.css's defaults give exactly the table: nothing changes when nothing is set", () => {
  const css = text("src/map/web/map.css");
  const vars = Object.fromEntries([...css.matchAll(/(--map-treat-[a-z-]+-\d-(?:op|fill)):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  for (const paint of PAINT_KEYS) assert.deepEqual(treatmentFor(paint, reader(vars)), MAP_TREATMENT[paint], paint);
});

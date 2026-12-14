// #98: the marks under a storm stay still and steady at about a fifth of their strength, with a soft edge, and the storm lies over them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STORM_DIM, UU_PER_M, stormDim, stormZones } from "../src/map/web/js/stormZones.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const R = 424000;

for (const map of ["DeepDesert", "HaggaBasin", "PolarCap"]) {
  test(`storm dim (${map}): a mark deep inside the storm is at exactly ${STORM_DIM ?? "the dim"} of its strength, everywhere in there`, () => {
    const info = stormZones(map);
    assert.equal(STORM_DIM, 0.2);
    const g = info.zones[0];
    for (const h of [0, 37, 90, 215]) {
      const a = (h * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
      for (let i = -4; i <= 4; i += 1) for (let j = -4; j <= 4; j += 1) {
        const along = g.along + (i / 4) * g.halfLength * 0.55, across = (j / 4) * g.halfWidth * 0.55; // well inside the front
        const dx = along * ux - across * uy, dy = along * uy + across * ux;
        assert.equal(stormDim(info, h, dx, dy, R), STORM_DIM, `${map} h=${h} along=${Math.round(along)} across=${Math.round(across)}`);
      }
    }
  });

  test(`storm dim (${map}): nothing outside the gust front is touched, and the edge is a ramp: no step bigger than a few percent across it, never back up`, () => {
    const info = stormZones(map);
    const g = info.zones[0];
    assert.equal(stormDim(info, 0, g.along + g.halfLength * 1.001, 0, R), 1, "just outside, ahead");
    assert.equal(stormDim(info, 0, g.along, g.halfWidth * 1.001, R), 1, "just outside, to the side");
    assert.equal(stormDim(info, 0, 5e6, 5e6, R), 1, "far away");
    // a mark carried across the front edge by a storm moving at 5 m per frame: the strength changes smoothly, in one direction
    let prev = null;
    for (let x = g.along + g.halfLength * 1.02; x >= g.along - g.halfLength * 1.02; x -= g.halfLength / 4000) {
      const v = stormDim(info, 0, x, 0, R);
      if (prev !== null) {
        assert.ok(Math.abs(v - prev) <= 0.02, `a jump of ${Math.abs(v - prev).toFixed(3)} at ${Math.round(x)}`);
        if (x > g.along) assert.ok(v <= prev + 1e-9, "moving in from the front, never lighter"); // the front half: only gets darker going in
      }
      prev = v;
    }
    assert.ok(stormDim(info, 0, g.along + g.halfLength * 0.93, 0, R) < 1 && stormDim(info, 0, g.along + g.halfLength * 0.93, 0, R) > STORM_DIM, "the ramp lies inside the edge");
  });
}

test("storm dim: a storm with no heading, or a map with no sizes, dims a soft-edged circle of the radius setting in the same way", () => {
  assert.equal(stormDim(null, undefined, 0, 0, R), STORM_DIM);
  assert.equal(stormDim(stormZones("DeepDesert"), undefined, R * 0.5, 0, R), STORM_DIM);
  assert.equal(stormDim(stormZones("DeepDesert"), undefined, R * 1.001, 0, R), 1);
  let prev = STORM_DIM;
  for (let r = 0; r <= R * 1.02; r += R / 1000) { const v = stormDim(null, undefined, r, 0, R); assert.ok(v >= prev - 1e-9 && v - prev <= 0.02); prev = v; }
});

test("storm dim: the page uses it, steady (no sine, no clock, no per-mark phase), and two storms never compound", () => {
  const render = text("src/map/web/js/render.js");
  const at = render.indexOf("function stormFade(");
  assert.ok(at > 0, "stormFade is still the one place");
  const body = render.slice(at, render.indexOf("\n  }\n", at));
  assert.ok(/stormDim\(/.test(body), "reads the shared function");
  assert.ok(!/Math\.sin|perf|hashStr|reduced/.test(body), "no oscillation, no clock, no per-mark phase: " + body);
  assert.ok(/Math\.min\(/.test(body), "the stronger of two storms, not a product");
  assert.ok(UU_PER_M === 100);
});

test("storm layer: the cloud is drawn BEFORE the static marks (so a mark at a fifth of its strength stays a fifth visible: the cloud is near opaque at its centre, over a mark it would leave about 1 percent), and the names and plates come after it, in both skins", () => {
  const render = text("src/map/web/js/render.js");
  const iStatic = render.indexOf("drawStatic(S, perf, storms, reduced);");
  const iStorms = render.indexOf("drawStorms(storms, S, perf, reduced);");
  const iLive = render.indexOf("drawLive(objects, S, perf, wall, storms, reduced, chips);");
  const iTrails = render.indexOf("drawTrails(objects, S, wall);");
  assert.ok(iStorms > 0 && iTrails > iStorms, "the cloud, then the trails");
  assert.ok(iStatic > iTrails, "then the static marks, dimmed to a fifth, drawn on the cloud: the net visibility under the storm is that fifth");
  assert.ok(iStorms < iStatic && iStatic < iLive, "and the live marks (a storm's own picture, the worms) last");
  assert.equal((render.match(/drawStorms\(storms, S, perf, reduced\);/g) || []).length, 1, "drawn once");
});

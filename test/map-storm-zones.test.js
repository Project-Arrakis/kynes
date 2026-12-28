// A storm is its nested zones along its heading (the gust front, the wall, the body), sized per map.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEEP_DESERT_ZONES_M, STORM_AREA_TIP, STORM_ZONES_M, UU_PER_M, insideStorm, stormExtentNote, stormSizeNote, stormZones } from "../src/map/web/js/stormZones.js";
import { ellipseShape, circleShape, createStormCloud, shapeFor, zonedShape } from "../src/map/web/js/stormCloud.js";
import { MAPS } from "../src/map/catalog.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// A context that accepts anything: every method is a no-op, every property is writable, the few that return something return the right kind of thing.
function loose(w, h) {
  const store = { canvas: { width: w, height: h } };
  const g = new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "getImageData") return (x, y, a, b) => ({ data: new Uint8ClampedArray(Math.max(0, a * b * 4)), width: a, height: b });
      if (k === "createImageData") return (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b });
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
      if (k === "createPattern") return () => "pattern";
      if (k === "measureText") return () => ({ width: 0 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return { width: w, height: h, getContext: () => g };
}


test("storm zones: the Deep Desert sizes are the measured ones, in metres, and add up to the summary sizes", () => {
  const by = Object.fromEntries(DEEP_DESERT_ZONES_M.map((z) => [z.key, z]));
  assert.deepEqual(by.gust, { key: "gust", along: 432, halfLength: 3600, halfWidth: 5000 });
  assert.deepEqual(by.wall, { key: "wall", along: -168, halfLength: 2100, halfWidth: 4150 });
  assert.deepEqual(by.body, { key: "body", along: -526.5, halfLength: 2025, halfWidth: 4500 });
  assert.equal(DEEP_DESERT_ZONES_M.length, 3, "three layers are drawn: the unnamed fifth zone and the second body-sized zone are not");
  assert.equal(2 * by.gust.halfLength, 7200); assert.equal(2 * by.gust.halfWidth, 10000); assert.equal(2 * by.wall.halfWidth, 8300); assert.equal(2 * by.body.halfWidth, 9000);
});

test("storm zones: every inner zone lies inside the gust front, on every map", () => {
  for (const key of Object.keys(STORM_ZONES_M)) {
    const [gust, ...inner] = stormZones(key).zones;
    for (const z of inner) for (let i = 0; i < 360; i++) {
      const a = (i * Math.PI) / 180;
      const along = z.along + z.halfLength * Math.cos(a) - gust.along, across = z.halfWidth * Math.sin(a);
      assert.ok((along / gust.halfLength) ** 2 + (across / gust.halfWidth) ** 2 <= 1.0000001, `${key}: ${z.key} point ${i} outside the gust front`);
    }
  }
});

test("storm zones (#113, #115): each map has its own recorded sizes, in metres (half-length, half-width, centre ahead of the point); all three maps are calibrated", () => {
  const rows = (map) => stormZones(map).zones.map((z) => [z.key, z.halfLength / UU_PER_M, z.halfWidth / UU_PER_M, z.along / UU_PER_M]);
  assert.deepEqual(rows("DeepDesert"), [["gust", 3600, 5000, 432], ["wall", 2100, 4150, -168], ["body", 2025, 4500, -526.5]], "the Deep Desert is unchanged");
  assert.deepEqual(rows("HaggaBasin"), [["gust", 2400, 3000, 288], ["wall", 1400, 2490, -112], ["body", 1350, 2700, -351]]);
  assert.deepEqual(rows("PolarCap"), [["gust", 1850, 2865, 0], ["wall", 1600, 2490, 0], ["body", 1350, 2700, -351]], "the Polar Sink has its own recorded sizes, not a scaled copy");
  // the Hagga Basin's width was wrong (0.81 of the Deep Desert's); the recordings give 0.60 across and 0.67 along
  const dd = stormZones("DeepDesert"), hb = stormZones("HaggaBasin");
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(hb.zones[i].halfWidth / dd.zones[i].halfWidth - 0.6) < 0.005, `zone ${i}: 0.60 across`);
  assert.ok(Math.abs(hb.zones[0].halfLength / dd.zones[0].halfLength - 0.667) < 0.005);
  for (const map of ["DeepDesert", "HaggaBasin", "PolarCap"]) assert.equal("estimate" in stormZones(map), false, `${map}: no estimate flag any more`);
  assert.equal("STORM_SCALE" in { ...STORM_ZONES_M }, false);
  // the page says the same on the three maps: the storm card's size line and the extent note
  for (const m of ["DeepDesert", "HaggaBasin", "PolarCap"]) {
    assert.equal(stormSizeNote(m, 90), "Calibrated sizes", m);
    assert.match(stormExtentNote(m), /zones use calibrated sizes/, m);
    assert.doesNotMatch(stormSizeNote(m, 90) + stormExtentNote(m), /estimate|measured/i, `${m}: no status words about the size`);
    assert.match(stormSizeNote(m, undefined), /visual estimate.*heading/i, `${m}: no heading: the circle is said to be a drawing`); assert.doesNotMatch(stormSizeNote(m, NaN), /measured/i);
  }
  assert.equal(stormZones("Nowhere"), null, "a map with no sizes: the circle of the radius setting");
  for (const key of Object.keys(MAPS)) assert.ok(stormZones(key), `${key} has storm sizes`);
  // the cache signature follows the sizes, so a drawn cloud is remade when they change
  assert.notEqual(stormZones("HaggaBasin").sig, stormZones("PolarCap").sig);
});

test("storm zones: the shape is laid along the heading, the centres offset along it, nothing across", () => {
  const info = stormZones("DeepDesert");
  const east = zonedShape(info, 0), north = zonedShape(info, 90);
  assert.equal(east.zones.length, 3);
  assert.ok(Math.abs(east.zones[0].cx - 432 * UU_PER_M) < 1e-6 && Math.abs(east.zones[0].cy) < 1e-6, "gust front ahead of the point, on the heading");
  assert.ok(Math.abs(east.zones[2].cx + 526.5 * UU_PER_M) < 1e-6, "body behind it");
  assert.ok(Math.abs(north.zones[0].cy - 432 * UU_PER_M) < 1e-6 && Math.abs(north.zones[0].cx) < 1e-6, "heading 90 degrees turns towards +y");
  assert.equal(east.front, (432 + 3600) * UU_PER_M); assert.equal(east.back, (432 - 3600) * UU_PER_M); assert.equal(east.wide, 5000 * UU_PER_M);
  assert.equal(east.length, east.front - east.back); assert.equal(east.width, 2 * east.wide); assert.equal(east.ahead, 0);
  assert.equal(shapeFor(424000, undefined, info).zones.length, 1, "no heading: the circle of the radius setting");
  assert.deepEqual(shapeFor(424000, undefined, info), circleShape(424000));
  assert.deepEqual(shapeFor(424000, 30, null), ellipseShape(424000, 30), "a heading but no sizes: the old ellipse");
  assert.equal(shapeFor(424000, 30, info).zones.length, 3);
});

test("storm zones: the cloud is asked to draw the three zones (Survey and Thumper alike) and its reach follows the farthest zone", () => {
  const asked = [];
  const spy = { LOOK: {}, drawCloud(ctx, sh, e, o) { asked.push({ sh, o }); return {}; }, setSheets() {} };
  const c = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: spy });
  const g = loose(1200, 900).getContext("2d");
  const info = stormZones("DeepDesert");
  const o = { key: "s1", sx: 600, sy: 450, R: 150, Ruu: 424000, zones: info, heading: 20, t: 1000, reduced: false, width: 1200, height: 900 };
  c.draw(g, { ...o, skin: "survey" }); c.draw(g, { ...o, skin: "thumper" });
  assert.equal(asked.length, 2);
  for (const a of asked) { assert.equal(a.sh.zones.length, 3); assert.deepEqual(a.sh, zonedShape(info, 20)); }
  // the zone edge lands where the page puts it: the gust front's far edge, `front` game units along the heading, k = R / Ruu pixels per unit
  const k = 150 / 424000, a = (20 * Math.PI) / 180;
  const [px, py] = asked[0].o.pt(Math.cos(a) * asked[0].sh.front, Math.sin(a) * asked[0].sh.front);
  assert.ok(Math.abs(px - (600 + Math.cos(a) * asked[0].sh.front * k)) < 1e-6 && Math.abs(py - (450 + Math.sin(a) * asked[0].sh.front * k)) < 1e-6);
});

test("storm zones: a mark is dimmed by a storm only inside its gust front (an ellipse along the heading), else inside the radius setting's circle", () => {
  const info = stormZones("DeepDesert");
  // heading east: the gust front reaches 3600 m ahead of its centre (432 m ahead of the point) and 5000 m to each side
  assert.equal(insideStorm(info, 0, 3900 * UU_PER_M, 0, 424000), true, "3.9 km ahead is inside");
  assert.equal(insideStorm(info, 0, 4100 * UU_PER_M, 0, 424000), false, "4.1 km ahead is outside");
  assert.equal(insideStorm(info, 0, 0, 4900 * UU_PER_M, 424000), true, "4.9 km to the side is inside");
  assert.equal(insideStorm(info, 0, 0, 5100 * UU_PER_M, 424000), false);
  assert.equal(insideStorm(info, 0, -3000 * UU_PER_M, 0, 424000), true, "3 km behind: inside (the front's centre is ahead, its back edge is 3.17 km behind)");
  assert.equal(insideStorm(info, 90, 0, 3900 * UU_PER_M, 424000), true, "heading north");
  assert.equal(insideStorm(info, undefined, 400000, 0, 424000), true, "no heading: the circle");
  assert.equal(insideStorm(info, undefined, 430000, 0, 424000), false);
  assert.equal(insideStorm(null, 0, 400000, 0, 424000), true, "no sizes: the circle");
});

test("storm zones: the renderer reads the map's zones, culls by the farthest zone, and the card says whether the size is measured", () => {
  const render = text("src/map/web/js/render.js");
  assert.match(render, /stormZones\(store\.s\.mapKey\)/);
  assert.match(render, /zones\.extent \* cam\.zoom/);
  assert.match(render, /stormDim\(/);
  assert.match(text("src/map/web/js/panels.js"), /item\.cat === "storm"\) \{\s*const sizeNote = stormSizeNote\(mapKey\(\), item\.h\)/);
  const doc = text("docs/map.md");
  assert.doesNotMatch(doc, /our own measurements/);
  assert.doesNotMatch(doc, /not been cross-checked against an outside source/);
  assert.match(doc, /calibrated sizes/);
  assert.match(doc, /Polar Sink: its own recorded shapes/);
  assert.doesNotMatch(doc, /No storm size has been recorded for the Polar Sink|uses the Hagga Basin's factors|\(an estimate\)/, "no estimate wording is left");
  assert.match(doc, /0\.60 across/, "the corrected Hagga Basin width is written down");
  assert.doesNotMatch(text("src/map/web/js/stormZones.js"), /our own measurements|not been cross-checked/);
});

test("storm words (113): the Size row, the extent note and the layer tip say only what is true: the sizes are the calibrated ones, and the server reports a storm's point and heading, not its size", () => {
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /stormSizeNote\(mapKey\(\), item\.h\)/);
  assert.match(panels, /stormExtentNote\(mapKey\(\)\)/);
  assert.match(panels, /STORM_AREA_TIP/);
  assert.doesNotMatch(panels, /does not report a storm's/, "the two old sentences are gone from the page");
  assert.match(panels, /const sizeNote = stormSizeNote\(mapKey\(\), item\.h\)/);
  assert.match(panels, /if \(sizeNote\) dd\.push\(h\("dt", \{\}, "Size"\), h\("dd", \{\}, sizeNote\)\)/, "the Size row is added only when there is something to say");
  for (const m of ["DeepDesert", "HaggaBasin", "PolarCap"]) assert.match(stormExtentNote(m), /zones use calibrated sizes/, m);
  for (const m of ["DeepDesert", "HaggaBasin", "PolarCap"]) assert.match(stormExtentNote(m), /position and heading, not its size/, m);
  assert.match(STORM_AREA_TIP, /position and heading, not its size/);
  assert.doesNotMatch(STORM_AREA_TIP, /real shape or heading/);
});

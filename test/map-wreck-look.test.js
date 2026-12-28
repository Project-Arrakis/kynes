// #13: a fixed wreck (the Console's Shipwreck rows) must not look like a live fallen ship. The live ship wears the small-shipwreck glyph on a disc with a state ring or arrow
// (shipLook.js). A fixed wreck is a wreck site: it keeps the shipwreck picture and wears a dashed ring, in both skins, and it is called a wreck site in the left panel.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paintPlan, iconFile, PAINT } from "../src/map/web/js/icons.js";
import { CATEGORIES } from "../src/map/web/js/names.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a fixed wreck wears a dashed ring in both skins; a live ship does not (the picture alone told them apart badly)", () => {
  for (const skin of ["survey", "thumper"]) {
    const wreck = paintPlan("poi-wreck", skin);
    assert.ok(wreck.frame, `${skin}: the wreck site has a frame`);
    assert.ok(Array.isArray(wreck.frame.dash) && wreck.frame.dash.length === 2 && wreck.frame.dash.every((n) => n > 0), `${skin}: the ring is dashed`);
    assert.equal(wreck.frame.color, PAINT[skin].ring);
    assert.equal(paintPlan("live-ship", skin).frame, null, `${skin}: a live ship has no frame`);
    assert.notEqual(iconFile("poi-wreck"), iconFile("live-ship"), "two files");
  }
});

test("only the wreck site is dashed among the places the wreck could be mistaken for (cave, sietch, station, hostile bases; the buried station is dotted in Thumper, #15)", () => {
  for (const skin of ["survey", "thumper"]) {
    for (const kk of ["poi-cave", "poi-sietch", "poi-station", "enemy-enemycamp", "enemy-atreidesfortress", "res-scrapmetal"]) {
      const p = paintPlan(kk, skin);
      assert.ok(!p?.frame || !p.frame.dash, `${skin} ${kk} keeps its look`);
    }
  }
});

test("a fixed wreck is called a wreck site in the panel; the live row still says Fallen ship; the search still finds both", () => {
  assert.equal(CATEGORIES.wreck.label, "Wreck sites");
  assert.equal(CATEGORIES.wreck.short, "Wreck sites");
  const kinds = text("src/map/web/js/kinds.js");
  assert.match(kinds, /label: "Fallen ship"/);
  const names = text("src/map/web/js/names.js");
  assert.match(names, /wreck: "shipwreck wreck/, "the old words still find it");
});

test("the painter draws the dash, and the docs and the changelog say so", () => {
  assert.match(text("src/map/web/js/iconPaint.js"), /setLineDash\(f\.dash/);
  assert.match(text("docs/map.md"), /wreck site/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#13\b/);
});

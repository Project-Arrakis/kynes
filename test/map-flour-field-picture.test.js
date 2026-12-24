// A live flour sand field wears the flour sand picture, not the spice field one (kynes#173).
// Its title, its size (26 px) and its filter row (the Flour sand row of Resources) were already its own; only the picture key was shared.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { classifyLive } from "../src/map/web/js/names.js";
import { buildTree, itemShown } from "../src/map/web/js/filters.js";
import { ICON_BY_KIND, iconFile } from "../src/map/web/js/icons.js";
import { markIconKind } from "../src/map/web/js/describe.js";
import { fieldPx } from "../src/map/web/js/cluster.js";

const FLOUR_KEY = "res-flour";
const SPICE_KEY = "spice-live";
const live = (c, st = "pre", i = 1) => Object.assign(classifyLive({ i: `f:${c}:${i}`, k: "field", c, x: 0, y: 0, z: 0 }), { st });
const picture = (item) => iconFile(item.kk);

test("picture: a live flour field takes the flour sand picture key, in every state", () => {
  for (const st of ["pre", "bloom", "post"]) {
    const it = live("flour", st);
    assert.equal(it.kk, FLOUR_KEY, `flour, ${st}`);
    assert.equal(picture(it), "floursand.webp", `flour, ${st}`);
  }
});

test("picture: a live small, medium or large field keeps the spice field picture, and so does a class the page does not know", () => {
  for (const c of ["small", "medium", "large", "huh"]) {
    for (const st of ["pre", "bloom", "post"]) {
      const it = live(c, st);
      assert.equal(it.kk, SPICE_KEY, `${c}, ${st}`);
      assert.equal(picture(it), "spicefieldlarge.webp", `${c}, ${st}`);
    }
  }
});

test("picture: the two pictures are different files and both exist", () => {
  assert.notEqual(ICON_BY_KIND[FLOUR_KEY], ICON_BY_KIND[SPICE_KEY]);
  for (const key of [FLOUR_KEY, SPICE_KEY]) assert.ok(existsSync(new URL(`../src/map/web/icons/${ICON_BY_KIND[key]}`, import.meta.url)), key);
});

test("picture: the card and the panel take the picture from the item, so a flour field shows the flour sand picture there too", () => {
  assert.equal(markIconKind({ item: live("flour") }), FLOUR_KEY);
  assert.equal(markIconKind({ item: live("large") }), SPICE_KEY);
});

test("unchanged: title, size and filter row of a flour field and of a spice field", () => {
  const flour = live("flour");
  assert.equal(flour.title, "Flour sand field");
  assert.equal(flour.sz, "res-flour");
  assert.equal(fieldPx(flour.sub, 1), 26);
  for (const [c, title, sz, px] of [["large", "Large spice field", "spice-large", 36], ["medium", "Medium spice field", "spice-medium", 28], ["small", "Small spice field", "spice-small", 20]]) {
    const it = live(c);
    assert.equal(it.title, title);
    assert.equal(it.sz, sz);
    assert.equal(fieldPx(it.sub, 1), px);
  }
});

test("unchanged: the Flour sand row of Resources switches a live flour field, the size rows switch the spice fields, and neither switches the other", () => {
  const flour = live("flour");
  const spice = live("large");
  assert.equal(itemShown(flour, new Set([FLOUR_KEY]), []), false, "the Flour sand row hides the flour field");
  assert.equal(itemShown(spice, new Set([FLOUR_KEY]), []), true, "and not the spice field");
  assert.equal(itemShown(spice, new Set(["spice-large"]), []), false, "the size row hides the spice field");
  assert.equal(itemShown(flour, new Set(["spice-large", "spice-medium", "spice-small"]), []), true, "and not the flour field");
  assert.equal(itemShown(flour, new Set([SPICE_KEY]), []), true, "a link that names the old spice state kind filters nothing");
  assert.equal(itemShown(spice, new Set([SPICE_KEY]), []), true);
  const tree = buildTree({ mapKey: "HaggaBasin", live: [flour, spice] });
  const rowOf = (g, key) => tree.groups.find((x) => x.key === g).rows.find((r) => r.key === key);
  assert.equal(rowOf("resource", "res-flour").n, 1, "the flour field is counted by the Flour sand row");
  assert.equal(rowOf("spice", "spice-large").n, 1, "the spice field by its size row");
  assert.equal(rowOf("spice", "spice-medium").n, 0);
});

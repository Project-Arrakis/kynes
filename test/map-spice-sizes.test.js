// The Spice group is the trainer's: one row for each size of field (Large, Medium, Small) and the Inactive fields box (kynes#90).
// Each size row switches the fields of that size on every map that has spice, and each is tested here, on the tree, on the search and on the page link.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { DEFAULT_OFF, INACTIVE_ROW, SPICE_SIZES, canonicalFor } from "../src/map/web/js/kinds.js";
import { allKinds, buildTree, decodeFilters, defaultState, encodeFilters, hideAll, itemShown, offFromOnly, offKeys, rankResults, showAll, toggleKeys } from "../src/map/web/js/filters.js";
import { ICON_BY_KIND } from "../src/map/web/js/icons.js";
import { MAPS } from "../src/map/catalog.js";

const SIZES = ["large", "medium", "small"];
const field = (size, kind, i) => classifyStatic({ id: `${kind}-${size}-${i}`, type: kind, subtype: size[0].toUpperCase() + size.slice(1), name: size, x: i * 100, y: 0, z: 0 });
const live = (size, st = "pre", i = 1) => Object.assign(classifyLive({ i: `f:${size}:${i}`, k: "field", c: size, x: 0, y: 0, z: 0 }), { st });
const spiceGroup = (tree) => tree.groups.find((g) => g.key === "spice");
const row = (tree, key) => spiceGroup(tree).rows.find((r) => r.key === key);
const MAPS_WITH_SPICE = ["HaggaBasin", "DeepDesert"];

test("size rows: the trainer's three rows, named and ordered as the trainer has them, then the Inactive fields box", () => {
  assert.deepEqual(SPICE_SIZES.map((r) => r[1]), ["Spice field (large)", "Spice field (medium)", "Spice field (small)"]);
  assert.deepEqual(INACTIVE_ROW, ["spice-idle", "Inactive fields"]);
  for (const key of MAPS_WITH_SPICE) {
    const tree = buildTree({ mapKey: key });
    assert.deepEqual(spiceGroup(tree).rows.map((r) => r.label), ["Spice field (large)", "Spice field (medium)", "Spice field (small)", "Inactive fields"], key);
    assert.equal(row(tree, "spice-idle").option, true, "the box is marked, so no total counts it twice");
  }
  assert.equal(buildTree({ mapKey: "PolarCap" }).groups.find((g) => g.key === "spice"), undefined, "the Polar Sink has no spice");
  assert.deepEqual(canonicalFor("PolarCap").spice, []);
  for (const [key] of SPICE_SIZES) assert.ok(ICON_BY_KIND[key], `${key} has a picture`);
});

test("size rows: each size filter switches only the fields of its size, on every map that has spice", () => {
  const items = SIZES.flatMap((s) => [field(s, "spice_active", 1), field(s, "spice", 2)]);
  for (const mapKey of MAPS_WITH_SPICE) {
    for (const size of SIZES) {
      const off = new Set([`spice-${size}`]); // only this size row is off (Inactive fields too is off in the default view; the active fields are the test)
      for (const it of items) assert.equal(itemShown(it, off, []), it.sz !== `spice-${size}`, `${mapKey} ${size}: ${it.title}`);
      const tree = buildTree({ mapKey, items, off });
      for (const s of SIZES) {
        const r = row(tree, `spice-${s}`);
        assert.equal(r.n, 2, `${mapKey} ${s} counts both its fields`);
        assert.equal(r.v, s === size ? 0 : 2, `${mapKey} ${s} shown while only ${size} is off`);
      }
    }
  }
});

test("size rows: a size row is on or off by itself and the group switch turns all three on or off, never the Inactive fields box", () => {
  const tree = buildTree({ mapKey: "HaggaBasin", items: [field("large", "spice_active", 1)] });
  const keys = spiceGroup(tree).rows.filter((r) => !r.option).map((r) => r.key);
  assert.deepEqual(keys, ["spice-large", "spice-medium", "spice-small"]);
  const hidden = toggleKeys(keys, new Set()); // on -> off
  assert.deepEqual([...hidden].sort(), keys);
  assert.ok(!hidden.has("spice-idle"));
  assert.equal(toggleKeys(keys, hidden).size, 0);
});

test("inactive fields: a field that is not blooming needs its size row and Inactive fields; a blooming one needs only its size row", () => {
  const idle = field("medium", "spice", 1);
  const active = field("medium", "spice_active", 2);
  const bubbling = live("medium");
  const dflt = defaultState().off; // Inactive fields off, as the trainer has it
  assert.equal(itemShown(idle, dflt, []), false);
  assert.equal(itemShown(active, dflt, []), true);
  assert.equal(itemShown(bubbling, dflt, []), true);
  const idleOn = new Set(); // Inactive fields on
  assert.equal(itemShown(idle, idleOn, []), true);
  const mediumOff = new Set(["spice-medium"]);
  for (const it of [idle, active, bubbling]) assert.equal(itemShown(it, mediumOff, []), false, `${it.title}: its size row is off`);
  assert.deepEqual(offKeys(idle, new Set(["spice-idle", "spice-medium"])).sort(), ["spice-idle", "spice-medium"]);
  // the counts: the idle field counts for its size and for the box, the group total counts it once
  const tree = buildTree({ mapKey: "HaggaBasin", items: [idle, active], live: [bubbling], off: dflt });
  assert.equal(row(tree, "spice-medium").n, 3);
  assert.equal(row(tree, "spice-medium").v, 2);
  assert.equal(row(tree, "spice-idle").n, 1);
  assert.equal(spiceGroup(tree).n, 3, "the box is not added to the group");
  assert.equal(spiceGroup(tree).v, 2);
});

test("the state kinds of an older link or a remembered filter no longer hide anything", () => {
  const active = field("large", "spice_active", 1);
  const bubbling = live("large");
  const off = new Set(["spice-active", "spice-live"]);
  assert.equal(itemShown(active, off, []), true);
  assert.equal(itemShown(bubbling, off, []), true);
  assert.deepEqual(offKeys(active, off), []);
});

test("flour sand has no sizes in the trainer's panel: it stays the one Flour sand row of Resources, for the saved and the live fields", () => {
  const saved = classifyStatic({ id: "fl1", type: "flour_sand", subtype: "FlourSand", name: "FlourSand", x: 0, y: 0, z: 0 });
  const liveFlour = live("flour");
  assert.equal(liveFlour.sz, "res-flour");
  const tree = buildTree({ mapKey: "HaggaBasin", items: [saved], live: [liveFlour] });
  const res = tree.groups.find((g) => g.key === "resource").rows.find((r) => r.key === "res-flour");
  assert.equal(res.n, 2);
  assert.equal(res.v, 2);
  assert.equal(itemShown(liveFlour, new Set(["res-flour"]), []), false, "the Flour sand row switches the live field too");
  assert.equal(row(tree, "spice-large").n, 0, "no flour in a size row");
});

test("search: a result whose size row is off says so, and turning it on needs that key", () => {
  const it = field("small", "spice_active", 1);
  const off = new Set(["spice-small"]);
  const r = rankResults({ cands: [{ item: it, x: 0, y: 0 }], ref: { x: 0, y: 0 }, tokens: ["spice"], off });
  assert.equal(r.rows[0].on, false);
  assert.equal(r.offCount, 1);
  assert.deepEqual(offKeys(it, off), ["spice-small"]);
});

test("show all and hide all: every size row and the Inactive fields box are in the list", () => {
  const tree = buildTree({ mapKey: "DeepDesert" });
  const kinds = allKinds(tree);
  for (const k of ["spice-large", "spice-medium", "spice-small", "spice-idle"]) assert.ok(kinds.includes(k), k);
  assert.ok(!kinds.includes("spice-active") && !kinds.includes("spice-live"), "the old state rows are gone");
  const hidden = hideAll(new Set(), tree);
  assert.ok(["spice-large", "spice-medium", "spice-small"].every((k) => hidden.has(k)));
  assert.equal(showAll(hidden, tree).has("spice-medium"), false);
});

test("page link: a hidden size travels in the link and comes back; the default view is still f=d", () => {
  assert.deepEqual([...DEFAULT_OFF], ["spice-idle"]);
  assert.equal(encodeFilters(defaultState()).f, "d");
  const s = defaultState();
  s.off.add("spice-small");
  const enc = encodeFilters(s);
  assert.equal(enc.hide, "spice-small");
  const back = decodeFilters((k) => enc[k] ?? null);
  assert.ok(back.off.has("spice-small") && back.off.has("spice-idle") && !back.off.has("spice-large"));
});

test("the panel: the Inactive fields box is not part of its group's switch, and the hover on a size row lights its fields", () => {
  const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  assert.match(panels, /g\.rows\.filter\(\(r\) => !r\.option\)\.map\(\(r\) => r\.key\)/);
  const render = readFileSync(new URL("../src/map/web/js/render.js", import.meta.url), "utf8");
  assert.match(render, /hoverHas = \(kk, sz = ""\)/);
  assert.match(render, /hoverHas\(g\.kk, g\.items\?\.\[0\]\?\.sz\)/);
});

test("the maps that have spice are the ones with the size rows", () => {
  for (const key of Object.keys(MAPS)) {
    const has = Boolean(buildTree({ mapKey: key }).groups.find((g) => g.key === "spice"));
    assert.equal(has, MAPS_WITH_SPICE.includes(key), key);
  }
});

test("inactive fields: the count of the box does not include an idle field whose size row is off (Copilot, kynes#95)", () => {
  const items = [field("small", "spice", 1), field("large", "spice", 2)];
  const on = new Set();
  const allOn = buildTree({ mapKey: "HaggaBasin", items, off: on });
  assert.equal(row(allOn, "spice-idle").n, 2);
  assert.equal(row(allOn, "spice-idle").v, 2, "both idle fields are shown when every row and the box are on");
  const smallOff = buildTree({ mapKey: "HaggaBasin", items, off: new Set(["spice-small"]) });
  assert.equal(row(smallOff, "spice-idle").n, 2);
  assert.equal(row(smallOff, "spice-idle").v, 1, "the small idle field is hidden by its size row, so the box does not count it as shown");
  const one = buildTree({ mapKey: "HaggaBasin", items: [field("small", "spice", 1)], off: new Set(["spice-small"]) });
  assert.equal(row(one, "spice-idle").v, 0, "one small idle field with the small row off: none shown, not 'all 1 shown'");
  assert.equal(spiceGroup(one).n, 1, "the box is still not part of the group's total");
  const boxOff = buildTree({ mapKey: "HaggaBasin", items, off: new Set(["spice-idle"]) });
  assert.equal(row(boxOff, "spice-idle").v, 0);
});

test("page link: an older link that names only the retired state kinds keeps every spice field's size row on (Copilot, kynes#95)", () => {
  const universe = allKinds(buildTree({ mapKey: "HaggaBasin" }));
  for (const only of ["spice-active,spice-live", "spice-active", "spice-live", "spice-idle", "spice-active,spice-live,spice-idle"]) {
    const state = decodeFilters((k) => ({ f: "c", only })[k] ?? null);
    const off = offFromOnly(state.only, universe);
    for (const [key] of SPICE_SIZES) assert.equal(off.has(key), false, `only=${only}: ${key} stays on`);
  }
  const blooming = offFromOnly(decodeFilters((k) => ({ f: "c", only: "spice-active,spice-live" })[k] ?? null).only, universe);
  assert.equal(blooming.has("spice-idle"), true, "the retired blooming kinds do not turn the Inactive fields box on");
  const idle = offFromOnly(decodeFilters((k) => ({ f: "c", only: "spice-idle" })[k] ?? null).only, universe);
  assert.equal(idle.has("spice-idle"), false, "an older link that showed idle fields still shows them");
  const named = offFromOnly(decodeFilters((k) => ({ f: "c", only: "spice-small" })[k] ?? null).only, universe);
  assert.equal(named.has("spice-small"), false);
  assert.equal(named.has("spice-large"), true, "a link that names a size still hides the others");
});

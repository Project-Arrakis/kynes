// #124: a cave of the game's large size class is drawn with a larger picture than an ordinary cave, at the same zoom. The size is the game's size class
// for the cave's marker (the places file's sizes, #288); the page says "size" and never "loot". Ordinary caves, and caves with no size, are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildClusters, groupKey, groupMark, groupPx, groupMaxPx, layoutCells, LARGE_CAVE_PLUS, bigCave } from "../src/map/web/js/cluster.js";
import { buildTree } from "../src/map/web/js/filters.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cave = (id, cs, x = 100, y = 100) => ({ uid: `c${id}`, x, y, kk: "poi-cave", cat: "cave", group: "poi", kindLabel: "Caves", title: `Cave ${id}`, cs });

test("only a cave of the large size class counts as a large cave", () => {
  assert.equal(bigCave(cave(1, "cave-large")), true);
  for (const cs of ["cave-medium", "cave-small", "", undefined, null, "large", "cave-huge"]) assert.equal(bigCave(cave(1, cs)), false, String(cs));
  assert.equal(bigCave({ kk: "poi-wreck", cs: "cave-large" }) , true, "the size class alone decides; only caves ever carry one");
  assert.equal(bigCave(null), false);
  assert.equal(bigCave(undefined), false);
});

test("a large cave is drawn larger than an ordinary one at the same zoom (a cave is a landmark, 6 more than the base), within the largest group picture", () => {
  assert.ok(LARGE_CAVE_PLUS >= 6, "visibly larger: at least as much as a landmark's extra");
  for (const z of [0.5, 1, 2, 4]) {
    const base = Math.round(20 + Math.min(10, 2.5 * Math.log2(Math.max(1, z)))) + 6;
    assert.ok(groupPx(base + LARGE_CAVE_PLUS, 1, z) > groupPx(base, 1, z), `z=${z}`);
    assert.ok(groupPx(base + LARGE_CAVE_PLUS, 1, z) <= groupMaxPx(z), `z=${z}: a group picture is never wider than a Large spice field`);
  }
});

test("large caves group only with large caves; ordinary and unsized caves keep the old group", () => {
  const items = [cave(1, "cave-large"), cave(2, "cave-large", 110, 110), cave(3, "cave-medium", 105, 105), cave(4, "", 106, 106), cave(5, "cave-small", 107, 107)];
  assert.notEqual(groupKey(items[0]), groupKey(items[2]));
  assert.equal(groupKey(items[2]), groupKey(items[3]));
  assert.equal(groupKey(items[2]), groupKey(items[4]));
  assert.equal(groupKey(items[2]), "poi-cave", "the key of an ordinary cave is what it always was");
  const groups = buildClusters(items, 1000);
  assert.equal(groups.length, 2);
  const big = groups.find((g) => g.big);
  const rest = groups.find((g) => !g.big);
  assert.equal(big.n, 2);
  assert.equal(rest.n, 3);
  assert.equal(big.kk, "poi-cave", "the picture and the kind are unchanged");
  assert.equal(groupMark(big).big, true);
  assert.equal(groupMark(rest).big, false);
});

test("a large cave keeps its own marker in a crowded cell (it is not folded into an ordinary cave's)", () => {
  const items = [cave(1, "cave-large")];
  for (let i = 0; i < 4; i += 1) items.push({ ...cave(10 + i, ""), kk: `poi-k${i}`, kindLabel: `K${i}`, cat: "poi" });
  const { marks } = layoutCells(buildClusters(items, 1000), { cap: 6 });
  assert.ok(marks.some((m) => m.big && m.kk === "poi-cave"));
});

test("the page draws a large cave larger in both paths, a single mark and a group, and the row says size, never loot", () => {
  const render = text("src/map/web/js/render.js");
  assert.match(render, /\(landmark \? size \+ LANDMARK_PLUS : size\) \+ \(bigCave\(item\) \? LARGE_CAVE_PLUS : 0\)/, "a single mark: the cave landmark size, and more for a large cave");
  assert.match(render, /\(isLandmark\(g\.kk\) \? size \+ LANDMARK_PLUS : size\) \+ \(g\.big \? LARGE_CAVE_PLUS : 0\)/, "a group");
  const filters = text("src/map/web/js/filters.js");
  assert.match(filters, /Large caves \(the game's size class\) are drawn with a larger picture/);
  assert.doesNotMatch(filters.match(/CAVE_SIZE_KEYS\.has\(key\)[^}]*\}/)[0], /\bloot\b/i);
  const tree = buildTree([cave(1, "cave-large"), cave(2, "cave-small")], new Set(), "hagga");
  assert.ok(tree, "the tree still builds");
});

test("docs and changelog say it", () => {
  const log = text("CHANGELOG.md").split("\n## [0.4.1]")[0];
  assert.match(log, /#124\b/);
  assert.match(log, /Large caves/);
  assert.match(text("docs/map.md"), /larger picture/);
});

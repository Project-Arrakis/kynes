// A live fallen ship has its own picture, its own filter row and its state in words (kynes#174).
// The feed sends a ship as `falling` or `landed`, and as `waiting` with a fall progress `p` when its reader has them on (#207); never a time.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { classifyLive } from "../src/map/web/js/names.js";
import { buildTree, itemShown, allKinds, defaultState } from "../src/map/web/js/filters.js";
import { ICON_BY_KIND, PLAIN_KINDS, iconFile, hasIcon } from "../src/map/web/js/icons.js";
import { describeMark, markIconKind } from "../src/map/web/js/describe.js";

const SHIP_KEY = "live-ship";
const ship = (st, c = "smallshipwreck", i = 1) => Object.assign(classifyLive({ i: `ship:DE_Tn_${c}_${i}_${i}`, k: "ship", c, x: 0, y: 0, z: 0 }), { st });
const field = (c, st = "pre") => Object.assign(classifyLive({ i: `f:${c}:1`, k: "field", c, x: 0, y: 0, z: 0 }), { st });
const worm = () => classifyLive({ i: "w:1", k: "worm", c: "worm", x: 0, y: 0, z: 0 });
const shipRow = (tree) => tree.live.flatMap((l) => l.rows).find((r) => r.key === SHIP_KEY);

test("picture: a live ship, falling or landed, in any class, takes the ship picture key and file", () => {
  for (const c of ["smallshipwreck", "largeshipwreck", "anything"]) {
    for (const st of ["falling", "landed"]) {
      const it = ship(st, c);
      assert.equal(it.kk, SHIP_KEY, `${c}, ${st}`);
      assert.equal(iconFile(it.kk), "smallshipwreck.png", `${c}, ${st}`);
    }
  }
  assert.equal(hasIcon(SHIP_KEY), true);
  assert.equal(Object.hasOwn(PLAIN_KINDS, SHIP_KEY), false, "a ship is no longer a plain marker");
  assert.ok(existsSync(new URL(`../src/map/web/icons/${ICON_BY_KIND[SHIP_KEY]}`, import.meta.url)), "the file is in the icons folder");
});

test("picture: the card and the hover take the picture from the item", () => {
  assert.equal(markIconKind({ item: ship("landed") }), SHIP_KEY);
});

test("row: the Fallen ship row is listed, on by default, counts the ships and is empty when there are none", () => {
  assert.equal(shipRow(buildTree({ mapKey: "HaggaBasin" })).label, "Fallen ship");
  assert.equal(shipRow(buildTree({ mapKey: "HaggaBasin" })).n, 0);
  assert.equal(defaultState().off.has(SHIP_KEY), false, "on by default");
  const tree = buildTree({ mapKey: "HaggaBasin", live: [ship("falling", "a", 1), ship("landed", "b", 2), worm()], off: defaultState().off });
  const row = shipRow(tree);
  assert.equal(row.n, 2);
  assert.equal(row.v, 2);
  assert.ok(allKinds(tree).includes(SHIP_KEY), "Show all and Hide all reach it");
});

test("row: switching it off hides every ship and only ships", () => {
  const off = new Set([SHIP_KEY]);
  const falling = ship("falling");
  const landed = ship("landed");
  assert.equal(itemShown(falling, off, []), false);
  assert.equal(itemShown(landed, off, []), false);
  assert.equal(itemShown(falling, new Set(), []), true);
  assert.equal(itemShown(worm(), off, []), true, "a worm is not a ship");
  assert.equal(itemShown(field("large"), off, []), true, "nor is a spice field");
  const tree = buildTree({ mapKey: "HaggaBasin", live: [falling, landed], off });
  assert.equal(shipRow(tree).n, 2);
  assert.equal(shipRow(tree).v, 0, "the count says none is shown");
});

test("words: the hover says falling or landed; an unknown state says nothing extra", () => {
  assert.equal(describeMark({ item: ship("falling") }, "around sector E4").detail, "Fallen ships · falling");
  assert.equal(describeMark({ item: ship("landed") }, "around sector E4").detail, "Fallen ships · crashed");
  assert.match(describeMark({ item: ship("landed") }, "x").spoken, /Fallen ship, Fallen ships · crashed/);
  assert.equal(describeMark({ item: ship("waiting") }, "x").detail, "Fallen ships · waiting", "the feed's third state is written too (#207)");
  assert.equal(describeMark({ item: ship("hovering") }, "x").detail, "Fallen ships", "a state the feed does not send is not written");
  assert.equal(describeMark({ item: ship(undefined) }, "x").detail, "Fallen ships");
});

test("unchanged: the spice and flour rows, their counts and their pictures", () => {
  const live = [field("large"), field("flour"), ship("landed")];
  const tree = buildTree({ mapKey: "HaggaBasin", live });
  const rowOf = (g, key) => tree.groups.find((x) => x.key === g).rows.find((r) => r.key === key);
  assert.equal(rowOf("spice", "spice-large").n, 1);
  assert.equal(rowOf("resource", "res-flour").n, 1);
  assert.equal(rowOf("spice", "spice-medium").n, 0);
  assert.equal(field("large").kk, "spice-live");
  assert.equal(field("flour").kk, "res-flour");
  assert.equal(iconFile("spice-live"), "spicefieldlarge.webp");
  assert.equal(iconFile("res-flour"), "floursand.webp");
  assert.equal(itemShown(field("large"), new Set([SHIP_KEY]), []), true, "the ship row does not switch fields");
  assert.equal(tree.live[0].rows[0].key, "live-worm");
  assert.equal(tree.live[1].rows[0].key, "live-storm");
});

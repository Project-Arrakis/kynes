// The details card's "Within 1 km" line (#323): the words fit the number, for every category.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CATEGORIES, COUNT_WORDS, countWords } from "../src/map/web/js/names.js";

test("every category has a singular and a plural wording, and no other key", () => {
  assert.deepEqual(Object.keys(COUNT_WORDS).sort(), Object.keys(CATEGORIES).sort());
  for (const [cat, words] of Object.entries(COUNT_WORDS)) {
    assert.equal(words.length, 2, cat);
    assert.ok(words.every((w) => typeof w === "string" && w.length > 2), cat);
  }
});

test("one reads in the singular, any other number in the plural", () => {
  assert.equal(countWords("dungeon", 1), "1 dungeon");
  assert.equal(countWords("dungeon", 2), "2 dungeons");
  assert.equal(countWords("station", 1), "1 testing station");
  assert.equal(countWords("poi", 1), "1 point of interest");
  assert.equal(countWords("poi", 4), "4 points of interest");
  assert.equal(countWords("house", 1), "1 House representative");
  assert.equal(countWords("aql", 2), "2 Trials of Aql");
  assert.equal(countWords("ore", 0), "0 ore nodes");
});

test("no category but 'blowing now' reads the same for one as for many", () => {
  for (const [cat, [one, many]] of Object.entries(COUNT_WORDS)) if (cat !== "field") assert.notEqual(one, many, cat);
});

test("the card's line is made of these words", () => {
  const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
  assert.match(panels, /\.map\(\(\[c, n\]\) => countWords\(c, n\)\);/);
});

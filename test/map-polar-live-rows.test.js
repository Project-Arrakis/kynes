// No ships fall and no sandworms roam in the Polar Sink (#412): its panel offers neither, and no note speaks of them.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTree } from "../src/map/web/js/filters.js";
import { classifyLive } from "../src/map/web/js/names.js";
import { feedNotes, MAY_BE_OTHER_SIETCH, NOT_PER_SIETCH, FEED_STALE, RESOURCES_NOT_PER_SIETCH } from "../src/map/web/js/sietch.js";

const layerKeys = (mapKey, live = []) => buildTree({ items: [], live, mapKey }).live.map((l) => l.key);
const ship = { ...classifyLive({ i: "f:ship:1", k: "ship", c: "smallshipwreck", x: 1, y: 2, z: 0 }), st: "landed" };
const worm = classifyLive({ i: "w:1", k: "worm", c: "BP_Sandworm_C", x: 1, y: 2, z: 0 });

test("the Polar Sink's live layers are its weather alone; the other maps keep all three", () => {
  assert.deepEqual(layerKeys("PolarCap"), ["weather"]);
  for (const k of ["HaggaBasin", "DeepDesert"]) assert.deepEqual(layerKeys(k), ["creatures", "weather", "ships"], k);
  assert.deepEqual(layerKeys("PolarCap", [ship, worm]), ["weather"], "a ship or worm reported there is counted nowhere and breaks nothing");
});

test("the Polar Sink says nothing about feed layers it does not have", () => {
  const polar = { mapKey: "PolarCap", feedLayers: true, multi: true };
  for (const extra of [{ untaggedHere: false }, {}, { feedStale: true }]) assert.equal(feedNotes({ ...polar, ...extra }).live, null, JSON.stringify(extra));
  assert.equal(feedNotes({ ...polar, resourcesHere: "from-one-sietch" }).resources, "Live harvest status may be from a different sietch.");
  assert.equal(feedNotes({ ...polar, resourcesHere: "not-per-sietch" }).resources, RESOURCES_NOT_PER_SIETCH);
});

test("the other maps' notes are unchanged", () => {
  const hagga = { mapKey: "HaggaBasin", feedLayers: true, multi: true };
  assert.equal(feedNotes({ ...hagga, untaggedHere: false }).live, NOT_PER_SIETCH);
  assert.equal(feedNotes(hagga).live, MAY_BE_OTHER_SIETCH);
  assert.equal(feedNotes({ ...hagga, feedStale: true }).live, FEED_STALE);
});

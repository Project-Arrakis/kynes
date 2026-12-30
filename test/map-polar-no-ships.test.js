// No ships fall in the Polar Sink (#412): its panel offers none, and its notes about the feed name neither ships nor spice.
import test from "node:test";
import assert from "node:assert/strict";
import { buildTree } from "../src/map/web/js/filters.js";
import { classifyLive } from "../src/map/web/js/names.js";
import { feedNotes, MAY_BE_OTHER_SIETCH, NOT_PER_SIETCH, FEED_STALE } from "../src/map/web/js/sietch.js";

const layerKeys = (mapKey, live = []) => buildTree({ items: [], live, mapKey }).live.map((l) => l.key);
const ship = { ...classifyLive({ i: "f:ship:1", k: "ship", c: "smallshipwreck", x: 1, y: 2, z: 0 }), st: "landed" };

test("the Polar Sink has no Ships row; the other maps keep theirs", () => {
  assert.deepEqual(layerKeys("PolarCap"), ["creatures", "weather"]);
  for (const k of ["HaggaBasin", "DeepDesert"]) assert.deepEqual(layerKeys(k), ["creatures", "weather", "ships"], k);
  assert.deepEqual(layerKeys("PolarCap", [ship]), ["creatures", "weather"], "a ship reported there is counted nowhere and breaks nothing");
});

test("the Polar Sink's notes name neither ships nor spice", () => {
  const polar = { mapKey: "PolarCap", feedLayers: true, multi: true };
  const lines = [
    feedNotes({ ...polar, untaggedHere: false }),
    feedNotes(polar),
    feedNotes({ ...polar, feedStale: true }),
    feedNotes({ ...polar, multi: false, resourcesHere: "from-one-sietch" })
  ];
  for (const n of lines) {
    assert.ok(n.live, "a line is still said");
    assert.doesNotMatch(n.live, /ship|spice/i);
  }
  assert.match(lines[0].live, /worms are not available per sietch yet/);
  assert.match(lines[1].live, /may be from a different sietch/);
  assert.equal(feedNotes({ ...polar, resourcesHere: "from-one-sietch" }).resources, null, "the line is said once");
});

test("the other maps' notes are unchanged", () => {
  const hagga = { mapKey: "HaggaBasin", feedLayers: true, multi: true };
  assert.equal(feedNotes({ ...hagga, untaggedHere: false }).live, NOT_PER_SIETCH);
  assert.equal(feedNotes(hagga).live, MAY_BE_OTHER_SIETCH);
  assert.equal(feedNotes({ ...hagga, feedStale: true }).live, FEED_STALE);
});

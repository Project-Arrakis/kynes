// A browser that saved "Ships off" or "Sandworms off" on the Polar Sink before those rows went away (kynes#412) does not carry them for ever.
import test from "node:test";
import assert from "node:assert/strict";
import { dropAbsentLive } from "../src/map/web/js/filters.js";

test("live rows a map cannot have are dropped from what was saved, and nothing else is", () => {
  const saved = new Set(["live-ship", "live-worm", "live-storm", "poi-cave"]);
  assert.deepEqual([...dropAbsentLive(saved, "PolarCap")].sort(), ["live-storm", "poi-cave"]);
  assert.deepEqual([...dropAbsentLive(saved, "HaggaBasin")].sort(), [...saved].sort());
  assert.equal(saved.size, 4, "the saved set itself is not changed");
});

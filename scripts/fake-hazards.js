// Invented hazard areas for the checks of #460, in the shape places.json carries them. Every number is made up: no real place.

import { outlineOf, toSteps } from "./hazard-outline.js";

// A spot kept clear of other areas, where a check looks: one drumsand area, one quicksand beside it, one radiation on the other side.
export const SPOT = Object.freeze({ x: -51000, y: -48400 });
const CLEAR = 40000;

const KINDS = ["quicksand", "quicksand", "quicksand", "drumsand", "radiation-low", "radiation-high"];
const made = new Map(); // count -> its list: outlining hundreds of areas takes a moment

// The same list every time: `count` areas of one to three circles and up to two turned boxes each, none near SPOT, outlined as the converter does it.
export function fakeHazardAreas(count = 300) {
  if (!made.has(count)) made.set(count, build(count));
  return structuredClone(made.get(count));
}

function build(count) {
  const areas = [
    { kind: "drumsand", circles: [[SPOT.x, SPOT.y, 6000]], boxes: [[SPOT.x, SPOT.y + 6000, 8000, 4000, 30]] },
    { kind: "quicksand", circles: [[SPOT.x + 18000, SPOT.y, 4000]], boxes: [] },
    { kind: "radiation-low", circles: [[SPOT.x - 18000, SPOT.y, 5000]], boxes: [] }
  ];
  let seed = 460;
  const next = (from, to) => { seed = (Math.imul(seed, 48271) >>> 0) % 2147483647; return from + (seed % (to - from)); };
  while (areas.length < count) {
    const x = next(-430000, 330000);
    const y = next(-430000, 330000);
    if (Math.hypot(x - SPOT.x, y - SPOT.y) < CLEAR) continue;
    const circles = Array.from({ length: next(1, 4) }, () => [x + next(-6000, 6000), y + next(-6000, 6000), next(1500, 6000)]);
    const boxes = Array.from({ length: next(0, 3) }, () => [x + next(-6000, 6000), y + next(-6000, 6000), next(2000, 9000), next(2000, 9000), next(-180, 180)]);
    areas.push({ kind: KINDS[areas.length % KINDS.length], circles, boxes });
  }
  return areas.map(({ kind, circles, boxes }) => ({ kind, rings: outlineOf(circles, boxes).map(toSteps) }));
}

// plantIndex.js -- every plant of a map, kept so the page can ask for them by area (issue 81).
//
// A map has tens of thousands of plants (the Hagga Basin about 84,000), far more than a phone can draw or should download at once. The page therefore asks
// the way a map does: at a far zoom for COUNTS per cell, and the closer it gets for the rows of one cell. The cells are a quadtree over the map's frame: depth
// z has 2^z by 2^z cells, and a cell of depth z holds the four cells of depth z + 1 under it, so a count splits into four as the view gets closer, until the
// rows themselves are small enough to draw.
//
// The index is pure: rows in, answers out, nothing read or written. Rows are the rows of the data answer (id, type, subtype, x, y, z).

import { resourceSlug } from "./web/js/resources.js";

export const PLANTS_MAX_Z = 8; // the deepest depth: 256 by 256 cells (a cell of the Hagga Basin is about 3 km of game space across)
export const PLANT_TILE_MAX_ROWS = 2_500; // a cell never answers more rows than this; what is over is counted and said (`omitted`)

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function buildPlantIndex(rows, frame) {
  const n = 2 ** PLANTS_MAX_Z;
  const w = frame.maxX - frame.minX;
  const h = frame.maxY - frame.minY;
  // the cell of a point; a point on the far edge, or outside the frame, belongs to the nearest edge cell: no plant is lost
  const cellOf = (v, min, size) => Math.min(n - 1, Math.max(0, Math.floor(((v - min) / size) * n)));
  const kindSet = new Set();
  const slugs = rows.map((r) => { const k = resourceSlug(r.subtype) || "other"; kindSet.add(k); return k; });
  const kinds = [...kindSet].sort();
  const kindAt = new Uint8Array(rows.length);
  const leaves = new Map(); // leaf cell number (j * n + i) -> indexes into rows
  rows.forEach((r, k) => {
    kindAt[k] = kinds.indexOf(slugs[k]);
    const key = cellOf(r.y, frame.minY, h) * n + cellOf(r.x, frame.minX, w);
    const bucket = leaves.get(key);
    if (bucket) bucket.push(k); else leaves.set(key, [k]);
  });
  const densities = new Map(); // depth -> the answer (the index never changes, so it is made once)

  function density(z) {
    if (!intIn(z, 0, PLANTS_MAX_Z)) throw new RangeError(`depth must be a whole number from 0 to ${PLANTS_MAX_Z}`);
    let d = densities.get(z);
    if (!d) {
      const shift = PLANTS_MAX_Z - z;
      const side = 2 ** z;
      const cells = new Map();
      for (const [key, bucket] of leaves) {
        const cell = (Math.floor(Math.floor(key / n) / 2 ** shift)) * side + Math.floor((key % n) / 2 ** shift);
        let counts = cells.get(cell);
        if (!counts) cells.set(cell, (counts = new Array(kinds.length).fill(0)));
        for (const k of bucket) counts[kindAt[k]] += 1;
      }
      const list = [...cells].sort((a, b) => a[0] - b[0]).map(([cell, counts]) => [cell % side, Math.floor(cell / side), ...counts]);
      d = { z, n: side, kinds, cells: list };
      densities.set(z, d);
    }
    return d;
  }

  function tile(z, x, y) {
    if (!intIn(z, 0, PLANTS_MAX_Z)) throw new RangeError(`depth must be a whole number from 0 to ${PLANTS_MAX_Z}`);
    const side = 2 ** z;
    if (!intIn(x, 0, side - 1) || !intIn(y, 0, side - 1)) throw new RangeError(`the cell must lie inside ${side} by ${side}`);
    const span = 2 ** (PLANTS_MAX_Z - z);
    const found = [];
    for (let j = y * span; j < (y + 1) * span; j += 1) {
      for (let i = x * span; i < (x + 1) * span; i += 1) {
        const bucket = leaves.get(j * n + i);
        if (bucket) for (const k of bucket) found.push(rows[k]);
      }
    }
    found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); // the same cut every time
    const kept = found.length > PLANT_TILE_MAX_ROWS ? found.slice(0, PLANT_TILE_MAX_ROWS) : found;
    return { z, x, y, rows: kept, count: found.length, omitted: found.length - kept.length };
  }

  return { count: rows.length, kinds, density, tile };
}

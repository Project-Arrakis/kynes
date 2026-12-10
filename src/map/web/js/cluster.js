// cluster.js -- groups nearby places of the same kind into one counted marker. Pure: no DOM.
//
// Zoomed out, the nodes of one kind that lie close together become ONE marker whose badge is their total; zooming in splits
// them into smaller groups, each with its own count, down to single places. Only places of the same kind merge, and a cell
// holds at most one marker per kind.
//
// The cells are squares of the WORLD, a power of two wide, aligned at the origin. So a cell never moves while the view is panned,
// the grid at one zoom is nested inside the grid of the zoom before it (a group only ever splits, never regroups), and the groups
// are rebuilt only when the zoom crosses a step, not per frame. The cell is chosen so that it is 44 to 90 screen pixels wide
// (about the size of the marker and its badge); from a high zoom on there is no grouping at all.

// z is the zoom relative to the fitted view (1 = the whole map). `px` is the target width of a cell on screen; `dots` marks a view
// so wide that the marks are plain dots (with their count, still).
export const LEVELS = Object.freeze([
  Object.freeze({ below: 0.6, px: 90, dots: true }),
  Object.freeze({ below: 1.5, px: 90, dots: false }),
  Object.freeze({ below: 2.5, px: 64, dots: false }),
  Object.freeze({ below: 4, px: 44, dots: false }),
  Object.freeze({ below: Infinity, px: 0, dots: false })
]);

export function levelFor(z) {
  return LEVELS.find((l) => z < l.below);
}

// The cell width in world units for a zoom (screen pixels per world unit) and a target width in pixels: the power of two nearest
// to px / zoom (in the logarithm), so the cell is between 0.71 and 1.41 times the target on screen. 0 when there is no grouping.
export function cellWorld(px, zoom) {
  if (!(px > 0) || !(zoom > 0)) return 0;
  return 2 ** Math.round(Math.log2(px / zoom));
}

// Where the group of the same cell sit around their common centre, in screen pixels: one stays where it is, two or more are laid out
// on a small circle so their pictures do not cover each other. `gap` is the room each one needs.
export function fanOffset(slot, slots, gap = 22) {
  if (slots <= 1) return [0, 0];
  const r = Math.max(gap / 2, gap / 2 / Math.sin(Math.PI / slots));
  const a = (slot / slots) * Math.PI * 2 - Math.PI / 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// items: anything with x, y (world units) and a kind key `kk`. Returns the groups: { kk, n, sp (how many are spent), x, y, items, mx, my, slot, slots, cell }.
// (x, y) is the mean place of the members; (mx, my) the mean of every group in the same cell; slot / slots order the groups of that
// cell for the fan-out. With cell 0 there is no grouping and null is returned.
export function buildClusters(items, cell) {
  if (!(cell > 0)) return null;
  const byKind = new Map(); // kk -> Map(cell key -> group)
  const inv = 1 / cell;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const kk = item.kk || item.cat || "";
    const cx = Math.floor(item.x * inv);
    const cy = Math.floor(item.y * inv);
    let cells = byKind.get(kk);
    if (!cells) byKind.set(kk, (cells = new Map()));
    const key = cx * 4194304 + cy; // cx, cy are whole numbers well inside +-2,000,000, so this is unique
    let g = cells.get(key);
    if (!g) cells.set(key, (g = { kk, n: 0, sp: 0, x: 0, y: 0, items: [], mx: 0, my: 0, slot: 0, slots: 1, cell: key }));
    g.n += 1; g.x += item.x; g.y += item.y; g.items.push(item);
    if (item.spent) g.sp += 1;
  }
  const groups = [];
  const byCell = new Map(); // cell key -> groups
  for (const cells of byKind.values()) {
    for (const g of cells.values()) {
      g.x /= g.n; g.y /= g.n;
      groups.push(g);
      const list = byCell.get(g.cell);
      if (list) list.push(g); else byCell.set(g.cell, [g]);
    }
  }
  for (const list of byCell.values()) {
    list.sort((a, b) => (a.kk < b.kk ? -1 : a.kk > b.kk ? 1 : 0));
    let mx = 0; let my = 0;
    for (const g of list) { mx += g.x; my += g.y; }
    mx /= list.length; my /= list.length;
    list.forEach((g, slot) => { g.mx = mx; g.my = my; g.slot = slot; g.slots = list.length; });
  }
  return groups;
}

// A zoom step is identified by its cell width; the groups of a list are cached per step and dropped when the list changes.
export function createClusterCache(maxSteps = 6) {
  let list = null;
  let sig = "";
  const steps = new Map(); // cell -> groups
  return {
    get(items, signature, cell) {
      if (items !== list || signature !== sig) { list = items; sig = signature; steps.clear(); }
      if (!steps.has(cell)) {
        if (steps.size >= maxSteps) steps.delete(steps.keys().next().value);
        steps.set(cell, buildClusters(items, cell));
      }
      return steps.get(cell);
    },
    size: () => steps.size
  };
}

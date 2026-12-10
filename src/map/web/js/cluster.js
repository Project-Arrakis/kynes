// cluster.js -- groups nearby places of the same kind into one counted marker. Pure: no DOM.
//
// Zoomed out, the nodes of one kind that lie close together become ONE marker whose badge is their total; zooming in splits
// them into smaller groups, each with its own count, down to single places. Only places of the same kind merge, and a cell
// holds at most one group per kind. (A cell never shows more than a few markers: see layoutCells.)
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

// The level of a zoom, with a little hysteresis: staying within 6 percent of a boundary keeps the level the view already had, so a
// pinch that hovers on a boundary does not make the groups flicker between two layouts. `prev` is the index it had (or -1).
export function levelIndexFor(z, prev = -1) {
  const idx = LEVELS.findIndex((l) => z < l.below);
  if (prev < 0 || prev === idx || Math.abs(prev - idx) !== 1) return idx;
  if (prev < idx) return z < LEVELS[prev].below * 1.06 ? prev : idx;
  return z > LEVELS[prev - 1].below / 1.06 ? prev : idx;
}

// The cell width in world units for a zoom (screen pixels per world unit) and a target width in pixels: the power of two nearest
// to px / zoom (in the logarithm), so the cell is between 0.71 and 1.41 times the target on screen. 0 when there is no grouping.
// With `prev` (the cell it had), a zoom just past the half-way point keeps it (the same hysteresis as the levels).
export function cellWorld(px, zoom, prev = 0) {
  if (!(px > 0) || !(zoom > 0)) return 0;
  const t = Math.log2(px / zoom);
  if (prev > 0 && Math.abs(t - Math.log2(prev)) < 0.5 + 0.1) return prev;
  return 2 ** Math.round(t);
}

// Where the groups of a ring sit around their common centre, in screen pixels: one stays where it is, two or more are laid out on a
// circle so their pictures do not cover each other. `gap` is the room each one needs; `maxR` keeps the ring inside its cell (the
// pictures then overlap a little rather than spill into the next cell).
export function fanOffset(slot, slots, gap = 22, maxR = Infinity) {
  if (slots <= 1) return [0, 0];
  const r = Math.min(maxR, Math.max(gap / 2, gap / 2 / Math.sin(Math.PI / slots)));
  const a = (slot / slots) * Math.PI * 2 - Math.PI / 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// items: anything with x, y (world units) and a kind key `kk`. Returns the groups: { kk, n, sp (how many are spent), x, y, items, cell }.
// (x, y) is the mean place of the members. With cell 0 there is no grouping and null is returned. Coordinates that are not
// numbers are skipped (the server never sends one; a bad row must not poison a whole cell).
export function buildClusters(items, cell) {
  if (!(cell > 0)) return null;
  const byKind = new Map(); // kk -> Map(cell key -> group)
  const inv = 1 / cell;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const kk = item.kk || item.cat || "";
    const cx = Math.floor(item.x * inv);
    const cy = Math.floor(item.y * inv);
    let cells = byKind.get(kk);
    if (!cells) byKind.set(kk, (cells = new Map()));
    const key = cx * 4194304 + cy; // cx, cy are whole numbers well inside +-2,000,000, so this is unique
    let g = cells.get(key);
    if (!g) cells.set(key, (g = { kk, n: 0, sp: 0, x: 0, y: 0, items: [], cell: key, slot: 0, slots: 1, mx: 0, my: 0, fold: false }));
    g.n += 1; g.x += item.x; g.y += item.y; g.items.push(item);
    if (item.spent) g.sp += 1;
  }
  const groups = [];
  for (const cells of byKind.values()) {
    for (const g of cells.values()) { g.x /= g.n; g.y /= g.n; g.mx = g.x; g.my = g.y; groups.push(g); }
  }
  return groups;
}

// How many markers one cell may show, and how many the view may show before the cell grows.
export const CELL_CAP = 4;
export const MAX_MARKERS = 350;

// Decides what each cell shows. At most `cap` markers per cell: dangers and landmarks (`exempt(kk)`) always keep their own marker,
// and what does not fit of the rest (the smallest groups, spice first kept) is folded into ONE plate that says "+N". The groups of
// a cell with two or more places sit on a ring round their common centre; a lone place sits where it is.
// Returns { marks, markers }: the groups to draw (the folded plates are { fold: true, kk: "fold", n, sp, kinds, x, y }).
export function layoutCells(groups, { cap = CELL_CAP, exempt = () => false, priority = () => 1 } = {}) {
  const byCell = new Map();
  for (const g of groups) {
    const list = byCell.get(g.cell);
    if (list) list.push(g); else byCell.set(g.cell, [g]);
  }
  const marks = [];
  for (const list of byCell.values()) {
    const fixed = [];
    const regular = [];
    for (const g of list) (exempt(g.kk) ? fixed : regular).push(g);
    regular.sort((a, b) => priority(a.kk) - priority(b.kk) || b.n - a.n || (a.kk < b.kk ? -1 : a.kk > b.kk ? 1 : 0));
    const allowed = Math.max(2, cap - fixed.length);
    let fold = null;
    if (regular.length > allowed) {
      const rest = regular.splice(allowed - 1);
      let n = 0; let sp = 0; let x = 0; let y = 0;
      for (const g of rest) { n += g.n; sp += g.sp; x += g.x * g.n; y += g.y * g.n; }
      fold = { fold: true, kk: "fold", n, sp, kinds: rest.length, x: x / n, y: y / n, items: [], cell: rest[0].cell, slot: 0, slots: 1, mx: x / n, my: y / n };
    }
    const members = [...fixed, ...regular];
    const ring = members.filter((g) => g.n > 1);
    if (fold) ring.push(fold);
    ring.sort((a, b) => (a.fold ? 1 : b.fold ? -1 : a.kk < b.kk ? -1 : a.kk > b.kk ? 1 : 0));
    let mx = 0; let my = 0;
    for (const g of ring) { mx += g.x; my += g.y; }
    if (ring.length) { mx /= ring.length; my /= ring.length; }
    ring.forEach((g, slot) => { g.slot = slot; g.slots = ring.length; g.mx = ring.length > 1 ? mx : g.x; g.my = ring.length > 1 ? my : g.y; });
    for (const g of members) if (g.n === 1) { g.slot = 0; g.slots = 1; g.mx = g.x; g.my = g.y; }
    for (const g of members) marks.push(g);
    if (fold) marks.push(fold);
  }
  return { marks, markers: marks.length };
}

// A zoom step is identified by its cell width; the groups (and their layout) of a list are cached per step and dropped when the
// list or the filter changes.
export function createClusterCache(maxSteps = 6, layout = {}) {
  let list = null;
  let sig = "";
  const steps = new Map(); // cell -> { groups, marks, markers }
  return {
    get(items, signature, cell) {
      if (items !== list || signature !== sig) { list = items; sig = signature; steps.clear(); }
      if (!steps.has(cell)) {
        if (steps.size >= maxSteps) steps.delete(steps.keys().next().value);
        const groups = buildClusters(items, cell) || [];
        steps.set(cell, { groups, ...layoutCells(groups, layout) });
      }
      const entry = steps.get(cell);
      steps.delete(cell); steps.set(cell, entry); // the step in use is the last to be dropped
      return entry;
    },
    size: () => steps.size
  };
}

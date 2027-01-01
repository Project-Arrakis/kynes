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

// z is the zoom relative to the fitted view (1 = the whole map). `px` is the target width of a cell on screen; `dots` would mark a view
// so wide that the marks are plain dots. None is: every group keeps its picture at any zoom (it is the picture that says what it is).
export const LEVELS = Object.freeze([
  Object.freeze({ below: 0.6, px: 90, dots: false }),
  Object.freeze({ below: 1.5, px: 90, dots: false }),
  Object.freeze({ below: 2.5, px: 64, dots: false }),
  Object.freeze({ below: 4, px: 44, dots: false }),
  Object.freeze({ below: Infinity, px: 0, dots: false })
]);

// ---- picture sizes ------------------------------------------------------------------------------------------------------------------
// A group is drawn larger the more places it holds, so the rich fields stand out at any zoom, even fully zoomed out. One place (and any
// count below 2) is 1 times the base size; each doubling adds 0.12, up to SIZE_CAP, and the picture is never wider than a Large spice
// field (groupMaxPx): 20 px for one place, 22 for two, 25 for four, 27 for eight, 30 for sixteen, 32 for 32, 34 for 64, 36 from about 100 on.
export const SIZE_PER_OCTAVE = 0.12;
export const SIZE_CAP = 1.8;
export function groupScale(n) {
  return n > 1 ? Math.min(SIZE_CAP, 1 + SIZE_PER_OCTAVE * Math.log2(n)) : 1;
}

// A spice field is sized by its own size class, not by a count: Large 36 px, Medium 28, Small 20 (a flour sand field 26), at full scale.
// Zoomed out below the fitted view it shrinks to 60 percent at the least (fieldScale: clamp(0.45 + zoom, 0.6, 1)).
export const FIELD_PX = Object.freeze({ large: 36, medium: 28, small: 20, flour: 26 });
export const fieldScale = (z) => (Number.isFinite(z) ? Math.min(1, Math.max(0.6, 0.45 + z)) : 1);
// `sub` is the lower-case size class of the row ("large", "medium", "small", "flour"); a field of no known size is taken as Large, as its title says.
export const fieldClass = (sub) => (FIELD_PX[sub] ? sub : "large");
export const fieldPx = (sub, z = 1) => Math.round(FIELD_PX[fieldClass(sub)] * fieldScale(z));

// THE RULE: the picture of a group is never larger than a Large spice field is at that zoom, whatever its count or the skin. The cap is
// not a number of its own: it is fieldPx("large", z), so the two cannot drift apart (36 px at full scale, 22 px at the smallest).
export const groupMaxPx = (z = 1) => fieldPx("large", z);
// The picture of a group of `n` places when a single place is `size` px, at zoom `z` (relative to the fitted view).
export const groupPx = (size, n, z = 1) => Math.min(groupMaxPx(z), Math.round(size * groupScale(n)));
// Groups are told apart by kind. A spice field is never grouped (there are a few hundred, each a landmark of its own size class), so
// every one has a key of its own and is drawn where it is.
// A cave of the game's large size class (#124) is drawn LARGE_CAVE_PLUS px larger than an ordinary cave at the same zoom (a landmark gets 6). It has a group of its own, so
// a group is all large or all ordinary and one picture size fits it; the kind, the picture and the filter row are the same as for any cave.
export const LARGE_CAVE_PLUS = 8;
// A cave with ultra rare loot (#431) is drawn the same way.
export const bigCave = (item) => item?.cs === "cave-large" || item?.ul === true;
export const groupKey = (item) => {
  const kk = item.kk || item.cat || "";
  if (bigCave(item)) return `${kk}|large`;
  return item.group === "spice" && item.uid ? `${kk}|${item.uid}` : kk;
};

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

// A group stands on one of its own places, never between them (#513): `anchorOf` is that place. The cell is cut in four, again and again, and the
// part with the most places is followed until one place is left (of parts with as many, the first in a fixed order). The grids of the zoom steps are
// nested, so the place found for a cell is the place of one of the groups it splits into: from step to step a marker stays where it is or goes into a bigger one.
// Where it is depends on the places of the cell alone, not on their order or on what else is on the map. `items` has one place or more.
export function anchorOf(items, cell) {
  let list = items;
  for (let half = cell / 2; list.length > 1 && half >= 0.5; half /= 2) {
    const part = (i) => (Math.floor(i.x / half) & 1) * 2 + (Math.floor(i.y / half) & 1);
    let a = 0; let b = 0; let c = 0; // no array: this runs some ten times for each group
    for (let i = 0; i < list.length; i += 1) { const p = part(list[i]); if (p === 0) a += 1; else if (p === 1) b += 1; else if (p === 2) c += 1; }
    const d = list.length - a - b - c;
    const n = Math.max(a, b, c, d);
    if (n === list.length) continue;
    const most = n === a ? 0 : n === b ? 1 : n === c ? 2 : 3;
    list = list.filter((i) => part(i) === most);
  }
  return list[0];
}

// Sets pictures apart that lie on one another on the screen (#513). `marks` are { sx, sy, px } (the middle and the width of a picture), the one that stays
// first; `placed` are others that stay. Two that are nearer than half a picture are brought to half a picture apart: the later one gives way, straight away
// from the other where that is enough, else to the first free side, or the freest in a crowd, by half its own width at the most. Where there is room nothing moves. Changes sx and sy.
// Nothing depends on where the view is when the coordinates do not: give them with one fixed origin.
const TURNS = [0, 2, -2, 4, -4, 6, 1, -1, 3, -3, 5, -5].map((k) => (k * Math.PI) / 6);
export function setApart(marks, placed = []) {
  const grid = new Map();
  const SIDE = 48; // more than the reach of the largest picture
  const put = (m) => { const key = Math.floor(m.sx / SIDE) * 65536 + Math.floor(m.sy / SIDE); const at = grid.get(key); if (at) at.push(m); else grid.set(key, [m]); };
  for (const m of placed) put(m);
  for (const m of marks) {
    const gx = Math.floor(m.sx / SIDE); const gy = Math.floor(m.sy / SIDE);
    const near = [];
    for (let i = gx - 1; i <= gx + 1; i += 1) for (let j = gy - 1; j <= gy + 1; j += 1) near.push(...(grid.get(i * 65536 + j) || []));
    // the room left to the nearest other, below zero when one is covered
    const room = (x, y) => { let least = Infinity; for (const o of near) least = Math.min(least, Math.hypot(x - o.sx, y - o.sy) - (o.px + m.px) / 4); return least; };
    let best = near.length ? room(m.sx, m.sy) : 0;
    if (best < 0) {
      const { sx, sy } = m;
      const over = near.reduce((a, o) => (Math.hypot(sx - o.sx, sy - o.sy) < Math.hypot(sx - a.sx, sy - a.sy) ? o : a));
      const d = Math.hypot(sx - over.sx, sy - over.sy);
      const away = d > 0.01 ? Math.atan2(sy - over.sy, sx - over.sx) : -Math.PI / 4;
      const most = m.px / 2;
      const go = (a, r) => { const x = sx + Math.cos(a) * r; const y = sy + Math.sin(a) * r; const left = room(x, y); if (left > best + 0.01) { best = left; m.sx = x; m.sy = y; } };
      go(away, Math.min(most, (over.px + m.px) / 4 - d));
      for (const r of [most, most / 2]) for (const turn of TURNS) { if (best >= -0.5) break; go(away + turn, r); }
    }
    put(m);
  }
}

// The mark the page keeps for a drawn group (what a hover card, a click and the keyboard stepper read). `sub` is the size of a spice group.
export function groupMark(g) {
  const first = g.items[0];
  return { cluster: true, kk: g.kk, n: g.shown ?? g.n, sp: g.sp, sub: g.sub || "", big: !!g.big, label: first.kindLabel || first.title, group: first.group, items: g.items };
}

// items: anything with x, y (world units) and a kind key `kk`. Returns the groups: { kk, n, sp (how many are spent), at, x, y, items, cell }.
// `at` is the place the group stands on and (x, y) where that is. With cell 0 there is no grouping and null is returned. Coordinates that are not
// numbers are skipped (the server never sends one; a bad row must not poison a whole cell).
export function buildClusters(items, cell) {
  if (!(cell > 0)) return null;
  const byKind = new Map(); // kk -> Map(cell key -> group)
  const inv = 1 / cell;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const kk = item.kk || item.cat || "";
    const gk = groupKey(item);
    const cx = Math.floor(item.x * inv);
    const cy = Math.floor(item.y * inv);
    let cells = byKind.get(gk);
    if (!cells) byKind.set(gk, (cells = new Map()));
    const key = cx * 4194304 + cy; // cx, cy are whole numbers well inside +-2,000,000, so this is unique
    let g = cells.get(key);
    if (!g) cells.set(key, (g = { kk, gk, sub: item.group === "spice" ? item.sub || "" : "", big: bigCave(item), n: 0, sp: 0, at: null, x: 0, y: 0, items: [], cell: key, fold: false }));
    g.n += 1; g.items.push(item);
    if (item.spent) g.sp += 1;
  }
  const groups = [];
  for (const cells of byKind.values()) {
    for (const g of cells.values()) { g.at = anchorOf(g.items, cell); g.x = g.at.x; g.y = g.at.y; groups.push(g); }
  }
  return groups;
}

// How many markers one cell may show, and how many the view may show before the cell grows.
export const CELL_CAP = 6;
export const MAX_MARKERS = 350;

// Decides what each cell shows. At most `cap` markers per cell: dangers and landmarks (`exempt(kk)`) always keep their own marker,
// and so does every kind `own(kk)` names (the resources): such a kind is never folded away by the others, and it takes no room from them,
// so the markers of one resource are the same whichever other resources are switched on (the cell holds one group per kind anyway),
// and what does not fit of the rest (the smallest groups, spice first kept) is folded into ONE plate that says "+N". The plate stands where the
// largest group it holds would stand.
// Returns { marks, markers }: the groups to draw (the folded plates are { fold: true, kk: "fold", n, sp, kinds, x, y }), each with its `rank` for inOrder().
const cmpKey = (a, b) => { const x = `${a.kk}|${a.sub}|${a.big ? 1 : 0}`; const y = `${b.kk}|${b.sub}|${b.big ? 1 : 0}`; return x < y ? -1 : x > y ? 1 : 0; };
export function layoutCells(groups, { cap = CELL_CAP, exempt = () => false, own = () => false, priority = () => 1 } = {}) {
  const byCell = new Map();
  for (const g of groups) {
    const list = byCell.get(g.cell);
    if (list) list.push(g); else byCell.set(g.cell, [g]);
  }
  const marks = [];
  for (const list of byCell.values()) {
    const fixed = [];
    const regular = [];
    const owned = [];
    for (const g of list) (own(g.kk) ? owned : exempt(g.kk) ? fixed : regular).push(g);
    regular.sort((a, b) => priority(a.kk) - priority(b.kk) || b.n - a.n || cmpKey(a, b));
    const allowed = Math.max(2, cap - fixed.length);
    let fold = null;
    if (regular.length > allowed) {
      const rest = regular.splice(allowed - 1);
      let n = 0; let sp = 0;
      let top = rest[0];
      for (const g of rest) { n += g.n; sp += g.sp; if (g.n > top.n) top = g; }
      // the plate wears the picture of the largest kind it holds, so it never stands for nothing
      fold = { fold: true, kk: "fold", gk: "fold", n, sp, kinds: rest.length, topGk: top.gk, topKk: top.kk, topN: top.n, topItem: top.items[0] || null, at: top.at, x: top.x, y: top.y, items: [], cell: rest[0].cell };
    }
    for (const g of fixed) { g.rank = 0; marks.push(g); }
    for (const g of regular) { g.rank = 1; marks.push(g); }
    for (const g of owned) { g.rank = 2; marks.push(g); }
    if (fold) { fold.rank = 3; marks.push(fold); }
  }
  return { marks, markers: marks.length };
}

// The order in which groups keep their place when two pictures lie on one another (setApart): dangers and landmarks, the other places, the `own` kinds, the plates.
// Only what is drawn is put in order: a map has thousands of groups, a view a few hundred.
export const inOrder = (marks) => marks.sort((a, b) => a.rank - b.rank || (a.gk === b.gk ? a.x - b.x || a.y - b.y : a.gk < b.gk ? -1 : 1));

// How many markers layoutCells would give at this cell width, counted without building the groups: one pass, no group objects, so the
// view can decide how coarse a cell it needs before it pays for building one.
function tally(items, cell, exempt, own = () => false) {
  const inv = 1 / cell;
  const kinds = new Map(); // kk -> { keys: Set of cell keys, slot: 0 for dangers and landmarks }
  const cells = new Map(); // cell key -> [dangers and landmarks, the rest, owned kinds]
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
    const kk = item.kk || item.cat || "";
    const gk = groupKey(item);
    let k = kinds.get(gk);
    if (!k) kinds.set(gk, (k = { keys: new Set(), slot: own(kk) ? 2 : exempt(kk) ? 0 : 1 }));
    const key = Math.floor(item.x * inv) * 4194304 + Math.floor(item.y * inv);
    if (k.keys.has(key)) continue;
    k.keys.add(key);
    let c = cells.get(key);
    if (!c) cells.set(key, (c = [0, 0, 0]));
    c[k.slot] += 1;
  }
  return cells;
}

export function countMarkers(items, cell, { cap = CELL_CAP, exempt = () => false, own = () => false } = {}) {
  let n = 0;
  for (const [fixed, regular, owned] of tally(items, cell, exempt, own).values()) n += fixed + owned + Math.min(regular, Math.max(2, cap - fixed));
  return n;
}

// What a cell width costs of the marker budget (MAX_MARKERS): only the markers that can be made coarser. The fixed ones (dangers,
// landmarks, spice fields: they are never grouped or folded, so a wider cell does not shrink them) are not counted, and neither do
// they take room from the others here, so a map with hundreds of spice fields settles on the same cell width as one with none.
// The `own` kinds (resources) are counted, one marker per kind and cell, because they are never folded: the cell must be wide enough for them.
export function countBudget(items, cell, { cap = CELL_CAP, exempt = () => false, own = () => false } = {}) {
  let n = 0;
  for (const [, regular, owned] of tally(items, cell, exempt, own).values()) n += Math.min(regular, cap) + owned;
  return n;
}

// The groups of a list are cached per zoom step (a step is identified by its cell width) and dropped when the list or the filter
// changes. The view asks markers(...) for the cell widths it is considering (cheap, remembered) and builds only the one it settles on.
// CLUSTER_STEPS covers the zoom range: the four levels reach about three octaves of cell width, a crowded view grows the cell by up to
// three more, and the finest forced cell is one more; an oscillation across one step needs two.
export const CLUSTER_STEPS = 8;
export function createClusterCache(maxSteps = CLUSTER_STEPS, layout = {}) {
  let list = null;
  let sig = "";
  const steps = new Map(); // cell -> { groups, marks, markers }
  const counted = new Map(); // cell -> markers
  const sync = (items, signature) => { if (items !== list || signature !== sig) { list = items; sig = signature; steps.clear(); counted.clear(); } };
  // The budget is asked of its own list (the places in view plus every resource, switched on or not: see render.js), remembered apart from the groups.
  // Two lists are asked of it (the resources, and the fixed places on their own grid), so each list keeps its own widths.
  const budgetOf = new Map(); // list -> { sig, cells: Map(cell -> markers) }
  const own = layout.own || (() => false);
  // The groups of all the fixed places, switched on or not (kynes#407): which of two gives way is settled among all of them, so a row switched off
  // or on moves no other marker. Remembered per grid width until the list of all places changes.
  let seatList = null;
  const seatSteps = new Map(); // cell -> { marks, by: Map("cell|group" -> group) }
  const seatsAt = (all, cell) => {
    if (all !== seatList) { seatList = all; seatSteps.clear(); }
    let seats = seatSteps.get(cell);
    if (!seats) {
      if (seatSteps.size >= maxSteps) seatSteps.clear();
      const { marks } = layoutCells(buildClusters(all.filter((i) => !own(i.kk || i.cat || "")), cell) || [], { ...layout, cap: Infinity });
      seatSteps.set(cell, (seats = { marks, by: new Map(marks.map((g) => [`${g.cell}|${g.gk}`, g])) }));
    }
    return seats;
  };
  return {
    // `fixedCell` (default: the same as `cell`) is the width for everything that is not an owned kind: the fixed places (dangers, landmarks,
    // spice fields) and the rest sit on a grid of their own, so how many resource rows a map has never moves them (issue 232).
    // `all` (optional): every fixed place, switched on or not. The answer then has their groups as `seats`, and a group that is the same one of them as its `seat`.
    get(items, signature, cell, fixedCell = cell, all = null) {
      sync(items, signature);
      const step = fixedCell === cell ? cell : `${cell}|${fixedCell}`;
      if (!steps.has(step)) {
        if (steps.size >= maxSteps) steps.delete(steps.keys().next().value);
        if (fixedCell === cell) {
          const groups = buildClusters(items, cell) || [];
          steps.set(step, { groups, ...layoutCells(groups, layout) });
        } else {
          const owned = items.filter((i) => own(i.kk || i.cat || ""));
          const rest = items.filter((i) => !own(i.kk || i.cat || ""));
          const a = buildClusters(owned, cell) || [];
          const b = buildClusters(rest, fixedCell) || [];
          const la = layoutCells(a, layout);
          const lb = layoutCells(b, layout);
          steps.set(step, { groups: [...a, ...b], marks: [...lb.marks, ...la.marks], markers: la.markers + lb.markers });
        }
        if (all) {
          const entry = steps.get(step);
          const { marks, by } = seatsAt(all, fixedCell);
          entry.seats = marks;
          for (const g of entry.marks) { const seat = own(g.kk) || g.fold ? null : by.get(`${g.cell}|${g.gk}`); g.seat = seat && seat.x === g.x && seat.y === g.y ? seat : null; }
        }
      }
      const entry = steps.get(step);
      steps.delete(step); steps.set(step, entry); // the step in use is the last to be dropped
      return entry;
    },
    markers(items, signature, cell) {
      sync(items, signature);
      const built = steps.get(cell);
      if (built) return built.markers;
      let n = counted.get(cell);
      if (n === undefined) {
        if (counted.size >= 32) counted.clear();
        counted.set(cell, (n = countMarkers(items, cell, layout)));
      }
      return n;
    },
    // the markers of this cell width that count against the budget (see countBudget), remembered
    budget(items, signature, cell) {
      let b = budgetOf.get(items);
      if (!b || b.sig !== signature) {
        if (!b && budgetOf.size >= 4) budgetOf.clear();
        budgetOf.set(items, (b = { sig: signature, cells: new Map() }));
      }
      let n = b.cells.get(cell);
      if (n === undefined) {
        if (b.cells.size >= 32) b.cells.clear();
        b.cells.set(cell, (n = countBudget(items, cell, layout)));
      }
      return n;
    },
    size: () => steps.size
  };
}

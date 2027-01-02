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
// The same widths before they are rounded, for how far an icon gives way (offsetOf): the icon grows by whole pixels while the map is zoomed, its place must not jump by them.
export const fieldWidth = (sub, z = 1) => FIELD_PX[fieldClass(sub)] * fieldScale(z);
export const groupWidth = (size, n, z = 1) => Math.min(fieldWidth("large", z), size * groupScale(n));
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
export function anchorOf(items) {
  room(items.length);
  for (let i = 0; i < items.length; i += 1) { ix[i] = Math.floor(items[i].x * 2); iy[i] = Math.floor(items[i].y * 2); ids[i] = i; }
  return items[anchorAmong(items.length)];
}
// The same for the first n numbers in `ids`, each a place at (ix, iy) in half units; the answer is one of the numbers. Arrays of numbers that are kept: every place
// of a map goes through here each time the groups are built.
let ix = new Int32Array(0); let iy = new Int32Array(0); let ids = new Int32Array(0); let after = new Int32Array(0);
function room(n) { if (ix.length < n) [ix, iy, ids, after] = [0, 0, 0, 0].map(() => new Int32Array(n * 2)); }
function anchorAmong(count) {
  let n = count;
  while (n > 1) {
    // the widest cut that parts them is the highest bit in which two of the coordinates differ. The cuts above it part nothing.
    const x0 = ix[ids[0]]; const y0 = iy[ids[0]];
    let differ = 0;
    for (let i = 1; i < n; i += 1) differ |= (ix[ids[i]] ^ x0) | (iy[ids[i]] ^ y0);
    if (!differ) break;
    const bit = 31 - Math.clz32(differ);
    let a = 0; let b = 0; let c = 0;
    for (let i = 0; i < n; i += 1) { const p = ((ix[ids[i]] >> bit) & 1) * 2 + ((iy[ids[i]] >> bit) & 1); if (p === 0) a += 1; else if (p === 1) b += 1; else if (p === 2) c += 1; }
    const top = Math.max(a, b, c, n - a - b - c);
    const most = top === a ? 0 : top === b ? 1 : top === c ? 2 : 3;
    let to = 0;
    for (let i = 0; i < n; i += 1) { const id = ids[i]; if (((ix[id] >> bit) & 1) * 2 + ((iy[id] >> bit) & 1) === most) ids[to++] = id; }
    n = to;
  }
  return ids[0];
}

// Of two icons that lie on one another on the screen the later one gives way (#513), by half its own width at the most. Which way follows from where the places are in the
// world and from their order, and never from the zoom, the grid or the view. How far goes evenly to nothing as the zoom moves the two places apart. So an icon does not
// hop while the map is zoomed, and it can take another side only when a group beside it splits or merges. In a dense crowd some icons still lie partly on one another:
// that is better than icons that change sides.
const TURNS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((k) => [Math.cos((k * Math.PI) / 6), Math.sin((k * Math.PI) / 6)]);
const RINGS = [1, 0.5]; // all the way out, or where that is taken, half of it
const CROWD = 16; // an icon looks at so many others, the nearest: in a pile of hundreds the rest change nothing
const REACH = 0.5; // in cells: icons further apart than this hardly ever touch
// `marks` are { x, y } in the world, those that stay first in order; `placed` are others that stay. Each mark gets `over`, the ones it gives way to (null: none is near),
// and `way`, a direction (half as long on the inner ring), when offsetOf first asks for it: a map has thousands of groups and a view a few hundred. What it gets does not depend on what was asked before.
// `least` is about half an icon, in the world, at the nearest zoom at which there are groups: places nearer than that touch at every zoom, so they are parted together.
export function giveWays(marks, cell, placed = [], least = 1) {
  const reach = REACH * cell; const side = 2 * reach;
  const grid = new Map(); // square -> the marks in it, each with its number: -1 for one that stays
  const put = (m, nth) => { const key = Math.floor(m.x / side) * 4194304 + Math.floor(m.y / side); const at = grid.get(key); if (at) at.push(m, nth); else grid.set(key, [m, nth]); };
  for (const m of placed) put(m, -1);
  for (let i = 0; i < marks.length; i += 1) { const m = marks[i]; m.over = undefined; m.way = null; m.settle = settle; m.nth = i; put(m, i); }
  const near = new Array(CROWD); const nd = new Float64Array(CROWD); const nx = new Float64Array(CROWD); const ny = new Float64Array(CROWD);
  // The nearest that stay before it, in order of distance.
  function look(m) {
    const gx = Math.round(m.x / side); const gy = Math.round(m.y / side); // the corner next to it: the four squares round it hold all that is in reach
    let n = 0;
    for (let i = gx - 1; i <= gx; i += 1) {
      for (let j = gy - 1; j <= gy; j += 1) {
        const at = grid.get(i * 4194304 + j);
        if (!at) continue;
        for (let k = 0; k < at.length; k += 2) {
          const o = at[k];
          if (at[k + 1] >= m.nth) break; // in order
          const dx = m.x - o.x; const dy = m.y - o.y; const d = dx * dx + dy * dy;
          if (d >= reach * reach || (n === CROWD && d >= nd[n - 1])) continue;
          let to = n < CROWD ? n++ : n - 1;
          for (; to > 0 && nd[to - 1] > d; to -= 1) { near[to] = near[to - 1]; nd[to] = nd[to - 1]; }
          near[to] = o; nd[to] = d;
        }
      }
    }
    m.over = n ? near.slice(0, n) : null;
  }
  // Looked at from where half an icon is twice as wide as the nearest place is away: there it is at its full distance.
  const apart = (m, o) => Math.hypot(m.x - o.x, m.y - o.y);
  function turn(m) {
    const { over } = m; const n = over.length;
    const half = Math.max(least, 2 * apart(m, over[0]));
    for (let k = 0; k < n; k += 1) { // where the others are then
      const o = over[k];
      const far = o.over ? half * shareOf(apart(o, o.over[0]), half) : 0;
      nx[k] = far ? o.x + o.way[0] * far : o.x; ny[k] = far ? o.y + o.way[1] * far : o.y;
    }
    const o = over[0]; const d = apart(m, o);
    const [ax, ay] = d > 1 ? [(m.x - o.x) / d, (m.y - o.y) / d] : [Math.SQRT1_2, -Math.SQRT1_2]; // straight away from the nearest
    let best = -1;
    for (const ring of RINGS) {
      for (const [cos, sin] of TURNS) {
        if (best >= half * 0.95) return;
        const wx = (ax * cos - ay * sin) * ring; const wy = (ax * sin + ay * cos) * ring;
        let free = Infinity;
        for (let k = 0; k < n; k += 1) { const x = m.x + wx * half - nx[k]; const y = m.y + wy * half - ny[k]; free = Math.min(free, x * x + y * y); }
        free = Math.sqrt(free);
        if (free > best + half * 0.01) { best = free; m.way = [wx, wy]; }
      }
    }
  }
  // Those it gives way to are settled first, and those they give way to: no call in a call, as a long row of icons is a long chain.
  function settle(mark) {
    const chain = [];
    const open = [mark];
    while (open.length) {
      const m = open.pop();
      if (m.over !== undefined) continue;
      look(m);
      if (!m.over) continue;
      chain.push(m);
      for (const o of m.over) { if (o.over !== undefined || !o.settle) continue; if (o.settle === settle) open.push(o); else o.settle(o); }
    }
    chain.sort((a, b) => a.nth - b.nth).forEach(turn);
  }
}
// How much of the way: nothing when two places are half an icon apart, all of it from half of that on.
const shareOf = (d, half) => Math.max(0, Math.min(1, 2 * (1 - d / half)));
// How far a mark gives way at this zoom, in pixels: [x, y]. `px(mark)` is the width of an icon.
const NONE = Object.freeze([0, 0]);
export function offsetOf(m, zoom, px) {
  if (m.over === undefined && m.settle) m.settle(m);
  if (!m.over) return NONE;
  const own = px(m);
  let far = 0;
  for (const o of m.over) {
    const half = (px(o) + own) / 4;
    const d = Math.hypot(m.x - o.x, m.y - o.y) * zoom;
    if (d < half) far = Math.max(far, Math.min(own / 2, half * shareOf(d, half)));
  }
  return far > 0 ? [m.way[0] * far, m.way[1] * far] : NONE;
}

// The mark the page keeps for a drawn group (what a hover card, a click and the keyboard stepper read). `sub` is the size of a spice group.
export function groupMark(g) {
  const first = g.items[0];
  return { cluster: true, kk: g.kk, n: g.shown ?? g.n, sp: g.sp, sub: g.sub || "", big: !!g.big, label: first.kindLabel || first.title, group: first.group, items: g.items };
}

// The middle of the places a drawn group holds, where a click takes the map (#513): the group itself stands on one of them, which can be at the edge.
export function middleOf(mark) {
  let l = Infinity; let r = -Infinity; let t = Infinity; let b = -Infinity;
  for (const g of mark.of?.parts || [mark.of || mark]) for (const i of g.items || []) { l = Math.min(l, i.x); r = Math.max(r, i.x); t = Math.min(t, i.y); b = Math.max(b, i.y); }
  return l > r ? [mark.x, mark.y] : [(l + r) / 2, (t + b) / 2];
}

// items: anything with x, y (world units) and a kind key `kk`. Returns the groups: { kk, n, sp (how many are spent), at, x, y, items, cell }.
// `at` is the place the group stands on and (x, y) where that is. With cell 0 there is no grouping and null is returned. Coordinates that are not
// numbers are skipped (the server never sends one; a bad row must not poison a whole cell).
export function buildClusters(items, cell) {
  if (!(cell > 0)) return null;
  const byKind = new Map(); // kk -> Map(cell key -> group)
  room(items.length);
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
    if (!g) cells.set(key, (g = { kk, gk, sub: item.group === "spice" ? item.sub || "" : "", big: bigCave(item), n: 0, sp: 0, at: null, x: 0, y: 0, items: [], cell: key, fold: false, last: -1 }));
    ix[i] = Math.floor(item.x * 2); iy[i] = Math.floor(item.y * 2); after[i] = g.last; g.last = i; // the places of a group as a chain of numbers, for anchorAmong
    g.n += 1; g.items.push(item);
    if (item.spent) g.sp += 1;
  }
  const groups = [];
  for (const cells of byKind.values()) {
    for (const g of cells.values()) { let n = 0; for (let i = g.last; i >= 0; i = after[i]) ids[n++] = i; g.at = items[anchorAmong(n)]; g.x = g.at.x; g.y = g.at.y; groups.push(g); }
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
      fold = { fold: true, kk: "fold", gk: "fold", n, sp, kinds: rest.length, topGk: top.gk, topKk: top.kk, topN: top.n, topItem: top.items[0] || null, at: top.at, x: top.x, y: top.y, items: [], parts: rest, cell: rest[0].cell };
    }
    for (const g of fixed) { g.rank = 0; marks.push(g); }
    for (const g of regular) { g.rank = 1; marks.push(g); }
    for (const g of owned) { g.rank = 2; marks.push(g); }
    if (fold) { fold.rank = 3; marks.push(fold); }
  }
  return { marks, markers: marks.length };
}

// The order in which groups keep their place when two pictures lie on one another (giveWays): dangers and landmarks, the other places, the `own` kinds, the plates.
// Only what is drawn is put in order: a map has thousands of groups, a view a few hundred.
export function inOrder(marks) {
  const kinds = new Map([...new Set(marks.map((g) => g.gk))].sort().map((gk, i) => [gk, i])); // the names are compared once, not for each pair
  for (const g of marks) g.turn = g.rank * 65536 + kinds.get(g.gk);
  return marks.sort((a, b) => a.turn - b.turn || a.x - b.x || a.y - b.y);
}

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
  let halves = null; // the list in two: the `own` kinds and the rest
  const steps = new Map(); // cell -> { groups, marks, markers }
  const counted = new Map(); // cell -> markers
  const sync = (items, signature) => { if (items !== list || signature !== sig) { list = items; sig = signature; halves = null; steps.clear(); counted.clear(); } };
  // The budget is asked of its own list (the places in view plus every resource, switched on or not: see render.js), remembered apart from the groups.
  // Two lists are asked of it (the resources, and the fixed places on their own grid), so each list keeps its own widths.
  const budgetOf = new Map(); // list -> { sig, cells: Map(cell -> markers) }
  const own = layout.own || (() => false);
  // The groups of all the fixed places, switched on or not (kynes#407): which of two gives way is settled among all of them, so a row switched off
  // or on moves no other marker. Remembered per grid width until the list of all places changes.
  let seatList = null;
  const seatSteps = new Map(); // cell -> { marks, by: Map("cell|group" -> group) }
  const seatsAt = (all, cell, least) => {
    if (all !== seatList) { seatList = all; seatSteps.clear(); }
    let seats = seatSteps.get(cell);
    if (!seats) {
      if (seatSteps.size >= maxSteps) seatSteps.clear();
      const { marks } = layoutCells(buildClusters(all.filter((i) => !own(i.kk || i.cat || "")), cell) || [], { ...layout, cap: Infinity });
      const { moves = () => true, base = () => false } = layout; // what never gives way: a spice field, which nothing here heeds as it comes and goes, and a member's base
      giveWays(inOrder(marks.filter((g) => moves(g.kk) && !base(g.kk))), cell, marks.filter((g) => base(g.kk)), least);
      seatSteps.set(cell, (seats = { marks, by: new Map(marks.map((g) => [`${g.cell}|${g.gk}`, g])) }));
    }
    return seats;
  };
  return {
    // `fixedCell` (default: the same as `cell`) is the width for everything that is not an owned kind: the fixed places (dangers, landmarks,
    // spice fields) and the rest sit on a grid of their own, so how many resource rows a map has never moves them (issue 232).
    // `all` (optional): every fixed place, switched on or not. A group that is the same one of theirs then has it as its `seat`.
    // `least` is for giveWays and is one number for a map: it is not part of what the groups are remembered by.
    get(items, signature, cell, fixedCell = cell, all = null, least = 1) {
      sync(items, signature);
      const step = fixedCell === cell ? cell : `${cell}|${fixedCell}`;
      if (!steps.has(step)) {
        if (steps.size >= maxSteps) steps.delete(steps.keys().next().value);
        if (fixedCell === cell) {
          const groups = buildClusters(items, cell) || [];
          steps.set(step, { groups, ...layoutCells(groups, layout) });
        } else {
          if (!halves) { halves = [[], []]; for (const i of items) halves[own(i.kk || i.cat || "") ? 0 : 1].push(i); } // once for a list, not for each step
          const [owned, rest] = halves;
          const a = buildClusters(owned, cell) || [];
          const b = buildClusters(rest, fixedCell) || [];
          const la = layoutCells(a, layout);
          const lb = layoutCells(b, layout);
          steps.set(step, { groups: [...a, ...b], marks: [...lb.marks, ...la.marks], markers: la.markers + lb.markers });
        }
        if (all) {
          const entry = steps.get(step);
          const { by } = seatsAt(all, fixedCell, least);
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

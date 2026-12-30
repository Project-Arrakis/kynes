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

// Where the groups of a ring sit around their common centre, in screen pixels: one stays where it is, two or more are laid out on a
// circle so their pictures do not cover each other. `gap` is the room each one needs; `maxR` keeps the ring inside its cell (the
// pictures then overlap a little rather than spill into the next cell).
// Where, round its true place, the picture of a crowded resource kind is seated: a fixed spot per kind (its index among the resource kinds), on one of
// three rings, so two kinds that share a cell are never on the same pixel. Pure; px is the size of a marker.
export const NUDGE_SLOTS = 21;
export function nudgeOffset(index, px) {
  const slot = ((index % NUDGE_SLOTS) + NUDGE_SLOTS) % NUDGE_SLOTS;
  const ring = slot % 3;
  const a = (Math.floor(slot / 3) / 7) * Math.PI * 2 + ring * 0.45 - Math.PI / 2;
  const r = px * (0.42 + 0.32 * ring);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

export function fanOffset(slot, slots, gap = 22, maxR = Infinity) {
  if (slots <= 1) return [0, 0];
  const r = Math.min(maxR, Math.max(gap / 2, gap / 2 / Math.sin(Math.PI / slots)));
  const a = (slot / slots) * Math.PI * 2 - Math.PI / 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// items: anything with x, y (world units) and a kind key `kk`. Returns the groups: { kk, n, sp (how many are spent), x, y, items, cell }.
// (x, y) is the mean place of the members. With cell 0 there is no grouping and null is returned. Coordinates that are not
// numbers are skipped (the server never sends one; a bad row must not poison a whole cell).
// The mark the page keeps for a drawn group (what a hover card, a click and the keyboard stepper read). `sub` is the size of a spice group.
export function groupMark(g) {
  const first = g.items[0];
  return { cluster: true, kk: g.kk, n: g.shown ?? g.n, sp: g.sp, sub: g.sub || "", big: !!g.big, label: first.kindLabel || first.title, group: first.group, items: g.items };
}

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
    if (!g) cells.set(key, (g = { kk, gk, sub: item.group === "spice" ? item.sub || "" : "", big: bigCave(item), n: 0, sp: 0, x: 0, y: 0, items: [], cell: key, slot: 0, slots: 1, mx: 0, my: 0, fold: false }));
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
export const CELL_CAP = 6;
export const MAX_MARKERS = 350;

// Decides what each cell shows. At most `cap` markers per cell: dangers and landmarks (`exempt(kk)`) always keep their own marker,
// and so does every kind `own(kk)` names (the resources): such a kind is never folded away by the others, and it takes no room from them,
// so the markers of one resource are the same whichever other resources are switched on (the cell holds one group per kind anyway),
// and what does not fit of the rest (the smallest groups, spice first kept) is folded into ONE plate that says "+N". The groups of
// a cell with two or more places sit on a ring round their common centre; a lone place sits where it is.
// Returns { marks, markers }: the groups to draw (the folded plates are { fold: true, kk: "fold", n, sp, kinds, x, y }).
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
      let n = 0; let sp = 0; let x = 0; let y = 0;
      let top = rest[0];
      for (const g of rest) { n += g.n; sp += g.sp; x += g.x * g.n; y += g.y * g.n; if (g.n > top.n) top = g; }
      // the plate wears the picture of the largest kind it holds, so it never stands for nothing
      fold = { fold: true, kk: "fold", n, sp, kinds: rest.length, topGk: top.gk, topKk: top.kk, topN: top.n, topItem: top.items[0] || null, x: x / n, y: y / n, items: [], cell: rest[0].cell, slot: 0, slots: 1, mx: x / n, my: y / n };
    }
    const members = [...fixed, ...owned, ...regular];
    // Two or more owned kinds in one cell would stand on one another: they are told apart on the screen (render.js seats each at its kind's own spot).
    for (const g of members) g.crowd = false;
    if (owned.length > 1) for (const g of owned) g.crowd = true;
    // An owned kind stands at its own centre, never on the ring: where its picture sits then depends on nothing but its own places.
    const ring = members.filter((g) => g.n > 1 && !own(g.kk));
    if (fold) ring.push(fold);
    ring.sort((a, b) => (a.fold ? 1 : b.fold ? -1 : cmpKey(a, b)));
    let mx = 0; let my = 0;
    for (const g of ring) { mx += g.x; my += g.y; }
    if (ring.length) { mx /= ring.length; my /= ring.length; }
    let ringN = 1; // the biggest group of the ring sets how far apart the pictures must sit
    for (const g of ring) if (!g.fold && g.n > ringN) ringN = g.n;
    ring.forEach((g, slot) => { g.slot = slot; g.slots = ring.length; g.ringN = ringN; g.mx = ring.length > 1 ? mx : g.x; g.my = ring.length > 1 ? my : g.y; });
    for (const g of members) if (g.n === 1 || own(g.kk)) { g.slot = 0; g.slots = 1; g.mx = g.x; g.my = g.y; }
    for (const g of members) marks.push(g);
    if (fold) marks.push(fold);
  }
  return { marks, markers: marks.length };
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
  const steps = new Map(); // cell -> { groups, marks, markers }
  const counted = new Map(); // cell -> markers
  const sync = (items, signature) => { if (items !== list || signature !== sig) { list = items; sig = signature; steps.clear(); counted.clear(); } };
  // The budget is asked of its own list (the places in view plus every resource, switched on or not: see render.js), remembered apart from the groups.
  // Two lists are asked of it (the resources, and the fixed places on their own grid), so each list keeps its own widths.
  const budgetOf = new Map(); // list -> { sig, cells: Map(cell -> markers) }
  const own = layout.own || (() => false);
  // Where each group of the fixed places stands with every row on (kynes#407): its ring is decided from all of them, so a row switched off
  // or on moves no other marker. Remembered per grid width until the list of all places changes.
  let seatList = null;
  const seatSteps = new Map(); // cell -> Map("cell|group" -> group)
  const seatsAt = (all, cell) => {
    if (all !== seatList) { seatList = all; seatSteps.clear(); }
    let seats = seatSteps.get(cell);
    if (!seats) {
      if (seatSteps.size >= maxSteps) seatSteps.clear();
      const { marks } = layoutCells(buildClusters(all.filter((i) => !own(i.kk || i.cat || "")), cell) || [], { ...layout, cap: Infinity });
      seatSteps.set(cell, (seats = new Map(marks.map((g) => [`${g.cell}|${g.gk}`, g]))));
    }
    return seats;
  };
  const takeSeats = (marks, seats) => {
    for (const g of marks) {
      // the "+N" plate takes the seat of the largest kind it holds: that kind draws no marker of its own, so the seat is free
      const seat = own(g.kk) || (!g.fold && g.n < 2) ? null : seats.get(`${g.cell}|${g.fold ? g.topGk : g.gk}`);
      if (seat) { g.slot = seat.slot; g.slots = seat.slots; g.ringN = seat.ringN; g.mx = seat.mx; g.my = seat.my; }
    }
  };
  return {
    // `fixedCell` (default: the same as `cell`) is the width for everything that is not an owned kind: the fixed places (dangers, landmarks,
    // spice fields) and the rest sit on a grid of their own, so how many resource rows a map has never moves them (issue 232).
    // `all` (optional): every fixed place, switched on or not; the rings are taken from it.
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
        if (all) takeSeats(steps.get(step).marks, seatsAt(all, fixedCell));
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

// gridRulers.js -- where the grid square names go (issue 50). Pure geometry, no canvas, no DOM: the renderer draws what this returns.
//
//   rulers   A to I down the left and 1 to 9 along the top, always, in a strip just outside the free area, so they lie over neither the
//            map's first row nor the Atlas. Zoomed in, the tab of every square still in view stays in the strip, centred on the visible
//            part of its square.
//   hover    the square under the pointer (or the last tap) gets a chip with its name, clamped into the free area.
//   names    a square carries its own name in its top left corner only when it is wide enough (NAMES_AT_PX), so the names never
//            crowd the marks and never repeat what the rulers say.
//
// `toScreen(x, y)` is the camera's, `area` the free area in screen pixels ({ l, t, r, b }); the strip is RULER_STRIP wide above and left of it.
export const RULER_STRIP = 22;
export const TAB = 20; // the height of a tab; a ruler tab is TAB wide
export const NAMES_AT_PX = 120; // a square is named in full from this many pixels wide
const CHAR = 8; // the width of one character of 12px bold type, rounded up

// r counts from the bottom row: A is the bottom row of the grid and I the top, as in the game.
export const rowLetter = (r) => String.fromCharCode(65 + r);
export const squareName = (r, c) => `${rowLetter(r)}${c + 1}`;
export const tabWidth = (text) => Math.max(30, text.length * CHAR + 12);

// A square's box in screen pixels. World +Y is down the page and the grid's yTop is its bottom edge.
function box(grid, toScreen, r, c) {
  const [l, b] = toScreen(grid.x0 + c * grid.cellX, grid.yTop - r * grid.cellY);
  const [rr, t] = toScreen(grid.x0 + (c + 1) * grid.cellX, grid.yTop - (r + 1) * grid.cellY);
  return { l: Math.min(l, rr), r: Math.max(l, rr), t: Math.min(t, b), b: Math.max(t, b) };
}
const visible = (bx, area) => ({ l: Math.max(bx.l, area.l), r: Math.min(bx.r, area.r), t: Math.max(bx.t, area.t), b: Math.min(bx.b, area.b) });

export function squareBox(grid, toScreen, r, c) { return box(grid, toScreen, r, c); }

// The square under a world point, or null outside the grid.
export function squareAt(grid, wx, wy) {
  const c = Math.floor((wx - grid.x0) / grid.cellX);
  const r = Math.floor((grid.yTop - wy) / grid.cellY);
  if (!(c >= 0 && c < grid.divisions && r >= 0 && r < grid.divisions)) return null;
  return { r, c, name: squareName(r, c) };
}

// The ruler tabs: columns left to right, rows top to bottom (I first). x, y are the tab's centre.
export function rulerTabs({ grid, toScreen, area }) {
  const cols = []; const rows = [];
  // A tab hugs the map's edge while the edge is inside the free area (a phone's map is as wide as the screen, not as tall: it would
  // otherwise float far above the map); once the edge is out of the area the tab rides the strip.
  const mapTop = box(grid, toScreen, grid.divisions - 1, 0).t; const mapLeft = box(grid, toScreen, 0, 0).l;
  const colY = Math.max(area.t - RULER_STRIP / 2, mapTop - 3 - TAB / 2);
  const rowX = Math.max(area.l - RULER_STRIP / 2, mapLeft - 3 - TAB / 2);
  for (let c = 0; c < grid.divisions; c += 1) {
    const bx = box(grid, toScreen, 0, c);
    const v = visible(bx, area);
    if (v.r - v.l >= TAB) cols.push({ text: String(c + 1), col: c, x: (v.l + v.r) / 2, y: colY });
  }
  for (let r = grid.divisions - 1; r >= 0; r -= 1) {
    const bx = box(grid, toScreen, r, 0);
    const v = visible(bx, area);
    if (v.b - v.t >= TAB) rows.push({ text: rowLetter(r), row: r, x: rowX, y: (v.t + v.b) / 2 });
  }
  return { cols, rows };
}

// The chip of the marked square: in the top left corner of its visible part, never outside the free area.
export function hoverTab({ grid, toScreen, area, sq }) {
  if (!sq) return null;
  const v = visible(box(grid, toScreen, sq.r, sq.c), area);
  if (v.r <= v.l || v.b <= v.t) return null;
  const w = tabWidth(sq.name);
  const left = Math.min(v.l + 1, Math.max(area.l, area.r - w));
  const top = Math.min(v.t + 1, Math.max(area.t, area.b - TAB));
  return { text: sq.name, w, x: left + w / 2, y: top + TAB / 2 };
}

// Every square's own name, at high zoom only: in the top left corner of the visible part of the square, when that part holds it.
export function squareNameTabs({ grid, toScreen, area }) {
  const [a] = toScreen(grid.x0, 0); const [b] = toScreen(grid.x0 + grid.cellX, 0);
  if (Math.abs(b - a) < NAMES_AT_PX) return [];
  const out = [];
  for (let r = 0; r < grid.divisions; r += 1) {
    for (let c = 0; c < grid.divisions; c += 1) {
      const text = squareName(r, c); const w = tabWidth(text);
      const v = visible(box(grid, toScreen, r, c), area);
      if (v.r - v.l < w + 2 || v.b - v.t < TAB + 2) continue;
      out.push({ text, w, x: v.l + 1 + w / 2, y: v.t + 1 + TAB / 2 });
    }
  }
  return out;
}

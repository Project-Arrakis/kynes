// gridLabels.js -- the Deep Desert's lettered grid as the reference map draws it (#130). Pure geometry, no canvas, no DOM: the renderer draws what this returns.
//
//   lines   ten vertical and ten horizontal lines, edge to edge of the grid, one weight (no heavier block lines).
//   names   each square named at its top left corner in plain text (no chip, no ruler, no marked square): letter then number, A the bottom
//           row and I the top, as in the game. The square under the pointer is only in the position readout, never on the map.
//
// Nothing here is a pointer target: the grid is drawn under the marks, and hover, click and touch (renderer.pick) look at the marks alone.
//
// `grid` is SECTOR_GRID, `toScreen(x, y)` the camera's.
export const NAME_MIN_PX = 11; // the reference map's floor; the one place the page's 12 px text floor is not used (decided by the maintainer: mirror the reference exactly)
export const NAME_MAX_PX = 30;
export const NAME_PER_CELL = 0.11; // the name's size is this share of a square's width

export const rowLetter = (r) => String.fromCharCode(65 + r);
export const squareName = (r, c) => `${rowLetter(r)}${c + 1}`;
// The size of a square's name for a square `cellPx` wide.
export const nameSize = (cellPx) => Math.max(NAME_MIN_PX, Math.min(NAME_MAX_PX, cellPx * NAME_PER_CELL));

const edges = (grid) => ({ west: grid.x0, east: grid.x0 + grid.divisions * grid.cellX, south: grid.yTop, north: grid.yTop - grid.divisions * grid.cellY });

// The grid's lines as screen segments [x1, y1, x2, y2].
export function sectorLines({ grid, toScreen }) {
  const { west, east, south, north } = edges(grid);
  const out = [];
  for (let i = 0; i <= grid.divisions; i += 1) {
    const [vx, vy1] = toScreen(west + i * grid.cellX, north); const [, vy2] = toScreen(west + i * grid.cellX, south);
    out.push([vx, vy1, vx, vy2]);
    const [hx1, hy] = toScreen(west, south - i * grid.cellY); const [hx2] = toScreen(east, south - i * grid.cellY);
    out.push([hx1, hy, hx2, hy]);
  }
  return out;
}

// The names of the squares that are (even partly) in a window `w` by `h`: { text, x, y, size }, x and y where the text's top left goes, just inside the square's
// top left corner. Top row first, left to right.
export function sectorNames({ grid, toScreen, w, h }) {
  const cellPx = Math.abs(toScreen(grid.x0 + grid.cellX, grid.yTop)[0] - toScreen(grid.x0, grid.yTop)[0]);
  const size = nameSize(cellPx);
  const out = [];
  for (let r = grid.divisions - 1; r >= 0; r -= 1) {
    for (let c = 0; c < grid.divisions; c += 1) {
      const [px, py] = toScreen(grid.x0 + c * grid.cellX, grid.yTop - (r + 1) * grid.cellY);
      if (px > w || py > h || px + cellPx < 0 || py + cellPx < 0) continue; // off the window (the reference map's test)
      out.push({ text: squareName(r, c), x: px + size * 0.3, y: py + size * 0.25, size });
    }
  }
  return out;
}

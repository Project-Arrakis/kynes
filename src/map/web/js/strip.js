// strip.js -- the words of the status bar under the map (#135): the Cursor, the Sector and the zoom percent. Pure functions, so a test can read them without a page.
import { sectorForWorldPoint } from "./place.js";
import { SIZE_LABEL } from "./kinds.js";

const MAX_KINDS = 8;

// The Cursor cell: the map square first (on a map that has one), then x and y in world units (centimetres), as the reference map writes them; a dash off the map.
export function cursorText(inside, sector, wx, wy) {
  if (!inside) return "—";
  const at = `${Math.round(wx)}, ${Math.round(wy)}`;
  return sector ? `${sector} · ${at}` : at;
}

// What is shown in each square: square -> (kind name -> number of shown places). `shown(item)` says whether the map draws the place now (its kind is on, the search matches).
// A spice field is counted under its size row, as the Atlas counts it.
export function sectorTally(items, shown) {
  const table = new Map();
  for (const item of items) {
    if (!shown(item)) continue;
    const square = sectorForWorldPoint(item.x, item.y);
    if (!square) continue;
    const name = SIZE_LABEL[item.sz] || item.kindLabel;
    if (!name) continue;
    let row = table.get(square);
    if (!row) table.set(square, (row = new Map()));
    row.set(name, (row.get(name) || 0) + 1);
  }
  return table;
}

// The Sector cell, as the reference map writes it: the square, then its kinds with their numbers, the most first (ties by name, so the line stays put between two moves),
// at most eight kinds and then "+N more"; "nothing shown" for an empty square; a dash off the grid.
export function sectorText(sector, table) {
  if (!sector) return "—";
  const row = table.get(sector);
  if (!row || !row.size) return `${sector}: nothing shown`;
  const kinds = [...row.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const named = kinds.slice(0, MAX_KINDS).map(([name, n]) => `${name} ${n}`);
  return `${sector}: ${named.join(" · ")}${kinds.length > MAX_KINDS ? ` · +${kinds.length - MAX_KINDS} more` : ""}`;
}

// The zoom cell: how far in the map is, as a percent of the view the Fit button gives (100% = the whole map in view). A dash while the map is not known yet.
export function zoomPercent(zoom, fitView) {
  if (!(Number.isFinite(zoom) && Number.isFinite(fitView) && zoom > 0 && fitView > 0)) return "—";
  return `${Math.round((zoom / fitView) * 100)}%`;
}

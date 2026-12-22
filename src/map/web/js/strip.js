// strip.js -- the words of the status bar under the map (#135): the Cursor, the Sector and the zoom percent. Pure functions, so a test can read them without a page.
import { sectorForWorldPoint } from "./place.js";
import { SIZE_LABEL } from "./kinds.js";

const MAX_KINDS = 8;

// A whole number with thousands separators, as the reference map writes its numbers (82,481).
const thousands = (v) => Math.round(v).toLocaleString("en-US");

// The Cursor cell: the map square first (on a map that has one), then x and y in world units (centimetres), as the reference map writes them; a dash off the map.
export function cursorText(inside, sector, wx, wy) {
  if (!inside) return "—";
  const at = `${thousands(wx)}, ${thousands(wy)}`;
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

// The zoom cell, as the reference map writes it: how large the map's picture is drawn, as a percent of its own size (screen pixels per picture pixel; 100% is one for one).
// `zoom` is screen pixels per world unit, `worldWidth` the world units the picture spans, `pictureWidth` its width in pixels. A dash while the map or its picture is not known.
export function zoomPercent(zoom, worldWidth, pictureWidth) {
  const ok = [zoom, worldWidth, pictureWidth].every((v) => Number.isFinite(v) && v > 0);
  return ok ? `${Math.round((zoom * worldWidth / pictureWidth) * 100)}%` : "—";
}

// place.js -- where things are, in words. Pure functions, no DOM: the server
// (feed validation) and the browser (cards, grid) share this one file.

// The Deep Desert's 9x9 lettered sector grid, measured in game (Console
// liveMapSectorGrid.ts). I is at the top, A at the bottom; world +Y is down.
const X0 = -1268450;
const Y_TOP = 1163467;
const CELL_X = 269650;
const CELL_Y = 269217;
export const SECTOR_GRID = Object.freeze({ x0: X0, yTop: Y_TOP, cellX: CELL_X, cellY: CELL_Y, divisions: 9 });

export function sectorForWorldPoint(x, y) {
  const column = Math.floor((x - X0) / CELL_X);
  const row = Math.floor((Y_TOP - y) / CELL_Y);
  if (!(column >= 0 && column < 9 && row >= 0 && row < 9)) return null;
  return `${String.fromCharCode(65 + row)}${column + 1}`;
}

// The id of a field keeps each coordinate in 20 bits and a sign bit, and the Console reads the place from the id, so a coordinate past +-1,048,575 comes out 2^20
// away from the true one (part of the Deep Desert is that far out). This is what the Console shows for a true coordinate.
const AXIS_HALF = 2 ** 20;
export function storedAxis(v) {
  if (Math.abs(v) < AXIS_HALF) return v;
  return v > 0 ? v - AXIS_HALF : v + AXIS_HALF;
}

const DIRECTIONS = [
  ["north-west", "north", "north-east"],
  ["west", "", "east"],
  ["south-west", "south", "south-east"]
];

// "the north-east of Hagga Basin". World +Y is south on the picture.
export function compassWord(map, x, y) {
  const u = (x - map.minX) / (map.maxX - map.minX);
  const v = (y - map.minY) / (map.maxY - map.minY);
  const col = Math.min(2, Math.max(0, Math.floor(u * 3)));
  const row = Math.min(2, Math.max(0, Math.floor(v * 3)));
  return DIRECTIONS[row][col];
}

export function metres(uu) {
  return uu / 100;
}

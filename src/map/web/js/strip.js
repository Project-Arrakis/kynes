// strip.js -- the words of the status bar under the map (#135): the Cursor. A pure function, so a test can read it without a page.

// The Cursor cell: the map square first (on a map that has one), then x and y in world units (centimetres), as the reference map writes them; a dash off the map.
export function cursorText(inside, sector, wx, wy) {
  if (!inside) return "—";
  const at = `${Math.round(wx)}, ${Math.round(wy)}`;
  return sector ? `${sector} · ${at}` : at;
}

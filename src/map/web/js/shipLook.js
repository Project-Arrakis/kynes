// shipLook.js -- how a live fallen ship is drawn round its picture, as the reference map draws it (#207). Pure: render.js asks it, the tests check it.
//
// The picture (the game's small-shipwreck glyph on the skin's disc) is the same in every state. Round it:
//   falling  a track ring and a down arrow under it; the ring fills from the top with the feed's fall progress `p` (a share of the
//            fall, never a time) when the feed sends one, and is an indeterminate sweep when it does not (no sweep at all under
//            reduced motion: a still arc would read as a share that was never measured);
//   waiting  a dashed ring (its fall has run and it has not landed);
//   landed   nothing: the picture alone;
//   any other state  nothing either: the ship is still drawn, it is just not told apart.

const TAU = Math.PI * 2;
export const SHIP_PX = 26; // the picture, in screen pixels
export const FALL_COLOUR = "#ff9a2e"; // the reference map's orange; in Thumper the skin's accent (amber means a danger there)
export const TRACK_COLOUR = "rgba(255, 255, 255, 0.35)";
const SWEEP = TAU / 4; // the indeterminate sweep: a quarter of the ring
const SWEEP_MS = 1600; // one turn

// A measured share: a number strictly between 0 and 1 (the contract never sends 0 or 1).
export const shareOf = (p) => (typeof p === "number" && Number.isFinite(p) && p > 0 && p < 1 ? p : null);

export function shipLook(st, { p = null, reduced = false, perf = 0, skin = "survey", accent = FALL_COLOUR } = {}) {
  const colour = String(skin).startsWith("thumper") ? accent : FALL_COLOUR;
  if (st === "falling") {
    const share = shareOf(p);
    let arc = null;
    if (share !== null) arc = { start: -Math.PI / 2, end: -Math.PI / 2 + share * TAU };
    else if (!reduced) { const start = ((perf % SWEEP_MS) / SWEEP_MS) * TAU - Math.PI / 2; arc = { start, end: start + SWEEP }; }
    return { ring: true, dashed: false, arrow: true, arc, alpha: 1, colour, track: TRACK_COLOUR };
  }
  if (st === "waiting") return { ring: true, dashed: true, arrow: false, arc: null, alpha: 0.85, colour, track: null };
  return { ring: false, dashed: false, arrow: false, arc: null, alpha: 1, colour, track: null };
}

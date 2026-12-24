// alerts.js -- the Alerts strip's one alert (pure: no page, no clock of its own): the soonest spice field about to erupt, said as the reference map says it:
// "Spice field in H4 erupts in 3 min", "Spice field in H4 erupting now". It is made from the rows of the Prescience card, so it never knows more than the card does:
// a field has a time only when the feed sent one, and a field without a time gives no alert (the card says "soon"; the strip says nothing).
// Not here, on purpose: any other alert. The reference map's others are about one player (a worm after them, a storm over them) or are not in the feed (a giant worm).
import { bubbleShort } from "./bubbling.js";

// rows: the rows of prescienceRows. cellOf(x, y): the map square of a point, or null where the map has no squares (then the words name none).
// Returns null, or { key, text, label, x, y }: text is the sentence, label is the same with what pressing does (the button's tooltip), x and y are where the field is.
export function fieldAlert(rows, cellOf = () => null) {
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.kind !== "spice" || !Number.isFinite(r.left) || !Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
    if (best === null || r.left < best.left) best = r;
  }
  if (best === null) return null;
  const cell = cellOf(best.x, best.y);
  const at = `Spice field${cell ? ` in ${cell}` : ""}`;
  const when = best.text ?? bubbleShort(best.left); // the words of the mark and the card (bubbling.js), so the strip reads the same as the mark
  const text = when === "now" ? `${at} erupting now` : `${at} erupts in ${when}`;
  return { key: best.key, text, label: `${text}. Press to go to the field on the map.`, x: best.x, y: best.y };
}

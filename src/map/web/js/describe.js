// describe.js -- what a marker on the chart is, in words. Pure: no DOM. The hover card, the toast a tap shows, and the live region a
// screen reader listens to all use these, so they never say different things.

import { fiefOwner } from "./fiefs.js";

const num = (n) => Number(n).toLocaleString("en-US");

// `mark` is a stop of the chart (renderer.stops()) or a hit of renderer.pick(); `where` says where it is ("around sector E4").
// Returns { title, detail, spoken }: the bold line, the second line, and one sentence for a screen reader.
// "Large", "Medium" or "Small" for a known size class, and nothing when the text already says it or the size is unknown
function sizeWord(sub, text) {
  if (!/^(large|medium|small)$/i.test(sub || "")) return "";
  const w = `${sub[0].toUpperCase()}${sub.slice(1).toLowerCase()}`;
  return String(text || "").toLowerCase().split(/[^a-z]+/).includes(sub.toLowerCase()) ? "" : w;
}

export function describeMark(mark, where) {
  if (mark.fold) {
    const title = `+${num(mark.n)} more places`;
    const top = mark.topLabel ? `, largest: ${mark.topLabel} (${num(mark.topN)})` : "";
    const detail = `${num(mark.kinds)} more kinds${top}, ${where}`;
    return { title, detail, spoken: `${title} of ${detail}` };
  }
  if (mark.cluster) {
    // a group of spice fields is built per size: say it unless the label already does
    const gsize = sizeWord(mark.sub, mark.label);
    const title = `${num(mark.n)} x ${mark.label}${gsize ? ` (${gsize})` : ""}${mark.sp ? ` (${num(mark.sp)} spent)` : ""}`;
    return { title, detail: where, spoken: `${title}, ${where}` };
  }
  const item = mark.item;
  const title = item.title;
  if (mark.mine) return { title, detail: item.name ? item.kind : "", spoken: item.name ? `${title}, ${item.kind}` : title }; // #467: a player's own place, or one shared with them
  const sector = item.sector ? ` · ${item.sector}` : "";
  // a spice field says its size (the game's Large, Medium or Small) next to its kind, when the row carries one
  const size = (item.cat === "spice" || item.cat === "spice_active") && sizeWord(item.sub, title) ? ` · ${sizeWord(item.sub, title)}` : "";
  // a fallen ship says its state in words, the three the feed sends (waiting since #207)
  // (the feed calls a ship that is down "landed"; people read "crashed", #473)
  const shipState = item.cat === "ship" && (item.st === "falling" || item.st === "landed" || item.st === "waiting") ? ` · ${item.st === "landed" ? "crashed" : item.st}` : "";
  const owner = fiefOwner(item); // a member's sub-fief (#449, #475)
  const detail = `${item.kind}${owner ? ` of ${owner}` : ""}${size}${shipState}${item.note ? ` · ${item.note}` : ""}${sector}${mark.also ? ` · ${mark.also}` : ""}`;
  return { title, detail, spoken: `${title}, ${detail}${item.spent ? ", spent" : ""}` };
}

// The sentence for a view: "In view: 412 places of 9 kinds. Most: Copper 90, Titanium 61."
export function summaryText(sum) {
  if (!sum || !sum.places) return "Nothing in view. Zoom out or pan to find places.";
  const top = sum.top.map((t) => `${t.label} ${num(t.n)}`).join(", ");
  return `In view: ${num(sum.places)} place${sum.places === 1 ? "" : "s"} of ${num(sum.kinds)} kind${sum.kinds === 1 ? "" : "s"}. Most: ${top}.`;
}

// What the visitor hears when they step to a marker with the keyboard.
export function stepText(index, total, mark, where) {
  const d = describeMark(mark, where);
  return `${index + 1} of ${total}: ${d.spoken}. Press Enter to ${mark.cluster ? "zoom in" : "open it"}.`;
}

// Which stop Tab (or Shift+Tab) goes to. `at` is the index of the stop the keyboard is on, or -1 for none; the result is an index, or
// -1 when Tab should leave the map (past either end).
export function nextStopIndex(total, at, shift) {
  const next = shift ? (at < 0 ? -1 : at - 1) : at + 1;
  return total > 0 && next >= 0 && next < total ? next : -1;
}

// The kind whose picture stands for a mark on the hover card: a group's own, a place's own, and for the folded +N plate the largest kind it holds.
export function markIconKind(mark) {
  if (mark.fold) return mark.topKk || "fold";
  return mark.cluster ? mark.kk : mark.item?.kk || mark.kk;
}

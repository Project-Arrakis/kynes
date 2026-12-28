// bubbling.js -- the words for the time to a spice field's eruption (pure: no page, no clock of its own), the same as the reference map's: "5 min", "now".
// The mark, the dossier and the Prescience card all use these, so a visitor reads one wording. The time is the feed's measured eruption (`e`); the page
// never makes one up. The reference map also says "under 5 min" when it joined the phase part way; the feed sends a time only when it measured one, so
// the page has no such state (kynes#176).
export const BUBBLE_NOW_MS = 10_000; // the last 10 seconds read "now"
export const BUBBLE_SLACK_MS = 5_000; // the phase is 302 s: "5 min" at the start, not "6 min"

// Minutes left, rounded up with 5 s of slack, never below 1.
export function bubbleMins(leftMs) {
  return Math.max(1, Math.ceil((leftMs - BUBBLE_SLACK_MS) / 60_000));
}

// The short words on a field's mark and in the card: "4 min", "now"; "" when no time is known.
export function bubbleShort(leftMs) {
  if (!Number.isFinite(leftMs)) return "";
  if (leftMs <= BUBBLE_NOW_MS) return "now";
  return `${bubbleMins(leftMs)} min`;
}

// The dossier's "Erupts in" line: "about 4 min", "now"; "soon" when no time is known.
export function bubbleAbout(leftMs) {
  if (!Number.isFinite(leftMs)) return "soon";
  if (leftMs <= BUBBLE_NOW_MS) return "now";
  return `about ${bubbleMins(leftMs)} min`;
}

// The dossier's "Time left" line of an erupted field (#180): how long the bloom has left, from the end `e` (Unix ms) the feed measured, "" when there is none (no row then).
// Whole minutes rounded DOWN and "under 1 min" below a minute: an end is the latest the bloom can last, and a time that looked more exact than it is would be a guess. A past end,
// or anything that is not a time, has no row.
export function bloomTimeLeft(endMs, nowMs) {
  if (typeof endMs !== "number" || !Number.isFinite(endMs) || endMs <= 0 || !Number.isFinite(nowMs)) return "";
  const left = endMs - nowMs;
  if (left <= 0) return "";
  const mins = Math.floor(left / 60_000);
  if (mins < 1) return "under 1 min";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

// Whether the mark carries its time: whenever there is one, at every zoom (the reference map does the same). zoomRatio is the zoom over the fitted zoom, kept so the rule reads in one place.
export function bubbleLabelShown(leftMs, zoomRatio) {
  return Number.isFinite(leftMs);
}

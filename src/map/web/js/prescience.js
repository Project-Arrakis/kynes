// prescience.js -- the rows of the Prescience card, "What is coming, and when" (pure: no page, no clock of its own). Rows only from what the page really knows:
// the time of the next Coriolis storm (the Console's next cycle time) and a spice field that is bubbling (from the live objects feed, when that kind is on).
// Not here, on purpose: a field running out (its life is not settled), a ship landing (no time), ore returning (no timer), a worm (a breach is not forecast).
export const PRESC_MAX = 8;

// "now", "under 1 min", "14 min", "3 h 5 min", "2 d 2 h"; "soon" when no time is known.
export function leftText(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "soon";
  if (ms <= 0) return "now";
  if (ms < 60_000) return "under 1 min";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

// { nextCycleAt (ISO text or null), items (the map's places), now (ms), coriolis (false on a map that has no Coriolis storm: the Polar Sink), connected (false while the stream is down) } -> rows, soonest first.
// A row: { key, kind, name, left (ms or null), x, y (when it has a place), title }. Rows the page cannot stand behind are left out: a cycle time that is past or more than a week away; a spice field while the
// stream is down (the list would be a frozen snapshot) or overdue by more than a minute; a field without a place.
export const MAX_AHEAD_MS = 7 * 86400_000;
export const GRACE_MS = 60_000;
export function prescienceRows({ nextCycleAt, items = [], now, coriolis = true, connected = true }) {
  const rows = [];
  const cycle = nextCycleAt ? Date.parse(nextCycleAt) : NaN;
  if (coriolis && Number.isFinite(cycle) && cycle - now > 0 && cycle - now <= MAX_AHEAD_MS) {
    rows.push({ key: "coriolis", kind: "coriolis", name: "Coriolis storm", left: cycle - now, title: "The next Coriolis storm." });
  }
  if (connected) {
    for (const item of items) {
      if (item.cat !== "field" || item.st !== "pre") continue;
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const left = item.e ? item.e - now : null;
      if (left !== null && left < -GRACE_MS) continue;
      rows.push({ key: `spice-${item.uid ?? `${item.x},${item.y}`}`, kind: "spice", name: "Spice field erupts", left, x: item.x, y: item.y, title: "A spice field is bubbling. Press to take the map there." });
    }
  }
  const order = { coriolis: 0, spice: 1 };
  return rows.sort((a, b) => (a.left === null) - (b.left === null) || (a.left ?? 0) - (b.left ?? 0) || order[a.kind] - order[b.kind] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// The rows the card shows and the line under them: at most eight, then "and N more".
export function prescienceView(rows) {
  const shown = rows.slice(0, PRESC_MAX);
  const extra = rows.length - shown.length;
  return { shown, more: extra > 0 ? `and ${extra} more` : "" };
}

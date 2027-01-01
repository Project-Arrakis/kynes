// prescience.js -- the rows of the Prescience card, "What is coming, and when" (pure: no page, no clock of its own). Rows only from what the page really knows:
// the time of the next Coriolis storm (the Console's next cycle time), the window of the next ordinary sandstorm (the feed's last spawn request plus the game's own gap, said as an estimate) and a spice field that is bubbling (from the live objects feed, when that kind is on).
// Not here, on purpose: a field running out (its life is not settled), a time for a ship landing or a bloom ending (neither is measured), ore returning (no timer), a worm (a breach is not forecast).
import { stormWindow, stormWindowText } from "./stormSpawn.js";
import { bubbleShort } from "./bubbling.js";
import { stormWords } from "./stormZones.js";
import { offKeys } from "./filters.js";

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

// { nextCycleAt (ISO text or null), items (the map's places), now (ms), coriolis (false on a map that has no Coriolis storm: the Polar Sink), connected (false while the stream is down), off (the dynamics switched off, from dynamics.js: "storms" drops both storm rows, "ships" the ship rows, "fields" the spice rows), rowsOff (the kind keys the visitor switched off: a field whose size row, or Flour sand row, is off has no row) } -> rows, soonest first.
// A row: { key, kind, name, left (ms or null), x, y (when it has a place), title }. Rows the page cannot stand behind are left out: a cycle time that is past or more than a week away; a spice field while the
// stream is down (the list would be a frozen snapshot) or overdue by more than a minute; a field without a place.
export const MAX_AHEAD_MS = 7 * 86400_000;
export const GRACE_MS = 60_000;
export function prescienceRows({ nextCycleAt, items = [], now, coriolis = true, connected = true, stormSpawnAt = null, feedLive = false, mapKey = null, off = new Set(), rowsOff = new Set() }) {
  const rows = [];
  // The next ordinary sandstorm: only from a spawn request the feed reported, only while the feed is live, and only while the claim still holds (stormWindow says nothing once it is long past).
  const win = feedLive && stormSpawnAt !== null ? stormWindow(stormSpawnAt, now) : null;
  const polar = stormWords(mapKey); // the Polar Sink calls its storm a blizzard (#234)
  if (win && !off.has("storms")) rows.push({ key: "storm", kind: "storm", name: polar ? polar.title : "Sandstorm", left: win.minMs, text: stormWindowText(win), title: `The next ${polar ? polar.title.toLowerCase() : "sandstorm"} on this map. An estimate: the game has asked for one about an hour after the last, so the window is counted from the last one.` });
  const cycle = nextCycleAt ? Date.parse(nextCycleAt) : NaN;
  if (coriolis && !off.has("storms") && Number.isFinite(cycle) && cycle - now > 0 && cycle - now <= MAX_AHEAD_MS) {
    rows.push({ key: "coriolis", kind: "coriolis", name: "Coriolis storm", left: cycle - now, title: "The next Coriolis storm." });
  }
  if (connected) {
    for (const item of items) {
      if (item.cat !== "field" || item.st !== "pre" || off.has("fields") || offKeys(item, rowsOff).length) continue;
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      const left = item.e ? item.e - now : null;
      if (left !== null && left < -GRACE_MS) continue;
      rows.push({ key: `spice-${item.uid ?? `${item.x},${item.y}`}`, kind: "spice", name: "Spice field erupts", left, text: left === null ? undefined : bubbleShort(left), x: item.x, y: item.y, title: "A spice field is bubbling. Press to take the map there." });
    }
    // A ship that is falling, waits to crash (#207) or has crashed: where it is and which of the three, never a time (a crash or a despawn time would be a guess). Each state is the feed's own.
    const SHIP_ROW = {
      falling: { name: "Ship falling", text: "falling now", title: "A ship is falling from the sky. Press to take the map there." },
      waiting: { name: "Ship waiting to crash", text: "hasn't crashed yet", title: "A ship's fall is over but it hasn't crashed yet. Press to take the map there." },
      landed: { name: "Ship crashed", text: "on the ground", title: "A fallen ship is on the ground. Press to take the map there." }
    };
    for (const item of items) {
      const words = item.cat === "ship" && !off.has("ships") && Object.hasOwn(SHIP_ROW, item.st) ? SHIP_ROW[item.st] : null;
      if (!words) continue;
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) continue;
      rows.push({ key: `ship-${item.uid ?? `${item.x},${item.y}`}`, kind: "ship", name: words.name, left: null, text: words.text, x: item.x, y: item.y, title: words.title });
    }
  }
  const order = { storm: 0, coriolis: 1, spice: 2, ship: 3 };
  return rows.sort((a, b) => (a.left === null) - (b.left === null) || (a.left ?? 0) - (b.left ?? 0) || order[a.kind] - order[b.kind] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// The rows the card shows and the line under them: at most eight, then "and N more".
export function prescienceView(rows) {
  const shown = rows.slice(0, PRESC_MAX);
  const extra = rows.length - shown.length;
  return { shown, more: extra > 0 ? `and ${extra} more` : "" };
}

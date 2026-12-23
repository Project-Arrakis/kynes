// stormSpawn.js -- the one place that knows what a feed `storm-spawn` event is and what the page may say from it. Pure functions, no DOM:
// the server (feed validator) and the browser (the Prescience row) share this file, so the two cannot disagree.
//
// The event says when the game last asked for a sandstorm on a map: {map, at} and nothing else. It carries no schedule. The game's own gaps
// between two requests were 3,303 to about 3,900 seconds in five days of its log (115 requests), so the page says "about 55 to 65 minutes after
// the last one": an estimate counted from the newest request, never an exact time, and no claim at all once that is long past.

export const STORM_SPAWN_KEYS = Object.freeze(["map", "at"]);

const AT_MIN = 1_000_000_000; // unix seconds (2001)
const AT_MAX = 4_000_000_000; // unix seconds (2096)

// The gap between two requests, as observed: milliseconds from the last request to the earliest and the latest next one.
export const STORM_GAP = Object.freeze({ minMs: 3300_000, maxMs: 3900_000 });
// How long past the late end the page still says "due now" before it says nothing (a restart or a missed line makes the gap longer).
export const STORM_GRACE_MS = 300_000;
// A time a little ahead of the page's clock is a clock difference, not a prophecy.
export const STORM_SKEW_MS = 60_000;

// A storm-spawn payload from the feed, or null. Strict on purpose: unknown keys, an unknown map and non-integers are refused, not repaired.
export function validateStormSpawn(raw, mapKeys) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== STORM_SPAWN_KEYS.length || !keys.every((key) => STORM_SPAWN_KEYS.includes(key))) return null;
  if (typeof raw.map !== "string" || !mapKeys.includes(raw.map)) return null;
  if (typeof raw.at !== "number" || !Number.isInteger(raw.at) || raw.at < AT_MIN || raw.at > AT_MAX) return null;
  return { map: raw.map, at: raw.at };
}

// { minMs, maxMs } time left to the earliest and the latest likely next sandstorm, or null when the page should say nothing.
export function stormWindow(atMs, nowMs) {
  if (!Number.isFinite(atMs) || !Number.isFinite(nowMs)) return null;
  const elapsed = nowMs - atMs;
  if (elapsed < -STORM_SKEW_MS) return null;
  const since = Math.max(0, elapsed);
  const maxMs = STORM_GAP.maxMs - since;
  if (maxMs < -STORM_GRACE_MS) return null;
  return { minMs: Math.max(0, STORM_GAP.minMs - since), maxMs: Math.max(0, maxMs) };
}

const clock = (ms) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

// The words of the row: always "about", a range while the early end is ahead, "within" once it has passed, "due now" past the late end.
export function stormWindowText({ minMs, maxMs }) {
  if (maxMs <= 0) return "due now";
  if (minMs <= 0) return `within ${clock(maxMs)}`;
  // Both ends inside the hour: "45 to 55 min"; otherwise each end carries its own unit.
  if (Math.round(maxMs / 60_000) < 60) return `about ${Math.max(1, Math.round(minMs / 60_000))} to ${clock(maxMs)}`;
  return `about ${clock(minMs)} to ${clock(maxMs)}`;
}

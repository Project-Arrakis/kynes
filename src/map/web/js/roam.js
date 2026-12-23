// roam.js -- the one place that knows what a roaming worm is. Pure functions, no DOM: the server (feed validator) and the browser
// (the details of a worm) share this file, so the two cannot disagree.
//
// A roaming worm is a point on the map and one bit: moving or standing still. The page never learns why a worm acts, what it is after or where
// it is going, because the feed never carries it: the validator drops any event that has a key outside the allow-list.

// The whole payload of a feed `roam` event. Any other key rejects the event.
export const ROAM_KEYS = Object.freeze(["id", "map", "x", "y", "at", "moving"]);

// A worm not heard of for this long is not on the map any more (the feed never sends a removal).
export const ROAM_MAX_AGE_MS = 60_000;

const ID = /^[0-9]{1,20}$/; // an opaque decimal-digit string
const COORD_LIMIT = 10_000_000; // world centimetres; the biggest map is about 2.5 million wide
const AT_MIN = 1_000_000_000; // unix seconds (2001)
const AT_MAX = 4_000_000_000; // unix seconds (2096)

// A roam event payload from the feed, or null. Strict on purpose: unknown keys, an unknown map, non-numbers and odd ids are refused, not repaired.
export function validateRoam(raw, mapKeys) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== ROAM_KEYS.length || !keys.every((key) => ROAM_KEYS.includes(key))) return null;
  if (typeof raw.id !== "string" || !ID.test(raw.id)) return null;
  if (typeof raw.map !== "string" || !mapKeys.includes(raw.map)) return null;
  if (typeof raw.moving !== "boolean") return null;
  const { x, y, at } = raw;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (Math.abs(x) > COORD_LIMIT || Math.abs(y) > COORD_LIMIT) return null;
  if (typeof at !== "number" || !Number.isInteger(at) || at < AT_MIN || at > AT_MAX) return null;
  return { id: raw.id, map: raw.map, x, y, at, moving: raw.moving };
}

// The only two words the page uses for it, for the state the hub gives a roaming worm ("moving" or "still").
export function roamWords(st) {
  if (st === "moving") return "Moving";
  if (st === "still") return "Standing still";
  return null;
}

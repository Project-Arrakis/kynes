// ownedSource.js -- one signed-in player's bases and vehicles, from the Console: their own, and with `access=all` the bases shared with them (#467).
//
// Uses its own client (its own key, ownedmap:read) so the public key never gains
// this route. Answers are cached in memory for a few seconds, keyed by the hash,
// and handed only to the session that owns that hash. Nothing is written to disk
// and nothing is logged: the hash is a login handle and stays out of every log line.

import { MAP_KEYS } from "./catalog.js";

const KINDS = new Set(["base", "vehicle"]);
const ACCESS = new Set(["owner", "co-owner", "shared"]);
const MAX_POINTS = 400; // the Console sends up to 200 bases and then up to 200 vehicles
const MAX_CACHE = 500;

const finite = (n) => typeof n === "number" && Number.isFinite(n);

// Console rows say "HaggaBasin", "DeepDesert", "PolarCap_1"; the page's keys are ours.
function mapKeyFor(name) {
  const id = String(name || "").toLowerCase().replace(/_\d+$/, "");
  return MAP_KEYS.find((k) => k.toLowerCase() === id) || null;
}

// Copy field by field; drop whatever is not one of our maps, kinds or numbers.
export function sanitizeOwned(body) {
  const points = [];
  let cut = false;
  for (const row of Array.isArray(body?.points) ? body.points : []) {
    const map = mapKeyFor(row?.map);
    if (!KINDS.has(row?.kind) || !map || !finite(row.x) || !finite(row.y)) continue;
    if (row.access !== undefined && !ACCESS.has(row.access)) continue; // never shown as the player's own
    if (points.length >= MAX_POINTS) { cut = true; break; }
    points.push({
      kind: row.kind,
      id: String(row.id ?? "").slice(0, 32),
      name: String(row.name ?? "").slice(0, 80),
      map,
      x: row.x,
      y: row.y,
      z: finite(row.z) ? row.z : 0,
      // an older Console sends neither; a copy of null (it stands on none, or it is not known) is kept apart from none sent (#337)
      ...(row.access === undefined ? {} : { access: row.access }),
      ...(row.partition_id === undefined ? {} : { partition_id: Number.isInteger(row.partition_id) ? row.partition_id : null })
    });
  }
  return { found: body?.found === true, truncated: cut || body?.truncated === true, points };
}

// What a page that does not ask with `access=all` gets: owned things and the fields it knows, as before. A page of an earlier release draws every point
// it is sent as the player's own, so it is never sent anything else.
export function ownedOnly({ found, points }) {
  return { found, points: points.filter((p) => p.access === undefined || p.access === "owner").map(({ access, partition_id, ...p }) => p) };
}

export function createOwnedSource({ client, cacheMs = 20_000, now = Date.now }) {
  const cache = new Map(); // hash -> { at, value }
  return {
    async get(accountHash) {
      const hit = cache.get(accountHash);
      if (hit && now() - hit.at < cacheMs) return hit.value;
      // The hash goes in a header, never the URL: URLs end up in proxy and access logs.
      // always asked for all; what a page is given depends on what it asks (server.js). An older Console does not know the parameter and answers as before.
      const value = sanitizeOwned(await client.getJson("/api/map/owned", { access: "all" }, { "x-account-hash": accountHash }));
      if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
      cache.set(accountHash, { at: now(), value });
      return value;
    }
  };
}

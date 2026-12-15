// staticStore.js -- the map's fixed places and the spice fields, from the
// Console's two public-data routes:
//
//   /api/map/poi    ore, scrap, plants, points of interest, trainers, ...
//   /api/map/spice  spice pool, active blows, flour sand
//
// The route that returns actors (players, bases, storage, vehicles) is never
// called, and rows are copied field by field, so a Console change cannot make
// extra data flow to the public by accident.
//
// Fetches happen only while someone is looking (on demand, cached), and a
// failed refresh serves the last good copy marked stale.

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { MAPS } from "./catalog.js";
import { staticKind } from "./web/js/kinds.js";
import { insidePlayable, playableArea, resourceAllowed } from "./web/js/resources.js";

const MAX_ROWS = 30_000;
const POI_TTL_MS = 5 * 60_000;
const SPICE_TTL_MS = 15_000;

const str = (v, n) => (typeof v === "string" && v ? v.slice(0, n) : undefined);

export function sanitizeRow(row, publicTypes) {
  if (!row || typeof row !== "object" || !publicTypes.has(row.type)) return null;
  const x = Number(row.x);
  const y = Number(row.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || row.id === undefined || row.id === null) return null;
  const z = Number(row.z);
  const out = { id: String(row.id).slice(0, 64), type: row.type, x: Math.round(x), y: Math.round(y) };
  if (Number.isFinite(z) && row.z !== null) out.z = Math.round(z);
  const name = str(row.name, 80);
  const subtype = str(row.subtype, 64);
  const label = str(row.subtypeLabel, 80);
  const sector = str(row.sector, 4);
  const confidence = str(row.confidence, 24);
  // The step of a journey a place belongs to (the Trial of Aql): a small whole number, anything else is dropped.
  if (Number.isInteger(row.journeyStep) && row.journeyStep >= 1 && row.journeyStep <= 99) out.journeyStep = row.journeyStep;
  if (name) out.name = name;
  if (subtype) out.subtype = subtype;
  if (label) out.subtypeLabel = label;
  if (sector) out.sector = sector;
  if (confidence) out.confidence = confidence;
  // Only a resource node can be spent, and only a plain `true` says so.
  if (row.spent === true && RESOURCE_TYPES.has(row.type)) out.spent = true;
  return out;
}

// The types the resource feed supplies. Console rows of these types are replaced when the feed's list is complete and fresh.
export const RESOURCE_TYPES = new Set(["ore", "scrap", "flora"]);

// Can this resource node be on this map? It must lie inside the map's playable area (the Deep Desert's is its A1..I9 grid), and its kind must be one the game
// has on that map (no Jasmium in the Deep Desert). Anything that is not a resource node passes.
export function nodeVerdict(mapKey, row) {
  if (!RESOURCE_TYPES.has(row.type) || (row.type === "scrap" && isWreckPlace(row))) return "ok"; // a shipwreck is a place, not a node
  const def = MAPS[mapKey];
  if (!def) return "ok";
  if (!insidePlayable(playableArea(mapKey, { minX: def.minX, maxX: def.maxX, minY: def.minY, maxY: def.maxY }), row.x, row.y)) return "outside";
  return resourceAllowed(mapKey, staticKind(row.type, row.subtype || row.name, "").key) ? "ok" : "kind"; // the same subtype-or-name the page classifies by
}
export const onMap = (mapKey, row) => nodeVerdict(mapKey, row) === "ok";

// A wreck that is a place on the map (a shipwreck), not a scrap node: the page files it under the landmarks, so a node list
// must not remove it. Same test as names.js (a "wreckage" is a scrap node).
const isWreckPlace = (row) => /wreck/i.test(String(row.subtype || row.name || "")) && !/wreckage/i.test(String(row.subtype || row.name || ""));

// The game's class name as a plain subtype: "BP_Primrose_C" -> "Primrose". Letters, digits and underscore only.
function subtypeOf(value) {
  const s = String(value ?? "").replace(/^BP_/i, "").replace(/_C$/i, "");
  return /^[A-Za-z0-9_]{1,64}$/.test(s) ? s : "";
}

// One row of the feed's list in the shape the page draws, or null. Read field by field: an unknown field is never copied.
// Feed row: { i: id, t: "ore"|"scrap"|"flora", s: subtype, x, y, z: world cm, sp: 0|1 spent }.
export function feedRowToRow(r, publicTypes) {
  if (!r || typeof r !== "object" || !RESOURCE_TYPES.has(r.t)) return null;
  const raw = typeof r.i === "string" || typeof r.i === "number" ? String(r.i) : "";
  if (!raw || raw.length > 63) return null; // a longer id would be cut short, and two nodes could end up sharing one
  const id = `r${raw}`;
  return sanitizeRow({ id, type: r.t, subtype: subtypeOf(r.s), x: r.x, y: r.y, z: r.z, spent: r.sp === 1 || r.sp === true }, publicTypes);
}

// The replace rule. `consoleRows` are the Console's (and any operator places); `feedRows` the feed's already converted rows.
// When the feed's list is usable, every Console ore, plant and scrap-node row goes and the feed's rows take their place;
// every other row stays. When it is not usable, nothing changes.
export function mergeResources(consoleRows, feedRows, usable) {
  if (!usable) return consoleRows;
  const kept = consoleRows.filter((r) => !RESOURCE_TYPES.has(r.type) || (r.type === "scrap" && isWreckPlace(r)));
  return kept.concat(feedRows);
}

// Extra places an operator generated from their own game files (scripts/places-from-export.js writes the file):
//   { "HaggaBasin": [ { "id": "x", "type": "poi", "subtype": "Cave", "name": "...", "x": 1, "y": 2 } ],
//     "DeepDesert": { "06": [ ... ] },       // one list per layout, "00" to "11"; a plain list is also accepted
//     "PolarCap": [ ... ] }
// Same sanitiser and the same public-type allow-list as the Console's rows; a row the Console also reports at the same
// place (within 90 uu) is not doubled.
//
// A file that is not what it says it is (not JSON, not an object, a map that is neither a list nor, for the Deep Desert,
// a set of per-layout lists, or too big) is refused WHOLE: nothing of it is used, one line is logged, and the last good
// copy (if any) stays. Reading never throws, so a bad file cannot break a request.
const MAX_FILE_BYTES = 16_000_000;
const LAYOUT_KEY = /^(0\d|1[01])$/;

// Returns { byMap } for a good file or { reason } for a refused one.
export function parsePlacesFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { reason: "not_json" }; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { reason: "not_an_object" };
  const byMap = {};
  for (const key of Object.keys(MAPS)) {
    if (!Object.hasOwn(data, key)) continue;
    const v = data[key];
    if (Array.isArray(v)) { byMap[key] = v; continue; }
    if (key === "DeepDesert" && v && typeof v === "object") {
      const layouts = {};
      for (const [k, rows] of Object.entries(v)) {
        if (!LAYOUT_KEY.test(k) || !Array.isArray(rows)) return { reason: "bad_layout_list" };
        layouts[k] = rows;
      }
      byMap[key] = layouts;
      continue;
    }
    return { reason: "bad_map_list" };
  }
  return { byMap };
}

// The rows of a map for the live layout. The Deep Desert as per-layout lists shows the live layout's list, and nothing at
// all while the layout is not known; a plain list is served as it is.
export function placesForMap(byMap, key, layout) {
  const v = byMap?.[key];
  if (Array.isArray(v)) return v;
  if (key === "DeepDesert" && v && typeof v === "object" && Number.isInteger(layout) && layout >= 0 && layout < 12) {
    const rows = v[String(layout).padStart(2, "0")];
    return Array.isArray(rows) ? rows : [];
  }
  return [];
}

export function createPlacesLoader(file, { readFile = readFileSync, stat = statSync, log = () => {} } = {}) {
  let cache = { mtime: 0, byMap: {} };
  return function load() {
    if (!file) return cache.byMap;
    try {
      const st = stat(file);
      if (st.mtimeMs !== cache.mtime) {
        const parsed = st.size > MAX_FILE_BYTES ? { reason: "too_big" } : parsePlacesFile(String(readFile(file, "utf8")));
        if (parsed.byMap) cache = { mtime: st.mtimeMs, byMap: parsed.byMap };
        else {
          cache = { mtime: st.mtimeMs, byMap: cache.byMap }; // refused whole: keep the last good copy, and do not look again until the file changes
          log("map.places.refused", { reason: parsed.reason });
        }
      }
    } catch (error) {
      log("map.places.unreadable", { reason: error?.code || "invalid" });
    }
    return cache.byMap && typeof cache.byMap === "object" ? cache.byMap : {};
  };
}

const SAME_PLACE_UU = 90;
const NO_PLACES = Object.freeze({});

// A places-file subtype that the Console may serve under another subtype: the Console types seven outposts (the Pyon
// villages and the like) as a plain landmark. The same place is not drawn twice.
const ALSO_SERVED_AS = Object.freeze({ EnemyOutpost: ["ExplorationPointOfInterest"], EnemyLaborOutpost: ["ExplorationPointOfInterest"] });

// A places-file subtype that stands in for a row of the Console's: the Console serves the Trial of Aql's caves as plain Sietches, so the Console's Sietch at
// the same spot is dropped and the place is drawn as what it is (the Trial of Aql), not filed under Sietch.
const REPLACES = Object.freeze({ AqlTrialCave: ["Sietch"], AqlSietchTalab: ["Sietch"] });

export function mergePlaces(consoleRows, placeRows) {
  let out = [...consoleRows];
  for (const p of placeRows) {
    const gone = REPLACES[p.subtype];
    if (gone) out = out.filter((r) => !(r.type === p.type && gone.includes(r.subtype) && Math.hypot(r.x - p.x, r.y - p.y) <= SAME_PLACE_UU));
  }
  const byKind = new Map(); // "type|subtype" -> Console rows
  for (const r of consoleRows) {
    const k = `${r.type}|${r.subtype}`;
    if (!byKind.has(k)) byKind.set(k, []);
    byKind.get(k).push(r);
  }
  for (const p of placeRows) {
    const keys = [`${p.type}|${p.subtype}`, ...(ALSO_SERVED_AS[p.subtype] || []).map((s) => `poi|${s}`)];
    const dup = keys.some((k) => (byKind.get(k) || []).some((r) => Math.hypot(r.x - p.x, r.y - p.y) <= SAME_PLACE_UU));
    if (!dup) out.push(p);
  }
  return out;
}

export function createStaticStore({ client, publicTypes, chronicle, announce = () => {}, now = Date.now, log = () => {}, places = () => NO_PLACES, layout = () => null, resources = null }) {
  const allowed = new Set(publicTypes);
  const entries = new Map(); // mapKey -> { poi, spice, inflight, view }

  function entryFor(key) {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { key, poi: null, spice: null, inflight: null, view: null }));
    return e;
  }

  // What the per-map filter dropped, per map and per source of rows ("console", "places", "feed"): so a wrong allow-list row shows up as a kind that vanished
  // from a map. Counts and game kinds only, nothing about a player.
  const dropped = new Map();
  function judge(mapKey, source, rows, take) {
    const tally = { outside: 0, kind: 0, kinds: {} };
    const out = [];
    for (const row of rows) {
      const verdict = mapKey ? nodeVerdict(mapKey, row) : "ok";
      if (verdict === "ok") { out.push(row); continue; }
      tally[verdict] += 1;
      const slug = staticKind(row.type, row.subtype || row.name, "").key;
      tally.kinds[slug] = (tally.kinds[slug] || 0) + 1;
    }
    if (mapKey && tally.outside + tally.kind > 0) {
      if (!dropped.has(mapKey)) dropped.set(mapKey, {});
      dropped.get(mapKey)[source] = tally;
      log("map.resources.dropped", { map: mapKey, source, outside: tally.outside, kind: tally.kind, kinds: tally.kinds });
    } else if (mapKey && dropped.get(mapKey)) delete dropped.get(mapKey)[source];
    return out;
  }

  function clean(rows, mapKey = null, source = "console") {
    const kept = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const c = sanitizeRow(row, allowed);
      if (c) kept.push(c);
      if (kept.length >= MAX_ROWS) break;
    }
    return judge(mapKey, source, kept);
  }

  // The feed's rows as page rows, built once per copy (the same array of rows means the same result).
  function feedRows(e, copy) {
    if (e.feedBuilt?.source !== copy.rows) {
      const built = [];
      for (const r of copy.rows) {
        const row = feedRowToRow(r, allowed);
        if (row) built.push(row);
      }
      e.feedBuilt = { source: copy.rows, rows: judge(e.key, "feed", built) };
    }
    return e.feedBuilt.rows;
  }

  // What the page is shown for ore, scrap and plants right now: "live" (the feed's list), "stale" (the feed's list, which
  // has not been confirmed for a minute) or null (the Console's own rows).
  function resourceMode(e) {
    return resources ? resources.peek(e.key).state : null;
  }

  function rebuild(e) {
    let mode = resourceMode(e);
    e.modeSeen = mode;
    let omitted = 0;
    const placesNow = places();
    const layoutNow = layout();
    e.layoutSeen = layoutNow;
    const base = e.baseBuilt;
    let copy = mode ? resources.peek(e.key).copy : null;
    // A "complete" list with nothing in it is a reader that found nothing, not a map without ore: keep the Console's rows.
    e.feedEmpty = false;
    if (copy && !feedRows(e, copy).length) { copy = null; mode = null; e.feedEmpty = true; }
    if (copy) omitted = copy.omitted || 0; // nodes the feed left out for its size cap, plants first: the page says so
    // The merged static part changes only when the Console's list, the places file or the feed's list changes.
    if (!base || base.poi !== e.poi || base.places !== placesNow || base.layout !== layoutNow || base.feed !== (copy ? copy.rows : null)) {
      const extra = clean(placesForMap(placesNow, e.key, layoutNow), e.key, "places").map((r) => ({ ...r, id: `p-${r.id}`.slice(0, 64) }));
      const merged = mergePlaces(e.poi?.rows || [], extra);
      const fed = copy ? mergeResources(merged, feedRows(e, copy), true) : merged;
      e.baseBuilt = { poi: e.poi, places: placesNow, layout: layoutNow, feed: copy ? copy.rows : null, rows: fed, hash: createHash("sha1").update(JSON.stringify(fed)).digest("hex") };
    }
    const spiceRows = e.spice?.rows || [];
    const rest = { spice: spiceRows, seed: e.spice?.seed || null, nextCycleAt: e.spice?.nextCycleAt || null, resources: mode, omitted };
    const etag = `"${createHash("sha1").update(e.baseBuilt.hash).update(JSON.stringify(rest)).digest("hex").slice(0, 16)}"`;
    e.view = { rows: e.baseBuilt.rows.concat(spiceRows), seed: rest.seed, nextCycleAt: rest.nextCycleAt, resources: mode, omitted, etag };
  }

  async function refresh(key, e) {
    const mapDef = MAPS[key];
    const t = now();
    const wantPoi = !e.poi || t - e.poi.at >= POI_TTL_MS;
    const wantSpice = !e.spice || t - e.spice.at >= SPICE_TTL_MS;
    const jobs = [];
    // The feed's resource list (never throws; a failure leaves the last copy, which rebuild() judges by its age).
    if (resources?.due(key)) jobs.push(resources.ensure(key));
    if (wantPoi) {
      jobs.push(client.getJson("/api/map/poi", { map: mapDef.actorMap }).then((body) => {
        e.poi = { rows: clean(body?.rows, key), at: now() };
      }));
    }
    if (wantSpice) {
      jobs.push(client.getJson("/api/map/spice", { map: mapDef.actorMap }).then((body) => {
        const rows = clean(body?.rows);
        const seed = typeof body?.currentSeed === "string" && body.currentSeed ? body.currentSeed.slice(0, 64) : null;
        const next = typeof body?.nextCycleAt === "string" && body.nextCycleAt ? body.nextCycleAt.slice(0, 40) : null;
        e.spice = { rows, seed, nextCycleAt: next, at: now() };
        const at = now();
        announce([...chronicle.observeSpice(mapDef, rows, at), ...chronicle.observeSeed(mapDef, seed, at)]);
      }));
    }
    const results = await Promise.allSettled(jobs);
    const failed = results.filter((r) => r.status === "rejected");
    for (const f of failed) log("map.static.refresh_failed", { map: key, route: f.reason?.route || "", status: f.reason?.status || 0 });
    rebuild(e);
    if (failed.length && !e.poi && !e.spice) throw failed[0].reason;
  }

  return {
    // Where each map's resource list comes from and why, for the status: { HaggaBasin: { state, ... }, ... } (counts and words only)
    // A complete list that holds no usable row is `empty` and not used: the store, not the source, knows that the Console's rows were kept.
    resourceStates() {
      return Object.fromEntries(Object.keys(MAPS).map((k) => {
        if (!resources) return [k, { state: "none" }];
        const st = resources.inspect(k);
        return [k, entries.get(k)?.feedEmpty && (st.state === "live" || st.state === "stale") ? { ...st, state: "empty", used: false } : st];
      }));
    },
    // What the per-map filter dropped last time, per map and source: { HaggaBasin: { feed: { outside, kind, kinds } } }
    dropped() { return Object.fromEntries([...dropped].filter(([, v]) => Object.keys(v).length)); },
    // { rows, seed, nextCycleAt, etag, stale }
    async get(key) {
      const e = entryFor(key);
      const fresh = e.poi && e.spice && now() - e.poi.at < POI_TTL_MS && now() - e.spice.at < SPICE_TTL_MS && !resources?.due(key);
      // A feed copy that has gone stale or past its grace changes what is shown even when nothing new was fetched.
      if (e.view && (e.modeSeen !== resourceMode(e) || e.layoutSeen !== layout())) rebuild(e);
      if (!fresh) {
        const run = e.inflight || (e.inflight = refresh(key, e).finally(() => { e.inflight = null; }));
        // Stale-while-revalidate: only a first-ever load makes the visitor wait.
        if (!e.view) await run;
        else run.catch(() => {});
      }
      if (!e.view) throw new Error("no data");
      const stale = !(e.poi && e.spice && now() - e.spice.at < SPICE_TTL_MS * 4);
      return { ...e.view, stale };
    }
  };
}

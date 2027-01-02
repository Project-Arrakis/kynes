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
import { MAPS, CHARTS, partitionOf } from "./catalog.js";
import { RESOURCE_PT_COPIES } from "./resourceSource.js";
import { applyFieldList, fieldsForLayout } from "./spiceFields.js";

// The frame the plants' cells are laid over: the map's own bounds (the Deep Desert layout picture has another frame in /config, so every answer says which one it used).
const plantFrame = (m) => ({ minX: m.minX, maxX: m.maxX, minY: m.minY, maxY: m.maxY });
import { buildPlantIndex } from "./plantIndex.js";
import { staticKind } from "./web/js/kinds.js";
import { insidePlayable, playableArea, resourceAllowed } from "./web/js/resources.js";
import { readAreaMap } from "./web/js/hazards.js";

const MAX_ROWS = 30_000;
const POI_TTL_MS = 5 * 60_000;
const SPICE_TTL_MS = 15_000;

const str = (v, n) => (typeof v === "string" && v ? v.slice(0, n) : undefined);

export function sanitizeRow(row, publicTypes) {
  if (!row || typeof row !== "object" || !publicTypes.has(row.type)) return null;
  const x = Number(row.x);
  const y = Number(row.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || row.id === undefined || row.id === null) return null;
  // #514: the game's database keeps the fields of a copy that was deleted. The Console finds no copy for them and says so: null. They are on no map.
  if (onNoCopy(row)) return null;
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
  // The size class of a cave (small, medium or large), set by the operator's sidecar when the places file was made (#124): exactly one of those words, or nothing.
  if (row.caveSize === "small" || row.caveSize === "medium" || row.caveSize === "large") out.caveSize = row.caveSize;
  // A cave the game's files give an ultra rare loot spawner (#431), set by the converter's side file: only a plain `true` says so.
  if (row.ultraLoot === true) out.ultraLoot = true;
  if (name) out.name = name;
  if (subtype) out.subtype = subtype;
  if (label) out.subtypeLabel = label;
  if (sector) out.sector = sector;
  if (confidence) out.confidence = confidence;
  // Only a resource node can be spent, and only a plain `true` says so.
  if (row.spent === true && RESOURCE_TYPES.has(row.type)) out.spent = true;
  // An active spice field and a flour sand field belong to one running instance of the map (#213): the Console's row carries its
  // partition_id (from the field's map and dimension). It travels as `pt`; a row of an older Console, which does not
  // say it, has none.
  if (PER_INSTANCE_TYPES.has(row.type) && typeof row.partition_id === "number") {
    const pt = partitionOf(row.partition_id);
    if (pt !== null) out.pt = pt;
  }
  return out;
}

// The Console's row types that belong to one instance (#213). Every other row is a fixed place of the map type, the same in every copy of it.
export const PER_INSTANCE_TYPES = new Set(["spice_active", "flour_sand"]);
const onNoCopy = (row) => PER_INSTANCE_TYPES.has(row?.type) && row.partition_id === null;
// Is a row shown on instance `partition` (null: no instance known)? `untagged`: rows that do not say their instance are shown, and with no instance
// known every row of one is, which is right only on a map with at most one instance (review of #336).
// The feed resource list's tag: null when it has none; a tag that is present but not a partition id is -1, which names no copy, so the list is
// used on none (delta review N9: never shown as untagged on the default copy, it may be another copy's).
const copyTag = (raw) => (raw === undefined || raw === null ? null : partitionOf(raw) ?? -1);

export function rowOnInstance(row, partition, untagged) {
  if (!PER_INSTANCE_TYPES.has(row.type)) return true;
  if (row.pt === undefined || partition === null) return untagged;
  return row.pt === partition;
}

// The types the resource feed supplies. Console rows of these types are replaced when the feed's list is complete and fresh.
export const RESOURCE_TYPES = new Set(["ore", "scrap", "flora"]);

// Can this resource node be on this map? It must lie inside the map's playable area (the Deep Desert's is its A1..I9 grid), and its kind must be one the game
// has on that map (no Jasmium in the Deep Desert). Anything that is not a resource node passes.
// `frame` is the rectangle to judge by when it is not the map's own: that of the picture drawn (#453).
export function nodeVerdict(mapKey, row, frame = null) {
  if (!RESOURCE_TYPES.has(row.type) || (row.type === "scrap" && isWreckPlace(row))) return "ok"; // a shipwreck is a place, not a node
  const def = MAPS[mapKey];
  if (!def) return "ok";
  if (!insidePlayable(playableArea(mapKey, plantFrame(frame || def)), row.x, row.y)) return "outside";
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
// The row's state comes from the feed alone: an ore or scrap node is live, or farmed when `sp` says it was harvested; a plant row is a plant spot, state possible (the reader lists
// every place the game put a plant, and a plant's harvest is not in its memory), so no plant is ever called live or farmed. The Console's own rows have no state.
export function feedRowToRow(r, publicTypes) {
  if (!r || typeof r !== "object" || !RESOURCE_TYPES.has(r.t)) return null;
  const raw = typeof r.i === "string" || typeof r.i === "number" ? String(r.i) : "";
  if (!raw || raw.length > 63) return null; // a longer id would be cut short, and two nodes could end up sharing one
  const id = `r${raw}`;
  const spent = r.t !== "flora" && (r.sp === 1 || r.sp === true);
  const row = sanitizeRow({ id, type: r.t, subtype: subtypeOf(r.s), x: r.x, y: r.y, z: r.z, spent }, publicTypes);
  // live (the node is there), farmed (harvested, not back yet: not live) or possible (a place where one can be): set here, never copied from a row
  if (row) row.state = r.t === "flora" ? "possible" : spent ? "farmed" : "live";
  return row;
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
//     "PolarCap": [ ... ],
//     "Overmap": [ ... ],                     // a chart: these rows are all it shows (#326)
//     "hazardAreas": { "HaggaBasin": [ { "kind", "rings" } ] } }  // #460: the outlines of the quicksand, drumsand and radiation areas (web/js/hazards.js)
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
  for (const key of [...Object.keys(MAPS), ...Object.keys(CHARTS)]) {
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
  if (Object.hasOwn(data, "hazardAreas")) {
    const { areas, reason } = readAreaMap(data.hazardAreas);
    if (!areas) return { byMap, areasReason: reason }; // the areas only: the places of the file are still taken
    byMap.hazardAreas = areas;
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
        if (parsed.byMap) {
          if (parsed.areasReason) {
            if (cache.byMap.hazardAreas) parsed.byMap.hazardAreas = cache.byMap.hazardAreas; // the last good ones stay
            log("map.places.areas_refused", { reason: parsed.areasReason });
          }
          cache = { mtime: st.mtimeMs, byMap: parsed.byMap };
        } else {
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
const NO_FIELD_LISTS = Object.freeze({});

// A places-file subtype that the Console may serve under another subtype: the Console types seven outposts (the Pyon
// villages and the like) as a plain landmark. The same place is not drawn twice.
const ALSO_SERVED_AS = Object.freeze({ EnemyOutpost: ["ExplorationPointOfInterest"], EnemyLaborOutpost: ["ExplorationPointOfInterest"] });

// A places-file subtype that stands in for a row of the Console's: the Console serves the Trial of Aql's caves as plain Sietches, so the Console's Sietch at
// the same spot is dropped and the place is drawn as what it is (the Trial of Aql), not filed under Sietch.
const REPLACES = Object.freeze({ AqlTrialCave: ["Sietch"], AqlSietchTalab: ["Sietch"] });

const CAVE_SIZE_WORDS = new Set(["small", "medium", "large"]);

// The places file's row is a duplicate of a Console row (the Console serves the caves) and is dropped, but its cave size is the one thing the Console does not have (#124, #288):
// that field, and the ultra rare loot mark (#431), are copied onto the nearest Console row of the same kind within SAME_PLACE_UU, never over one the row has, never any other field. The Console's row is copied
// (the input list is the cached Console list and must not change).
export function mergePlaces(consoleRows, placeRows) {
  let out = [...consoleRows];
  const marked = new Map(); // a Console row -> its copy that carries the marks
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
    else if (p.subtype === "Cave") {
      // the two marks the Console does not have: the size (#288) and ultra rare loot (#431)
      const size = CAVE_SIZE_WORDS.has(p.caveSize) ? p.caveSize : null;
      const ultra = p.ultraLoot === true;
      if (!size && !ultra) continue;
      let near = null;
      let best = Infinity;
      for (const r of byKind.get(`${p.type}|${p.subtype}`) || []) {
        const d = Math.hypot(r.x - p.x, r.y - p.y);
        if (d <= SAME_PLACE_UU && d < best) { best = d; near = r; }
      }
      if (!near) continue;
      const cur = marked.get(near) || near;
      const add = {};
      if (size && !cur.caveSize) add.caveSize = size;
      if (ultra && !cur.ultraLoot) add.ultraLoot = true;
      if (!Object.keys(add).length) continue;
      const at = out.indexOf(cur);
      if (at >= 0) { const copy = { ...cur, ...add }; marked.set(near, copy); out[at] = copy; }
    }
  }
  return out;
}

export function createStaticStore({ client, publicTypes, now = Date.now, log = () => {}, places = () => NO_PLACES, layout = () => null, spiceFields = () => NO_FIELD_LISTS, resources = null, frame = () => null }) {
  const frameOf = (key) => plantFrame(frame(key) || MAPS[key]); // the drawn picture's rectangle, or the map's own
  const frameKey = (key) => (MAPS[key] ? Object.values(frameOf(key)).join() : "");
  const allowed = new Set(publicTypes);
  const entries = new Map(); // mapKey -> { poi, spice, inflight, view }
  // With KYNES_FEED_SPLIT on (#273): `map:pt` -> an entry of its own for one running sietch, with its own copy of the feed's list for that sietch. At most four in all,
  // the one looked at least recently goes first (a Map keeps the order: a look deletes and sets again). A sietch whose list cannot be had is served by the map's entry above, as before.
  const subs = new Map();
  const fallbackSaid = new Map(); // `map:pt` -> when the fallback was last logged

  function entryFor(key) {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { key, pt: null, poi: null, spice: null, inflight: null, view: null }));
    return e;
  }
  function subFor(key, pt) {
    const k = `${key}:${pt}`;
    let e = subs.get(k);
    if (e) { subs.delete(k); subs.set(k, e); return e; }
    while (subs.size >= RESOURCE_PT_COPIES) {
      const [oldKey, old] = subs.entries().next().value;
      subs.delete(oldKey);
      resources?.drop?.(old.key, old.pt);
    }
    e = { key, pt, poi: null, spice: null, inflight: null, view: null };
    subs.set(k, e);
    return e;
  }

  // What the per-map filter dropped, per map and per source of rows ("console", "places", "feed"): so a wrong allow-list row shows up as a kind that vanished
  // from a map. Counts and game kinds only, nothing about a player.
  const dropped = new Map();
  const leftOut = new Set(); // the maps with fields on no copy, said once in the log until there are none (#514)
  // The rows that may be on the map and what was dropped, as { out, tally }; `report` records the tally (so a list in two parts is reported once).
  function sift(mapKey, rows) {
    const tally = { outside: 0, kind: 0, kinds: {} };
    const out = [];
    const drawn = mapKey ? frame(mapKey) : null; // once for the list, not once for each of its rows
    for (const row of rows) {
      const verdict = mapKey ? nodeVerdict(mapKey, row, drawn) : "ok";
      if (verdict === "ok") { out.push(row); continue; }
      tally[verdict] += 1;
      const slug = staticKind(row.type, row.subtype || row.name, "").key;
      tally.kinds[slug] = (tally.kinds[slug] || 0) + 1;
    }
    return { out, tally };
  }
  const addTallies = (a, b) => {
    const kinds = { ...a.kinds };
    for (const [k, v] of Object.entries(b.kinds)) kinds[k] = (kinds[k] || 0) + v;
    return { outside: a.outside + b.outside, kind: a.kind + b.kind, kinds };
  };
  function judge(mapKey, source, rows) {
    const { out, tally } = sift(mapKey, rows);
    report(mapKey, source, tally);
    return out;
  }
  function report(mapKey, source, tally) {
    if (mapKey && tally.outside + tally.kind > 0) {
      if (!dropped.has(mapKey)) dropped.set(mapKey, {});
      dropped.get(mapKey)[source] = tally;
      log("map.resources.dropped", { map: mapKey, source, outside: tally.outside, kind: tally.kind, kinds: tally.kinds });
    } else if (mapKey && dropped.get(mapKey)) delete dropped.get(mapKey)[source];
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

  // The feed's rows as page rows in two parts, built once per copy (the same array of rows means the same result): the ore and scrap (they change by the
  // minute, as nodes are spent) and the plants (they never do: a plant is never spent, and they move only when the game places them again). The plants part is
  // signed by its own rows, so a copy whose plants did not change keeps the plants it built before, and so their index: nothing of the 80,000 is converted,
  // filtered or indexed again for a spent ore (issue 81).
  function feedParts(e, copy) {
    const framed = frameKey(e.key);
    if (e.feedBuilt?.source === copy.rows && e.feedBuilt.framed === framed) return e.feedBuilt;
    const nodes = []; const plantsRaw = [];
    const sig = createHash("sha1");
    for (const r of copy.rows) {
      if (r && r.t === "flora") { plantsRaw.push(r); sig.update(`${r.i}|${r.s}|${r.x}|${r.y}|${r.z}\n`); } else {
        const row = feedRowToRow(r, allowed);
        if (row) nodes.push(row);
      }
    }
    // a frame other than the map's own is part of the tag: cells of one rectangle are never read as another's
    const tag = sig.update(`${plantsRaw.length}${framed === Object.values(plantFrame(MAPS[e.key])).join() ? "" : `|${framed}`}`).digest("hex").slice(0, 16);
    let plants = e.feedBuilt?.plants?.tag === tag ? e.feedBuilt.plants : null;
    if (!plants) {
      const built = [];
      for (const r of plantsRaw) { const row = feedRowToRow(r, allowed); if (row) built.push(row); }
      const sifted = sift(e.key, built);
      plants = { tag, rows: sifted.out, tally: sifted.tally, index: sifted.out.length ? buildPlantIndex(sifted.out, frameOf(e.key)) : null, frame: frameOf(e.key) };
    }
    const siftedNodes = sift(e.key, nodes);
    report(e.key, "feed", addTallies(siftedNodes.tally, plants.tally));
    e.feedBuilt = { source: copy.rows, framed, nodes: siftedNodes.out, plants };
    return e.feedBuilt;
  }

  // What the page is shown for ore, scrap and plants right now: "live" (the feed's list), "stale" (the feed's list, which
  // has not been confirmed for a minute) or null (the Console's own rows).
  function resourceMode(e) {
    return resources ? resources.peek(e.key, e.pt ?? null).state : null;
  }

  function rebuild(e) {
    let mode = resourceMode(e);
    e.copySeen = resources ? resources.peek(e.key, e.pt ?? null).copy : null;
    e.modeSeen = mode;
    let omitted = 0;
    const placesNow = places();
    const layoutNow = layout();
    e.layoutSeen = layoutNow;
    e.frameSeen = frameKey(e.key);
    const base = e.baseBuilt;
    let copy = mode ? resources.peek(e.key, e.pt ?? null).copy : null;
    // A "complete" list with nothing in it is a reader that found nothing, not a map without ore: keep the Console's rows.
    e.feedEmpty = false;
    let parts = copy ? feedParts(e, copy) : null;
    if (parts && !parts.nodes.length && !parts.plants.rows.length) { copy = null; mode = null; parts = null; e.feedEmpty = true; }
    if (copy) omitted = copy.omitted || 0; // nodes the feed left out for its size cap, plants first: the page says so
    // The merged static part changes only when the Console's list, the places file or the feed's list changes.
    if (e.judged?.poi !== e.poi || e.judged?.framed !== e.frameSeen) e.judged = { poi: e.poi, framed: e.frameSeen, rows: judge(e.key, "console", e.poi?.rows || []) };
    if (!base || base.framed !== e.frameSeen || base.poi !== e.poi || base.places !== placesNow || base.layout !== layoutNow || base.feed !== (copy ? copy.rows : null) || base.nodes !== (parts?.nodes ?? null)) {
      const extra = clean(placesForMap(placesNow, e.key, layoutNow), e.key, "places").map((r) => ({ ...r, id: `p-${r.id}`.slice(0, 64) }));
      const merged = mergePlaces(e.judged.rows, extra);
      // the Console's ore, scrap and plants go, the feed's ore and scrap take their place (the plants are added below, from their own part)
      const fed = copy ? mergeResources(merged, parts.nodes, true) : merged;
      // `plain`: the same without the feed's list, for an instance the feed's list is not of (#213)
      e.baseBuilt = { framed: e.frameSeen, poi: e.poi, places: placesNow, layout: layoutNow, feed: copy ? copy.rows : null, nodes: parts?.nodes ?? null, rows: fed, plain: merged, plainHash: copy ? "" : null, hash: createHash("sha1").update(JSON.stringify(fed)).digest("hex") };
    }
    // What is shared by every view of this map; the views of one instance are made from it on demand (viewFor) and kept until the next rebuild.
    // #372: the live layout's list of spice fields, when the operator gave one; the server's rows are judged by it per view (which field is active differs by
    // sietch). Not before the server's fields have been read: there is nothing yet to say which field is active.
    const fieldList = e.key === "DeepDesert" && e.spice ? fieldsForLayout(spiceFields(), layoutNow) : null;
    e.parts = {
      fields: fieldList ? { list: fieldList, layout: layoutNow } : null,
      plants: parts ? parts.plants : null, mode, omitted, copy, copyPt: copy ? copyTag(copy.pt) : null,
      spice: e.spice?.rows || [], seed: e.spice?.seed || null, nextCycleAt: e.spice?.nextCycleAt || null
    };
    e.views = new Map();
    e.view = true;
  }

  // The answer for one instance (#213). `partition`: the instance (null while none is known: the whole map, as before). `untagged`: the map has at most
  // one instance running, so data whose instance is not known is shown. The feed's resource list is ONE game process's: it is used where its tag `pt`
  // names this instance, or, untagged, only while the map has one instance; elsewhere the Console's own places are shown, without a live state, and
  // the answer says why (resourcesHere).
  // `multi`: the map has two or more copies, so an untagged list shown here (the default copy) may be from a different sietch; part of
  // the answer and so of its entity tag (delta review N4: a 304 never keeps a note that no longer holds, or hides one that does).
  function viewFor(e, partition, untagged, multi = false) {
    const P = e.parts;
    const feedOn = Boolean(P.copy) && (P.copyPt === null || partition === null ? untagged : P.copyPt === partition);
    const oneSietch = feedOn && P.copyPt === null && multi;
    const vk = `${partition}|${untagged}|${feedOn}|${oneSietch}`;
    const hit = e.views.get(vk);
    if (hit) return hit;
    const plants = feedOn ? P.plants : null;
    const plantRows = plants ? plants.rows : [];
    const live = plants && plants.rows.length ? { count: plants.rows.length, tag: plants.tag, index: plants.index, frame: plants.frame } : null;
    const served = P.spice.filter((r) => rowOnInstance(r, partition, untagged));
    const spiceRows = P.fields ? applyFieldList(served, P.fields.list, { layout: P.fields.layout, idle: allowed.has("spice") }) : served;
    let baseRows = e.baseBuilt.rows;
    let baseHash = e.baseBuilt.hash;
    if (P.copy && !feedOn) {
      baseRows = e.baseBuilt.plain;
      e.baseBuilt.plainHash ||= createHash("sha1").update(JSON.stringify(baseRows)).digest("hex");
      baseHash = e.baseBuilt.plainHash;
    }
    const mode = feedOn ? P.mode : null;
    const omitted = feedOn ? P.omitted : 0;
    const resourcesHere = P.copy && !feedOn ? "not-per-sietch" : oneSietch ? "from-one-sietch" : null;
    const rest = { spice: spiceRows, seed: P.seed, nextCycleAt: P.nextCycleAt, resources: mode, omitted, resourcesHere };
    const tagOf = (extra) => `"${createHash("sha1").update(baseHash).update(plants ? plants.tag : "").update(JSON.stringify(rest)).update(extra).digest("hex").slice(0, 16)}"`;
    const rows = baseRows.concat(plantRows, spiceRows);
    // the answer of the area mode: the plants are not in the rows, the page asks for them by area (plantsByArea says how many there are and which list)
    const view = {
      full: { rows, etag: tagOf("") },
      area: live ? { rows: baseRows.concat(spiceRows), etag: tagOf("area"), plantsByArea: { count: live.count, tag: live.tag, frame: live.frame, state: "possible" } } : { rows, etag: tagOf(""), plantsByArea: null },
      live, seed: P.seed, nextCycleAt: P.nextCycleAt, resources: mode, omitted, resourcesHere
    };
    e.views.set(vk, view);
    return view;
  }

  async function refresh(key, e, { feed = true } = {}) {
    const mapDef = MAPS[key];
    const t = now();
    const wantPoi = !e.poi || t - e.poi.at >= POI_TTL_MS;
    const wantSpice = !e.spice || t - e.spice.at >= SPICE_TTL_MS;
    const jobs = [];
    // The feed's resource list (never throws; a failure leaves the last copy, which rebuild() judges by its age).
    if (feed && resources?.due(key, null)) jobs.push(resources.ensure(key, null));
    if (wantPoi) {
      jobs.push(client.getJson("/api/map/poi", { map: mapDef.actorMap }).then((body) => {
        e.poi = { rows: clean(body?.rows), at: now() }; // judged at the rebuild, by the picture drawn then (#533)
      }));
    }
    if (wantSpice) {
      jobs.push(client.getJson("/api/map/spice", { map: mapDef.actorMap }).then((body) => {
        const rows = clean(body?.rows);
        const count = Array.isArray(body?.rows) ? body.rows.filter(onNoCopy).length : 0;
        if (count && !leftOut.has(key)) log("map.fields.no_copy", { map: key, count });
        if (count) leftOut.add(key); else leftOut.delete(key);
        const seed = typeof body?.currentSeed === "string" && body.currentSeed ? body.currentSeed.slice(0, 64) : null;
        const next = typeof body?.nextCycleAt === "string" && body.nextCycleAt ? body.nextCycleAt.slice(0, 40) : null;
        e.spice = { rows, seed, nextCycleAt: next, at: now() };
      }));
    }
    const results = await Promise.allSettled(jobs);
    if (feed) e.feedTried = true; // the feed's plain list has been asked for (or was not due) at least once: a look at the map's entry no longer has to wait for it
    const failed = results.filter((r) => r.status === "rejected");
    for (const f of failed) log("map.static.refresh_failed", { map: key, route: f.reason?.route || "", status: f.reason?.status || 0 });
    rebuild(e);
    if (failed.length && !e.poi && !e.spice) throw failed[0].reason;
  }

  // The same rows in two parts (#346): the places, with a count of each kind of node, and the ore, scrap and plant nodes on their own. A phone shows
  // the places while the nodes (most of a large map's answer) are still on their way. Made when first asked for and kept with the view.
  const isNode = (r) => RESOURCE_TYPES.has(r.type) && !(r.type === "scrap" && isWreckPlace(r));
  const nodeMemo = new WeakMap(); // #351: by the first node row: { nodes, about, kinds }, so the same rows are not written out again at every rebuild
  function splitOf(view) {
    if (view.split) return view.split;
    const places = [];
    const nodes = [];
    for (const r of view.full.rows) (isNode(r) ? nodes : places).push(r);
    let held = nodes.length ? nodeMemo.get(nodes[0]) : null;
    if (!held || held.nodes.length !== nodes.length || !held.nodes.every((r, i) => r === nodes[i])) {
      held = { nodes, ...countNodes(nodes) };
      if (nodes.length) nodeMemo.set(nodes[0], held);
    }
    const { about, kinds } = held;
    view.split = {
      apart: { rows: places, etag: `"${createHash("sha1").update(`${view.full.etag}|apart`).digest("hex").slice(0, 16)}"`, nodes: { ...about, kinds } },
      only: { rows: nodes, etag: `"n-${about.tag}"`, nodes: about }
    };
    return view.split;
  }
  // The nodes' tag, and how many of each kind there are.
  function countNodes(nodes) {
    const kinds = new Map();
    for (const r of nodes) {
      const k = JSON.stringify([r.type, r.subtype, r.name, r.subtypeLabel, r.spent]);
      const have = kinds.get(k);
      if (have) have.n += 1;
      else kinds.set(k, { type: r.type, ...(r.subtype ? { subtype: r.subtype } : {}), ...(r.name ? { name: r.name } : {}), ...(r.subtypeLabel ? { subtypeLabel: r.subtypeLabel } : {}), ...(r.spent ? { spent: true } : {}), n: 1 });
    }
    const tag = createHash("sha1").update(JSON.stringify(nodes)).digest("hex").slice(0, 16);
    return { about: { count: nodes.length, tag }, kinds: [...kinds.values()] };
  }

  // The answer from one entry, built from its view.
  function answer(e, { plants: mode, nodes = null, partition = null, untagged = true, multi = false } = {}) {
    if (!e.view) throw new Error("no data");
    const stale = !(e.poi && e.spice && now() - e.spice.at < SPICE_TTL_MS * 4);
    const view = viewFor(e, partition, untagged, multi);
    const v = nodes ? splitOf(view)[nodes] : mode === "area" ? view.area : view.full;
    const out = { rows: v.rows, etag: v.etag, ...(v.nodes ? { nodes: v.nodes } : {}), plantsByArea: v.plantsByArea ?? null, seed: view.seed, nextCycleAt: view.nextCycleAt, resources: view.resources, omitted: view.omitted, stale };
    if (view.resourcesHere) out.resourcesHere = view.resourcesHere;
    return out;
  }

  // Waits for a read, but never longer than this: a visitor is not held by a feed that has stopped answering (#343).
  const WAIT_MS = 5_000;
  function atMost(run) {
    let timer;
    return Promise.race([run.catch(() => {}), new Promise((done) => { timer = setTimeout(done, WAIT_MS); timer.unref?.(); })]).finally(() => clearTimeout(timer));
  }

  // Starts a refresh of an entry and says whether it asks the feed's plain list (a refresh for a sietch reads the Console's places and fields only, #316).
  function startRefresh(e, feed) {
    e.inflightFeed = feed;
    return (e.inflight = refresh(e.key, e, { feed }).finally(() => { e.inflight = null; e.inflightFeed = false; }));
  }

  // The answer from the map's own entry.
  async function serve(e, opts = {}) {
    const key = e.key;
    const fresh = e.poi && e.spice && now() - e.poi.at < POI_TTL_MS && now() - e.spice.at < SPICE_TTL_MS && !resources?.due(key, null);
    const lapsed = Boolean(resources?.lapsed?.(key, null)); // asked before the refresh below starts
    // A feed copy that has gone stale or past its grace (or was replaced) changes what is shown even when nothing new was fetched.
    if (e.view && (e.modeSeen !== resourceMode(e) || e.layoutSeen !== layout() || e.frameSeen !== frameKey(key) || e.copySeen !== (resources ? resources.peek(key, null).copy : null))) rebuild(e);
    if (!fresh) {
      const joinedNoFeed = Boolean(e.inflight) && !e.inflightFeed;
      let run = e.inflight || startRefresh(e, true);
      // A refresh that only read the places and fields (a sietch's, loadBase) is in flight: when it is done the plain list is asked for if it was never asked for or is due,
      // so back to back refreshes for sietches cannot leave the plain list (the fallback of a sietch) unrefreshed until its grace is over (#316).
      if (joinedNoFeed) {
        const next = () => (!e.feedTried || resources?.due(key, null) ? (e.inflight || startRefresh(e, true)) : undefined);
        run = run.then(next, (err) => { if (!e.view) throw err; return next(); });
      }
      // Stale-while-revalidate: only a first-ever load makes the visitor wait (and the first look after the places were read for a sietch only: the plain list was not asked for then).
      if (!e.view || !e.feedTried) await run;
      else if (lapsed) await atMost(run);
      else run.catch(() => {});
    }
    return answer(e, opts);
  }

  // The map's places and fields (the Console's lists), kept ONCE for the map and read by every sietch entry (#273): a sietch entry makes no Console ask of its own.
  // Same freshness and the same stale-while-revalidate as the map's own entry; it does not ask for the feed's plain list (the sietch entries ask for theirs).
  async function loadBase(key) {
    const m = entryFor(key);
    const fresh = m.poi && m.spice && now() - m.poi.at < POI_TTL_MS && now() - m.spice.at < SPICE_TTL_MS;
    if (fresh) return m;
    // the same in-flight refresh as the map's own entry (one Console ask for a list, whoever wants it)
    const run = m.inflight || startRefresh(m, false);
    // like the map's own entry: only a first-ever load makes the visitor wait; a list that keeps failing while the other is held does not hold every look back
    if (!m.view) await run;
    else run.catch(() => {});
    return m;
  }

  // The answer from one sietch's entry: the map's places and fields (loadBase) and its own copy of the feed's list.
  async function serveSub(e, opts = {}) {
    const key = e.key;
    const m = await loadBase(key);
    const changed = e.poi !== m.poi || e.spice !== m.spice;
    e.poi = m.poi;
    e.spice = m.spice;
    if (!e.view || changed || e.modeSeen !== resourceMode(e) || e.layoutSeen !== layout() || e.frameSeen !== frameKey(key) || e.copySeen !== resources.peek(key, e.pt).copy) {
      if (resources.due(key, e.pt)) {
        const lapsed = Boolean(resources.lapsed?.(key, e.pt));
        const run = e.inflight || (e.inflight = resources.ensure(key, e.pt).finally(() => { e.inflight = null; }));
        if (!e.view) await run; // the first look at a sietch waits for its list, as the first look at a map does
        else if (lapsed) await atMost(run); // and so does the first look after a quiet spell (#343)
        else run.catch(() => {});
      }
      rebuild(e);
    } else if (resources.due(key, e.pt)) {
      const lapsed = Boolean(resources.lapsed?.(key, e.pt));
      const run = e.inflight || (e.inflight = resources.ensure(key, e.pt).finally(() => { e.inflight = null; }));
      if (lapsed) { await atMost(run); rebuild(e); } else run.catch(() => {});
    }
    return answer(e, opts);
  }

  // Said at most once a minute for a sietch: its list could not be had, so the single list answers (counts and words only).
  function sayFallback(key, partition) {
    const k = `${key}:${partition}`;
    const t = now();
    if (t - (fallbackSaid.get(k) ?? -Infinity) < 60_000) return;
    fallbackSaid.delete(k);
    fallbackSaid.set(k, t);
    while (fallbackSaid.size > 64) fallbackSaid.delete(fallbackSaid.keys().next().value); // a few sietches ever run; the cap keeps a stream of odd ones from growing it
    const st = resources.inspect?.(key, partition) || { state: "none" };
    // "held": the feed was found not to serve `pt` (nothing is asked for a while); "none": there is no copy of this sietch's list (not asked for yet, or pushed out and asked for less than 30 seconds ago)
    // "expired": the copy held is past its grace (#343); "empty": a usable list with no usable row for this sietch
    const why = st.state === "none" ? (resources.perSietchAvailable?.(key) === false ? "held" : "none") : st.state === "live" || st.state === "stale" ? (st.used === false ? "expired" : "empty") : st.state;
    log("map.resources.sietch_fallback", { map: key, partition, why, ...(st.reason ? { reason: st.reason } : {}) });
  }

  const charts = new Map(); // key -> { places, view }
  return {
    // #460: the places file's hazard areas, or null: none, or hazards are not among what this map publishes.
    hazardAreas() {
      if (!allowed.has("hazard")) return null;
      const areas = places().hazardAreas;
      return areas && Object.values(areas).some((list) => list.length) ? areas : null;
    },
    // A chart (#326) is the operator's places of it and nothing else: the Console and the feed are never asked. Only places ("poi") are taken.
    // Null for a key that is no chart. Built once for each version of the places file.
    chart(key) {
      if (!Object.hasOwn(CHARTS, key)) return null;
      const placesNow = places();
      const held = charts.get(key);
      if (held && held.places === placesNow) return held.view;
      const rows = clean(placesForMap(placesNow, key, null), key, "places").filter((r) => r.type === "poi").map((r) => ({ ...r, id: `p-${r.id}`.slice(0, 64) }));
      const view = { rows, etag: `"${createHash("sha1").update(key).update(JSON.stringify(rows)).digest("hex").slice(0, 16)}"`, stale: false, seed: null, nextCycleAt: null, resources: null, omitted: 0, resourcesHere: null };
      charts.set(key, { places: placesNow, view });
      return view;
    },
    // Where each map's resource list comes from and why, for the status: { HaggaBasin: { state, ... }, ... } (counts and words only)
    // A complete list that holds no usable row is `empty` and not used: the store, not the source, knows that the Console's rows were kept.
    resourceStates() {
      return Object.fromEntries(Object.keys(MAPS).map((k) => {
        if (!resources) return [k, { state: "none" }];
        const st = resources.inspect(k);
        const state = entries.get(k)?.feedEmpty && (st.state === "live" || st.state === "stale") ? { ...st, state: "empty", used: false } : st;
        // with the setting on and a sietch looked at: its own list's state, for each (counts and words only; #273)
        const mine = [...subs.values()].filter((sub) => sub.key === k);
        if (!mine.length || !resources.inspect) return [k, state];
        const sietches = {};
        for (const sub of mine) {
          const one = resources.inspect(k, sub.pt);
          sietches[String(sub.pt)] = sub.feedEmpty && (one.state === "live" || one.state === "stale") ? { ...one, state: "empty", used: false } : one;
        }
        return [k, { ...state, sietches }];
      }));
    },
    // What the per-map filter dropped last time, per map and source: { HaggaBasin: { feed: { outside, kind, kinds } } }
    dropped() { return Object.fromEntries([...dropped].filter(([, v]) => Object.keys(v).length)); },
    // { rows, seed, nextCycleAt, etag, stale }; with { plants: "area" } and a live list of plants the plants are left out of the rows and
    // `plantsByArea` ({ count, tag }) says how many there are: they are asked for by area (plants(key)). Without a live list the rows hold the Console's plants.
    // `partition` and `untagged`: which instance of the map is asked for (#213, see viewFor); without them, the whole map as before.
    async get(key, opts = {}) {
      const { partition = null } = opts;
      // #273: with the setting on, a sietch is served from its own list; when that cannot be had the map's single list answers, exactly as with the setting off
      if (resources?.perSietch === true && partition !== null && MAPS[key]) {
        if (resources.perSietchAvailable?.(key)) {
          const sub = subFor(key, partition);
          let out = null;
          try { out = await serveSub(sub, opts); } catch { /* the map's own entry answers below */ }
          if (out && out.resources) return out;
        } else {
          // the feed does not serve `pt`: nothing to keep, in the store or in the source
          for (const [k, sub] of [...subs]) if (sub.key === key) { subs.delete(k); resources.drop?.(sub.key, sub.pt); }
        }
        sayFallback(key, partition);
      }
      return serve(entryFor(key), opts);
    },
    // The plants of a map by area: { tag, count, kinds, index, density(z), tile(z, x, y) }, or null when the plants are not a live list (they are in the rows then).
    async plants(key, { partition = null, untagged = true } = {}) {
      try { await this.get(key, { partition, untagged }); } catch { return null; }
      // the sietch's own entry when it is the one that answered (its list is of this sietch), else the map's
      const own = partition !== null ? subs.get(`${key}:${partition}`) : null;
      const e = own?.parts?.copy && own.parts.copyPt === partition && own.parts.mode ? own : entries.get(key);
      const live = e?.view ? viewFor(e, partition, untagged).live : null;
      return live && live.index ? { tag: live.tag, count: live.count, frame: live.frame, kinds: live.index.kinds, index: live.index, density: live.index.density, tile: live.index.tile } : null;
    }
  };
}

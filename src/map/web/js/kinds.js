// kinds.js -- which kind of thing an item is, and which group of the left panel holds the kind.
//
// Pure: no DOM. (It reads only resources.js, which is pure data too.) The panel, the renderer and the tests all read it.
//
// A "kind" is one row of the panel: a key (letters, digits, "-" and "_" only, so it can travel in the page link), a label,
// and the group it sits under. Groups follow the reference map panel: Points of interest, Spice, Resources, Objectives,
// Enemy bases, Representatives, Trainers, Trade & travel, Hazards, Other.

import { MAP_HAS_SPICE, MAP_RESOURCES, NODE_NAMES, RESOURCE_INFO, aliasSub, resourceName } from "./resources.js";

// Ore materials: the key a subtype starts with -> the name the game gives it (see resources.js).
export const MATERIALS = Object.fromEntries(Object.entries(RESOURCE_INFO).filter(([, r]) => r.ore).map(([k, r]) => [k, r.name]));

export const GROUPS = Object.freeze([
  { key: "poi", label: "Points of interest", color: "#7fc4ff" },
  { key: "spice", label: "Spice", color: "#b58cff", always: true },
  { key: "resource", label: "Resources", color: "#5fbf8f", always: true },
  { key: "objective", label: "Objectives", color: "#f2c94c" },
  { key: "intel", label: "Intel", color: "#6ec6ff" },
  { key: "enemy", label: "Enemy bases", color: "#e8743b" },
  { key: "rep", label: "Representatives", color: "#a8d65a" },
  { key: "trainer", label: "Trainers", color: "#8fd4c1" },
  { key: "trade", label: "Trade & travel", color: "#d4a373" },
  { key: "hazard", label: "Hazards", color: "#d44444" },
  { key: "other", label: "Other", color: "#9aa4b2" }
]);

// The live layers of the beta: creatures (sandworms) and weather (storms). Nothing else is offered.
export const LIVE_LAYERS = Object.freeze([
  { key: "creatures", label: "Creatures", rows: [{ key: "live-worm", label: "Sandworms", title: "The sandworms the server reports now" }] },
  { key: "weather", label: "Weather", rows: [{ key: "live-storm", label: "Sandstorms", title: "The Coriolis and sandstorms the server reports now" }] }
]);

// Rows that are listed even when nothing of them is on the map, so a group does not look broken when it is empty.
// "Resources" waits for the resource feed; its rows say so instead of reading as zero.
const SPICE_ROWS = [["spice-active", "Active blows"], ["spice-live", "Bubbling / erupting"], ["spice-idle", "Idle spice fields"]];
const resourceRows = (slugs) => slugs.map((s) => [`res-${s}`, resourceName(s)]);
// Every resource the game has (the list when no map is named)...
export const CANONICAL = Object.freeze({ spice: SPICE_ROWS, resource: resourceRows(Object.keys(RESOURCE_INFO)) });
// ...and the rows of one map: Spice is listed unless the map has none; resources are listed from the map's data only (a row appears when the data has that resource, as in
// the operator's own map), never from a hand-kept list.
export function canonicalFor(mapKey) {
  const list = MAP_RESOURCES[mapKey];
  // a map known to have no spice has no Spice rows (and the panel then has no Spice group); an unknown map keeps them
  return list ? { spice: MAP_HAS_SPICE[mapKey] === false ? [] : SPICE_ROWS, resource: [] } : CANONICAL;
}

// What a row says in place of a count when there is nothing of it.
export const EMPTY_WORDS = Object.freeze({ resource: "none discovered this cycle", spice: "none right now" });

// Kinds that start switched off. Idle spice fields are the whole pool, not what is about to blow (mentat #500).
export const DEFAULT_OFF = Object.freeze(["spice-idle"]);

// Things the beta does not publish: they are never drawn and have no row.
export const BETA_HIDDEN = Object.freeze(new Set(["npc", "civilian", "vehicle", "player"]));

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);

// The Console files these two as ore too (on the Polar Sink), besides the named materials; they have their own rows.
const ORE_ALSO = Object.freeze(["salvagedplastic", "irradiatedparts"]);
// The resource a node's internal name stands for, from the one table (resources.js NODE_NAMES): { slug, loose } or null.
export function nodeResource(sub) {
  const hit = NODE_NAMES[slug(sub)];
  return hit ? { slug: hit[0], loose: hit[1] === 1 } : null;
}
// The resource a row of type ore stands for (its slug), or null when no material of the page's own table has it (it then gets a row of its own, named by the game's marker text or, with none, its tidied internal name: there is no catch-all row).
export function oreSlug(sub) {
  const s = slug(sub);
  const hit = NODE_NAMES[s];
  if (hit) return hit[0];
  return Object.keys(MATERIALS).find((k) => s.startsWith(k)) || ORE_ALSO.find((k) => s.startsWith(k)) || null;
}

// Static items (places and fields). `sub` is the lower-case alphanumeric subtype, `title` what the page calls it.
export function staticKind(cat, sub, title) {
  const s = slug(sub);
  const row = (key, group, label) => ({ key, group, label });
  switch (cat) {
    case "spice_active": return row("spice-active", "spice", "Active blows");
    case "spice": return row("spice-idle", "spice", "Idle spice fields");
    case "flour": return row("res-flour", "resource", resourceName("flour"));
    case "ore": {
      const m = oreSlug(sub);
      return m ? row(`res-${m}`, "resource", resourceName(m)) : row(`res-${s || "ore"}`, "resource", title); // every ore type has its own row; never a catch-all
    }
    case "scrap": {
      const t = NODE_NAMES[s];
      if (t) return row(`res-${t[0]}`, "resource", resourceName(t[0])); // the one table of node names (resources.js), scrap electronics and impure fuel included
      const sc = aliasSub(s);
      if (sc.startsWith("scrapmetal")) return row("res-scrapmetal", "resource", resourceName("scrapmetal"));
      if (sc.startsWith("fuelcell")) return row("res-fuelcell", "resource", resourceName("fuelcell"));
      if (sc.startsWith("salvagedplastic")) return row("res-salvagedplastic", "resource", resourceName("salvagedplastic"));
      if (sc.startsWith("irradiatedparts")) return row("res-irradiatedparts", "resource", resourceName("irradiatedparts"));
      return row(`res-${sc || "scrap"}`, "resource", title);
    }
    case "flora": {
      const t = NODE_NAMES[s];
      if (t) return row(`res-${t[0]}`, "resource", resourceName(t[0]));
      if (s.startsWith("primrose")) return row("res-primrose", "resource", resourceName("primrose"));
      if (s.startsWith("brittle")) return row("res-brittlebush", "resource", resourceName("brittlebush"));
      if (s.startsWith("saguaro")) return row("res-saguaro", "resource", resourceName("saguaro"));
      return row(`res-${s || "plant"}`, "resource", title);
    }
    case "station": return s.startsWith("buried") ? row("poi-buriedstation", "poi", "Buried Testing Station") : row("poi-station", "poi", title);
    case "cave": case "dungeon": case "sietch": case "wreck": return row(`poi-${cat}`, "poi", title);
    case "aql": return row("poi-aql", "poi", "Trial of Aql");
    case "landing": return row("trade-landing", "trade", "Overmap landing");
    case "fortress": case "enemy": return row(`enemy-${s || cat}`, "enemy", title);
    case "house": return row(`rep-${s || "house"}`, "rep", title);
    case "trainer": return row(`trainer-${s || "trainer"}`, "trainer", title);
    case "trading": return row(`trade-${s || "trade"}`, "trade", title);
    case "hazard": return row(`hazard-${s || "hazard"}`, "hazard", title);
    default:
      if (s === "intel") return row("intel-intel", "intel", "Intel pickup");
      if (/exploration|survey|pentashield|secretdoor/.test(s)) return row(`obj-${s}`, "objective", title);
      return row(`other-${s || "place"}`, "other", title);
  }
}

// Live items: one kind for all worms (and their breaches), one for all storms, the spice fields that are about to blow.
export function liveKind(cat) {
  switch (cat) {
    case "worm": case "breach": return "live-worm";
    case "storm": case "coriolis": return "live-storm";
    case "field": return "spice-live";
    case "ship": return "live-ship";
    default: return null;
  }
}

// Every kind key the panel lists (canonical rows and the live rows), for Show all and Hide all.
export const KIND_KEY = /^[a-z0-9_-]{1,48}$/;

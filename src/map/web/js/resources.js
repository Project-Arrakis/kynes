// resources.js -- which resources exist on which map, and what the game calls them. Pure data and two small functions: the server
// (which drops what cannot be on a map) and the page (the Resources list, the names) read this one file.
//
// The lists and the names follow the game's own data: each map's resource density tables say which marker types can occur on it, and the
// map legend and the item tables say what the game calls each one. Plants are not in the density tables (they are placed by their own
// spawners), so they are listed on the maps that have plants of any kind and are never removed by this list.
//
// A key is the lower-case marker name without "Ore", "Rock" or "Wreckage" (what the rest of the page calls `res-<key>`).

import { SECTOR_GRID } from "./place.js";

// THE RESOURCE NAMES: the game's own mechanism, not a table of our own. The names are the game's own marker-table text for each marker type (markerNames.js,
// GENERATED from the export by scripts/gen-marker-names.mjs, "XX_" removed), and a resource is named the way the game's own map names it: a node's type or
// feed subtype -> LIVE_KEY (the few subtypes the markers call by another name) -> its material key (RESOURCE_KEYS, the first one the lower-case type starts with) ->
// matName, the game's name for the material's ore, rock or wreckage rather than its pickup -> RESOURCE_LABEL when the game has no name -> the key in capitals.
// A type that is no material (the Polar Sink's Glacial Ice, Salvaged Plastic and Chromium Wreckage, a core fragment, poor ice) has a row of its own, named by its
// own marker type, or by its own words split apart (as the game's own map does) when the game has no name for it.
import { MARKER_NAMES, POLAR_ONLY_TYPES } from "./markerNames.js";

// The resource keys (spice is its own group on this page).
export const RESOURCE_KEYS = Object.freeze(["azurite", "rhyolite", "magnetite", "dolomite", "erythrite", "bauxite", "basalt", "jasmium", "stravidium", "titanium", "scrapmetal", "fuelcell", "primrose", "brittlebush", "saguaro", "flour"]);
// The resource labels: used only when the game has no name for a material.
const RESOURCE_LABEL = Object.freeze({ scrapmetal: "Scrap metal", fuelcell: "Fuel cell", brittlebush: "Brittle bush", flour: "Flour sand" });
// The live-node keys: a node's subtype that has another name among the markers. A scrap electronics pile is Salvaged Metal, impure fuel is the Fuel Cell.
export const NODE_ALIASES = Object.freeze({ impurefuel: "fuelcell", scrapelectronics: "scrapmetal", brittle: "brittlebush" });
export const aliasSub = (s) => { const k = Object.keys(NODE_ALIASES).find((a) => s.startsWith(a)); return k ? NODE_ALIASES[k] + s.slice(k.length) : s; };

const idOf = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
const isPickup = (type) => /(Pickup|Part)$/.test(type);
const materialOf = (lower) => RESOURCE_KEYS.find((k) => lower.startsWith(k)) || "";
const titleCase = (w) => w.charAt(0).toUpperCase() + w.slice(1);

// matName: material -> the game's name for it, from the types of the generated table (the ore, rock or wreckage first, a pickup or part only when there is nothing else).
const MAT_NAME = (() => {
  const out = {};
  for (const type of Object.keys(MARKER_NAMES).sort()) {
    const mat = materialOf(type.toLowerCase());
    if (mat && (!out[mat] || (isPickup(out[mat].type) && !isPickup(type)))) out[mat] = { type, name: MARKER_NAMES[type] };
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.name]));
})();
// A marker type of the table that is no material, by its lower-case id ("glacialice" -> "GlacialIce").
const OWN_TYPE = Object.freeze(Object.fromEntries(Object.keys(MARKER_NAMES).filter((t) => !materialOf(t.toLowerCase())).map((t) => [idOf(t), t])));

// Filed as an ore by the Console (its type ends in Ore, Rock or Crystal, or it is one of the Polar Sink's own: ice, plastic, irradiated parts). A fact about the type, not a name.
const ORE = new Set(["azurite", "rhyolite", "magnetite", "dolomite", "erythrite", "bauxite", "basalt", "jasmium", "stravidium", "titanium", "glacialice"]);
// The Polar Sink's own materials (the Console files them as ore): their marker types are in the Polar Sink's marker table only (read from the generated table).
const POLAR_OWN = Object.freeze(POLAR_ONLY_TYPES.map(idOf));
const nameOfKey = (k) => MAT_NAME[k] || (OWN_TYPE[k] && MARKER_NAMES[OWN_TYPE[k]]) || RESOURCE_LABEL[k] || titleCase(k);
// The resources the page has a row for: the materials, then the Polar Sink's own.
export const RESOURCE_INFO = Object.freeze(Object.fromEntries([...RESOURCE_KEYS, ...POLAR_OWN].map((k) => [k, Object.freeze({ name: nameOfKey(k), ore: ORE.has(k) })])));

// What can occur on each map: an explicit list per map, in the order its legend shows. Nothing is shared between maps, so a resource is on a map's list
// only because that map's own data has it (read from the live data of all three maps on 2026-12-13, with the Polar Sink's Jasmium from its live list of 2026-12-28 (#93); test/map-legend-per-map.test.js holds that census and
// fails when a list and the census differ). Hagga Basin: no titanium or stravidium. Deep Desert: no jasmium and NO primrose. Polar Sink: its own set
// (its ice, Salvaged Plastic and Irradiated Parts are filed by the Console as ore), no saguaro, no flour.
export const MAP_RESOURCES = Object.freeze({
  HaggaBasin: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "jasmium", "magnetite", "rhyolite", "scrapmetal", "fuelcell", "flour", "primrose", "brittlebush", "saguaro"]),
  DeepDesert: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "magnetite", "rhyolite", "stravidium", "titanium", "scrapmetal", "fuelcell", "flour", "brittlebush", "saguaro"]),
  PolarCap: Object.freeze(["azurite", "basalt", "erythrite", "jasmium", "rhyolite", "glacialice", "scrapmetal", "fuelcell", "salvagedplastic", "irradiatedparts", "primrose", "brittlebush"])
});

// The maps that have spice fields. The Polar Sink has none, so its legend has no Spice group.
export const MAP_HAS_SPICE = Object.freeze({ HaggaBasin: true, DeepDesert: true, PolarCap: false });
// no ships fall and no sandworms roam in the Polar Sink (#412)
export const MAP_HAS_SHIPS = Object.freeze({ HaggaBasin: true, DeepDesert: true, PolarCap: false });
export const MAP_HAS_WORMS = Object.freeze({ HaggaBasin: true, DeepDesert: true, PolarCap: false });

const LISTED = new Set(Object.values(MAP_RESOURCES).flat());
export const resourceName = (slug) => RESOURCE_INFO[slug]?.name || "";

// The plant layer is thinned on purpose (the feed's size cap, plants first). The words the page says about it, in the tooltip of the Resources count;
// "" when nothing was left out. A whole number only: anything else is no count (issue 81).
export const plantsThinnedText = (omitted) => (Number.isInteger(omitted) && omitted > 0 ? "Not every plant is shown" : "");

// The game puts "XX_" in front of some placeholder marker names (XX_Copper Ore is shown to the player as Copper Ore): the prefix is never shown.
export const cleanMarkerName = (s) => (typeof s === "string" ? s.replace(/^XX_/, "").trim() : s);

// THE function behind every resource name on the page. Give it a resource key ("azurite", "res-azurite"), a marker or node type ("AzuriteOre", "SaguaroSeed",
// "ScrapMetalWreckage", "XX_Copper Ore") or a feed subtype, and it returns the game's own marker-table text for it ("Copper Ore", "Agave Seeds", "Salvaged Metal"),
// the "XX_" prefix removed, by the lookup order above. It returns "" for something that is no resource of the table (the caller then splits the type's words).
// The legend rows, the chips, the hover title, the card, the search text, the screen-reader line and the page title all take the name from here, so an internal
// id (azurite, rhyolite, SaguaroSeed) never reaches the player's eyes.
export function resourceSlug(any) {
  const s = idOf(cleanMarkerName(String(any ?? "")).replace(/^res-/i, ""));
  if (!s) return "";
  const a = aliasSub(s);
  return materialOf(a) || POLAR_OWN.find((p) => a.startsWith(p)) || ""; // the Polar Sink's own types (a wreckage or part of one included)
}
export function displayName(any) {
  const k = resourceSlug(any);
  if (k) return resourceName(k);
  const id = aliasSub(idOf(cleanMarkerName(String(any ?? "")).replace(/^res-/i, "")));
  const own = OWN_TYPE[id]; // another marker type of the table (it is named by its own marker)
  return own ? MARKER_NAMES[own] : UNNAMED_TYPES[id] || "";
}
// Two Polar Sink types the game's marker tables do not name. The core fragment is the game's item "Core Fragments" (its text has the XX_ placeholder in front, which is never shown). Poor ice has no marker name and no item: "Poor ice" is the name of the game's resource-spawner group, the one name its files give it (#322).
export const UNNAMED_TYPES = Object.freeze({ corefragment: "Core Fragments", poorice: "Poor ice" });
const MAP_LABELS = Object.freeze({ HaggaBasin: "Hagga Basin", DeepDesert: "Deep Desert", PolarCap: "Polar Sink" });
// The hover line of a resource: the maps it is marked on (from the lists above, which follow the game's density tables). Nothing about what it gives or how it is used.
export function resourceTip(slug) {
  if (!RESOURCE_INFO[slug]) return "";
  const where = Object.keys(MAP_RESOURCES).filter((k) => MAP_RESOURCES[k].includes(slug)).map((k) => MAP_LABELS[k] || k);
  return where.length ? `Marked on: ${where.join(", ")}.` : "";
}

// Can a resource of this kind key ("res-jasmium") occur on this map? A kind this list does not know (an unusual node) is let through, never hidden.
export function resourceAllowed(mapKey, kk) {
  const list = MAP_RESOURCES[mapKey];
  if (!list) return true;
  const slug = String(kk || "").replace(/^res-/, "");
  // A kind no map lists at all is not judged by the lists; a kind some map has is kept off the maps that lack it.
  return !LISTED.has(slug) || list.includes(slug);
}

// The playable area of a map as a rectangle: the Deep Desert's is its A1..I9 sector grid; the others' is their frame (`bounds`).
export function playableArea(mapKey, bounds) {
  if (mapKey === "DeepDesert") {
    const g = SECTOR_GRID;
    return { minX: g.x0, maxX: g.x0 + g.divisions * g.cellX, minY: g.yTop - g.divisions * g.cellY, maxY: g.yTop };
  }
  // A frame that is missing a side, or has one that is not a number, or is empty, is no area to judge by: nothing is dropped for it (fail safe = keep).
  const ok = bounds && [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY].every(Number.isFinite) && bounds.maxX > bounds.minX && bounds.maxY > bounds.minY;
  return ok ? bounds : null;
}

// Is the point on the map? A point with no area to judge by counts as on it.
export function insidePlayable(area, x, y) {
  return !area || (x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY);
}

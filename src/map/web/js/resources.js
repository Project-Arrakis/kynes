// resources.js -- which resources exist on which map, and what the game calls them. Pure data and two small functions: the server
// (which drops what cannot be on a map) and the page (the Resources list, the names) read this one file.
//
// The lists and the names follow the game's own data: each map's resource density tables say which marker types can occur on it, and the
// map legend and the item tables say what the game calls each one. Plants are not in the density tables (they are placed by their own
// spawners), so they are listed on the maps that have plants of any kind and are never removed by this list.
//
// A key is the lower-case marker name without "Ore", "Rock" or "Wreckage" (what the rest of the page calls `res-<key>`).

import { SECTOR_GRID } from "./place.js";

// `ore`: filed as an ore by the Console (its marker type ends in Ore, Rock or Crystal). No mechanics are written here (what a node gives, how it is refined): that needs a cited rule, so the hover line says only where the resource is marked.
export const RESOURCE_INFO = Object.freeze({
  azurite: { name: "Copper Ore", ore: true },
  basalt: { name: "Basalt Stone", ore: true },
  bauxite: { name: "Aluminum Ore", ore: true },
  dolomite: { name: "Carbon Ore", ore: true },
  erythrite: { name: "Erythrite Crystal", ore: true },
  jasmium: { name: "Jasmium Crystal", ore: true },
  magnetite: { name: "Iron Ore", ore: true },
  rhyolite: { name: "Granite Stone", ore: true },
  stravidium: { name: "Stravidium Mass", ore: true },
  titanium: { name: "Titanium Ore", ore: true },
  glacialice: { name: "Glacial Ice", ore: true },
  scrapmetal: { name: "Salvaged Metal" },
  fuelcell: { name: "Fuel Cell" },
  salvagedplastic: { name: "Salvaged Plastic" },
  irradiatedparts: { name: "Chromium Wreckage" },
  flour: { name: "Flour Sand" },
  primrose: { name: "Primrose Field" },
  brittlebush: { name: "Brittle Bush" },
  saguaro: { name: "Agave Seeds" }
});

// The ONE table of internal names: the way the game, the Console and the feed spell a node's subtype (lower case, letters and digits only) -> the resource it
// is. The display name is resourceName(slug) (the game's own name for it, from its marker tables), plus "(loose)" for a pickup. The legend rows, the hover
// titles, the marker card, the search and the page links all read the name from here, so an internal name never reaches the page. Every subtype the three
// maps' data holds is here (test/map-display-names.test.js holds that census and fails on one that is not); a subtype not listed still finds its resource by its
// beginning (a new Wreckage or Part spelling of a known node), and a node that matches nothing is shown by its own name, tidied, and never as an internal one.
const ORE_ROOTS = ["azurite", "basalt", "bauxite", "dolomite", "erythrite", "jasmium", "magnetite", "rhyolite", "stravidium", "titanium"];
export const NODE_NAMES = Object.freeze({
  ...Object.fromEntries(ORE_ROOTS.flatMap((r) => [[`${r}ore`, [r, 0]], [`${r}pickup`, [r, 1]]])),
  dolomiterock: ["dolomite", 0],
  glacialice: ["glacialice", 0],
  irradiatedparts: ["irradiatedparts", 0],
  salvagedplastic: ["salvagedplastic", 0], salvagedplasticwreckage: ["salvagedplastic", 0],
  scrapmetal: ["scrapmetal", 0], scrapmetalpart: ["scrapmetal", 0], scrapmetalwreckage: ["scrapmetal", 0],
  fuelcell: ["fuelcell", 0], fuelcellpart: ["fuelcell", 0], fuelcellwreckage: ["fuelcell", 0], impurefuel: ["fuelcell", 0],
  scrapelectronics: ["scrapmetal", 0], scrapelectronicspart: ["scrapmetal", 0], scrapelectronicswreckage: ["scrapmetal", 0], // filed under Salvaged Metal (NODE_ALIASES)
  primrose: ["primrose", 0], primrosefield: ["primrose", 0],
  brittle: ["brittlebush", 0], brittlebush: ["brittlebush", 0],
  saguaro: ["saguaro", 0], saguaroseed: ["saguaro", 0]
});

// What can occur on each map: an explicit list per map, in the order its legend shows. Nothing is shared between maps, so a resource is on a map's list
// only because that map's own data has it (read from the live data of all three maps on 2026-12-13; test/map-legend-per-map.test.js holds that census and
// fails when a list and the census differ). Hagga Basin: no titanium or stravidium. Deep Desert: no jasmium and NO primrose. Polar Sink: its own set
// (its ice, Salvaged Plastic and Irradiated Parts are filed by the Console as ore), no saguaro, no flour.
export const MAP_RESOURCES = Object.freeze({
  HaggaBasin: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "jasmium", "magnetite", "rhyolite", "scrapmetal", "fuelcell", "flour", "primrose", "brittlebush", "saguaro"]),
  DeepDesert: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "magnetite", "rhyolite", "stravidium", "titanium", "scrapmetal", "fuelcell", "flour", "brittlebush", "saguaro"]),
  PolarCap: Object.freeze(["azurite", "basalt", "erythrite", "rhyolite", "glacialice", "scrapmetal", "fuelcell", "salvagedplastic", "irradiatedparts", "primrose", "brittlebush"])
});

// The maps that have spice fields. The Polar Sink has none, so its legend has no Spice group.
export const MAP_HAS_SPICE = Object.freeze({ HaggaBasin: true, DeepDesert: true, PolarCap: false });

const LISTED = new Set(Object.values(MAP_RESOURCES).flat());
// Nodes the game files under another resource, kept as the operator's own map keeps them: scrap electronics piles are Salvaged Metal (same row, same picture), and
// "impure fuel" is the Fuel Cell. aliasSub("ScrapElectronicsWreckage") -> "scrapmetalwreckage" (lower case, letters and digits only, as the subtype keys are).
export const NODE_ALIASES = Object.freeze({ scrapelectronics: "scrapmetal", impurefuel: "fuelcell" });
export const aliasSub = (s) => { const k = Object.keys(NODE_ALIASES).find((a) => s.startsWith(a)); return k ? NODE_ALIASES[k] + s.slice(k.length) : s; };
export const resourceName = (slug) => RESOURCE_INFO[slug]?.name || "";

// The game puts "XX_" in front of some placeholder marker names (XX_Copper Ore is shown to the player as Copper Ore): the prefix is never shown.
export const cleanMarkerName = (s) => (typeof s === "string" ? s.replace(/^XX_/, "").trim() : s);

// THE function behind every resource name on the page. Give it a resource key ("azurite", "res-azurite"), a marker or node type ("AzuriteOre", "SaguaroSeed",
// "ScrapMetalWreckage", "XX_Copper Ore") or a feed subtype, and it returns the game's own marker-table text for it ("Copper Ore", "Agave Seeds", "Salvaged Metal"),
// the "XX_" prefix removed, as the trainer reads it. It returns "" for something that is not a resource of the table (the caller then tidies the name it was given).
// The legend rows, the chips, the hover title, the card, the search text, the screen-reader line and the page title all take the name from here, so an internal
// id (azurite, rhyolite, SaguaroSeed) never reaches the player's eyes.
const idOf = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40);
export function resourceSlug(any) {
  const s = idOf(cleanMarkerName(String(any ?? "")).replace(/^res-/i, ""));
  if (!s) return "";
  if (Object.hasOwn(RESOURCE_INFO, s)) return s;
  const hit = NODE_NAMES[s];
  if (hit) return hit[0];
  const a = aliasSub(s);
  return Object.keys(RESOURCE_INFO).find((k) => a.startsWith(k) || (k === "brittlebush" && a.startsWith("brittle"))) || "";
}
export const displayName = (any) => resourceName(resourceSlug(any));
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

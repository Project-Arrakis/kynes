// resources.js -- which resources exist on which map, and what the game calls them. Pure data and two small functions: the server
// (which drops what cannot be on a map) and the page (the Resources list, the names) read this one file.
//
// The lists and the names follow the game's own data: each map's resource density tables say which marker types can occur on it, and the
// map legend and the item tables say what the game calls each one. Plants are not in the density tables (they are placed by their own
// spawners), so they are listed on the maps that have plants of any kind and are never removed by this list.
//
// A key is the lower-case marker name without "Ore", "Rock" or "Wreckage" (what the rest of the page calls `res-<key>`).

import { SECTOR_GRID } from "./place.js";

// `ore`: filed as an ore by the Console (its marker type ends in Ore, Rock or Crystal). `tip`: one short line for the hover text.
export const RESOURCE_INFO = Object.freeze({
  azurite: { name: "Copper Ore", ore: true, tip: "Copper deposits. Refined into copper ingots." },
  basalt: { name: "Basalt Stone", ore: true, tip: "Basalt deposits; the base material of plastone." },
  bauxite: { name: "Aluminum Ore", ore: true, tip: "Aluminum deposits (bauxite). Refined into aluminum ingots." },
  dolomite: { name: "Carbon Ore", ore: true, tip: "Carbon deposits (dolomite rock)." },
  erythrite: { name: "Erythrite Crystal", ore: true, tip: "Erythrite crystal deposits." },
  jasmium: { name: "Jasmium Crystal", ore: true, tip: "Jasmium crystal deposits. Found in the Hagga Basin only." },
  magnetite: { name: "Iron Ore", ore: true, tip: "Iron deposits (magnetite). Refined into iron ingots." },
  rhyolite: { name: "Granite Stone", ore: true, tip: "Granite deposits (rhyolite), a common building stone." },
  stravidium: { name: "Stravidium Mass", ore: true, tip: "Stravidium deposits. Found in the Deep Desert only." },
  titanium: { name: "Titanium Ore", ore: true, tip: "Titanium deposits. Found in the Deep Desert only." },
  scrapmetal: { name: "Salvaged Metal", tip: "Wreckage that gives mixed metals." },
  fuelcell: { name: "Fuel Cell", tip: "Wreckage that gives fuel cells." },
  scrapelectronics: { name: "Salvaged Mechanisms", tip: "Wreckage that gives salvaged mechanisms (not shown on the game's own map)." },
  salvagedplastic: { name: "Salvaged Plastic", tip: "Plastic salvaged from wreckage in the Polar Sink." },
  irradiatedparts: { name: "Chromium Wreckage", tip: "Irradiated wreckage in the Polar Sink." },
  flour: { name: "Flour Sand", tip: "Fine sand collected on the open sands." },
  primrose: { name: "Primrose Field", tip: "A primrose field." },
  brittlebush: { name: "Brittle Bush", tip: "A bush that gives plant fiber." },
  saguaro: { name: "Agave Seeds", tip: "Seeds harvested from a saguaro cactus." }
});

// What can occur on each map, in the order the list shows. Hagga Basin: no titanium or stravidium. Deep Desert: no jasmium. Polar Sink: its own set (its ice is filed as "Other ore", with no row of its own).
const PLANTS = ["primrose", "brittlebush", "saguaro"];
export const MAP_RESOURCES = Object.freeze({
  HaggaBasin: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "jasmium", "magnetite", "rhyolite", "scrapmetal", "fuelcell", "flour", ...PLANTS]),
  DeepDesert: Object.freeze(["azurite", "basalt", "bauxite", "dolomite", "erythrite", "magnetite", "rhyolite", "stravidium", "titanium", "scrapmetal", "fuelcell", "flour", ...PLANTS]),
  PolarCap: Object.freeze(["azurite", "basalt", "erythrite", "rhyolite", "scrapmetal", "fuelcell", "salvagedplastic", "irradiatedparts", ...PLANTS])
});

const LISTED = new Set(Object.values(MAP_RESOURCES).flat());
export const resourceName = (slug) => RESOURCE_INFO[slug]?.name || "";
export const resourceTip = (slug) => RESOURCE_INFO[slug]?.tip || "";

// Can a resource of this kind key ("res-jasmium") occur on this map? A kind this list does not know (an unusual node) is let through, never hidden.
export function resourceAllowed(mapKey, kk) {
  const list = MAP_RESOURCES[mapKey];
  if (!list) return true;
  const slug = String(kk || "").replace(/^res-/, "");
  // A kind no map lists (the retired scrap electronics) is not judged by the lists, only a kind some map has is kept off the maps that lack it.
  return !LISTED.has(slug) || list.includes(slug);
}

// The playable area of a map as a rectangle: the Deep Desert's is its A1..I9 sector grid; the others' is their frame (`bounds`).
export function playableArea(mapKey, bounds) {
  if (mapKey === "DeepDesert") {
    const g = SECTOR_GRID;
    return { minX: g.x0, maxX: g.x0 + g.divisions * g.cellX, minY: g.yTop - g.divisions * g.cellY, maxY: g.yTop };
  }
  return bounds || null;
}

// Is the point on the map? A point with no area to judge by counts as on it.
export function insidePlayable(area, x, y) {
  return !area || (x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY);
}

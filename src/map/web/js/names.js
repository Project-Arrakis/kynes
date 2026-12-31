// names.js -- what things are called, how they are grouped, how they are found.
//
// The game's markers have internal names (EcoLab, Hazard_Quicksand). Players
// know them as Imperial Testing Stations and so on. Everything the page shows
// or searches goes through classify().

import { caveSizeKey, oreSlug, spiceSizeKey, staticKind, liveKind } from "./kinds.js";
import { cleanMarkerName, displayName, resourceName } from "./resources.js";
import { stormWords } from "./stormZones.js";

// category key -> label, colour (fallback dot / halo), landmark (always drawn as a full icon with a label)
export const CATEGORIES = {
  station: { label: "Imperial Testing Stations", short: "Testing Stations", color: "#7fd1ff", landmark: true },
  cave: { label: "Caves", short: "Caves", color: "#c9a7ff", landmark: true },
  dungeon: { label: "Dungeons", short: "Dungeons", color: "#ff9a7a", landmark: true },
  sietch: { label: "Sietches", short: "Sietches", color: "#ffd27a", landmark: true },
  wreck: { label: "Wreck sites", short: "Wreck sites", color: "#b8c4cc", landmark: true },
  trading: { label: "Trading & Taxis", short: "Trading", color: "#9be39b", landmark: true },
  fortress: { label: "Fortresses", short: "Fortresses", color: "#ff7a7a", landmark: true },
  aql: { label: "Trial of Aql", short: "Trial of Aql", color: "#ffd27a", landmark: true },
  fief: { label: "Member sub-fiefs", short: "Sub-fiefs", color: "#eaa540", landmark: true }, // #449
  landing: { label: "Overmap landings", short: "Landings", color: "#4fb7c9", landmark: false },
  poi: { label: "Points of Interest", short: "Points of Interest", color: "#e9d9a6", landmark: false },
  trainer: { label: "Trainers", short: "Trainers", color: "#f2b0ff", landmark: false },
  house: { label: "House Representatives", short: "Houses", color: "#ffe08a", landmark: false },
  enemy: { label: "Enemy Camps & Outposts", short: "Enemy camps", color: "#ff5c5c", landmark: false },
  hazard: { label: "Hazard Zones", short: "Hazards", color: "#ff9d3d", landmark: false },
  ore: { label: "Ores & Metals", short: "Ore", color: "#8fb7d9", landmark: false },
  scrap: { label: "Scrap & Wrecks", short: "Scrap", color: "#a9a9a9", landmark: false },
  flora: { label: "Plants & Fibres", short: "Plants", color: "#8fd17a", landmark: false },
  spice: { label: "Spice Fields", short: "Spice", color: "#ff9a2e", landmark: true },
  spice_active: { label: "Spice Blows (active)", short: "Active spice", color: "#ffb347", landmark: true },
  flour: { label: resourceName("flour"), short: "Flour sand", color: "#e8dcc0", landmark: false },
  field: { label: "Spice Blows (live)", short: "Blowing now", color: "#ffb347", landmark: true, live: true },
  ship: { label: "Fallen Ships", short: "Fallen ships", color: "#d9e2e8", landmark: true, live: true },
  worm: { label: "Sandworms", short: "Worms", color: "#ff6a3d", landmark: true, live: true },
  breach: { label: "Worm breaches", short: "Breaches", color: "#ff6a3d", landmark: false, live: true },
  storm: { label: "Sandstorms", short: "Storms", color: "#e0b070", landmark: true, live: true },
  coriolis: { label: "Coriolis Storm", short: "Coriolis", color: "#e0b070", landmark: true, live: true },
  npc: { label: "NPCs", short: "NPCs", color: "#d98a8a", landmark: false, live: true },
  civilian: { label: "Civilians", short: "Civilians", color: "#9bb0d9", landmark: false, live: true },
  vehicle: { label: "Vehicles", short: "Vehicles", color: "#d9c28a", landmark: false, live: true },
  player: { label: "Players", short: "Players", color: "#ffffff", landmark: true, live: true }
};


// "1 dungeon", "3 dungeons": how the details card counts each category in its "Within 1 km" line (#323). One pair of words for every category.
export const COUNT_WORDS = Object.freeze({
  station: ["testing station", "testing stations"], cave: ["cave", "caves"], dungeon: ["dungeon", "dungeons"], sietch: ["sietch", "sietches"],
  wreck: ["wreck site", "wreck sites"], trading: ["trading place", "trading places"], fortress: ["fortress", "fortresses"], aql: ["Trial of Aql", "Trials of Aql"],
  fief: ["member sub-fief", "member sub-fiefs"], landing: ["landing", "landings"], poi: ["point of interest", "points of interest"], trainer: ["trainer", "trainers"], house: ["House representative", "House representatives"],
  enemy: ["enemy camp", "enemy camps"], hazard: ["hazard", "hazards"], ore: ["ore node", "ore nodes"], scrap: ["scrap pile", "scrap piles"], flora: ["plant", "plants"],
  spice: ["spice field", "spice fields"], spice_active: ["active spice field", "active spice fields"], flour: ["flour sand field", "flour sand fields"],
  field: ["blowing now", "blowing now"], ship: ["fallen ship", "fallen ships"], worm: ["worm", "worms"], breach: ["breach", "breaches"], storm: ["storm", "storms"],
  coriolis: ["Coriolis storm", "Coriolis storms"], npc: ["NPC", "NPCs"], civilian: ["civilian", "civilians"], vehicle: ["vehicle", "vehicles"], player: ["player", "players"]
});
export const countWords = (cat, n) => `${n} ${(COUNT_WORDS[cat] || [cat, cat])[n === 1 ? 0 : 1]}`;

// Words people type -> categories. Matching is on the haystack, so "lab" finds testing stations.
const SYNONYMS = {
  station: "testing station imperial lab laboratory ecolab eco lab research facility",
  cave: "cave cavern grotto hollow",
  dungeon: "dungeon instance",
  sietch: "sietch fremen settlement",
  wreck: "shipwreck wreck crashed ship fallen",
  trading: "trade trading post vendor shop taxi",
  fortress: "fortress fort stronghold atreides harkonnen",
  aql: "trial of aql altar entrance sietch door journey fremen",
  landing: "overmap landing pad travel arrival",
  poi: "point of interest poi exploration landmark",
  trainer: "trainer teacher mentat swordmaster bene gesserit trooper planetologist skill",
  house: "house landsraad representative",
  enemy: "enemy camp outpost bandit hostile labor",
  hazard: "hazard danger quicksand radiation drumsand",
  ore: "ore metal mining mine rock resource node",
  scrap: "scrap wreckage salvage metal resource",
  flora: "plant fibre fiber flora saguaro primrose resource",
  spice: "spice melange field blow bloom harvest",
  spice_active: "spice melange active blow bloom erupt harvest now",
  flour: "flour sand",
  field: "spice melange bubbling bubble erupt eruption blow bloom active harvest countdown flour sand",
  ship: "fallen ship shipwreck wreck crashed crash falling landed loot encounter",
  worm: "worm sandworm shai-hulud shai hulud maker danger",
  breach: "worm sandworm breach breaching breached surfaced shai-hulud",
  storm: "storm sandstorm weather",
  coriolis: "coriolis storm weather",
  npc: "npc soldier infected enemy",
  civilian: "civilian",
  vehicle: "vehicle buggy bike ornithopter thopter",
  player: "player"
};

export function humanize(raw) {
  return String(raw || "")
    .replace(/^BP_/i, "").replace(/_C$/i, "").replace(/^(Crea|Npc|Hazard)_/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ").trim() || "Unknown";
}

const key = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const titleCase = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : "");

function staticCategory(row) {
  const sub = key(row.subtype || row.name);
  switch (row.type) {
    case "ore": return "ore";
    case "scrap": return /shipwreck|wreck/.test(sub) && !/wreckage/.test(sub) ? "wreck" : "scrap";
    case "flora": return "flora";
    case "trainer": return "trainer";
    case "house_representative": return "house";
    case "fortress": return "fortress";
    case "hazard": return "hazard";
    case "enemy": return "enemy";
    case "spice": return "spice";
    case "spice_active": return "spice_active";
    case "flour_sand": return "flour";
    case "poi":
      if (/^aql/.test(sub)) return "aql";
      if (/^overmaplanding/.test(sub)) return "landing";
      if (/ecolab/.test(sub)) return "station";
      if (/cave/.test(sub)) return "cave";
      if (/dungeon/.test(sub)) return "dungeon";
      if (/sietch/.test(sub)) return "sietch";
      if (/shipwreck/.test(sub)) return "wreck";
      if (/tradingpost|taxi/.test(sub)) return "trading";
      return "poi";
    default: return "poi";
  }
}

// The size class of a spice row: its subtype, or when that is empty the size word in its name ("Medium Spice"); "" when truly unknown
// (the chart then draws the neutral Large, as the title always said).
export function spiceSize(row) {
  const m = /\b(large|medium|small)\b/i.exec(`${row.subtype || ""} ${row.name || ""}`);
  return m ? m[1].toLowerCase() : "";
}

function staticTitle(row, cat) {
  if (cat === "station") return /^buried/.test(key(row.subtype)) ? "Buried Testing Station" : "Imperial Testing Station";
  const sub = key(row.subtype || row.name);
  if (cat === "ore") {
    const material = oreSlug(sub);
    if (material) return `${resourceName(material)}${/pickup/.test(sub) ? " (loose)" : ""}`;
    const own = displayName(sub); // another marker type of the game's table (it is named by its own marker)
    if (own) return own;
  }
  if (cat === "spice") return `${row.subtype || titleCase(spiceSize(row)) || "Large"} spice field`;
  if (cat === "spice_active") return `Active ${String(row.subtype || spiceSize(row)).toLowerCase() || "spice"} blow`.replace("  ", " ");
  if (cat === "flour" || cat === "scrap" || cat === "flora") {
    const known = displayName(sub); // the game's own name for the node, from the one function (resources.js)
    if (known) return known;
  }
  if (cat === "house") return humanize(row.subtype || row.name).replace(/^House Representative\s*/i, "House ") || "House Representative";
  return row.subtypeLabel && !/^[A-Z][a-z]+[A-Z_]/.test(row.subtypeLabel) ? row.subtypeLabel : humanize(row.subtype || row.name || row.type);
}

// The Console's own name for a place, when it adds something to the title. A resource node's name is its internal subtype ("AzuriteOre") and is never shown: the
// title is the game's display name (the one table in resources.js). Nor is any name that is only the internal subtype again.
const NAMELESS_CATS = new Set(["ore", "scrap", "flora", "flour", "spice", "spice_active"]);
export function shownName(item) {
  const name = String(item?.name || "");
  if (!name || name === item.title || NAMELESS_CATS.has(item.cat)) return "";
  if (key(name) === key(item.subtype)) return "";
  return name;
}

export { cleanMarkerName };

export function classifyStatic(rowIn) {
  const row = rowIn && (typeof rowIn.name === "string" && /^XX_/.test(rowIn.name) || typeof rowIn.subtypeLabel === "string" && /^XX_/.test(rowIn.subtypeLabel)) ? { ...rowIn, name: cleanMarkerName(rowIn.name), subtypeLabel: cleanMarkerName(rowIn.subtypeLabel) } : rowIn;
  const cat = staticCategory(row);
  const title = staticTitle(row, cat);
  const info = CATEGORIES[cat];
  const kind = staticKind(cat, key(row.subtype || row.name), title);
  return {
    uid: `s:${row.type}:${row.id}`,
    kk: kind.key,
    sz: cat === "spice" || cat === "spice_active" ? spiceSizeKey(spiceSize(row)) : "", // the size row of the Spice group that switches this field
    cs: cat === "cave" ? caveSizeKey(row.caveSize) : "", // the Cave size row that switches this cave (none when the places file gives it no size)
    ul: cat === "cave" && row.ultraLoot === true, // ultra rare loot (#431): drawn larger, said on the card
    group: kind.group,
    kindLabel: kind.label,
    live: false,
    cat,
    title,
    kind: info.short,
    x: row.x, y: row.y, z: row.z,
    sector: row.sector || null,
    subtype: row.subtype || "",
    sub: cat === "spice" || cat === "spice_active" ? spiceSize(row) : key(row.subtype || row.name),
    confidence: row.confidence || "",
    name: row.name || "",
    step: Number.isInteger(row.journeyStep) ? row.journeyStep : 0,
    spent: row.spent === true,
    hay: `${title} ${info.label} ${row.subtype || ""} ${row.name || ""} ${SYNONYMS[cat] || ""} ${row.sector || ""}${row.spent === true ? " spent" : ""}${cat === "cave" && row.ultraLoot === true ? " ultra rare loot" : ""}`.toLowerCase(),
    raw: row
  };
}

const VEHICLE_ICONS = [[/assault/i, "assaultornivehicle"], [/ornithopter|thopter/i, "ornithoptervehicle"], [/sandbike|bike/i, "sandbikevehicle"], [/buggy/i, "buggyvehicle"], [/crawler/i, "sandcrawlervehicle"], [/tread/i, "treadwheelvehicle"], [/carrier/i, "carriervehicle"], [/container|cargo/i, "cargocontainervehicle"], [/tank/i, "regis_tank_icon"]];

// What a row's `confidence` says: "approx-12m" is a place worked out to within about 12 metres; anything else is shown as it is.
export function positionWords(confidence) {
  const m = /^approx-(\d{1,3})m$/.exec(String(confidence));
  return m ? `Approximate, within about ${m[1]} m` : String(confidence);
}

// What a spent resource node says. Never a countdown: the game does not tell when one returns, only roughly how long.
export const SPENT_WORDS = "Spent, back in about 40 to 50 minutes";

export function classifyLive(o, mapKey = null) {
  const cat = CATEGORIES[o.k] ? o.k : "npc";
  let title = CATEGORIES[cat].label;
  let sub = key(o.c);
  if (cat === "worm") title = "Sandworm";
  else if (cat === "storm") title = "Sandstorm";
  else if (cat === "coriolis") title = "Coriolis storm";
  else if (cat === "civilian") title = "Civilian";
  else if (cat === "player") title = "Player";
  else if (cat === "field") title = o.c === "flour" ? "Flour sand field" : `${o.c.charAt(0).toUpperCase()}${o.c.slice(1)} spice field`;
  else if (cat === "ship") title = "Fallen ship";
  else if (cat === "breach") title = "Worm breach";
  else if (cat === "npc") title = /infect/i.test(o.c) ? "Infected" : humanize(o.c).replace(/ Base$/, "");
  else if (cat === "vehicle") title = humanize(o.c).replace(/ Vehicle$/, "");
  // On the Polar Sink the storm is a blizzard: its name, its subtitle and what a search matches change, nothing else does (stormZones.js).
  const polar = cat === "storm" || cat === "coriolis" ? stormWords(mapKey) : null;
  if (polar) title = polar.title;
  if (cat === "field" || cat === "ship") sub = key(o.c);
  if (cat === "npc") sub = /infect/i.test(o.c) ? "infected" : key(title);
  const info = CATEGORIES[cat];
  return {
    uid: `l:${o.i}`,
    kk: liveKind(cat, o.c),
    sz: cat === "field" ? (o.c === "flour" ? "res-flour" : spiceSizeKey(key(o.c))) : "", // a live field is switched by its size row (flour sand by its Resources row)
    live: true,
    cat,
    title,
    kind: polar ? polar.short : info.short,
    kindLabel: polar ? polar.kindLabel : info.label,
    note: "",
    id: o.i,
    sub,
    icon: cat === "vehicle" ? (VEHICLE_ICONS.find(([re]) => re.test(o.c))?.[1] || "sandbikevehicle") : null,
    hay: `${title} ${polar ? polar.kindLabel : info.label} ${o.c} ${polar ? polar.synonyms : SYNONYMS[cat] || ""}`.toLowerCase()
  };
}

// The picture of a kind is the icon registry's business (icons.js): one picture per kind, drawn the same on the chart and in the panels.

export function matchesQuery(item, tokens) {
  for (const t of tokens) if (!item.hay.includes(t)) return false;
  return true;
}

export function tokensOf(query) {
  return String(query || "").toLowerCase().split(/[\s,]+/).filter(Boolean).slice(0, 6);
}

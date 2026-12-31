// kinds.js -- which kind of thing an item is, and which group of the left panel holds the kind.
//
// Pure: no DOM. (It reads only resources.js, which is pure data too.) The panel, the renderer and the tests all read it.
//
// A "kind" is one row of the panel: a key (letters, digits, "-" and "_" only, so it can travel in the page link), a label,
// and the group it sits under. Groups follow the reference map panel: Points of interest, Spice, Resources, Objectives,
// Enemy bases, Representatives, Trainers, Trade & travel, Hazards, Other.

import { MAP_HAS_SPICE, MAP_RESOURCES, RESOURCE_INFO, aliasSub, resourceName, resourceSlug } from "./resources.js";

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
  { key: "fief", label: "Member sub-fiefs", color: "#eaa540" }, // the operator's own list (#449, fiefs.js); no row without one
  { key: "hazard", label: "Hazards", color: "#d44444" },
  { key: "other", label: "Other", color: "#9aa4b2" }
]);

// The live layers of the beta: creatures (sandworms), weather (storms) and fallen ships. Nothing else is offered.
export const LIVE_LAYERS = Object.freeze([
  { key: "creatures", label: "Creatures", rows: [{ key: "live-worm", label: "Sandworms", title: "The sandworms the server reports now" }] },
  { key: "weather", label: "Weather", rows: [{ key: "live-storm", label: "Sandstorms", title: "The Coriolis and sandstorms the server reports now" }] },
  { key: "ships", label: "Ships", rows: [{ key: "live-ship", label: "Fallen ship", title: "The fallen ships the server reports now: falling, come down and waiting to land, or landed" }] }
]);

// Rows that are listed even when nothing of them is on the map, so a group does not look broken when it is empty.
// "Resources" waits for the resource feed; its rows say so instead of reading as zero.
// The Spice group has one row for each size of field ("Spice field (large)", the game names all three alike) and the Inactive fields box. A field is
// drawn when its size row is on and, if it is not blooming, when Inactive fields is on too (off to start with: the idle fields are the whole pool, mentat #500).
// Flour sand has no sizes: it is the one Flour sand row of Resources, as here.
export const SPICE_SIZES = Object.freeze([["spice-large", "Spice field (large)"], ["spice-medium", "Spice field (medium)"], ["spice-small", "Spice field (small)"]]);
export const INACTIVE_ROW = Object.freeze(["spice-idle", "Inactive fields"]);

// "Cave size" (#124): when the places file says how big a cave is (the game's exploration marker size class, matched to the place by name), the Points of interest group
// gets one switch for each size that exists. They are options, not kinds: a cave stays in the Caves row, and a cave with no size is never hidden by them.
// The word "loot" is not used: the class is the size of the cave's marker, and what it says about the loot is not known.
export const CAVE_SIZES = Object.freeze([["cave-small", "Cave size: small"], ["cave-medium", "Cave size: medium"], ["cave-large", "Cave size: large"]]);
export const CAVE_SIZE_KEYS = Object.freeze(new Set(CAVE_SIZES.map(([k]) => k)));
// What the Points of interest group says when the map has caves with ultra rare loot (#431): they are drawn larger.
export const ultraLootNote = (alsoLarge) => (alsoLarge ? "Larger cave icons: large caves and ultra rare loot." : "Larger cave icons: ultra rare loot.");
export const caveSizeKey = (size) => (size === "small" || size === "medium" || size === "large" ? `cave-${size}` : "");
export const SIZE_LABEL = Object.freeze(Object.fromEntries(SPICE_SIZES));
// The size row a spice field belongs to; a field whose size is not known is the neutral Large, as its title has always said.
export const spiceSizeKey = (size) => (/^(large|medium|small)$/.test(String(size)) ? `spice-${size}` : "spice-large");
// The state kinds an older link or a remembered filter may still name: they filter nothing now (the size rows and Inactive fields do).
export const STATE_ONLY = Object.freeze(new Set(["spice-active", "spice-live"]));
const SPICE_ROWS = [...SPICE_SIZES, INACTIVE_ROW];
const resourceRows = (slugs) => slugs.map((s) => [`res-${s}`, resourceName(s)]);
// Every resource the game has (the list when no map is named)...
export const CANONICAL = Object.freeze({ spice: SPICE_ROWS, resource: resourceRows(Object.keys(RESOURCE_INFO)) });
// The maps that are charts (#326): fixed places only, so no Spice, Resources or live rows.
export const CHART_KEYS = Object.freeze(new Set(["Overmap"]));
// The Overmap's places, by their subtype: their own rows, whatever the category their words would give them.
const CHART_KINDS = Object.freeze({
  overmapcity: ["poi-city", "Cities"], overmapregion: ["poi-region", "Regions"], overmapstory: ["poi-story", "Story places"],
  overmaplandmark: ["poi-minor", "Minor landmarks"], overmapdungeon: ["poi-chartdungeon", "Dungeons"]
});

// ...and the rows of one map: Spice is listed unless the map has none; resources are listed from the map's data only (a row appears when the data has that resource, as in
// the operator's own map), never from a hand-kept list.
export function canonicalFor(mapKey) {
  if (CHART_KEYS.has(mapKey)) return { spice: [], resource: [] };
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

// The resource a row of type ore stands for (its slug), or null when no material of the page's own table has it (it then gets a row of its own, named by the game's
// marker text or, with none, its type's words split apart, as the game's own map does: there is no catch-all row).
export function oreSlug(sub) {
  return resourceSlug(sub) || null;
}

// Static items (places and fields). `sub` is the lower-case alphanumeric subtype, `title` what the page calls it.
export function staticKind(cat, sub, title) {
  const s = slug(sub);
  const row = (key, group, label) => ({ key, group, label });
  if (Object.hasOwn(CHART_KINDS, s)) return row(CHART_KINDS[s][0], "poi", CHART_KINDS[s][1]);
  switch (cat) {
    case "spice_active": return row("spice-active", "spice", "Active blows");
    case "spice": return row("spice-idle", "spice", "Idle spice fields");
    case "flour": return row("res-flour", "resource", resourceName("flour"));
    case "ore": {
      const m = oreSlug(sub);
      return m ? row(`res-${m}`, "resource", resourceName(m)) : row(`res-${s || "ore"}`, "resource", title); // every ore type has its own row; never a catch-all
    }
    case "scrap": {
      const m = resourceSlug(s); // the one table of node names (resources.js), scrap electronics and impure fuel included
      return m ? row(`res-${m}`, "resource", resourceName(m)) : row(`res-${aliasSub(s) || "scrap"}`, "resource", title);
    }
    case "flora": {
      const m = resourceSlug(s);
      return m ? row(`res-${m}`, "resource", resourceName(m)) : row(`res-${s || "plant"}`, "resource", title);
    }
    case "station": return row("poi-station", "poi", "Testing Station"); // Imperial and buried: one row, one switch (#427); each card keeps the station's own title
    case "cave": case "dungeon": case "sietch": return row(`poi-${cat}`, "poi", title);
    case "wreck": return row("poi-wreck", "poi", "Wreck sites"); // the row says what the notes say (#297); the place keeps the game's own title, "Shipwreck", on its card and in the search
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
// A live field is told by its class `cls` (the feed's `c`): flour sand wears the flour sand picture (the key of the Flour sand row), every other class the spice field one.
export function liveKind(cat, cls = "") {
  switch (cat) {
    case "worm": case "breach": return "live-worm";
    case "storm": case "coriolis": return "live-storm";
    case "field": return cls === "flour" ? "res-flour" : "spice-live";
    case "ship": return "live-ship";
    default: return null;
  }
}

// Every kind key the panel lists (canonical rows and the live rows), for Show all and Hide all.
export const KIND_KEY = /^[a-z0-9_-]{1,48}$/;

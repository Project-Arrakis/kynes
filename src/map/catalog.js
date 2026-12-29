// catalog.js -- the maps the page can show.
//
// Bounds are the Console's own LIVE_MAP_CONFIGS (console/api/src/duneDb.js):
// the world rectangle the map picture covers. They are numbers, not art. The
// picture files are NOT in this repository: they come from the Console's
// install through scripts/sync-map-assets.sh (see docs/map.md), so no game art
// is redistributed from here.
//
// refreshFromConsole() lets a newer Console correct these without a release.

export const MAPS = Object.freeze({
  HaggaBasin: {
    key: "HaggaBasin", label: "Hagga Basin", actorMap: "HaggaBasin", realtime: ["survival_1"],
    image: "hagga-basin.png", minX: -456752.21, maxX: 354547.46, minY: -450630.14, maxY: 353821.95
  },
  DeepDesert: {
    key: "DeepDesert", label: "Deep Desert", actorMap: "DeepDesert", realtime: ["deepdesert_1"],
    image: "deep-desert.png", minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416, grid: true
  },
  PolarCap: {
    key: "PolarCap", label: "Polar Sink", actorMap: "PolarCap_1", realtime: ["polarcap_1"],
    image: "polar-sink.webp", overlays: { iceShelf: "polar-sink-ice-shelf.webp" },
    minX: -203200, maxX: 203200, minY: -203200, maxY: 203200
  }
});

// The Deep Desert has twelve world layouts (0..11) and the game picks one per week. When the operator names the live
// one (KYNES_DD_LAYOUT) and that layout's picture is in the assets folder, the page draws the per-layout picture.
// Those pictures are renders of the game's map meshes in the exact tile square of the world: the frame below, NOT the
// Console's flat picture frame above. Same orientation as everywhere on the page: the picture's top row is the lowest
// y, so a world point maps to a pixel with no flip (px = (x - minX) / (maxX - minX) * W, py = (y - minY) / (maxY - minY) * H).
// The A1..I9 sector grid (place.js) is the game's own rectangle and does not move with the picture.
export const DD_LAYOUT_COUNT = 12;
export const DD_LAYOUT_FRAME = Object.freeze({ minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 });

// "deep-desert-L06.webp" for layout 6.
export function ddLayoutImage(layout) {
  return `deep-desert-L${String(layout).padStart(2, "0")}.webp`;
}

// What the page is told about one map: its picture, its frame and (Deep Desert only) the layout number.
// `files` is the set of picture names the install has; `ddLayout` is the validated layout number or null.
export function mapEntry(map, files, ddLayout = null) {
  let image = map.image;
  let frame = { minX: map.minX, maxX: map.maxX, minY: map.minY, maxY: map.maxY };
  const layoutMap = map.key === "DeepDesert";
  if (layoutMap && Number.isInteger(ddLayout) && ddLayout >= 0 && ddLayout < DD_LAYOUT_COUNT && files.has(ddLayoutImage(ddLayout))) {
    image = ddLayoutImage(ddLayout);
    frame = { ...DD_LAYOUT_FRAME };
  }
  return {
    key: map.key, label: map.label, grid: Boolean(map.grid),
    ...(layoutMap ? { layout: Number.isInteger(ddLayout) ? ddLayout : null } : {}),
    bounds: frame,
    image: files.has(image) ? `/assets/${image}` : null,
    overlays: Object.fromEntries(Object.entries(map.overlays || {}).filter(([, f]) => files.has(f)).map(([k, f]) => [k, `/assets/${f}`]))
  };
}

export const MAP_KEYS = Object.freeze(Object.keys(MAPS));

// Charts (#326): a map with the game's fixed places and nothing live. Deliberately NOT in MAPS: the hub, the feed reader and the Console readers
// take their map names from MAPS, so none of them can put anything on a chart. The Overmap's units are its own, not distances on Arrakis; the frame
// is the one of the chart picture (the game's overland map texture fitted onto the level's coordinates).
export const CHARTS = Object.freeze({
  Overmap: Object.freeze({ key: "Overmap", label: "Overmap", image: "overmap.webp", minX: -147037.9, maxX: 165236.9, minY: -155847.7, maxY: 99507.9 })
});
export const chartKey = (raw) => (typeof raw === "string" && Object.hasOwn(CHARTS, raw) ? raw : null);
// What the page is told about one chart; `files` is the set of picture names the install has.
export function chartEntry(chart, files) {
  return {
    key: chart.key, label: chart.label, grid: false, chart: true,
    bounds: { minX: chart.minX, maxX: chart.maxX, minY: chart.minY, maxY: chart.maxY },
    image: files.has(chart.image) ? `/assets/${chart.image}` : null,
    overlays: {}
  };
}

// "Survival_1" -> "HaggaBasin". Story maps, hubs, dungeons and the overmap are
// not on this page, so they map to null and their objects are dropped.
export function mapKeyForRealtime(name) {
  const id = String(name || "").toLowerCase();
  for (const map of Object.values(MAPS)) if (map.realtime.includes(id)) return map.key;
  return null;
}

// A feed names its map the way the Console does: the actorMap ("HaggaBasin"),
// the realtime source ("Survival_1") or our own key.
export function mapKeyForFeed(name) {
  const id = typeof name === "string" ? name.toLowerCase() : ""; // a value of another type is no map name, and is never coerced (String() throws on an object with no toString function)
  for (const map of Object.values(MAPS)) {
    if (id === map.key.toLowerCase() || id === map.actorMap.toLowerCase() || map.realtime.includes(id)) return map.key;
  }
  return null;
}

export function validMapKey(key) {
  return typeof key === "string" && Object.hasOwn(MAPS, key) ? key : null;
}

// ---- running instances (sietches) of one map (#213) -------------------------------------------------
// A self-hosted server can run several copies of one map at once (two Hagga Basin sietches, a few Deep Desert instances). Each is its own world,
// told apart by the Console's partition id (the stream's `sources[].partition`, the database's world_partition.partition_id). Its key is
// "<type>-<partition>" ("HaggaBasin-37"): it passes the page's own key rule (letters, digits, - and _), so remembered filters keep working.
export const MAX_INSTANCES = 8; // running instances of one map type that are offered; more are left out (their objects are drawn nowhere)
export const validPartition = (n) => Number.isInteger(n) && n >= 1 && n <= 999_999;
// A partition from untrusted input (a feed object's `pt`): a whole number 1 to 999999, or a string of 1 to 6 digits without a leading zero; else null.
export function partitionOf(v) {
  if (typeof v === "number") return validPartition(v) ? v : null;
  if (typeof v === "string" && /^[1-9][0-9]{0,5}$/.test(v)) return Number(v);
  return null;
}
export const instanceKey = (type, partition) => `${type}-${partition}`;
const INSTANCE_KEY = /^([A-Za-z]{1,20})-([1-9][0-9]{0,5})$/;
// The `map` a visitor asks for: a type key ("HaggaBasin", which means the map's default instance) or an instance key ("HaggaBasin-37").
// Returns { type, partition } (partition null for a type key) or null for anything else. Exact spelling only, never echoed.
export function parseMapParam(raw) {
  if (typeof raw !== "string" || raw.length > 40) return null;
  if (Object.hasOwn(MAPS, raw)) return { type: raw, partition: null };
  const m = INSTANCE_KEY.exec(raw);
  if (!m || !Object.hasOwn(MAPS, m[1])) return null;
  return { type: m[1], partition: Number(m[2]) };
}
// The map's name without "The " ("Deep Desert"), for "Deep Desert 2" when an instance has no name of its own.
export const shortLabel = (type) => String(MAPS[type]?.label || type).replace(/^The /, "");

function finite(n) {
  return typeof n === "number" && Number.isFinite(n);
}

// Console bounds win when they are sane; otherwise the built-in ones stay.
export function mergeConsoleBounds(consoleMaps) {
  const out = {};
  for (const [key, base] of Object.entries(MAPS)) {
    const c = consoleMaps && typeof consoleMaps === "object" ? consoleMaps[key] : null;
    const ok = c && finite(c.minX) && finite(c.maxX) && finite(c.minY) && finite(c.maxY) && c.maxX > c.minX && c.maxY > c.minY;
    out[key] = ok ? { ...base, minX: c.minX, maxX: c.maxX, minY: c.minY, maxY: c.maxY } : { ...base };
  }
  return out;
}

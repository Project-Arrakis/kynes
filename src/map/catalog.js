// catalog.js -- the maps the page can show.
//
// Bounds are the Console's own LIVE_MAP_CONFIGS (console/api/src/duneDb.js):
// the world rectangle the map picture covers. They are numbers, not art. The
// picture files are NOT in this repository: they come from the Console's
// install through scripts/sync-map-assets.sh (see docs/map.md), so no game art
// is redistributed from here.
//
// A picture and its rectangle go together (#447). Each map lists the pictures
// it can draw, the preferred first, each with the rectangle it was drawn to.
// Those rectangles are the only ones drawn with: the Console has given other
// numbers for a picture that did not change (deep-desert.png, v1.4.7 and
// v1.4.47). Its answer only chooses between the files (choosePicture).

const frameOf = (m) => ({ minX: m.minX, maxX: m.maxX, minY: m.minY, maxY: m.maxY });
const picture = (file, frame) => Object.freeze({ file, ...frameOf(frame) });
// The same picture as .webp or .png, on one rectangle; the .webp is preferred.
const either = (name, frame) => Object.freeze([picture(`${name}.webp`, frame), picture(`${name}.png`, frame)]);
// An overlay lies on its map's rectangle: the file names it may have, the preferred first.
const overlay = (name) => Object.freeze([`${name}.webp`, `${name}.png`]);

// The Hagga Basin was redrawn to a wider rectangle in Console v1.4.75: the .webp
// from then on, the .png up to v1.4.73. The map's own rectangle is the older one;
// the node filter and the plants' cells use that of the picture drawn (#453).
const HAGGA = Object.freeze({ minX: -456752.21, maxX: 354547.46, minY: -450630.14, maxY: 353821.95 });
const HAGGA_WIDE = Object.freeze({ minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 });
const DEEP = Object.freeze({ minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 });
const POLAR = Object.freeze({ minX: -203200, maxX: 203200, minY: -203200, maxY: 203200 });

export const MAPS = Object.freeze({
  HaggaBasin: {
    key: "HaggaBasin", label: "Hagga Basin", actorMap: "HaggaBasin", realtime: ["survival_1"], ...HAGGA,
    pictures: Object.freeze([picture("hagga-basin.webp", HAGGA_WIDE), picture("hagga-basin.png", HAGGA)])
  },
  DeepDesert: {
    key: "DeepDesert", label: "Deep Desert", actorMap: "DeepDesert", realtime: ["deepdesert_1"], ...DEEP, grid: true,
    pictures: either("deep-desert", DEEP)
  },
  PolarCap: {
    key: "PolarCap", label: "Polar Sink", actorMap: "PolarCap_1", realtime: ["polarcap_1"], ...POLAR,
    pictures: either("polar-sink", POLAR), overlays: { iceShelf: overlay("polar-sink-ice-shelf") }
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

const sameFrame = (a, b) => a.minX === b.minX && a.maxX === b.maxX && a.minY === b.minY && a.maxY === b.maxY;
const stemOf = (file) => file.slice(0, file.lastIndexOf(".") + 1); // "deep-desert." (with the dot: a layout picture is another stem)

// What the Console says about one map's picture (`maps.<map>` of GET /api/map/markers): { file, minX, maxX, minY, maxY }, or null when it is not that
// map's .webp or .png with a sane rectangle. Only the file's name is taken from the path; the numbers are compared with ours, never drawn with.
const CONSOLE_PICTURE = /^\/images\/maps\/([a-z-]{1,40}\.)(?:png|webp)$/;
const MAX_WORLD = 10_000_000;
export function consolePicture(key, entry) {
  if (!Object.hasOwn(MAPS, key) || !entry || typeof entry !== "object" || typeof entry.image !== "string") return null;
  if (CONSOLE_PICTURE.exec(entry.image)?.[1] !== stemOf(MAPS[key].pictures[0].file)) return null;
  const sane = [entry.minX, entry.maxX, entry.minY, entry.maxY].every((n) => typeof n === "number" && Math.abs(n) <= MAX_WORLD);
  return sane && entry.maxX > entry.minX && entry.maxY > entry.minY ? picture(entry.image.slice(entry.image.lastIndexOf("/") + 1), entry) : null;
}

// Which picture of a map is drawn: always one the install has, always on the catalog's rectangle for that file. The preferred picture the install has is
// drawn, unless the Console (`fromConsole`, above) ships another one of the folder that lies on another rectangle (the Hagga Basin's two are not the same
// picture): then that one. `note` says that the picture or the Console's numbers differ from what is drawn, or that nothing can be drawn.
export function choosePicture(map, files, fromConsole = null) {
  const theirs = (fromConsole && map.pictures.find((p) => p.file === fromConsole.file)) || null; // the Console's file, on our rectangle
  const shipped = theirs && files.has(theirs.file) ? theirs : null;
  const best = map.pictures.find((p) => files.has(p.file)) || null;
  const drawn = shipped && !sameFrame(shipped, best) ? shipped : best;
  let note = null;
  if (!drawn) note = [...files].some((f) => f.startsWith(stemOf(map.pictures[0].file))) ? "no_rectangle" : null;
  else if (theirs && !shipped && !sameFrame(drawn, theirs)) note = "picture_differs";
  else if (theirs && !sameFrame(theirs, fromConsole)) note = "rectangle_differs";
  return { file: drawn?.file ?? null, bounds: frameOf(drawn || map), note };
}

// The Deep Desert's picture of the live layout, when the layout is known and its picture is there; else null.
export function layoutPicture(map, files, ddLayout) {
  if (map.key !== "DeepDesert" || !Number.isInteger(ddLayout) || ddLayout < 0 || ddLayout >= DD_LAYOUT_COUNT) return null;
  return files.has(ddLayoutImage(ddLayout)) ? ddLayoutImage(ddLayout) : null;
}

// What the page is told about one map: its picture, its frame and (Deep Desert only) the layout number.
// `files` is the set of picture names the install has; `ddLayout` is the validated layout number or null;
// `fromConsole` is what the Console says of this map's picture, or null.
export function mapEntry(map, files, ddLayout = null, fromConsole = null) {
  let { file: image, bounds: frame } = choosePicture(map, files, fromConsole);
  const layoutMap = map.key === "DeepDesert";
  const ofLayout = layoutPicture(map, files, ddLayout);
  if (ofLayout) {
    image = ofLayout;
    frame = { ...DD_LAYOUT_FRAME };
  }
  const overlays = Object.entries(map.overlays || {}).map(([k, names]) => [k, names.find((f) => files.has(f))]).filter(([, f]) => f);
  return {
    key: map.key, label: map.label, grid: Boolean(map.grid),
    ...(layoutMap ? { layout: Number.isInteger(ddLayout) ? ddLayout : null } : {}),
    bounds: frame,
    image: image && files.has(image) ? `/assets/${image}` : null,
    overlays: Object.fromEntries(overlays.map(([k, f]) => [k, `/assets/${f}`]))
  };
}

export const MAP_KEYS = Object.freeze(Object.keys(MAPS));

// Charts (#326): a map with the game's fixed places and nothing live. Deliberately NOT in MAPS: the hub, the feed reader and the Console readers
// take their map names from MAPS, so none of them can put anything on a chart. The Overmap's units are its own, not distances on Arrakis; the frame
// is the one of the chart picture (the game's overland map texture fitted onto the level's coordinates).
const OVERMAP = Object.freeze({ minX: -147037.9, maxX: 165236.9, minY: -155847.7, maxY: 99507.9 });
export const CHARTS = Object.freeze({
  Overmap: Object.freeze({ key: "Overmap", label: "Overmap", image: "overmap.webp", ...OVERMAP, pictures: either("overmap", OVERMAP) })
});
// Has the install a picture of this chart?
export const chartPicture = (chart, files) => chart.pictures.find((p) => files.has(p.file))?.file ?? null;
export const chartKey = (raw) => (typeof raw === "string" && Object.hasOwn(CHARTS, raw) ? raw : null);
// What the page is told about one chart; `files` is the set of picture names the install has.
export function chartEntry(chart, files) {
  const file = chartPicture(chart, files);
  return {
    key: chart.key, label: chart.label, grid: false, chart: true,
    bounds: frameOf(chart),
    image: file ? `/assets/${file}` : null,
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

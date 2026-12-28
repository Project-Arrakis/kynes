// stormZones.js -- the size of a storm, as the zones it is drawn from. Pure data and geometry: no DOM, no page state.
//
// The game reports a storm as one point and a heading. A storm really is several nested areas along its heading: the gust front (the largest, leading),
// the wall behind it, and the body inside. These are their sizes in metres, one table per map, as recorded from the game's own storm zones in the maintainers'
// recordings: `halfLength` along the heading, `halfWidth` across it, and `along`, where the zone's centre lies on the heading from the reported point (positive =
// ahead); across is 0. The three maps are NOT scaled copies of one another: the Hagga Basin is 0.67 along and 0.60 across of the Deep Desert (its across factor was
// once taken as 0.81, which drew its storms about a third too wide), and the Polar Sink has its own recorded shapes (its zones are centred on the point or behind it).
//
// The game has two body-sized zones (the Body and, most likely, the Top): one is drawn. A fifth, unnamed zone exists (half-length 2100 m, half-width 3500 m,
// centre 504 m ahead) that matched no named layer in the recordings: it is not drawn. Not shipped, because they are not sizes: a storm's speed, life and spawn gaps.

export const UU_PER_M = 100; // the game's centimetres
const zone = (key, halfLength, halfWidth, along) => Object.freeze({ key, along, halfLength, halfWidth });
export const STORM_ZONES_M = Object.freeze({
  DeepDesert: Object.freeze([zone("gust", 3600, 5000, 432), zone("wall", 2100, 4150, -168), zone("body", 2025, 4500, -526.5)]),
  HaggaBasin: Object.freeze([zone("gust", 2400, 3000, 288), zone("wall", 1400, 2490, -112), zone("body", 1350, 2700, -351)]),
  PolarCap: Object.freeze([zone("gust", 1850, 2865, 0), zone("wall", 1600, 2490, 0), zone("body", 1350, 2700, -351)])
});
export const DEEP_DESERT_ZONES_M = STORM_ZONES_M.DeepDesert;

const cache = new Map();
// The zones of a map in world units (uu), outermost first, or null for a map the page does not know (the circle of the radius setting is drawn then).
// { zones: [{ along, halfLength, halfWidth }], extent: the farthest any zone reaches from the storm's point, strike: a radius round the point that lies inside the
//   gust front (where a strike may fall), sig: a string that changes when the sizes do }
export function stormZones(mapKey) {
  if (cache.has(mapKey)) return cache.get(mapKey);
  const table = Object.hasOwn(STORM_ZONES_M, mapKey) ? STORM_ZONES_M[mapKey] : null;
  let out = null;
  if (table) {
    const zones = table.map((z) => Object.freeze({ key: z.key, along: z.along * UU_PER_M, halfLength: z.halfLength * UU_PER_M, halfWidth: z.halfWidth * UU_PER_M }));
    const extent = Math.max(...zones.flatMap((z) => [Math.abs(z.along) + z.halfLength, z.halfWidth]));
    const gust = zones[0];
    const strike = Math.max(0, Math.min(gust.halfLength - Math.abs(gust.along), gust.halfWidth)) * 0.9;
    out = Object.freeze({ zones: Object.freeze(zones), extent, strike, sig: `${mapKey}:${table.map((z) => `${z.along}/${z.halfLength}/${z.halfWidth}`).join(",")}` });
  }
  cache.set(mapKey, out);
  return out;
}

// Is the point (dx, dy) uu from the storm's reported point inside the storm (its gust front), for a storm going `headingDeg` (degrees, 0 = east, towards +y)?
// Without a heading (or a map with no sizes) it is inside `fallbackR` of the point.
export function insideStorm(info, headingDeg, dx, dy, fallbackR) {
  return stormReach(info, headingDeg, dx, dy, fallbackR) < 1;
}

// How far into the storm the point (dx, dy) is, as a number that is 0 at the gust front's centre and 1 on its edge (the front is an ellipse; the circle of
// `fallbackR` when there is no heading or no sizes).
function stormReach(info, headingDeg, dx, dy, fallbackR) {
  if (!info || typeof headingDeg !== "number" || !Number.isFinite(headingDeg)) return Math.hypot(dx, dy) / fallbackR;
  const a = (headingDeg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const g = info.zones[0];
  const along = dx * ux + dy * uy - g.along, across = -dx * uy + dy * ux;
  return Math.hypot(along / g.halfLength, across / g.halfWidth);
}

// What a storm leaves of the marks under it (#98): about a fifth of their strength, the same at every frame, and a soft edge so that a mark the storm
// carries over is dimmed along a short ramp inside the gust front instead of switching at one frame. Nothing outside the front is touched. It is a
// function of where the mark lies and nothing else: no clock, no per-mark phase, so nothing can flicker.
export const STORM_DIM = 0.2;
const DIM_RAMP_FROM = 0.8; // as far in as this (0 = centre, 1 = the front's edge) a mark is at STORM_DIM; from here to the edge it comes back to full
export function stormDim(info, headingDeg, dx, dy, fallbackR) {
  const q = stormReach(info, headingDeg, dx, dy, fallbackR);
  if (q >= 1) return 1;
  if (q <= DIM_RAMP_FROM) return STORM_DIM;
  const t = (q - DIM_RAMP_FROM) / (1 - DIM_RAMP_FROM);
  return STORM_DIM + (1 - STORM_DIM) * t * t * (3 - 2 * t);
}

// What a storm is called and how it looks on each map. The Polar Sink is a winter map: its storm is a blizzard (the game's word is white-out), drawn
// snow-white and ice-blue, with none of the desert storm's sand tones. It works exactly as the desert storms do (same motion, same nested zones, same
// size), only the name and the skin change. Hagga Basin and the Deep Desert keep the desert wording and look (null here).
export const STORM_WORDS = Object.freeze({
  PolarCap: Object.freeze({
    look: "polar",
    title: "Blizzard", // the card's heading, the hover title, the list, the screen-reader line
    kindLabel: "Blizzard (white-out)", // the card's subtitle, once
    short: "Blizzards", // the hover card's second line and the summary
    plural: "Blizzards", // the legend row
    layerTip: "The blizzards (white-outs) the server reports now",
    synonyms: "storm blizzard whiteout white-out snow weather" // what a search for it matches
  })
});
// A sietch key ("PolarCap-37") is the same map type as its type key (#234).
const typeOf = (mapKey) => (typeof mapKey === "string" ? mapKey.replace(/-\d+$/, "") : mapKey);
export const stormWords = (mapKey) => (Object.hasOwn(STORM_WORDS, typeOf(mapKey)) ? STORM_WORDS[typeOf(mapKey)] : null);
export const stormLook = (mapKey) => stormWords(mapKey)?.look || "desert";
// What the Size line of a storm says: nothing about whether a size is measured (the storm itself is the indicator). Without a heading the zones cannot be laid
// along its path, and a circle of the radius setting is drawn: that line is about the drawing and stays. With a heading, a map that has recorded sizes (all three do) says
// whose sizes they are; a map without them has no line.
const CALIBRATED = "Calibrated sizes";
export const stormSizeNote = (mapKey, heading) => (typeof heading !== "number" || !Number.isFinite(heading) ? "A visual estimate: the storm's heading is not known, so a circle of the radius setting is drawn" : Object.hasOwn(STORM_ZONES_M, mapKey) ? CALIBRATED : "");

// The note on a storm's card: what Kynes draws and where the sizes come from (a map without recorded sizes gets no claim about a source).
export const stormExtentNote = (mapKey) => `Extent is approximate. The server reports a storm's position and heading, not its size.${Object.hasOwn(STORM_ZONES_M, mapKey) ? " The zones use calibrated sizes." : ""}`;

// The tip of the "Show storm area" switch.
export const STORM_AREA_TIP = "Draws the storm as a cloud over the area it covers, laid along its heading when there is one and as a circle at its point when there is not. The server reports a storm's position and heading, not its size.";;

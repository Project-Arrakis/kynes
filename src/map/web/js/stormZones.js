// stormZones.js -- the size of a storm, as the zones it is drawn from. Pure data and geometry: no DOM, no page state.
//
// The game reports a storm as one point and a heading. A storm really is several nested areas along its heading: the gust front (the largest, leading),
// the wall behind it, and the body inside. These are their sizes in metres: the calibrated sizes for the Deep Desert (fitted to recorded storm
// crossings). `along` is where a zone's centre lies on the storm's heading, from the reported point (positive = ahead); across is 0.
// The Hagga Basin's storms are the same shape scaled by the calibrated fit (0.67 along, 0.81 across). No storm size has been recorded for the Polar Sink: it
// uses the Hagga Basin factors, which is an estimate. The page says nothing about that (the storm itself is the indicator); the docs and the release notes do.
//
// The game has two body-sized zones (the Body and, most likely, the Top): one is drawn. A fifth, unnamed zone exists (half-length 2100 m, half-width 3500 m,
// centre 504 m ahead) that matched no named layer in the recordings: it is not drawn.

export const UU_PER_M = 100; // the game's centimetres
export const DEEP_DESERT_ZONES_M = Object.freeze([
  Object.freeze({ key: "gust", along: 432, halfLength: 3600, halfWidth: 5000 }),
  Object.freeze({ key: "wall", along: -168, halfLength: 2100, halfWidth: 4150 }),
  Object.freeze({ key: "body", along: -526.5, halfLength: 2025, halfWidth: 4500 })
]);
// [along factor, across factor] of the Deep Desert's sizes, per map; `estimate` is true where no storm was measured.
export const STORM_SCALE = Object.freeze({
  DeepDesert: Object.freeze({ along: 1, across: 1, estimate: false }),
  HaggaBasin: Object.freeze({ along: 0.67, across: 0.81, estimate: false }),
  PolarCap: Object.freeze({ along: 0.67, across: 0.81, estimate: true })
});

const cache = new Map();
// The zones of a map in world units (uu), outermost first, or null for a map the page does not know (the circle of the radius setting is drawn then).
// { zones: [{ along, halfLength, halfWidth }], extent: the farthest any zone reaches from the storm's point, strike: a radius round the point that lies inside the
//   gust front (where a strike may fall), estimate, sig: a string that changes when the sizes do }
export function stormZones(mapKey) {
  if (cache.has(mapKey)) return cache.get(mapKey);
  const sc = STORM_SCALE[mapKey];
  let out = null;
  if (sc) {
    const zones = DEEP_DESERT_ZONES_M.map((z) => Object.freeze({ key: z.key, along: z.along * sc.along * UU_PER_M, halfLength: z.halfLength * sc.along * UU_PER_M, halfWidth: z.halfWidth * sc.across * UU_PER_M }));
    const extent = Math.max(...zones.flatMap((z) => [Math.abs(z.along) + z.halfLength, z.halfWidth]));
    const gust = zones[0];
    const strike = Math.max(0, Math.min(gust.halfLength - Math.abs(gust.along), gust.halfWidth)) * 0.9;
    out = Object.freeze({ zones: Object.freeze(zones), extent, strike, estimate: sc.estimate, sig: `${mapKey}:${sc.along}:${sc.across}` });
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
// estimated size), only the name and the skin change. Hagga Basin and the Deep Desert keep the desert wording and look (null here).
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
// along its path, and a circle of the radius setting is drawn: that line is about the drawing and stays. With a heading the Deep Desert and the Hagga Basin say
// whose sizes they are; the Polar Sink has no line, because no storm size has been recorded there.
const CALIBRATED = "Calibrated sizes";
export const stormSizeNote = (mapKey, heading) => (typeof heading !== "number" || !Number.isFinite(heading) ? "A visual estimate: the storm's heading is not known, so a circle of the radius setting is drawn" : STORM_SCALE[mapKey] && !STORM_SCALE[mapKey].estimate ? CALIBRATED : "");

// The note on a storm's card: what Kynes draws and where the sizes come from. The Polar Sink gets no claim about a source (it has none).
export const stormExtentNote = (mapKey) => `Extent is approximate. The server reports a storm's position and heading, not its size.${STORM_SCALE[mapKey] && !STORM_SCALE[mapKey].estimate ? " The zones use calibrated sizes." : ""}`;

// The tip of the "Show storm area" switch.
export const STORM_AREA_TIP = "Draws the storm as a cloud over the area it covers, laid along its heading when there is one and as a circle at its point when there is not. The server reports a storm's position and heading, not its size.";;

// stormZones.js -- the size of a storm, as the zones it is drawn from. Pure data and geometry: no DOM, no page state.
//
// The game reports a storm as one point and a heading. A storm really is several nested areas along its heading: the gust front (the largest, leading),
// the wall behind it, and the body inside. These are their sizes in metres, measured from recorded storm crossings (eleven storms, timing fit within about
// one second) on the Deep Desert. `along` is where a zone's centre lies on the storm's heading, from the reported point (positive = ahead); across is 0.
// The Hagga Basin's storms are the same shape scaled (0.67 along, 0.81 across). The Polar Sink has no measurement: it uses the Hagga Basin factors and is
// labelled an estimate on the page. The sizes are our own measurements and have not been cross-checked against an outside source.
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
  if (!info || typeof headingDeg !== "number" || !Number.isFinite(headingDeg)) return Math.hypot(dx, dy) < fallbackR;
  const a = (headingDeg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const g = info.zones[0];
  const along = dx * ux + dy * uy - g.along, across = -dx * uy + dy * ux;
  return (along / g.halfLength) ** 2 + (across / g.halfWidth) ** 2 < 1;
}

// The words the page says about the size of a storm on a map.
export const stormSizeNote = (mapKey) => (STORM_SCALE[mapKey]?.estimate ? "An estimate: no storm has been measured on this map" : "Measured from recorded storms");

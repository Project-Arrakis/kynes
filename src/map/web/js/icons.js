// icons.js -- the one icon registry. Pure: no DOM, no network, no imports but the kinds.
//
// An icon belongs to a KIND (the key of a row of the left panel: "res-azurite", "poi-cave", ...). The marker on the chart, the
// row of the filter panel, the hover card, the dossier, and the search results all ask this module which picture a
// kind has, so a visitor learns one picture for one thing. A skin never changes the picture, only its paint (see PAINT).
//
// A kind with no entry here keeps a plain marker: a dot in the colour of its group (travel destinations, unknown
// kinds). PLAIN_KINDS lists the ones that are plain on purpose; the tests fail for a kind that has neither an icon nor a place
// in that list.
//
// The files are in src/map/web/icons/ and are listed, with their source and SHA-256, in MANIFEST.json there. One picture per
// kind; spice has ONE picture for every blow state (the state is drawn as a ring and a badge, never as another picture).

import { GROUPS } from "./kinds.js";
import { at } from "./base.js";

export const ICON_BASE = "/icons/";

// kind key -> file. A .png is a white glyph (the game tints it at run time); a .webp is a coloured badge with its own frame.
const HOUSES = ["alexin", "argosaz", "dyvetz", "ecaz", "hagal", "hurata", "imota", "kenola", "lindaren", "maros", "mikarrol", "moritani", "mutelli", "novebruns", "richese", "sor", "spinette", "taligari", "thorvald", "tseida", "varota", "vernius", "wallach", "wayku", "wydras"];
const HOUSE_PNG = new Set(["alexin", "mutelli", "spinette", "tseida", "varota", "wallach"]);

export const ICON_BY_KIND = Object.freeze({
  // resources: ores by material, scrap, plants, flour sand
  "res-azurite": "azuriteore.webp", "res-basalt": "basaltore.webp", "res-bauxite": "bauxiteore.webp", "res-dolomite": "dolomiterock.webp",
  "res-erythrite": "erythriteore.webp", "res-jasmium": "jasmiumore.webp", "res-magnetite": "magnetiteore.webp", "res-rhyolite": "rhyoliteore.webp",
  "res-stravidium": "stravidiumore.webp", "res-titanium": "titaniumore.webp",
  "res-scrapmetal": "scrapmetalwreckage.webp", "res-fuelcell": "fuelcellwreckage.webp",
  "res-salvagedplastic": "salvagedplastic.webp", "res-glacialice": "glacialice.webp", "res-irradiatedparts": "irradiatedparts.webp",
  "res-plantfiber": "plantfiber.webp", "res-primrose": "primrosefield.webp", "res-brittlebush": "plantfiber.webp", "res-saguaro": "saguaroseed.webp", "res-flour": "floursand.webp",
  // no picture in the game: marks drawn by this project, in the frame of the others (#410)
  "res-corefragment": "corefragments.webp", "res-poorice": "poorice.webp",
  // spice: one picture for every blow state
  "spice-active": "spicefieldlarge.webp", "spice-idle": "spicefieldlarge.webp", "spice-live": "spicefieldlarge.webp",
  "spice-large": "spicefieldlarge.webp", "spice-medium": "spicefieldlarge.webp", "spice-small": "spicefieldlarge.webp", // the size rows of the Spice group: the game too uses the one picture
  // points of interest
  "poi-cave": "cave.webp", "poi-sietch": "sietch.webp", "poi-station": "ecolab.webp", "poi-wreck": "shipwreck.webp",
  "poi-aql": "explorationpointofinterest.png",
  "poi-dungeon": "dungeon.png", // the game's marker table gives The Facility T_UI_IconMapMarkerDungeon_D (#324)
  // the Overmap's places: the game's own four category diamonds (#366); a region shares the places' diamond, as in the game
  "poi-city": "chartlocation.webp", "poi-region": "chartlocation.webp", "poi-story": "chartstory.webp", "poi-minor": "chartlandmark.webp",
  "poi-chartdungeon": "chartdungeon.webp", // a dungeon on the Overmap; The Facility keeps the dungeon marker above
  // objectives and intel
  "obj-explorationpointofinterest": "explorationpointofinterest.png", "obj-pentashieldkey": "objective.png", "obj-secretdoor": "objective.png", "intel-intel": "intel.png",
  // enemy bases
  "enemy-enemycamp": "enemycamp.webp", "enemy-enemyoutpost": "enemyoutpost.webp", "enemy-enemylaboroutpost": "enemylaboroutpost.webp",
  "enemy-atreidesfortress": "atreidesfortress.webp", "enemy-harkonnenfortress": "harkonnenfortress.webp",
  // trainers, by role
  "trainer-trainerbenegesserit": "trainerbenegesserit.webp", "trainer-trainermentat": "trainermentat.webp", "trainer-trainerplanetologist": "trainerplanetologist.webp",
  "trainer-trainerswordmaster": "trainerswordmaster.webp", "trainer-trainertrooper": "trainertrooper.webp",
  // trade
  "trade-tradingpost": "tradingpost.webp", "trade-taxiservice": "taxiservice.webp", "trade-taxi": "taxiservice.webp",
  // hazards
  "hazard-hazardquicksand": "Hazard_Quicksand.png", "hazard-hazarddrumsand": "Hazard_Drumsand.png", "hazard-hazardradiation": "Hazard_Radiation.png",
  "hazard-hazardfire": "hazard_fire.png", "hazard-hazardpoison": "hazard_poison.png",
  // live layers
  "live-worm": "mapsandworm.png", "live-storm": "mapsandstorm.png",
  "live-ship": "smallshipwreck.png", // a fallen ship wears the game's own small-shipwreck marker glyph (as the reference map does), not the Shipwrecks place picture (#207)
  // where one lands from the Overmap: the game's own landing-platform marker (#408)
  "trade-landing": "landingplatform.png",
  // other places of the game's marker tables
  "other-heatsource": "hazard_fire.png", // the Polar Sink's Heat Source: the game's marker table gives it T_Ui_Debuff_Burning_Icon_D, the texture of this file (#207)
  // House representatives, one picture per house
  ...Object.fromEntries(HOUSES.map((h) => [`rep-houserepresentative${h}`, `houserepresentative${h}.${HOUSE_PNG.has(h) ? "png" : "webp"}`]))
});

// Kinds that keep a plain marker on purpose, and why. (A kind the table does not know, such as a new subtype, also keeps a plain
// marker; these are the ones that are known and decided.)
export const PLAIN_KINDS = Object.freeze({
  "obj-surveypoint": "the game's own map has no picture for a survey point",
});

// Kinds the page draws as a danger: Thumper paints them amber instead of phosphor, Survey rings them in oxblood red.
export function isHostile(kk) {
  return /^(enemy|hazard)-/.test(kk) || kk === "live-worm" || kk === "live-storm";
}

// Places that are landmarks: drawn larger and last, never folded into a "+N" plate, named from a lower zoom.
const LANDMARKS = new Set(["poi-cave", "poi-sietch", "poi-station", "poi-wreck", "fief-member"]);
export const isLandmark = (kk) => LANDMARKS.has(kk);

export const styleOf = (file) => (file.endsWith(".png") ? "glyph" : "badge");

// The file of a kind's picture, or null (a plain marker is drawn).
export function iconFile(kk) {
  if (typeof kk !== "string") return null;
  if (Object.hasOwn(ICON_BY_KIND, kk)) return ICON_BY_KIND[kk];
  // an enemy base the page has no name for yet still wears the enemy-camp picture: it must read as a danger
  if (kk.startsWith("enemy-")) return ICON_BY_KIND["enemy-enemycamp"];
  return null;
}
export const iconUrl = (file) => at(`${ICON_BASE}${file}`); // under a path prefix (KYNES_BASE_PATH) the prefix goes in front here, and only here
export const hasIcon = (kk) => iconFile(kk) !== null || Object.hasOwn(PLATES, kk) || Object.hasOwn(TILES, kk);

// The colour of a plain marker: the colour of the kind's group.
const GROUP_OF_PREFIX = { spice: "spice", res: "resource", poi: "poi", obj: "objective", intel: "intel", enemy: "enemy", rep: "rep", trainer: "trainer", trade: "trade", fief: "fief", hazard: "hazard", other: "other" };
export function dotColor(kk) {
  const prefix = String(kk || "").split("-")[0];
  const group = GROUPS.find((g) => g.key === GROUP_OF_PREFIX[prefix]);
  return group ? group.color : "#9aa4b2";
}

// ---- paint -----------------------------------------------------------------------------------------------------------------
// What a skin does to a picture. `lo` and `hi` are the colours a black and a white pixel become; `backing` is the disc a glyph sits on;
// `ring` its rim; `hostile` the colour of the rim (Survey) or of the glyph (Thumper) for a danger. Survey keeps a badge as it is
// (colour); Thumper turns every picture into one phosphor colour (amber for a danger). The values are the skins' own chip colours
// (render.js SKINS), and the tests keep the two in step and check the contrast.
export const PAINT = Object.freeze({
  survey: Object.freeze({ backing: "#f0e4c2", ink: "#3a2a14", ring: "#3a2a14", hostile: "#7d2410", mono: false }),
  thumper: Object.freeze({ backing: "#021a12", ink: "#7dffd0", ring: "#37ffa8", hostile: "#ffb347", mono: true }),
  // The two the mode adds (look.js): Survey in the dark keeps its badge colours on a dark chip; Thumper in the light is one deep green on a pale chip.
  "survey-dark": Object.freeze({ backing: "#2f2416", ink: "#f1e3c2", ring: "#f1e3c2", hostile: "#ff9a6c", mono: false }),
  "thumper-light": Object.freeze({ backing: "#f2fbf7", ink: "#075a3d", ring: "#0a7d52", hostile: "#9a4406", mono: true })
});

// The storm's marker on the Polar Sink (#234): snow-white and ice-blue, the colours of its cloud (render.js), never sand. The same glyph and the same thick ring of a danger as the desert storm's;
// only the paint changes. One entry per skin of PAINT: the disc, the glyph on it and the rim.
export const ICE_PAINT = Object.freeze({
  survey: Object.freeze({ backing: "#eef6ff", ink: "#1f4f7a", ring: "#4c7ca8" }),
  thumper: Object.freeze({ backing: "#021a2a", ink: "#aae1ff", ring: "#aae1ff" }),
  "survey-dark": Object.freeze({ backing: "#1b2b3f", ink: "#eef6ff", ring: "#aae1ff" }),
  "thumper-light": Object.freeze({ backing: "#eef8ff", ink: "#0b4a7a", ring: "#2b7fbf" })
});

// The Polar Sink's Heat Source is a red flame, to read as heat (#413). Only the flame: the ring stays the ordinary one, so it does not read as a
// danger. Thumper keeps its one colour.
export const HEAT_INK = Object.freeze({ survey: "#b3261e", "survey-dark": "#ff6a50" });

// A member's sub-fief (#449) is a claim plate: the game's own base glyph on a sloped dark plate that ends in a pointer, and the TIP of the pointer is the
// place. It is drawn from these outlines (a square of 64), not from a picture file, in the colours of each look as they are: nothing re-colours it. The
// glyph is traced from the game texture T_UI_IconMapMarkerBase_D (icons/MANIFEST.json, "traced"); the plate is this project's.
export const PLATES = Object.freeze({
  "fief-member": Object.freeze({
    plate: "M17 6 H47 Q50 6 51 9 L62 45 Q63 50 58 50 H41 L32 60 L23 50 H6 Q1 50 2 45 L13 9 Q14 6 17 6 Z",
    glyph: "M5 91 L19 37 H108 L123 91 H87 V65 H41 V91 Z", glyphAt: Object.freeze([9.22, 6.22, 0.3559]), glyphTop: 37, glyphFoot: 91,
    fit: Object.freeze([3.52, 0.5, 0.89]), // x, y and scale that keep the widest outline inside the square
    tip: 62.3 // the end of the pointer, its rim included, on the outline's own scale
  })
});
// `rims`: the outlines behind the plate, the widest first, as [colour, width].
export const PLATE_PAINT = Object.freeze({
  survey: Object.freeze({ rims: [["#fff1cc", 11], ["#2c1f0e", 9]], fill: "#3a2a14", frame: "#e0902f", ink: ["#fff6da", "#ffd79a"] }),
  "survey-dark": Object.freeze({ rims: [["#160d05", 9]], fill: "#2f2416", frame: "#eaa540", ink: ["#fff6da", "#ffe3a6"] }),
  thumper: Object.freeze({ rims: [["#011a12", 9]], fill: "#04291d", frame: "#37ffa8", ink: ["#e9fff7", "#c9ffee"] }),
  "thumper-light": Object.freeze({ rims: [["#f2fbf7", 11], ["#011a12", 9]], fill: "#04291d", frame: "#14a870", ink: ["#e9fff7", "#c9ffee"] })
});
// A base that somebody else shares with the signed-in player (#467), after the game's marker for an authorised base: a dark diamond with a thin rim, a
// roof line over its two upper edges and the game's base glyph in it. Drawn by this project from these outlines (a square of 64); the glyph is the
// traced one above. The middle of the diamond is the place, as the middle of the player's own square is. The roof line and the size keep it apart
// from a member's claim plate, which has the same glyph, and from the diamonds of the resources.
export const SHARED_KIND = "mine-shared";
// The player's own and co-owned bases are the claim plate of a sub-fief (PLATES). On a map that also shows members' sub-fiefs theirs carry a pip at the
// top right corner, a shape that tells the two apart without colour.
export const OWN_CLAIM = "mine-claim";
export const TILES = Object.freeze({
  [OWN_CLAIM]: Object.freeze({ ...PLATES["fief-member"], pip: Object.freeze([55, 11, 9]) }),
  [SHARED_KIND]: Object.freeze({
    plate: "M32 13 L51 32 L32 51 L13 32 Z", roof: "M32 1 L59 28 L55 32 L32 9 L9 32 L5 28 Z", frameWidth: 2.6,
    glyph: PLATES["fief-member"].glyph, glyphAt: Object.freeze([18.98, 17.98, 0.2034]), glyphTop: 37, glyphFoot: 91, fit: Object.freeze([0, 0, 1])
  })
});
// The game's gold in Survey, light and dark; the greens of the two Thumpers.
export const TILE_PAINT = Object.freeze({
  survey: Object.freeze({ rims: [["#2c1f0e", 5]], fill: "#17120a", frame: "#9a8455", ink: ["#ffe9ae", "#f6d27e"] }),
  "survey-dark": Object.freeze({ rims: [["#0d0803", 5]], fill: "#17120a", frame: "#9a8455", ink: ["#ffe9ae", "#f6d27e"] }),
  thumper: Object.freeze({ rims: [["#011a12", 5]], fill: "#04140e", frame: "#1f9a6b", ink: ["#a8ffd8", "#5dffb4"] }),
  "thumper-light": Object.freeze({ rims: [["#f2fbf7", 8], ["#011a12", 5]], fill: "#04291d", frame: "#14a870", ink: ["#d9fff0", "#8ff0c8"] })
});
// How far above its place the middle of a mark is drawn, as a share of its size: 0 for every mark but a plate, whose pointer ends on the place.
export function markLift(kk) {
  if (!Object.hasOwn(PLATES, kk)) return 0;
  const { fit, tip } = PLATES[kk];
  return (fit[1] + tip * fit[2]) / 64 - 0.5;
}

export function hexRgb(hex) {
  const n = Number.parseInt(String(hex).replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Re-colours RGBA pixels in place: a pixel's brightness picks a colour between `lo` (black) and `hi` (white); alpha is kept.
// With `levels`, the brightness range actually used by the picture (its 5th to 95th percentile) is stretched to the full range
// first, so a dark badge still shows its glyph. Returns the data.
export function remap(data, lo, hi, { levels = false } = {}) {
  const n = data.length / 4;
  let a = 0;
  let b = 1;
  if (levels) {
    const hist = new Uint32Array(256);
    let total = 0;
    for (let i = 0; i < n; i += 1) {
      if (data[i * 4 + 3] < 128) continue;
      hist[Math.round(0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2])] += 1;
      total += 1;
    }
    if (total) {
      let seen = 0;
      let p5 = 0;
      let p95 = 255;
      for (let v = 0; v < 256; v += 1) { seen += hist[v]; if (seen >= total * 0.05) { p5 = v; break; } }
      seen = 0;
      for (let v = 0; v < 256; v += 1) { seen += hist[v]; if (seen >= total * 0.95) { p95 = v; break; } }
      if (p95 - p5 >= 8) { a = p5 / 255; b = p95 / 255; }
    }
  }
  const span = b - a || 1;
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    const luma = (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
    const t = Math.min(1, Math.max(0, (luma - a) / span));
    data[o] = Math.round(lo[0] + (hi[0] - lo[0]) * t);
    data[o + 1] = Math.round(lo[1] + (hi[1] - lo[1]) * t);
    data[o + 2] = Math.round(lo[2] + (hi[2] - lo[2]) * t);
  }
  return data;
}

const SECOND_OF_PAIR = new Set(["obj-secretdoor", "poi-aql"]);

// A hazard that has areas on the map shown (#460) is marked by the pictures below in every look; without areas its picture is as before.
//
// Drumsand and quicksand: two symbols, our own drawings, a drum and a spiral. The map, the row and the card show the same ones. The drawing is the
// same in every look; the plate under it (the list, and the spiral on the map) and the soft edge round the bare drum on the map are the look's.
export const AREA_SYMBOLS = Object.freeze({ "hazard-hazardquicksand": "sand_spiral.png", "hazard-hazarddrumsand": "sand_drum.png" });
const INNER = Object.freeze({ "hazard-hazardquicksand": 0.84, "hazard-hazarddrumsand": 1 }); // how much of the plate the drawing fills
const plates = (drum, spiral, rim, halo) => Object.freeze({
  "hazard-hazarddrumsand": Object.freeze({ plate: drum, rim, halo }),
  "hazard-hazardquicksand": Object.freeze({ plate: spiral, rim, halo })
});
const SYMBOL_PLATES = Object.freeze({
  survey: plates("#6e2018", "#2a140d", "#e8d6ae", "rgba(46,14,8,.95)"),
  thumper: plates("#4a130d", "#1d0c08", "#e23a2a", "rgba(0,0,0,.85)"),
  "survey-dark": plates("#4a130d", "#1d0c08", "#b8503c", "rgba(0,0,0,.85)"),
  "thumper-light": plates("#6e2018", "#2a140d", "#e8d6ae", "rgba(46,14,8,.95)")
});

// Radiation: the game's picture in the colour its area is drawn in, darker on a light disc so that it still reads.
export const HAZARD_TINT = Object.freeze({
  survey: Object.freeze({ radiation: "#66700a" }),
  thumper: Object.freeze({ radiation: "#e1eb50" }),
  "survey-dark": Object.freeze({ radiation: "#e1eb50" }),
  "thumper-light": Object.freeze({ radiation: "#66700a" })
});
// How the game's texture is tinted (a faint grey sign): `lit` leaves its black outline out.
const HAZARD_ART = Object.freeze({
  "hazard-hazardradiation": Object.freeze({ of: "radiation", lit: true })
});

// Makes RGBA pixels one colour, keeping the shape in their alpha. Returns the data.
export function tintPixels(data, rgb, { lit = false } = {}) {
  for (let o = 0; o < data.length; o += 4) {
    let a = data[o + 3];
    if (lit) a *= (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = Math.min(255, Math.round(a));
  }
  return data;
}

// How one picture is painted for one skin: the plan the painter follows (pure, so a test can check it).
// A danger is not told by its colour alone: it gets a thick ring (a glyph) or a ring round the badge, a shape cue that survives
// colour blindness. In Thumper the Sietch, which shares its glyph with the Cave, gets a double thin ring.
export function paintPlan(kk, skin, look = "desert", area = false) {
  if (kk === OWN_CLAIM) return { file: null, style: "plate", shape: TILES[kk], ...PLATE_PAINT[Object.hasOwn(PLATE_PAINT, skin) ? skin : "survey"], recolour: false };
  if (Object.hasOwn(TILES, kk)) return { file: null, style: "plate", shape: TILES[kk], ...TILE_PAINT[Object.hasOwn(TILE_PAINT, skin) ? skin : "survey"], recolour: false };
  if (Object.hasOwn(PLATES, kk)) return { file: null, style: "plate", shape: PLATES[kk], ...PLATE_PAINT[Object.hasOwn(PLATE_PAINT, skin) ? skin : "survey"], recolour: false };
  if (area && Object.hasOwn(AREA_SYMBOLS, kk)) {
    const look4 = SYMBOL_PLATES[Object.hasOwn(SYMBOL_PLATES, skin) ? skin : "survey"];
    return { file: AREA_SYMBOLS[kk], style: "symbol", ...look4[kk], inner: INNER[kk], recolour: false };
  }
  const file = iconFile(kk);
  if (!file) return null;
  const P = PAINT[skin] || PAINT.survey;
  const style = styleOf(file);
  const hostile = isHostile(kk);
  if (kk === "live-storm" && look === "polar" && style === "glyph") { // the blizzard of the Polar Sink (#234)
    const ice = ICE_PAINT[Object.hasOwn(ICE_PAINT, skin) ? skin : "survey"];
    return { file, style, backing: ice.backing, ring: ice.ring, ringW: 7, frame: null, lo: ice.backing, hi: ice.ink, levels: false, recolour: true };
  }
  const heat = kk === "other-heatsource" ? HEAT_INK[Object.hasOwn(PAINT, skin) ? skin : "survey"] : undefined;
  const hi = heat || (hostile && P.mono ? P.hostile : P.ink);
  const ring = hostile ? P.hostile : P.ring;
  if (area && Object.hasOwn(HAZARD_ART, kk)) {
    const art = HAZARD_ART[kk];
    const color = HAZARD_TINT[Object.hasOwn(HAZARD_TINT, skin) ? skin : "survey"][art.of];
    return { file, style, backing: P.backing, ring, ringW: 5, double: false, frame: null, lo: P.backing, hi, levels: false, recolour: true, tint: { ...art, color }, inner: 0.72 };
  }
  // Two pairs of kinds share one game picture (#24): the second of each pair (the secret door, the Trial of Aql) has a second thin ring inside the first, in both skins.
  if (style === "glyph") return { file, style, backing: P.backing, ring, ringW: hostile ? 5 : 4, double: SECOND_OF_PAIR.has(kk), frame: null, lo: P.backing, hi, levels: false, recolour: true };
  // a badge: Survey keeps its colours; Thumper makes it one colour
  let frame = null;
  if (hostile) frame = { color: P.hostile, w: 5, double: false, scale: 0.84 };
  else if (kk === "poi-sietch" && P.mono) frame = { color: P.ring, w: 2.5, double: true, scale: 0.84 };
  // In Thumper every place is one phosphor colour, so each point-of-interest group has a ring signature of its own (#15): the cave none, the Sietch two rings, a testing station one
  // solid ring, the wreck site a dashed one. Survey keeps its group colours and needs none: a wreck site is a green badge there, a fallen ship ink on a disc (#484).
  else if (P.mono && kk === "poi-station") frame = { color: P.ring, w: 2.5, double: false, scale: 0.84 };
  else if (P.mono && kk === "poi-wreck") frame = { color: P.ring, w: 2.5, double: false, dash: [5, 4], scale: 0.84 };
  return { file, style, backing: null, ring: null, ringW: 0, frame, lo: P.backing, hi, levels: true, recolour: P.mono };
}

// A kind with no picture: a dot. Survey fills it with the colour of its group; Thumper is monochrome, so it is an outline ring in
// phosphor (amber for a danger) and the group colour is not used.
export function dotPaint(kk, skin) {
  const P = PAINT[skin] || PAINT.survey;
  if (P.mono) return { fill: P.backing, stroke: isHostile(kk) ? P.hostile : P.ring, width: 2 };
  return { fill: dotColor(kk), stroke: P.ink, width: 1 };
}

// ---- the badge of a cluster ----------------------------------------------------------------------------------------------
// "1,240" does not fit in a small badge; "1.2k" does. Under 1,000 the number is written out.
export function badgeText(n) {
  if (n < 1000) return String(n);
  if (n < 10000) return `${(Math.floor(n / 100) / 10).toFixed(1).replace(/\.0$/, "")}k`;
  return `${Math.floor(n / 1000)}k`;
}

// stormCloud.js -- the sandstorm as a cloud. Pure drawing, no page state, no network.
//
// The cloud itself is stormCloudBase.js (the maintainer's own storm drawing, ported with its numbers unchanged). Both looks are made from it, so the same storm
// (position, size, shape, motion) is drawn in both:
//   Survey: the cloud as it is, tan dust with a darker shaded side, soft wispy edges and a few blown streaks.
//   Thumper: the same cloud washed amber, with static (specks that change every few frames), scan lines, a slow flicker and the odd torn row, the way dust
//            and wind clutter a radar picture; and, with the Storm lightning switch on, violet strikes with a short burst of interference round each.
// Marks are drawn on top of the cloud, so nothing is ever hidden by it. Under reduced motion it is drawn once and does not move.
//
// The shape: the Console reports a storm as a point only. It is drawn as a circle at that point whose size is the real size of a storm (the page passes it
// as o.Ruu). With a heading (o.heading, degrees, from the Console's yaw) the same area is an ellipse along it; without one, a circle. shapeFor() below is the
// only place that builds the shape the base draws; when the feed carries a storm's zone ellipses, build the same object ({ zones: [{ cx, cy, halfLength,
// halfWidth }], ux, uy, vx, vy, speed }) from them there.
//
// Pictures: the game's own storm sheets (src/map/web/storm/, two small WebP files listed in its MANIFEST.json; see loadStormSheets) are laid over the cloud's own
// layers. If a sheet does not load the cloud is drawn from its layers alone and looks the same in kind.

import base from "./stormCloudBase.js";
import { at } from "./base.js";

export { base as stormBase };
export const RENDER_MS = 50; // the Thumper picture (static, tint) is made again at most this often; frames between show the last one
export const SHEET_CELL = { roll: [128, 128], wall: [160, 80] }; // a cell of the flipbook in a baked sheet, in pixels
export const SHEET_GRID = { roll: [6, 6], wall: [5, 5] }; // columns and rows of each flipbook
let sheetEpoch = 0; // counts the times the sheets were handed to the cloud: a picture made before that is made again
export const stormSheetEpoch = () => sheetEpoch;
export const STORM_SHEETS = Object.freeze({ roll: "/storm/stormroll.webp", wall: "/storm/stormwall.webp" }); // where the page finds them

// ---- numbers ---------------------------------------------------------------------------------------------------------
function hash32(a, b, c) {
  let h = (Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2f)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) | 0;
}
function rng(seed) { // mulberry32
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const mix = (a, b, f) => [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

const AMBER = [236, 128, 8]; // the wash over the cloud in Thumper
// The Polar Sink's storm is a blizzard, a white-out. It is the same cloud (shape, size, motion, edge) recoloured: the cloud is drawn as always, then every pixel of it
// is washed one snow-white (Survey) or ice-blue phosphor (Thumper), which also takes out the desert storm's tan and its swirling texture, and laid over the map softly
// so the marks under it stay readable. Nothing of the sand colours is left. o.look is "polar" for it, anything else is the desert storm.
const SNOW_WHITE = [236, 244, 252], ICE_PHOSPHOR = [150, 214, 255];
const POLAR_ALPHA = 0.5; // how much of the white-out lies over the survey map
const THUMPER_GAIN = 0.55; // how much of the cloud's light reaches the dark glass: the cloud is near opaque, the phosphor look is dim and adds up where two overlap
export const BURST = Object.freeze({ endMs: 320, reach: 1.4, rows: 6, specks: 14, alpha: 0.10 }); // the interference burst: inside 1.4 x the haze disc, no brighter than this, for this long

// ---- lightning (Thumper) -----------------------------------------------------------------------------------------------
// Random purple strikes inside the storms. Nothing is stored: whether a strike is alive at a moment is a pure function of the clock, so a
// redraw at any moment lands on the same picture. There is ONE strike clock for the whole view (STRIKE_SEED), not one per storm: each strike
// then picks which storm it is in and where inside it (strikeSite), so the limits below hold for the page however many storms are in view.
//
// Built for people who are sensitive to flashing (WCAG 2.3.1), as properties of the clock function and of the drawing, not luck:
// a strike is two flashes (the strike and one re-strike) and two strikes are never less than slotMs - jitterMs apart, so no
// second ever holds more than 2 flashes (the limit is 3); a strike's light is gone endMs after it starts, which leaves at least
// minGapMs before the next; every rise and fall takes at least rampMs; the lit haze fits in a small disc and is faint, and only one strike is
// alive at a time, so one disc at most is lit; the colour is violet, never red. None under reduced motion and none with the Storm lightning
// switch off. test/map-storm-cloud.test.js scans a long clock range for all of it, with several storms in view.
export const STRIKE_SEED = 1; // the seed of the one strike clock of the view
export const LIGHTNING = Object.freeze({
  slotMs: 1350, // one chance of a strike per slot ...
  chance: 0.4, // ... so about one every 3.4 seconds
  jitterMs: 250, // a strike starts at most this late into its slot: two are always at least slotMs - jitterMs = 1100 ms apart
  endMs: 700, // a strike's light is gone by then: a short flicker, then a long straight fade
  flashesPerStrike: 2,
  maxFlashesPerSecond: 3, // the limit the tests hold it to
  minGapMs: 400, // the least gap between the end of one strike and the start of the next
  rampMs: 60, // the shortest rise or fall in brightness
  patchMaxPx: 48, // the lit haze fits in a disc of this radius: about a third of the general-flash area of WCAG 2.3.1
  hazeMaxAlpha: 0.4, // and no pixel of it is lit by more than this much violet
  boltMaxR: 150 // the channel is drawn as if the storm were no bigger than this many pixels, however far the map is zoomed in
});
// Brightness of the channel (the line) and of the haze, by milliseconds since the strike began (linear between the points).
const CH_KEYS = [[0, 0], [60, 1], [120, 0.3], [180, 0.75], [320, 0]];
const GLOW_KEYS = [[0, 0], [60, 0.9], [120, 0.55], [180, 0.8], [320, 0.45], [700, 0]];
export const CH_ENVELOPE = CH_KEYS, GLOW_ENVELOPE = GLOW_KEYS;
const unit = (a, b, c) => (hash32(a, b, c) >>> 8) / 16777216;
function keyed(keys, x) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (x <= keys[i][0]) { const [x0, y0] = keys[i - 1], [x1, y1] = keys[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return keys[keys.length - 1][1];
}
// The strike alive at time t for a storm, or null: which one (slot), how long since it began (age, ms), and how bright its channel (ch)
// and the haze around it (glow) are, 0..1.
export function lightningAt(t, seed) {
  if (!Number.isFinite(t)) return null;
  const slot = Math.floor(t / LIGHTNING.slotMs);
  if (unit(slot, seed, 41) >= LIGHTNING.chance) return null;
  const age = t - (slot * LIGHTNING.slotMs + unit(slot, seed, 42) * LIGHTNING.jitterMs);
  if (age < 0 || age >= LIGHTNING.endMs) return null;
  return { slot, age, ch: keyed(CH_KEYS, age), glow: keyed(GLOW_KEYS, age) };
}

// The shape of a strike, in storm radii from the centre: a line that wanders instead of zig-zagging (each point pulled toward its neighbour's
// offset and drawn in to the far end), and forks that leave at about 30 degrees, alternate sides, stop part way and are dimmer than the channel.
// Origin: our own implementation of well-known techniques (midpoint displacement with damped offsets, additive glow, linear fade); the ideas
// were read from public tutorials and no code was copied.
const shapes = new Map();
export function boltShape(slot, seed) {
  const key = slot + ":" + seed;
  if (shapes.has(key)) return shapes.get(key);
  const r = rng(hash32(slot, seed, 97));
  const ang = r() * Math.PI * 2, r0 = 0.1 + 0.5 * r();
  const a0 = [Math.cos(ang) * r0, Math.sin(ang) * r0];
  const dir = ang + Math.PI * (0.6 + 0.8 * r()), len = 0.8 + 0.6 * r();
  let b0 = [a0[0] + Math.cos(dir) * len, a0[1] + Math.sin(dir) * len];
  const d0 = Math.hypot(b0[0], b0[1]); if (d0 > 1.05) b0 = [(b0[0] * 1.05) / d0, (b0[1] * 1.05) / d0];
  const wander = (a, b, n, sway, jitter) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    const pos = [0]; for (let i = 1; i < n; i++) pos.push(r()); pos.sort((p, q) => p - q);
    const pts = [a]; let prev = 0, prevPos = 0;
    for (let i = 1; i < n; i++) {
      const pp = pos[i], scale = Math.min(1, (L / sway) * (pp - prevPos) * 2.2);
      let d = (r() * 2 - 1) * sway; d -= (d - prev) * (1 - scale); // pulled toward the neighbour's offset
      d *= pp > 0.92 ? Math.max(0, (1 - pp) / 0.08) : 1; // and drawn in to the end point
      d += (r() * 2 - 1) * jitter * L;
      pts.push([a[0] + dx * pp + nx * d, a[1] + dy * pp + ny * d]);
      prev = d; prevPos = pp;
    }
    pts.push(b); return pts;
  };
  const main = wander(a0, b0, 34, 0.16 * len, 0.012);
  const polys = [{ pts: main, gen: 0, thr: 0 }];
  const nb = 3 + Math.floor(r() * 3); let side = r() < 0.5 ? -1 : 1;
  const at = []; for (let i = 0; i < nb; i++) at.push(0.15 + 0.7 * r()); at.sort((p, q) => p - q);
  for (const f of at) {
    const i = Math.min(main.length - 3, Math.max(1, Math.round(f * (main.length - 1))));
    const t = [main[i + 1][0] - main[i - 1][0], main[i + 1][1] - main[i - 1][1]];
    const bend = Math.atan2(t[1], t[0]) + side * (Math.PI / 6 + (r() - 0.5) * 0.25); side = -side;
    const rest = Math.hypot(b0[0] - main[i][0], b0[1] - main[i][1]), bl = rest * (0.5 + 0.25 * r());
    const from = main[i], to = [from[0] + Math.cos(bend) * bl, from[1] + Math.sin(bend) * bl];
    polys.push({ pts: wander(from, to, 9, 0.1 * bl, 0.012), gen: 1, thr: 0.15 + 0.4 * r() });
  }
  const bolt = { polys, a0, b0 };
  if (shapes.size > 12) shapes.clear();
  shapes.set(key, bolt);
  return bolt;
}

// The haze round a strike: a few soft violet blobs that all fit in one small disc, in screen pixels from the storm's centre, however big
// the storm is on screen. Pure, so the tests can measure the area and the peak.
export const HAZE_STOPS = [[0, 1], [0.45, 0.42], [1, 0]]; // a blob's brightness from its centre (0) to its rim (1)
export function hazePatch(shape, R, glow) {
  const Rb = Math.min(R, LIGHTNING.boltMaxR), pr = Math.min(LIGHTNING.patchMaxPx, 0.5 * Rb);
  const main = shape.polys[0].pts, at = (f) => main[Math.min(main.length - 1, Math.floor(f * main.length))];
  const c = at(0.45), spots = [];
  for (const [f, size, share] of [[0.2, 0.7, 0.45], [0.45, 1, 0.65], [0.7, 0.7, 0.45]]) {
    const p = at(f); let dx = (p[0] - c[0]) * Rb, dy = (p[1] - c[1]) * Rb;
    const d = Math.hypot(dx, dy), lim = 0.35 * pr; if (d > lim) { dx *= lim / d; dy *= lim / d; }
    spots.push({ x: c[0] * Rb + dx, y: c[1] * Rb + dy, r: 0.65 * pr * size, a: LIGHTNING.hazeMaxAlpha * share * glow });
  }
  return { cx: c[0] * Rb, cy: c[1] * Rb, r: pr, spots };
}
// How much violet the haze adds at a point (screen pixels from the storm's centre): the blobs add up.
export function hazeAt(patch, x, y) {
  let a = 0;
  for (const s of patch.spots) {
    const k = Math.hypot(x - s.x, y - s.y) / s.r;
    if (k >= 1) continue;
    let i = 1; while (HAZE_STOPS[i][0] < k) i++;
    const [k0, v0] = HAZE_STOPS[i - 1], [k1, v1] = HAZE_STOPS[i];
    a += s.a * (v0 + ((v1 - v0) * (k - k0)) / (k1 - k0));
  }
  return a;
}
const BOLT_COL = { core: "rgb(238,228,255)", halo: "rgb(176,138,255)", outer: "rgb(108,70,236)" };

// ---- static (Thumper): fine specks that change every rebuild, like snow on a screen ----------------------------------------------
const SNOW = 64;
const SNOW_VARIANTS = 4;
function snowPixels(variant) {
  const out = new Uint8ClampedArray(SNOW * SNOW * 4);
  for (let i = 0; i < SNOW * SNOW; i++) {
    const v = (hash32(i, variant, 77) >>> 8) / 16777216;
    const a = v > 0.62 ? (v - 0.62) * 2.4 : 0;
    out[i * 4] = 255; out[i * 4 + 1] = 226; out[i * 4 + 2] = 160; out[i * 4 + 3] = Math.round(255 * Math.min(1, a));
  }
  return out;
}

// ---- the shape ------------------------------------------------------------------------------------------------------------
// World units are the game's centimetres (uu). Ruu is the radius of the circle. Heading 0 until the feed has one (a circle has no heading to show).
// With a heading (degrees, 0 = east, the way the game turns a storm) the same area is an ellipse a little shorter along the way it travels than across it
// (ELLIPSE_LONG and ELLIPSE_WIDE keep the area of the circle, so the radius setting stays the one size knob).
export const ELLIPSE_LONG = 0.85, ELLIPSE_WIDE = 1.18;
export const headingOk = (h) => typeof h === "number" && Number.isFinite(h);
export function ellipseShape(Ruu, headingDeg) {
  const a = (headingDeg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), L = Ruu * ELLIPSE_LONG, W = Ruu * ELLIPSE_WIDE;
  return { zones: [{ cx: 0, cy: 0, halfLength: L, halfWidth: W }], ux, uy, vx: -uy, vy: ux, back: -L, front: L, wide: W, ahead: 0, speed: STORM_SPEED, length: 2 * L, width: 2 * W };
}
// The storm as its nested zones along the heading (stormZones.js): each zone's centre lies `along` its heading from the reported point.
export function zonedShape(info, headingDeg) {
  const a = (headingDeg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const zones = info.zones.map((z) => ({ cx: ux * z.along, cy: uy * z.along, halfLength: z.halfLength, halfWidth: z.halfWidth }));
  const front = Math.max(...info.zones.map((z) => z.along + z.halfLength)), back = Math.min(...info.zones.map((z) => z.along - z.halfLength)), wide = Math.max(...info.zones.map((z) => z.halfWidth));
  return { zones, ux, uy, vx: -uy, vy: ux, back, front, wide, ahead: 0, speed: STORM_SPEED, length: front - back, width: 2 * wide };
}
// With a heading and the map's zone sizes the storm is its zones; with a heading only, one ellipse of the radius setting; with neither, a circle.
export const shapeFor = (Ruu, headingDeg, info = null) => (headingOk(headingDeg) ? (info ? zonedShape(info, headingDeg) : ellipseShape(Ruu, headingDeg)) : circleShape(Ruu));
export function circleShape(Ruu) {
  return { zones: [{ cx: 0, cy: 0, halfLength: Ruu, halfWidth: Ruu }], ux: 1, uy: 0, vx: -0, vy: 1, back: -Ruu, front: Ruu, wide: Ruu, ahead: 0, speed: STORM_SPEED, length: 2 * Ruu, width: 2 * Ruu };
}
const RASTER_MAX = 1024; // the longest side of a Thumper storm's cached picture, in pixels
export const STORM_SPEED = 5000; // uu a second (50 m/s): the speed the cloud's drift is scaled for; the feed does not report one
const seedOf = (key) => [...String(key)].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

// ---- where a strike falls ---------------------------------------------------------------------------------------------------
// One strike at a time for the whole view: for strike slot `slot`, which of the storms on screen it is in and the point inside it (screen pixels). storms:
// [{ key, sx, sy, R }] (R: the storm's radius on the screen); w, h: the visible area. Only storms whose disc reaches the visible area can be chosen, and the
// point is inside both that disc and the visible area, so a strike is always on screen when any storm is. prefer: the key of the storm the strike in this slot
// has already been drawn in: that storm only (null when it is no longer on screen: the strike ends there, the next slot picks again). Pure.
export function strikeSite(slot, storms, w, h, prefer = null) {
  const m = 40;
  const near = (s) => { const px = clamp(s.sx, 0, w), py = clamp(s.sy, 0, h); return { px, py, d: Math.hypot(s.sx - px, s.sy - py) }; };
  const ok = storms.filter((s) => s.R >= 0.5 && near(s).d < s.R).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (!ok.length) return null;
  const s = prefer !== null ? ok.find((q) => q.key === prefer) : ok[(hash32(slot, 5, 1) >>> 8) % ok.length];
  if (!s) return null;
  // Sample the box where the disc (to 0.85 of its radius) meets the visible area, so a huge storm is struck all over its visible part, not at one spot.
  const rr = 0.85 * s.R, bx0 = Math.max(m, s.sx - rr), bx1 = Math.min(w - m, s.sx + rr), by0 = Math.max(m, s.sy - rr), by1 = Math.min(h - m, s.sy + rr);
  if (bx1 > bx0 && by1 > by0) {
    for (let k = 0; k < 16; k++) {
      const x = bx0 + unit(slot, k, 7) * (bx1 - bx0), y = by0 + unit(slot, k, 8) * (by1 - by0);
      if (Math.hypot(x - s.sx, y - s.sy) <= rr) return { key: s.key, x, y, R: s.R };
    }
  }
  // The part of the storm that is on screen is thin: its nearest visible point (inside the disc, since the storm was eligible), a little further in when that stays inside.
  const n = near(s);
  const cx = clamp(n.px, Math.min(m, w / 2), Math.max(w - m, w / 2)), cy = clamp(n.py, Math.min(m, h / 2), Math.max(h - m, h / 2));
  return Math.hypot(cx - s.sx, cy - s.sy) <= 0.9 * s.R ? { key: s.key, x: cx, y: cy, R: s.R } : { key: s.key, x: n.px, y: n.py, R: s.R };
}

// ---- the game's storm sheets ------------------------------------------------------------------------------------------------------
// loadStormSheets({ makeImage, makeCanvas, urls }) -> true when at least one sheet loaded and was handed to the cloud. urls: where each sheet is (STORM_SHEETS);
// they are WebP with an alpha, the flipbook cells already at the size the cloud uses. A sheet that does not load is left out and the cloud is drawn from
// its layers alone.
export async function loadStormSheets({ makeImage, makeCanvas, urls = STORM_SHEETS }) {
  const out = {};
  for (const key of ["roll", "wall"]) {
    const url = urls && urls[key];
    if (typeof url !== "string" || !url.startsWith("/storm/")) continue;
    try {
      const img = await makeImage(at(url));
      const [cols, rows] = SHEET_GRID[key], [cw, ch] = SHEET_CELL[key];
      const cv = makeCanvas(cols * cw, rows * ch), g = cv.getContext("2d");
      g.drawImage(img, 0, 0, cols * cw, rows * ch);
      const px = g.getImageData(0, 0, cv.width, cv.height);
      if (px && px.data && px.data.length === cv.width * cv.height * 4) out[key] = { pixels: px.data, w: cv.width, h: cv.height, cols, rows, density: "a" };
    } catch (e) { /* this sheet did not load: the cloud goes without it */ }
  }
  if (!out.roll && !out.wall) return false;
  base.setSheets(out);
  sheetEpoch++;
  return true;
}

// ---- the cloud ----------------------------------------------------------------------------------------------------------
// createStormCloud({ makeCanvas }) -> { draw(ctx, o), strike(ctx, o), forget(keep), size() }. makeCanvas(w, h) returns a canvas-like object with a 2D context.
// draw(ctx, { key, sx, sy, R, Ruu, t, skin, reduced, width, height }): the cloud of storm `key`, centred on screen point (sx, sy), R screen pixels for its
// radius, which is Ruu in the game's units, t the clock in ms, (width, height) the visible area in pixels.
// strike(ctx, { t, storms, width, height, skin, reduced, lightning }): the one strike (if any) of this moment, over all the storms in view.
export function createStormCloud({ makeCanvas, storm = base }) {
  const clouds = new Map(); // key -> { canvas, ... } (the Thumper picture)
  const snow = [];
  let scan = null;
  function snowTile(i) {
    if (snow[i]) return snow[i];
    const c = makeCanvas(SNOW, SNOW);
    const g = c.getContext("2d");
    const img = g.createImageData ? g.createImageData(SNOW, SNOW) : { data: new Uint8ClampedArray(SNOW * SNOW * 4) };
    img.data.set(snowPixels(i));
    if (g.putImageData) g.putImageData(img, 0, 0);
    snow[i] = c;
    return c;
  }
  function scanPattern() { // faint dark rows, one pixel in four, laid over the storm at screen resolution
    if (scan) return scan;
    const c = makeCanvas(4, 4);
    const g = c.getContext("2d");
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fillRect(0, 0, 4, 1);
    scan = c;
    return scan;
  }
  function paintBase(g, o, dx, dy, w, h, seed, dark) { // the base cloud onto g, whose top left is the screen point (dx, dy)
    const k = o.R / o.Ruu, tt = o.reduced ? 0 : o.t / 1000;
    return storm.drawCloud(g, shapeFor(o.Ruu, o.heading, o.zones), { x: 0, y: 0 }, { pt: (x, y) => [o.sx - dx + x * k, o.sy - dy + y * k], t: tt, seed, dark, width: w, height: h, left: 24, look: storm.LOOK, canvas: makeCanvas });
  }

  function draw(ctx, o) {
    if (!(o.R >= 0) || !(o.Ruu > 0) || !Number.isFinite(o.R + o.sx + o.sy + o.t)) return;
    // The storm's size on the screen is its farthest zone, not the configured radius, once measured zones are drawn (a valid heading): the cutoff and the scan lines go by that.
    const Rs = o.zones && headingOk(o.heading) ? (o.R / o.Ruu) * o.zones.extent : o.R;
    if (!(Rs >= 0.5)) return; // a storm under half a pixel, or with no position or clock, is nothing to draw
    const W = o.width || ctx.canvas?.clientWidth || 1024, H = o.height || ctx.canvas?.clientHeight || 768;
    const seed = seedOf(o.key);
    const polar = o.look === "polar";
    if (o.skin !== "thumper" && !polar) { paintBase(ctx, o, 0, 0, W, H, seed, false); return; }
    const reach = 1.6 * (o.R / o.Ruu) * (o.zones && headingOk(o.heading) ? o.zones.extent : o.Ruu * (headingOk(o.heading) ? ELLIPSE_WIDE : 1)); // the base draws nothing past 1.6 radii of the farthest side
    const x0 = Math.max(0, Math.floor(o.sx - reach)), y0 = Math.max(0, Math.floor(o.sy - reach)), x1 = Math.min(W, Math.ceil(o.sx + reach)), y1 = Math.min(H, Math.ceil(o.sy + reach));
    const ow = x1 - x0, oh = y1 - y0;
    if (ow < 2 || oh < 2) return;
    // The picture is made at most RASTER_MAX px on a side and scaled up when it is laid down: a storm that fills a big screen costs the same as a small one.
    const c = Math.min(1, RASTER_MAX / Math.max(ow, oh)), cw = Math.max(1, Math.ceil(ow * c)), ch = Math.max(1, Math.ceil(oh * c));
    let e = clouds.get(o.key);
    if (!e) { e = { canvas: makeCanvas(cw, ch), made: -1e9, seed, sig: "" }; clouds.set(o.key, e); }
    const frame = o.reduced ? 0 : Math.floor(o.t / RENDER_MS);
    const sig = [x0, y0, ow, oh, o.sx.toFixed(1), o.sy.toFixed(1), o.R.toFixed(2), o.Ruu, o.zones ? o.zones.sig : "-", headingOk(o.heading) ? Math.round(o.heading * 10) : "-", o.reduced ? 1 : 0, sheetEpoch, frame, polar ? o.skin : "d"].join("|");
    if (e.sig !== sig) {
      if (e.canvas.width !== cw || e.canvas.height !== ch) { e.canvas.width = cw; e.canvas.height = ch; }
      const g = e.canvas.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, cw, ch);
      paintBase(g, c < 1 ? { ...o, sx: o.sx * c, sy: o.sy * c, R: o.R * c } : o, x0 * c, y0 * c, cw, ch, seed, o.skin === "thumper");
      g.globalCompositeOperation = "source-atop"; // the wash: the cloud keeps its soft edge, the colour is the phosphor's (amber), or on the Polar Sink snow-white / ice-blue
      g.fillStyle = polar ? rgba(o.skin === "thumper" ? ICE_PHOSPHOR : SNOW_WHITE, 0.92) : rgba(AMBER, 0.7); g.fillRect(0, 0, cw, ch);
      if (!o.reduced && o.skin === "thumper") { // static: specks at screen size, a different set (and place) every rebuild, only where there is dust
        const ts = SNOW, sx = unit(frame, seed, 61) * ts, sy = unit(frame, seed, 62) * ts, tile = snowTile(frame % SNOW_VARIANTS);
        g.globalAlpha = 0.55;
        for (let y = -sy; y < ch; y += ts) for (let x = -sx; x < cw; x += ts) g.drawImage(tile, x, y, ts + 1, ts + 1);
        g.globalAlpha = 1;
      }
      g.globalCompositeOperation = "source-over";
      e.sig = sig;
    }
    if (o.skin !== "thumper") { // Polar Sink, Survey: the white-out laid softly over the map, with no scan lines and no static
      ctx.save(); ctx.globalAlpha = POLAR_ALPHA; ctx.drawImage(e.canvas, x0, y0, ow, oh); ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; // phosphor glows: it adds light to the dark glass
    if (!o.reduced) { // a slow flicker, and now and then a row torn sideways
      const rows = Math.max(4, Math.min(24, Math.round(oh / 36))), rowH = oh / rows, srcH = ch / rows;
      const phase = Math.floor(o.t / 420), blink = Math.floor(o.t / 140);
      for (let j = 0; j < rows; j++) {
        const dropped = (hash32(blink, j, seed + 5) >>> 9) % 100 < 4; // a row of the picture fades for a moment
        const torn = (hash32(phase, j, seed) >>> 9) % 100 < 14;
        const dx = torn ? (((hash32(phase, j, 99) >>> 9) % 7) - 3) * (Rs / 60) : 0;
        ctx.globalAlpha = THUMPER_GAIN * (dropped ? 0.22 : 0.9 + 0.1 * Math.sin(o.t / 410 + (seed & 255)));
        ctx.drawImage(e.canvas, 0, j * srcH, cw, srcH, x0 + dx, y0 + j * rowH, ow, rowH);
      }
    } else {
      ctx.globalAlpha = THUMPER_GAIN;
      ctx.drawImage(e.canvas, x0, y0, ow, oh);
    }
    ctx.restore();
    ctx.save(); // scan lines over the storm area, in screen pixels
    ctx.beginPath(); ctx.arc(o.sx, o.sy, Rs * 1.15, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = ctx.createPattern(scanPattern(), "repeat") || "rgba(0,0,0,0.2)";
    ctx.fillRect(o.sx - Rs * 1.15, o.sy - Rs * 1.15, Rs * 2.3, Rs * 2.3);
    ctx.restore();
  }

  // The haze of a strike: a few soft violet blobs that fit in one small disc, centred on the strike's site.
  function haze(ctx, site, shape, patch, lg) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 1;
    for (const s of patch.spots) {
      const cx = site.x - patch.cx + s.x, cy = site.y - patch.cy + s.y, rr = Math.max(1, s.r);
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      for (const [pos, v] of HAZE_STOPS) gr.addColorStop(pos, rgba([120, 78, 255], s.a * v));
      ctx.fillStyle = gr; ctx.fillRect(cx - rr, cy - rr, 2 * rr, 2 * rr);
    }
    ctx.restore();
  }
  // One polyline as a few thick-to-thin bands, each a single stroke: adding light segment by segment would double it at every joint (bright dots).
  function bands(ctx, ox, oy, Rb, poly, w0, taper) {
    const n = poly.pts.length, nb = poly.gen === 0 ? 4 : 2;
    for (let b = 0; b < nb; b++) {
      const a = Math.floor((b * (n - 1)) / nb), z = Math.floor(((b + 1) * (n - 1)) / nb), mid = (b + 0.5) / nb;
      ctx.lineWidth = Math.max(0.5, w0 * (1 - taper * mid));
      ctx.beginPath();
      for (let i = a; i <= z; i++) { const x = ox + poly.pts[i][0] * Rb, y = oy + poly.pts[i][1] * Rb; if (i === a) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  const FORK = [1, 0.7, 0.45]; // a fork is dimmer than the one it leaves
  function channel(ctx, ox, oy, Rb, lg, shape, power) { // the channel: three additive passes, a white-violet core inside a violet halo, thinning toward the ends
    const u = clamp(Rb / 130, 0.6, 1.8);
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (const [k, col, al] of [[9, BOLT_COL.outer, 0.15], [3.4, BOLT_COL.halo, 0.55], [1, BOLT_COL.core, 1]]) {
      ctx.strokeStyle = col;
      for (const poly of shape.polys) {
        if (lg.ch < poly.thr) continue; // a fork lights only while the strike is bright enough
        ctx.globalAlpha = clamp(al * power * lg.ch * FORK[poly.gen], 0, 1);
        bands(ctx, ox, oy, Rb, poly, 1.9 * u * (poly.gen === 0 ? 1 : 0.5) * k, poly.gen === 0 ? 0.55 : 0.9);
      }
    }
    ctx.restore();
  }
  // The interference burst round a strike: a handful of thin torn rows and specks inside a small disc, amber-white, faint (BURST.alpha) and gone with the strike.
  function burst(ctx, site, patch, lg, slot) {
    if (lg.age >= BURST.endMs) return;
    // It rises over rampMs and falls over the rest of endMs, and the pattern changes by cross-fading the old rows into the new ones (never a one-frame swap).
    const r = BURST.reach * patch.r, k = Math.min(1, lg.age / LIGHTNING.rampMs) * (1 - lg.age / BURST.endMs), f = Math.floor(lg.age / 50), ph = (lg.age % 50) / 50;
    ctx.save();
    ctx.beginPath(); ctx.arc(site.x, site.y, r, 0, Math.PI * 2); ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    for (const [fi, wgt] of [[f, 1 - ph], [f + 1, ph]]) {
      ctx.fillStyle = rgba([255, 226, 170], BURST.alpha * k * wgt);
      for (let i = 0; i < BURST.rows; i++) {
        const y = site.y + (unit(slot, i, 91 + fi) * 2 - 1) * r, w = r * (0.5 + 1.0 * unit(slot, i, 92 + fi)), x = site.x + (unit(slot, i, 93 + fi) * 2 - 1) * r * 0.6 - w / 2;
        ctx.fillRect(x, y, w, 1 + (i & 1));
      }
      for (let i = 0; i < BURST.specks; i++) ctx.fillRect(site.x + (unit(slot, i, 94 + fi) * 2 - 1) * r, site.y + (unit(slot, i, 95 + fi) * 2 - 1) * r, 1.5, 1.5);
    }
    ctx.restore();
  }
  const held = { slot: -1, key: null };
  function strike(ctx, o) {
    if (o.reduced || !o.lightning || o.skin !== "thumper" || !Number.isFinite(o.t)) return null;
    const lg = lightningAt(o.t, STRIKE_SEED);
    if (!lg) return null;
    const site = strikeSite(lg.slot, o.storms || [], o.width || 1024, o.height || 768, held.slot === lg.slot ? held.key : null);
    if (!site) return null;
    held.slot = lg.slot; held.key = site.key; // the storm stays the same for the whole strike, however the view moves
    const seed = hash32(lg.slot, STRIKE_SEED, 3), shape = boltShape(lg.slot, seed), Rb = Math.min(site.R, LIGHTNING.boltMaxR);
    const patch = hazePatch(shape, site.R, lg.glow);
    haze(ctx, site, shape, patch, lg);
    channel(ctx, site.x - patch.cx, site.y - patch.cy, Rb, lg, shape, 0.8); // however big the storm is on screen, the bolt stays this size
    burst(ctx, site, patch, lg, lg.slot);
    return { slot: lg.slot, key: site.key, x: site.x, y: site.y };
  }
  function forget(keep) {
    for (const k of [...clouds.keys()]) if (!keep.has(k)) clouds.delete(k);
    if (!keep.size) storm.dropPictures?.(); // nothing is drawn: the base's pictures go too (its tiles and the sheets stay)
  }
  return { draw, strike, forget, size: () => clouds.size };
}

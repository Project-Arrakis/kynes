// stormCloud.js -- the sandstorm as a cloud. Pure drawing, no page state, no network.
//
// Survey: billowing tan dust with a darker shaded side and a soft edge, drifting slowly.
// Thumper: the same puffs as amber interference: glowing grain, scan lines, a slow flicker and the odd torn row,
// the way dust and wind clutter a radar picture. Marks are drawn on top of the cloud, so nothing is ever hidden by it.
//
// How it is made: one small seamless texture of puffs (inverted Voronoi cells bent by value noise, softened) is made once
// from a fixed seed, so every machine draws the same cloud. Three layers of that texture, at three scales, turned against
// each other, slide over one another; the result is cut to a soft ellipse. Inside the radius the server publishes the
// cloud is as dense as it is anywhere; beyond it the dust falls off softly, so the picture never says "clear" where the
// game counts a place as inside. Under reduced motion it is drawn once and does not move.
// Origin and licence: the texture and the layered drawing are adapted from the maintainer's own private map project (same author),
// published here under this repository's MIT licence with the author's permission (2026-12-10). The Thumper look is new here.
// No pictures and nothing taken from the game's files: the cloud is drawn entirely by code.

export const TEX = 128; // the texture is TEX x TEX
export const TEX_SEED = 20261210; // the same texture on every machine
export const TEX_CELLS = 4; // puffs across one tile
const TEX_LO = 0.1; // no dust below this level of the noise ...
const TEX_HI = 0.5; // ... and full dust above this one
export const EDGE = 1.5; // everything is drawn within this many radii of the centre
export const RENDER_MS = { full: 50, compact: 90 }; // the cloud's picture is made again at most this often; frames between show the last one
export const MAX_DIM = { full: 384, compact: 224 }; // a cloud's picture is never more than this many pixels along a side
const TILE_MIN = 64; // a tile is never smaller than this many pixels (a small storm shows soft puffs, not a shimmer)
const WIND = -0.35; // the way the dust runs, radians from the screen's x axis (a visual aid; the game reports no wind)

// The layers, from the one under (big, nearly still) to the one over (small, faster). f: tile size against the main one;
// v: tiles a second; rot: turned this many radians against the wind; alpha: how much of the picture the layer lays down.
export const LAYERS = [
  { f: 1.9, v: 0.03, rot: 0.32, alpha: 0.95, warp: 0.07, wv: 0.3 },
  { f: 1.15, v: 0.16, rot: 0.0, alpha: 0.85, warp: 0.09, wv: 0.45 },
  { f: 0.7, v: 0.4, rot: -0.46, alpha: 0.5, warp: 0.1, wv: 0.6 }
];

// How opaque the cloud is at a distance from its centre, in radii: dense out to the radius, then a long soft tail.
export const FEATHER = {
  survey: [[0, 0.985], [0.5, 0.955], [0.8, 0.79], [1, 0.49], [1.22, 0.2], [1.5, 0]], // near opaque in the middle, half way down at the radius, a long thin tail
  thumper: [[0, 0.66], [0.5, 0.66], [0.8, 0.6], [1, 0.46], [1.22, 0.2], [1.5, 0]]
};
export function featherAlpha(skin, rho) {
  const st = FEATHER[skin] || FEATHER.survey;
  if (rho <= st[0][0]) return st[0][1];
  for (let i = 1; i < st.length; i++) {
    if (rho <= st[i][0]) { const [r0, a0] = st[i - 1], [r1, a1] = st[i]; return a0 + (a1 - a0) * smooth((rho - r0) / (r1 - r0)); }
  }
  return 0;
}

// The colours. haze: thin dust at the rim of a puff; core: the body; dark: the shaded side; pale: the lit side.
export const PALETTE = {
  survey: { haze: [240, 218, 176], core: [214, 172, 124], dark: [124, 96, 68], pale: [251, 240, 212] }, // light warm cream-tan with a brown shaded side
  thumper: { dark: [110, 54, 0], core: [255, 170, 40], haze: [255, 206, 120], pale: [255, 236, 180] }
};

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

// ---- the texture: seamless puffs ---------------------------------------------------------------------------------------
function valueLattice(seed, o, n) {
  const r = rng(hash32(seed, o, 31));
  const a = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) a[i] = r();
  return a;
}
function valueAt(a, n, u, v) { // u, v in tile fractions; the lattice repeats every tile
  const x = u * n, y = v * n;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let fx = x - x0, fy = y - y0;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const xa = ((x0 % n) + n) % n, xb = (xa + 1) % n, ya = ((y0 % n) + n) % n, yb = (ya + 1) % n;
  const top = a[ya * n + xa] * (1 - fx) + a[ya * n + xb] * fx;
  const bot = a[yb * n + xa] * (1 - fx) + a[yb * n + xb] * fx;
  return top * (1 - fy) + bot * fy;
}
function soften(a, size, passes) { // a [1 4 6 4 1] / 16 blur that wraps round the tile, so the join stays seamless
  const tmp = new Float32Array(a.length);
  const k = [1, 4, 6, 4, 1];
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let v = 0; for (let j = -2; j <= 2; j++) v += k[j + 2] * a[y * size + ((x + j + size) % size)]; tmp[y * size + x] = v / 16; }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let v = 0; for (let j = -2; j <= 2; j++) v += k[j + 2] * tmp[((y + j + size) % size) * size + x]; a[y * size + x] = v / 16; }
  }
}
// A size x size table of dust, 0 (clear) to 255 (dense), row after row. A pure function of the seed.
export function generateTexture(seed = TEX_SEED, size = TEX, cells = TEX_CELLS) {
  const N = cells;
  const r = rng(hash32(seed, 7, 3));
  const pts = new Float32Array(N * N * 2);
  for (let i = 0; i < pts.length; i++) pts[i] = 0.1 + 0.8 * r();
  const warpA = valueLattice(seed, 1, 4), warpB = valueLattice(seed, 2, 4);
  const fine = [valueLattice(seed, 3, 8), valueLattice(seed, 4, 16), valueLattice(seed, 5, 32), valueLattice(seed, 6, 2), valueLattice(seed, 7, 3)];
  const raw = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const su = u * N + 0.34 * (valueAt(warpA, 4, u, v) - 0.5) * 2, sv = v * N + 0.34 * (valueAt(warpB, 4, u, v) - 0.5) * 2;
      const cx = Math.floor(su), cy = Math.floor(sv);
      let f1 = 9, f2 = 9;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cx + dx, gy = cy + dy;
          const k = ((((gy % N) + N) % N) * N + (((gx % N) + N) % N)) * 2;
          const ex = gx + pts[k] - su, ey = gy + pts[k + 1] - sv;
          const d = ex * ex + ey * ey;
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      f1 = Math.sqrt(f1); f2 = Math.sqrt(f2);
      const blob = smooth(1 - f1 / 1.2); // the puff: full at a cell's point, gone beyond its cell, so neighbours overlap
      const crease = smooth((f2 - f1) / 0.6); // a dent between two puffs, so they read as separate billows
      const wu = u + 0.07 * (valueAt(warpA, 4, u, v) - 0.5), wv = v + 0.07 * (valueAt(warpB, 4, u, v) - 0.5);
      const turb = 0.5 * valueAt(fine[4], 3, wu, wv) + 0.28 * valueAt(fine[0], 6, wu, wv) + 0.14 * valueAt(fine[1], 12, wu, wv) + 0.08 * valueAt(fine[2], 24, wu, wv);
      const mass = valueAt(fine[3], 2, u, v); // masses of dust: where the puffs run together and where they thin out
      raw[y * size + x] = (0.45 * blob * (0.75 + 0.25 * crease) + 0.55 * turb) * (0.2 + 1.3 * mass);
    }
  }
  soften(raw, size, 2);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < raw.length; i++) { if (raw[i] < lo) lo = raw[i]; if (raw[i] > hi) hi = raw[i]; }
  const out = new Uint8Array(size * size);
  const span = hi - lo || 1;
  for (let i = 0; i < raw.length; i++) out[i] = Math.round(255 * smooth(((raw[i] - lo) / span - TEX_LO) / (TEX_HI - TEX_LO)));
  return out;
}
let tableCache = null;
export const table = () => tableCache || (tableCache = generateTexture());

// The texture as RGBA for a skin. Survey: dust lit from the upper left, shaded on the far side of each puff. Thumper:
// amber, with a fixed grain so the cloud glitters like clutter.
export function tilePixels(skin, tbl = table(), size = TEX) {
  const pal = PALETTE[skin] || PALETTE.survey;
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const d = tbl[i] / 255;
      const lit = (tbl[(((y - 2 + size) % size) * size) + ((x - 2 + size) % size)] / 255);
      const slope = clamp((d - lit) * 3, -1, 1); // + facing the light, - in shade
      let c; let a;
      if (skin === "thumper") {
        const grain = (hash32(x, y, 11) >>> 8) / 16777216;
        const dd = Math.pow(d, 1.3);
        c = mix(pal.dark, pal.core, dd);
        if (grain > 0.82) c = mix(c, pal.pale, (grain - 0.82) * 4); // a few bright specks, the way clutter glitters
        a = dd * (0.5 + 0.5 * grain);
      } else {
        c = mix(pal.haze, pal.core, d);
        c = slope >= 0 ? mix(c, pal.pale, slope * 0.55) : mix(c, pal.dark, -slope * 0.7);
        a = Math.pow(d, 0.85);
      }
      out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = Math.round(255 * a);
    }
  }
  return out;
}

// ---- lightning (Thumper) -----------------------------------------------------------------------------------------------
// Random purple strikes inside the storm. Nothing is stored: whether a strike is alive at a moment is a pure function of the clock
// and the storm's seed, so a redraw at any moment lands on the same picture.
//
// Built for people who are sensitive to flashing (WCAG 2.3.1), as properties of the clock function and of the drawing, not luck:
// a strike is two flashes (the strike and one re-strike) and two strikes are never less than slotMs - jitterMs apart, so no
// second ever holds more than 2 flashes (the limit is 3); a strike's light is gone endMs after it starts, which leaves at least
// minGapMs before the next; every rise and fall takes at least rampMs; the lit haze fits in a small disc and is faint; the colour
// is violet, never red. None under reduced motion and none with the Storm lightning switch off. test/map-storm-cloud.test.js scans
// a long clock range for all of it.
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

// ---- the cloud ----------------------------------------------------------------------------------------------------------
// createStormCloud({ makeCanvas }) -> { draw(ctx, o), clear() }. makeCanvas(w, h) returns a canvas-like object with a 2D
// context; the page passes one that makes an offscreen canvas. draw(ctx, { key, sx, sy, R, t, skin, reduced, compact, lightning }) (lightning: the Storm lightning switch, off unless true):
// the cloud of the storm `key`, centred on screen point (sx, sy), R screen pixels for the storm's radius, t the clock in ms.
export function createStormCloud({ makeCanvas }) {
  const tiles = new Map(); // skin -> canvas of the texture
  const clouds = new Map(); // key -> { canvas, made, size, skin }
  let scan = null;
  const snow = [];

  function tile(skin) {
    let c = tiles.get(skin);
    if (c) return c;
    c = makeCanvas(TEX, TEX);
    const g = c.getContext("2d");
    const data = tilePixels(skin);
    const img = g.createImageData ? g.createImageData(TEX, TEX) : { data: new Uint8ClampedArray(TEX * TEX * 4) };
    img.data.set(data);
    if (g.putImageData) g.putImageData(img, 0, 0);
    tiles.set(skin, c);
    return c;
  }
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
  function scanPattern() { // faint dark rows, one pixel in four, laid over the storm at screen resolution (not scaled with the picture)
    if (scan) return scan;
    const c = makeCanvas(4, 4);
    const g = c.getContext("2d");
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fillRect(0, 0, 4, 1);
    scan = c;
    return scan;
  }

  function render(entry, o) {
    const { skin, reduced } = o;
    const D = entry.size;
    const g = entry.canvas.getContext("2d");
    const half = D / 2;
    const px = D / (2 * EDGE * o.R); // picture pixels per screen pixel
    const tl = tile(skin);
    const base = Math.max(TILE_MIN, 2 * o.R * px * 0.9); // the main tile: about the storm's width, so a puff is a good part of a radius
    const t = reduced ? 0 : o.t;
    const seedOff = (hash32(entry.seed, 3, 5) >>> 8) / 16777216; // each storm's own phase, so two storms are not the same cloud
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, D, D);
    if (skin === "survey") { // a solid body of the core colour under the dust, so the middle of the storm has no holes
      const body = g.createRadialGradient(half, half, 0, half, half, half);
      body.addColorStop(0, rgba(PALETTE.survey.core, 0.94)); body.addColorStop(0.45, rgba(PALETTE.survey.core, 0.8)); body.addColorStop(0.633, rgba(PALETTE.survey.core, 0));
      g.fillStyle = body; g.fillRect(0, 0, D, D);
    }
    for (let i = 0; i < LAYERS.length; i++) {
      const L = LAYERS[i];
      const ts = base * L.f;
      const run = (L.v * t / 1000 + seedOff * (i + 1)) * ts; // pixels along the wind
      const sway = Math.sin(t / 1000 * L.wv + i * 2.1 + seedOff * 6.28) * L.warp * ts; // and across it
      g.save();
      g.translate(half, half);
      g.rotate(WIND + L.rot);
      g.globalAlpha = L.alpha;
      const span = Math.ceil((D * 1.45) / ts) + 2;
      const ox = -(((run % ts) + ts) % ts) - ts * Math.floor(span / 2);
      const oy = -(((sway % ts) + ts) % ts) - ts * Math.floor(span / 2);
      for (let iy = 0; iy < span; iy++) for (let ix = 0; ix < span; ix++) g.drawImage(tl, ox + ix * ts, oy + iy * ts, ts + 1, ts + 1);
      g.restore();
    }
    if (skin === "thumper" && !reduced) { // static: specks at screen size, a different set (and place) every rebuild, only where there is dust
      const frame = Math.floor(o.t / RENDER_MS[o.compact ? "compact" : "full"]);
      const ts = Math.max(16, SNOW * px);
      const ox = unit(frame, entry.seed, 61) * ts, oy = unit(frame, entry.seed, 62) * ts;
      g.save();
      g.globalCompositeOperation = "source-atop";
      g.globalAlpha = 0.55;
      const tile = snowTile(frame % SNOW_VARIANTS);
      for (let y = -oy; y < D; y += ts) for (let x = -ox; x < D; x += ts) g.drawImage(tile, x, y, ts + 1, ts + 1);
      g.restore();
    }
    // The cut: dense to the radius, a soft tail beyond it.
    g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-in";
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    const steps = 18;
    for (let k = 0; k <= steps; k++) { const rho = (k / steps) * EDGE; grad.addColorStop(k / steps, rgba([0, 0, 0], featherAlpha(skin, rho))); }
    g.fillStyle = grad;
    g.fillRect(0, 0, D, D);
    g.globalCompositeOperation = "source-over";
  }

  function draw(ctx, o) {
    if (!(o.R >= 0.5) || !Number.isFinite(o.R + o.sx + o.sy + o.t)) return; // a storm under half a pixel, or with no position or clock, is nothing to draw (and every radius below stays finite and positive)
    const mode = o.compact ? "compact" : "full";
    const reach = EDGE * o.R;
    const D = Math.max(32, Math.min(MAX_DIM[mode], Math.ceil(2 * reach)));
    let e = clouds.get(o.key);
    const stale = !e || e.skin !== o.skin || e.size !== D || e.reduced !== Boolean(o.reduced) || (!o.reduced && o.t - e.made >= RENDER_MS[mode]) || (o.reduced && Math.abs(e.R - o.R) > 1);
    if (!e) { e = { canvas: makeCanvas(D, D), made: -1e9, size: D, skin: o.skin, seed: [...String(o.key)].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7), reduced: Boolean(o.reduced), R: o.R }; clouds.set(o.key, e); }
    if (stale) {
      if (e.size !== D) { e.canvas = makeCanvas(D, D); e.size = D; }
      e.skin = o.skin; e.reduced = Boolean(o.reduced); e.R = o.R; e.made = o.t;
      render(e, o);
    }
    ctx.save();
    if (o.skin === "thumper") ctx.globalCompositeOperation = "lighter"; // phosphor glows: it adds light to the dark glass
    if (o.skin === "thumper" && !o.reduced) { // a slow flicker, and now and then a row torn sideways
      ctx.globalAlpha = 0.9 + 0.1 * Math.sin(o.t / 410 + (e.seed & 255));
      const rows = 16; const rowH = e.size / rows;
      const phase = Math.floor(o.t / 420), blink = Math.floor(o.t / 140);
      for (let j = 0; j < rows; j++) {
        const dropped = (hash32(blink, j, e.seed + 5) >>> 9) % 100 < 4; // a row of the picture fades for a moment
        const torn = (hash32(phase, j, e.seed) >>> 9) % 100 < 14;
        const dx = torn ? (((hash32(phase, j, 99) >>> 9) % 7) - 3) * (reach / 60) : 0;
        ctx.globalAlpha = dropped ? 0.2 : 0.9 + 0.1 * Math.sin(o.t / 410 + (e.seed & 255));
        ctx.drawImage(e.canvas, 0, j * rowH, e.size, rowH, o.sx - reach + dx, o.sy - reach + (j * 2 * reach) / rows, 2 * reach, (2 * reach) / rows);
      }
    } else {
      ctx.drawImage(e.canvas, o.sx - reach, o.sy - reach, 2 * reach, 2 * reach);
    }
    ctx.restore();
    if (o.skin === "thumper") { // scan lines over the storm area, in screen pixels
      ctx.save();
      ctx.beginPath(); ctx.arc(o.sx, o.sy, o.R * 1.15, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = ctx.createPattern(scanPattern(), "repeat") || "rgba(0,0,0,0.2)";
      ctx.fillRect(o.sx - o.R * 1.15, o.sy - o.R * 1.15, o.R * 2.3, o.R * 2.3);
      ctx.restore();
      const lg = o.reduced || !o.lightning ? null : lightningAt(o.t, e.seed); // off unless the Storm lightning switch is on; never under reduced motion
      if (lg) lightning(ctx, o, e, lg);
    }
  }
  // The haze, in two layers that share one patch: one cut by the cloud's own puffs so the light follows the dust, one open (sheet glow).
  function haze(ctx, o, e, lg, shape) {
    const patch = hazePatch(shape, o.R, lg.glow);
    const blobs = (g, scale, ox, oy, k) => {
      for (const s of patch.spots) {
        const cx = ox + s.x * scale, cy = oy + s.y * scale, rr = Math.max(1, s.r * scale);
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
        for (const [pos, v] of HAZE_STOPS) gr.addColorStop(pos, rgba([120, 78, 255], s.a * v * k));
        g.fillStyle = gr; g.fillRect(cx - rr, cy - rr, 2 * rr, 2 * rr);
      }
    };
    const D = e.size, px = D / (2 * EDGE * o.R);
    if (!e.lit || e.lit.width !== D) e.lit = makeCanvas(D, D);
    const g = e.lit.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, D, D);
    g.globalCompositeOperation = "lighter";
    blobs(g, px, D / 2, D / 2, 0.6);
    g.globalCompositeOperation = "destination-in"; // keep the glow only where there is dust
    g.drawImage(e.canvas, 0, 0, D, D);
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 1;
    const reach = EDGE * o.R;
    ctx.drawImage(e.lit, o.sx - reach, o.sy - reach, 2 * reach, 2 * reach);
    blobs(ctx, 1, o.sx, o.sy, 0.4); // the open layer
    ctx.restore();
  }
  // One polyline as a few thick-to-thin bands, each a single stroke: adding light segment by segment would double it at every joint (bright dots).
  function bands(ctx, o, poly, w0, taper) {
    const n = poly.pts.length, nb = poly.gen === 0 ? 4 : 2;
    for (let b = 0; b < nb; b++) {
      const a = Math.floor((b * (n - 1)) / nb), z = Math.floor(((b + 1) * (n - 1)) / nb), mid = (b + 0.5) / nb;
      ctx.lineWidth = Math.max(0.5, w0 * (1 - taper * mid));
      ctx.beginPath();
      for (let i = a; i <= z; i++) { const x = o.sx + poly.pts[i][0] * o.R, y = o.sy + poly.pts[i][1] * o.R; if (i === a) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  const FORK = [1, 0.7, 0.45]; // a fork is dimmer than the one it leaves
  function channel(ctx, o, lg, shape, power) { // the channel: three additive passes, a white-violet core inside a violet halo, thinning toward the ends
    const u = clamp(o.R / 130, 0.6, 1.8);
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (const [k, col, al] of [[9, BOLT_COL.outer, 0.15], [3.4, BOLT_COL.halo, 0.55], [1, BOLT_COL.core, 1]]) {
      ctx.strokeStyle = col;
      for (const poly of shape.polys) {
        if (lg.ch < poly.thr) continue; // a fork lights only while the strike is bright enough
        ctx.globalAlpha = clamp(al * power * lg.ch * FORK[poly.gen], 0, 1);
        bands(ctx, o, poly, 1.9 * u * (poly.gen === 0 ? 1 : 0.5) * k, poly.gen === 0 ? 0.55 : 0.9);
      }
    }
    ctx.restore();
  }
  function lightning(ctx, o, e, lg) {
    const shape = boltShape(lg.slot, e.seed);
    haze(ctx, o, e, lg, shape);
    channel(ctx, { ...o, R: Math.min(o.R, LIGHTNING.boltMaxR) }, lg, shape, 0.8); // however big the storm is on screen, the bolt stays this size
  }
  function forget(keep) { for (const k of [...clouds.keys()]) if (!keep.has(k)) clouds.delete(k); }
  return { draw, forget, size: () => clouds.size };
}

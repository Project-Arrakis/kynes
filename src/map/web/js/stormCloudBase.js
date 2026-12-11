// stormCloudBase.js -- the sandstorm cloud: billowing dust drawn inside an ellipse zone and a little way past its edge.
//
// Origin and licence: this file is a port of the sandstorm drawing of the maintainer's own map project (same author), published here
// under this repository's MIT licence with the author's permission (2026-12-10). The numbers (the look, the layers, the soft edge, the sprite and wall
// budgets) are the original's, unchanged; only the wrapper (an ES module instead of a page script) and the comments (private references removed) differ.
//
// What it is: a seamless turbulence texture made once, three layers of it that roll along the storm's heading, the soft ellipse each zone is cut to,
// the colours and the drawing itself. A cloud can also lay the game's own storm sheets (optional pictures; see stormSheets in stormCloud.js) over its
// procedural layers; without them it draws from the layers alone. Nothing is stored per frame but a small off-screen picture per zone: where the dust is
// at a moment is a pure function of the clock, so a redraw at any moment (a pan, a zoom, a poll) lands on the same cloud.
//
// How it is drawn, and why: the game draws its own storm on its map as a ray-marched volume of two scales of inverted Voronoi noise, a big one that
// stands still and a smaller one that drifts, in a tan with a dark brown shadow. This is the same idea in two dimensions: cell-like puffs (the texture),
// three layers of them at different scales that slide over each other, a darker shaded side, and a soft edge.
const StormBase = (function () {
  'use strict';
  const MARGIN = 0.12; // the cloud overflows the zone's ellipse by this fraction of its half extents, fading to nothing at the end of it
  const EDGE = 1 + MARGIN; // the limit of everything drawn, in half extents of the zone
  const FADE_FROM = 0.78; // the streak accent's density starts to fall off here
  const PER_ZONE_MAX = 36; // blown-sand streaks one storm can have (an accent in front of its front edge, not its body)
  const FRAME_MAX = 120; // streaks in one frame, however many storms there are
  const FRAME_MS = 33; // the page asks for about 30 frames a second
  const RENDER_MS = 50; // the cloud's picture is made again at most 20 times a second; the frames between show the last one
  const DRIFT = 0.09; // the storm's drift scale (half extents a second at the middle speed): for readability, not the storm's real speed
  const SWIRL_A = 0.02; // how far a streak sways along the heading (less than any streak's drift, so every one still goes forward)
  const SWIRL_B = 0.09; // and across it
  const SPRITE_DRIFT = 0.08; // the puffs of a look drift along the heading by this many half extents a second (times the storm's speed factor and the look's motion)
  const CORE_ALPHA = 0.88; // how opaque the middle of the storm is where its zones nest and the dust is thickest
  const TEX = 256; // the texture is TEX x TEX
  const TEX_SEED = 20261023; // the same texture on every machine
  const TEX_CELLS = 4; // puffs (Voronoi cells) across one tile of the texture
  const TEX_LO = 0.1; // the dust is nothing below this level of the noise ...
  const TEX_HI = 0.5; // ... and full above this one, with a soft ramp between: the gaps and the puffs
  const TILE_PERIOD = 3; // the game tiles its main noise three times along the length of a zone: one tile of the main layer is a third of the zone's length
  // The layers, from the one under (big, nearly still) to the one over (small, fast). f: tile size against the main layer's; v: tiles a second along the heading at the
  // middle speed (the game's main noise moves 0.07 of a tile a second and its big one not at all); rot: turned by this many radians against the heading so the layers do not line
  // up; alpha: how much of the picture the layer lays down; warp: how far, in tiles, it sways across the heading, and how fast (rad/s).
  const LAYERS = [
    { f: 2.0, v: 0.012, rot: 0.32, alpha: 0.9, warp: 0.07, wv: 0.13, boil: 0.05 },
    { f: 1.2, v: 0.07, rot: 0.0, alpha: 0.8, warp: 0.09, wv: 0.19, boil: 0.09 },
    { f: 0.75, v: 0.17, rot: -0.46, alpha: 0.4, warp: 0.1, wv: 0.27, boil: 0.14 },
  ];
  const TILE_MIN = 70; // a tile is never smaller than this many pixels on the screen (a speck of storm shows soft puffs, not a shimmer)
  const TILE_MAX = 800; // nor larger than this (zoomed right in the dust still has structure)
  const RES_TARGET = 384; // the cloud's picture has about this many pixels along its long side, (between a quarter and all of the screen's pixels, as the size allows)
  const MAX_DIM = 512; // a zone's picture is never more than this many pixels along a side
  const PIXEL_CAP = 1.5e6; // and all the pictures of a frame together are never more than this many pixels
  const LEAD_SHADE = 0.5; // the darker leading edge: how much the dust at the front of the front zone is shaded
  const LEAD_DENSE = 0.2; // and how much extra dust it carries
  const TINT = 0.3; // how much darker the middle of a nested storm is tinted than its edge
  const STREAK_ALPHA = 0.26; // the blown sand in front of the front edge: faint
  const MATCH_CM = 80000; // a storm seen again within this distance of where a known one was is that storm (it moves a few metres between two looks)
  const EXPIRE_MS = 20000; // a storm not seen for this long is forgotten
  // The outermost zone is the game's gust front, and the game counts the character as in the storm anywhere inside its ellipse . Its dust is the lightest of the storm and used to
  // fade to nothing at the edge, so a character inside it looked clear of the storm. A dashed line round it  was not liked : now the edge is read from the dust, which is
  // laid down thick right up to the line, and past the line it falls off softly (below).
  const OUTER_PEAK_MIN = 0.9; // the outermost zone is laid down this opaque, which is what it is at its line (the zones inside it give up the difference, so the middle of the storm is as dense as the look says)
  const OUTER_MASK_MIN = 0.9; // its dust is cut to this share of that in the middle of the zone, and to all of it at the line: the dust thickens toward the edge ...
  const OUTER_BASE_IN = 0.55; // ... under its dust, up to the line, a base of the look's colour: this opaque in the middle of the zone ...
  const OUTER_BASE_EDGE = 0.9; // ... and this opaque at the line, so the gaps between the puffs are not clear and the edge is the densest place
  const OUTER_DEPTH = 0.5; // the outer zone's dust is tinted as deep as a zone half way in (it is no longer a thin pale skin: the zones inside it give up opacity to it)
  const RIM_FROM = 0.45; // the dust of the outer zone starts to darken here (half extents) and is darkest at the line
  const RIM_DEFAULT = 0.7; // how much of the look's dark shade is laid over the dust at the line, for a cloud without a look (a look has its own: rim)
  const RIM_STEPS = 20; // the shade is a gradient of this many steps from the middle to the line, then SOFT_OUT_STEPS more to its end past the line
  const FLAT_RIM = 0.55; // the flat boxes: the shade at the line, in the theme's dark brown
  // The soft edge: it was wanted the storm to read as one large cloud blowing over the map, and the dark rim of  drew an ellipse. Inside the game's
  // line (q <= 1, in half extents of the outer zone) nothing changes; beyond it the dust does not end 6% past the line but falls off over a wide, soft stretch, and how far it reaches differs
  // from place to place by a low-frequency noise, so the boundary is irregular and wispy. The noise only ever lengthens the fall-off, so it adds dust outside the line and never takes any
  // away inside it: the picture does not say you are clear of the storm when the game counts you in.
  const SOFT_FEATHER = 0.28; // the fall-off beyond the line where the wisps are least, in half extents (a smooth step to nothing: no rim)
  const SOFT_AMP = 0.9; // and a wisp lengthens it by up to this share more
  const SOFT_REACH = SOFT_FEATHER * (1 + SOFT_AMP); // the longest wisp ends here past the line (0.532)
  const SOFT_EDGE = 1 + SOFT_REACH + 0.02; // the soft outer zone's picture and mask reach this far from its centre
  const SOFT_HINT_FROM = 0.9; // the flat boxes only (Animated storm cloud off): the shade is the full one up to here ...
  const SOFT_HINT = 0.6; // ... eases down to this share of the look's rim at the line, and fades out beyond it
  // : the cloud itself has no such band. The dark rim (the shade laid over the dust toward the line) was an elliptical ring just inside the game's line: with the nested zones it read as an
  // oval outline again, which is what the soft edge was for. In the cloud the soft edge lays no shade over the dust. How opaque the cloud is inside the line does not change (the base and the
  // mask are the ones up to the line), so the picture still never says you are clear of the storm when the game counts you in.
  const SOFT_OUT_STEPS = 12; // gradient steps from the line to the end of the shade
  const WISP_M = [1800, 700]; // the noise's wavelengths in WORLD METRES (the big lobes, the smaller billows), so a wisp is the same size on the map at every zoom
  const WISP_BUCKET_S = 30; // a field lasts this long; the next one is faded in over the whole of it, so the wisps drift and change slowly and nothing pops
  const WISP_GRID = 128; // the mask of the outer zone is this many cells across the square of -SOFT_EDGE to SOFT_EDGE

  // --- a seeded, deterministic number source ---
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

  // --- the texture: seamless puffs. Inverted Voronoi cells (F1) bent by a little value noise, so the puffs are not round, plus a faint fine turbulence; every lattice wraps, so the
  // tile joins itself on all four sides. A pure function: the same seed gives the same table. Returns a size x size table of dust, 0 (clear) to 255 (dense), row after row. ---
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
  function generateTexture(seed, size, cells) {
    size = size || TEX;
    const N = cells || TEX_CELLS;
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
        const blob = smooth(1 - f1 / 1.2); // the puff: full at a cell's point, gone beyond the edge of its cell, so neighbours overlap
        const crease = smooth((f2 - f1) / 0.6); // a dent between two puffs, so that they read as separate billows
        const wu = u + 0.07 * (valueAt(warpA, 4, u, v) - 0.5), wv = v + 0.07 * (valueAt(warpB, 4, u, v) - 0.5); // the turbulence is bent too: smoke, not a grid
        const turb = 0.5 * valueAt(fine[4], 3, wu, wv) + 0.28 * valueAt(fine[0], 6, wu, wv) + 0.14 * valueAt(fine[1], 12, wu, wv) + 0.08 * valueAt(fine[2], 24, wu, wv);
        const mass = valueAt(fine[3], 2, u, v); // masses of dust: where the puffs run together and where they thin out
        const n = (0.45 * blob * (0.75 + 0.25 * crease) + 0.55 * turb) * (0.2 + 1.3 * mass);
        raw[y * size + x] = n;
      }
    }
    soften(raw, size, 2); // the edges of the puffs are soft, never a line
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < raw.length; i++) { if (raw[i] < lo) lo = raw[i]; if (raw[i] > hi) hi = raw[i]; }
    const out = new Uint8Array(size * size);
    const span = hi - lo || 1;
    for (let i = 0; i < raw.length; i++) out[i] = Math.round(255 * smooth(((raw[i] - lo) / span - TEX_LO) / (TEX_HI - TEX_LO)));
    return out;
  }
  let tableCache = null;
  const table = () => tableCache || (tableCache = generateTexture(TEX_SEED, TEX, TEX_CELLS));

  // --- colours: the dust has to be seen on the light desert picture and on the dark plain map, in both themes. haze: the thin dust at the rim of a puff; core: the dust in the body of
  // one (the game's MainColor, tan); dark: its shadow (the game's Shadow Color); pale: the lit side and the blown sand; ahead and arrow: the ground ahead and the heading. ---
  const PALETTES = {
    light: { haze: [205, 160, 112], core: [142, 94, 58], dark: [62, 44, 30], pale: [236, 208, 168], ahead: [120, 88, 52], arrow: [96, 68, 40] },
    dark: { haze: [224, 186, 138], core: [250, 224, 172], dark: [92, 62, 40], pale: [255, 247, 224], ahead: [232, 204, 150], arrow: [255, 238, 196] },
  };
  const palette = (dark) => (dark ? PALETTES.dark : PALETTES.light);
  const rgba = (c, a) => 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a.toFixed(3) + ')';
  const mix = (a, b, f) => [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];

  // --- the storm's look : what the game's own map storm looks like in the screenshots: light warm cream-tan (the material's main colour C48E62 lit by the map's
  // light), a thick near-opaque core, soft wispy feathered edges with long thin trails, a body that drifts and reshapes. It has been the only look since  (the near-black 'Dark' look
  // and the selector for it are gone). The page hands it to drawCloud as o.look; without one (the pure tests) the cloud is drawn the way  drew it. Every number here is a thing to
  // tune by eye none of them was seen on a screen when it was chosen. ---
  const GAME_STOPS = [[0, 1], [0.5, 0.97], [0.8, 0.8], [1, 0.5], [1.22, 0.2], [1.5, 0]]; // the feathered edge: half way down at the zone's own edge, a long thin tail beyond it
  const LOOK = {
    core: 0.985, // how opaque the middle of the storm is where its zones nest: the picture and ordinary icons under it are hidden (0.97 before)
    edge: 1.5, // the limit of everything drawn, in half extents of the zone (the overflow is 50%, not 12%)
    stops: GAME_STOPS,
    fill: 0.94, // a solid body of the core colour under the dust, so the middle has no holes; it fades out by FILL_TO (0.88 before)
    motion: 1.5, // how much faster the layers roll, sway and thicken than the game's own numbers (a map storm is watched for seconds, the game's for minutes)
    f0: 1.8, // the big nearly still layer is 1.8 times the scale of the main one (the game: 1.6 to 1.9)
    layerAlpha: 1,
    lead: { shade: 0.25, dense: 0.25 },
    tint: 0.3, // how much darker the middle of a nested storm is tinted than its edge (0.16 before)
    rim: 0.7, // how much of the look's dark is laid over the outermost zone's dust at its line (the cloud lays none since ; the flat boxes' shade reads it)
    trails: 6, trailAlpha: 0.26,
    sprites: { body: 44, wall: 7, alpha: 0.8, wallAlpha: 0.85, fps: 3.5 },
  };
  const FILL_TO = 0.95; // the solid body of the core ends here, in half extents
  const SPRITE_MAX = 48; // sprites of the body in one zone's picture, whatever the size on the screen
  const WALL_MAX = 12; // and of the front wall
  const SPRITE_EDGE = 1.12; // the sprites drift inside this many half extents and fade out at the end of it
  const SPRITE_PCT = 0.99; // the sheet's thickest alpha is read at this share of its pixels, and that is full density
  const PEAK_PCT = 0.9; // the ground above this share of the heights is above the fog
  const TILE_RUN = 16; // a block of high ground with a straight edge this many cells long is a tile of the height data, not a peak 

  // the look's colours for a theme. haze: the thin dust at the rim of a puff; core: the body; dark: the shaded side; pale: the lit side. It is the game's own storm, so it is the same on both themes.
  const LOOK_PALETTE = { haze: [240, 218, 176], core: [214, 172, 124], dark: [124, 96, 68], pale: [251, 240, 212] };
  const lookPalette = (dark) => Object.assign({}, palette(dark), LOOK_PALETTE);

  // The feathered edge of the look: 1 in the middle, falling to 0 at the look's edge, with a long thin tail beyond the zone's own edge. A pure function of the distance from the centre in half extents.
  function featherAlpha(rho) {
    return ellipseAlpha(rho, LOOK.stops);
  }

  // --- the sheets (the game's own storm art, loaded by the page) as atlases tinted in a look's colours. A sheet is
  // {pixels: RGBA of cols x rows cells, w, h, cols, rows, density: 'a' | 'luma'}. Its density is the alpha (or the brightness) scaled so that its thickest 1% is full; its colour runs from the
  // look's shade to its body colour with the sheet's own lighting. Pure: the same sheet and palette give the same pixels. ---
  function tintSheet(src, pal, density) {
    const n = src.length >> 2;
    const dens = new Float32Array(n), lum = new Float32Array(n);
    const hd = new Uint32Array(256), hl = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      const r = src[i * 4], g = src[i * 4 + 1], b = src[i * 4 + 2], a = src[i * 4 + 3];
      const l = (r + g + b) / 3;
      lum[i] = l;
      dens[i] = density === 'luma' ? l : a;
      hd[Math.round(dens[i])]++;
      hl[Math.round(l)]++;
    }
    const pct = (h, share) => { let acc = 0; const want = n * share; for (let v = 0; v < 256; v++) { acc += h[v]; if (acc >= want) return v; } return 255; };
    const dTop = Math.max(8, pct(hd, SPRITE_PCT)), lTop = Math.max(8, pct(hl, 0.95));
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.pow(clamp(dens[i] / dTop, 0, 1), 0.85);
      const ln = clamp(lum[i] / lTop, 0, 1);
      let c = mix(pal.dark, pal.core, ln);
      c = mix(c, pal.haze, (1 - a) * 0.45); // thin dust is the paler haze
      out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = Math.round(255 * a);
    }
    return { data: out, dTop, lTop };
  }
  // The wall sheet's frames are billboards of a dust cloud standing on the ground: the dust is thickest at the bottom row and ends there in a dead straight line. Laid in a row along the leading
  // edge (paintWall) that base was a hard straight boundary across the whole front of the storm, with clean ground behind it . The base of each frame is faded out over the lowest
  // BASE_FADE of its height, so a frame ends in a soft taper and the row is a band of puffs. A frame without such a base (its last strong row is thin) is left as it is. Changes the alpha of
  // px (RGBA of cols x rows cells of w x h pixels) in place.
  const BASE_FADE = 0.6;
  function fadeFlatBase(px, w, h, cols, rows) {
    const cw = Math.floor(w / cols), ch = Math.floor(h / rows);
    const m = new Float32Array(ch);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let peak = 0;
        for (let y = 0; y < ch; y++) {
          let t = 0;
          for (let x = 0; x < cw; x++) t += px[((r * ch + y) * w + c * cw + x) * 4 + 3];
          m[y] = t / cw;
          if (m[y] > peak) peak = m[y];
        }
        if (!(peak > 0)) continue;
        let yt = -1, yb = -1;
        for (let y = 0; y < ch; y++) { if (yt < 0 && m[y] > 0.04 * peak) yt = y; if (m[y] >= 0.3 * peak) yb = y; }
        let top = 0;
        for (let y = Math.max(yt, yb - 8); y <= yb; y++) if (m[y] > top) top = m[y];
        if (yt < 0 || yb <= yt || top < 0.6 * peak) continue; // the dust is still thick a few rows above its last strong row: a flat base. Otherwise there is none to soften
        const fade = BASE_FADE * (yb - yt) + 3;
        for (let y = Math.max(yt, Math.floor(yb - fade)); y < ch; y++) {
          const f = smooth((yb + 3 - y) / fade);
          for (let x = 0; x < cw; x++) { const o = ((r * ch + y) * w + c * cw + x) * 4 + 3; px[o] = Math.round(px[o] * f); }
        }
      }
    }
  }
  let sheets = null; // {roll, wall}: each a sheet as above, or absent
  let sheetsVer = 0;
  function setSheets(s) {
    sheets = s && (s.roll || s.wall) ? s : null;
    sheetsVer++;
    atlases.clear();
    for (const [, b] of buffers) b.sig = '';
  }
  const atlases = new Map();
  function atlasFor(key, dark, make) {
    const sh = sheets && sheets[key];
    if (!sh || !sh.pixels || !(sh.cols > 0) || !(sh.rows > 0) || !(sh.w > 0) || !(sh.h > 0)) return null;
    const ck = key + '|' + (dark ? 'dark' : 'light');
    const have = atlases.get(ck);
    if (have && have.make === make && have.ver === sheetsVer) return have;
    const tinted = tintSheet(sh.pixels, lookPalette(dark), sh.density);
    if (key === 'wall') fadeFlatBase(tinted.data, sh.w, sh.h, sh.cols, sh.rows);
    const cv = make(sh.w, sh.h);
    cv.__storm = 'atlas';
    const g = cv.getContext('2d');
    let img = g.createImageData ? g.createImageData(sh.w, sh.h) : null;
    if (!img || !img.data) img = { data: new Uint8ClampedArray(sh.w * sh.h * 4) };
    img.data.set(tinted.data);
    if (g.putImageData) g.putImageData(img, 0, 0);
    const at = { cv, make, ver: sheetsVer, cols: sh.cols, rows: sh.rows, fw: sh.w / sh.cols, fh: sh.h / sh.rows, n: sh.cols * sh.rows };
    atlases.set(ck, at);
    return at;
  }

  // The puffs of a zone's body: where each starts (in half extents, inside the disc of SPRITE_EDGE), how big, how it is turned, how fast it goes along the heading, and its phase in the flipbook.
  const layouts = new Map();
  function spriteLayout(seed, rank, n) {
    n = Math.min(n, SPRITE_MAX);
    const key = seed + '|' + rank + '|' + n;
    let l = layouts.get(key);
    if (l) return l;
    const r = rng(hash32(seed, rank, 41));
    l = [];
    for (let i = 0; i < n; i++) {
      const rho = Math.sqrt(r()) * SPRITE_EDGE, th = r() * Math.PI * 2;
      l.push({ a0: rho * Math.cos(th), b0: rho * Math.sin(th), sz: 0.45 + 0.6 * r(), rot: r() * Math.PI * 2, spin: (r() - 0.5) * 0.3, sp: 0.5 + 0.9 * r(), ph: r(), al: 0.6 + 0.4 * r() });
    }
    if (layouts.size > 64) layouts.clear();
    layouts.set(key, l);
    return l;
  }
  const spriteWrap = (x) => { const L = SPRITE_EDGE * 2; return ((((x + SPRITE_EDGE) % L) + L) % L) - SPRITE_EDGE; };
  // where puff p is at time t (seconds) for a storm drifting dn half extents a second: forward along the heading, wrapping round, swaying across it
  function spriteAt(p, t, dn) {
    const a = spriteWrap(p.a0 + dn * p.sp * t);
    const b = p.b0 + 0.05 * Math.sin(0.4 * t + p.ph * 6.283);
    const rho = Math.hypot(a, b);
    const fade = rho >= SPRITE_EDGE ? 0 : rho <= 0.75 ? 1 : 1 - smooth((rho - 0.75) / (SPRITE_EDGE - 0.75));
    return { a, b, fade, rot: p.rot + p.spin * t };
  }
  // how many puffs a zone gets for its size on the screen: none for a speck, never more than the cap
  function spriteBudget(st, areaPx) {
    if (!st || !(areaPx >= 6000)) return 0;
    return Math.min(SPRITE_MAX, st.sprites.body, Math.round(areaPx / 6000));
  }
  function wallBudget(st, areaPx) {
    if (!st || !(areaPx >= 6000)) return 0;
    return Math.min(WALL_MAX, st.sprites.wall, Math.max(3, Math.round(areaPx / 40000)));
  }
  // the flipbook at a moment: the frame it is at and the one after, with how far across between them
  function flipFrame(t, fps, n, ph) {
    const f = t * fps + ph * n;
    const i = Math.floor(f);
    return { i: ((i % n) + n) % n, j: (((i + 1) % n) + n) % n, mix: f - i };
  }

  // --- the ground that stands above the fog (the game: only the tallest rock formations show through its top). heights: a raster of ground heights, row after row; 0 where there is no
  // data. Returns the share of the ground that is above the fog at each cell, 0 (under the fog) to 255 (standing out of it), falling over soft height units; fogTop is a height. ---
  function peaksMask(heights, w, h, fogTop, soft) {
    const out = new Uint8ClampedArray(w * h);
    const s = soft > 0 ? soft : 1;
    for (let i = 0; i < w * h; i++) out[i] = heights[i] > 0 ? Math.round(255 * smooth((heights[i] - fogTop) / s + 0.5)) : 0;
    return out;
  }
  // the height above which this share of the (non-empty) cells lie lower: the top of the fog
  function fogTopOf(heights, share) {
    const vals = [];
    for (let i = 0; i < heights.length; i++) if (heights[i] > 0) vals.push(heights[i]);
    if (!vals.length) return Infinity;
    vals.sort((p, q) => p - q);
    return vals[Math.min(vals.length - 1, Math.floor(clamp(share, 0, 1) * vals.length))];
  }

  // The game's landscape is made of tiles that do not meet: a tile of the height data can stand tens of metres above its neighbour, with a straight edge along its whole length, a cliff
  // that is not in the game (relief.go). Ground above the fog that is one of those tiles (a block of the mask with an edge of run cells or more, in a straight line, against ground
  // that is not above the fog) is no peak or mesa, which are ragged and small; it is taken out of the mask, soft rim and all. The border of the raster is not an edge. On the Hagga
  // Basin the top tenth of the heights is such tiles and nothing else, and it carved a square out of the storm . Returns a new mask.
  function dropTileBlocks(mask, w, h, run) {
    const out = Uint8ClampedArray.from(mask);
    const need = run > 0 ? run : TILE_RUN;
    const hi = (i) => mask[i] > 127;
    const label = new Int32Array(w * h); // the pieces of ground that is cut at all, rim included (4 neighbours)
    let n = 0;
    const stack = [];
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || label[s]) continue;
      label[s] = ++n;
      stack.push(s);
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i - x) / w;
        for (const j of [x > 0 ? i - 1 : -1, x + 1 < w ? i + 1 : -1, y > 0 ? i - w : -1, y + 1 < h ? i + w : -1]) {
          if (j >= 0 && mask[j] && !label[j]) { label[j] = n; stack.push(j); }
        }
      }
    }
    const bad = new Set();
    for (let y = 0; y + 1 < h; y++) { // a straight run of edges along a row: the cells above it high and the cells below it not, or the other way
      for (let x = 0; x < w;) {
        const a = hi(y * w + x), b = hi((y + 1) * w + x);
        if (a === b) { x++; continue; }
        let e = x;
        while (e < w && hi(y * w + e) === a && hi((y + 1) * w + e) === b) e++;
        if (e - x >= need) bad.add(label[(a ? y : y + 1) * w + x]);
        x = e;
      }
    }
    for (let x = 0; x + 1 < w; x++) { // and along a column
      for (let y = 0; y < h;) {
        const a = hi(y * w + x), b = hi(y * w + x + 1);
        if (a === b) { y++; continue; }
        let e = y;
        while (e < h && hi(e * w + x) === a && hi(e * w + x + 1) === b) e++;
        if (e - y >= need) bad.add(label[y * w + (a ? x : x + 1)]);
        y = e;
      }
    }
    if (bad.size) for (let i = 0; i < w * h; i++) if (bad.has(label[i])) out[i] = 0;
    return out;
  }
  // the ground that stands above the fog of a height raster: the top share of its heights, without the tiles of the data
  function groundAboveFog(heights, w, h, share, soft) {
    const top = fogTopOf(heights, share);
    if (!Number.isFinite(top)) return new Uint8ClampedArray(w * h);
    return dropTileBlocks(peaksMask(heights, w, h, top, soft), w, h, TILE_RUN);
  }

  // 2 x 3 affine matrices as [a, b, c, d, e, f] (x' = a x + c y + e, y' = b x + d y + f): the product and the inverse, for laying a mask of the ground on a zone's picture
  const matMul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  function matInv(m) {
    const det = m[0] * m[3] - m[1] * m[2];
    if (!det) return null;
    const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  }

  // --- canvases: a page makes them from the document; a test hands in a maker of its own ---
  function defaultCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  // the texture as a picture in the colours of a theme: a puff is haze at its rim, core inside and shaded on the side away from the light, lit on the other
  const tiles = new Map();
  function tileFor(dark, make, st) {
    const key = (st ? 'look|' : '') + (dark ? 'dark' : 'light');
    const have = tiles.get(key);
    if (have && have.make === make) return have.cv;
    const pal = st ? lookPalette(dark) : palette(dark);
    const a = table();
    const cv = make(TEX, TEX);
    cv.__storm = 'tile';
    const g = cv.getContext('2d');
    let img = g.createImageData ? g.createImageData(TEX, TEX) : null;
    if (!img || !img.data) img = { data: new Uint8ClampedArray(TEX * TEX * 4) };
    const px = img.data;
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const i = y * TEX + x;
        const d = a[i] / 255;
        const lit = (a[((y + TEX - 3) % TEX) * TEX + ((x + TEX - 3) % TEX)] - a[i]) / 255; // dust that has more dust up and to the left of it is in its shade
        let c = mix(pal.haze, pal.core, Math.pow(d, 0.8));
        if (lit > 0) c = mix(c, pal.dark, clamp(lit * 2.0, 0, 0.7) * (0.4 + 0.6 * d));
        else c = mix(c, pal.pale, clamp(-lit * 1.6, 0, 0.45));
        px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = a[i];
      }
    }
    if (g.putImageData) g.putImageData(img, 0, 0);
    tiles.set(key, { make, cv });
    return cv;
  }

  // --- the particle field of the blown-sand accent: positions are in half extents of the zone (along the heading, across it), inside +-EDGE ---
  const fields = new Map();
  function field(seed, zone) {
    const key = seed + '|' + zone;
    let f = fields.get(key);
    if (f) return f;
    const r = rng(hash32(seed, zone, 7));
    f = [];
    for (let i = 0; i < PER_ZONE_MAX; i++) {
      f.push({
        a0: (r() * 2 - 1) * EDGE,
        b0: (r() + r() - 1) * (EDGE - SWIRL_B), // more of them near the middle line than at the sides
        ph1: r() * Math.PI * 2, ph2: r() * Math.PI * 2,
        w1: 0.3 + r() * 0.6, w2: 0.2 + r() * 0.5,
        sp: 0.6 + r() * 0.8, sz: 0.7 + r() * 0.6, al: 0.35 + r() * 0.65, tone: r() < 0.55 ? 0 : 1,
      });
    }
    if (fields.size > 64) fields.clear();
    fields.set(key, f);
    return f;
  }
  const wrap = (x) => { const L = EDGE * 2; return ((((x + EDGE) % L) + L) % L) - EDGE; };
  // where particle p is at time t (seconds), for a storm whose drift is dn half extents a second: it goes forward along the heading, sways, and eddies across it
  function particleAt(p, t, dn) {
    const a = wrap(p.a0 + dn * p.sp * t + SWIRL_A * Math.sin(p.w1 * t + p.ph1));
    const b = p.b0 + (SWIRL_B - 0.04) * Math.sin(p.w2 * t + p.ph2) + 0.04 * Math.sin(2.2 * a + 0.6 * t + p.ph1);
    return { a, b };
  }
  const fade1 = (x) => { x = Math.abs(x); return x <= FADE_FROM ? 1 : x >= EDGE ? 0 : 1 - smooth((x - FADE_FROM) / (EDGE - FADE_FROM)); };
  const edgeFade = (a, b) => fade1(a) * fade1(b); // 1 inside, 0 at and past the overflow margin
  const driftOf = (speed) => DRIFT * (0.6 + 0.8 * Math.min(1, Math.max(0, speed || 0) / 1000));
  const speedFactor = (speed) => driftOf(speed) / DRIFT; // 0.6 for a storm standing still, 1.4 for a fast one

  // --- budgets: streaks when the storm is big on the screen, none when it is a few pixels, never more than a storm's or a frame's share ---
  function budget(areaPx) {
    if (!(areaPx >= 2500)) return 0;
    return Math.min(PER_ZONE_MAX, Math.round(areaPx / 1500));
  }

  // --- who is who: the game gives a storm no id, so the page remembers where each one was and gives the one that turns up near it the same seed ---
  function createTracker() {
    const recs = [];
    let made = 0;
    return {
      track(list, now) { // list of {x, y}; the seeds in the same order
        for (let j = recs.length - 1; j >= 0; j--) if (now - recs[j].seen > EXPIRE_MS) recs.splice(j, 1); // one not seen for long is a storm that ended; the next near its place is a new one
        const pairs = [];
        list.forEach((e, i) => recs.forEach((r, j) => { const d = Math.hypot(e.x - r.x, e.y - r.y); if (d <= MATCH_CM) pairs.push([d, i, j]); }));
        pairs.sort((p, q) => p[0] - q[0]);
        const out = [];
        const taken = new Set();
        for (const [, i, j] of pairs) {
          if (out[i] !== undefined || taken.has(j)) continue;
          taken.add(j);
          out[i] = recs[j].seed;
          recs[j].x = list[i].x; recs[j].y = list[i].y; recs[j].seen = now;
        }
        list.forEach((e, i) => {
          if (out[i] !== undefined) return;
          const seed = hash32(Math.round(e.x), Math.round(e.y), ++made);
          recs.push({ x: e.x, y: e.y, seed, seen: now });
          out[i] = seed;
        });
        return out;
      },
    };
  }

  // the zones of a storm as the game nests them: the largest (lightest) first, the core last; each with the opacity its dust adds so that, fully nested and fully dense, the middle reaches CORE_ALPHA
  // outerMin and outer : the outer zone is laid down at least that opaque, and the others share what is left so that, nested and fully dense, the middle is still `core`.
  function plan(zones, core, outerMin, outer) {
    core = core === undefined ? CORE_ALPHA : core;
    const list = zones.map((z) => ({ z, area: z.halfLength * z.halfWidth })).sort((p, q) => q.area - p.area);
    const n = list.length;
    list.forEach((it, i) => {
      const w = (2 * (i + 1)) / (n * (n + 1));
      it.rank = i;
      it.depth = n > 1 ? i / (n - 1) : 1; // 0 for the outermost, 1 for the core
      it.peak = 1 - Math.pow(1 - core, w);
    });
    const o = outer ? list.find((it) => it.z === outer) : list[0];
    if (outerMin > 0 && n > 1 && o && o.peak < outerMin && core > 0 && core < 1 && outerMin < core) {
      const all = Math.log(1 - core);
      const k = (all - Math.log(1 - outerMin)) / (all - Math.log(1 - o.peak)); // the others' share of the opacity, in logs
      for (const it of list) if (it !== o) it.peak = 1 - Math.pow(1 - it.peak, k);
      o.peak = outerMin;
    }
    return list;
  }

  // The zone that decides whether the character is in the storm: the game's gust front, the outermost layer (the zone named GustFront, else the largest). The same choice as common.js.
  function outerZone(zones) {
    let best = null;
    for (const z of zones) {
      if (z.role === 'GustFront') return z;
      if (!best || z.halfLength * z.halfWidth > best.halfLength * best.halfWidth) best = z;
    }
    return best;
  }
  // The mask of the outer zone's dust up to the game's line: not the look's feather (which thins toward the edge) but a ramp from `mid` (OUTER_MASK_MIN: the zones inside it carry the
  // middle; 1 for a storm of one zone) in the middle to all of it at the line. Past the line it is the soft edge's (softAlpha); here the distance is held at the line.
  function outerAlpha(rho, mid) {
    rho = Math.min(Math.abs(rho), 1);
    if (mid === undefined) mid = OUTER_MASK_MIN;
    return mid + (1 - mid) * smooth((rho - RIM_FROM) / (1 - RIM_FROM));
  }
  // How far the outer zone's dust is shaded at a distance rho from its centre (half extents), up to the line: nothing up to RIM_FROM, all of the look's rim at the line.
  function rimShade(rho) {
    rho = Math.min(Math.abs(rho), 1);
    return smooth((rho - RIM_FROM) / (1 - RIM_FROM));
  }
  // The base under the outer zone's dust, up to the line: it thickens toward the line like the shade.
  function outerBase(rho) {
    rho = Math.min(Math.abs(rho), 1);
    return OUTER_BASE_IN + (OUTER_BASE_EDGE - OUTER_BASE_IN) * smooth((rho - RIM_FROM) / (1 - RIM_FROM));
  }
  const rimOf = (st) => (st ? st.rim : RIM_DEFAULT);
  // --- the edge of the outer zone (the soft edge): the numbers the drawing is made from. alpha(rho, mid, n): the zone's cut; shade, flat, base, tone: the dark laid over the dust (the
  // cloud lays none, ; flat is the flat boxes') and the base under it; lim: how far the shade and base reach (half extents); steps: where the gradient is sampled. n (0 to 1) is the wisp
  // noise at the place. Inside the line it is the cut of outerAlpha, the base of outerBase: the picture never says you are clear of the storm when the game counts you in. ---
  const softReach = (n) => SOFT_FEATHER * (1 + SOFT_AMP * clamp(n || 0, 0, 1));
  function softAlpha(rho, mid, n) {
    rho = Math.abs(rho);
    if (rho <= 1) return outerAlpha(rho, mid); // inside the line it is the cut up to the line
    return 1 - smooth((rho - 1) / softReach(n));
  }
  const softCloudShade = () => 0; //  the cloud's dust is not darkened toward the line
  function softRimShade(rho) { // the flat boxes' shade
    rho = Math.abs(rho);
    if (rho <= SOFT_HINT_FROM) return rimShade(rho);
    if (rho <= 1) { const a = rimShade(SOFT_HINT_FROM); return a + (SOFT_HINT - a) * smooth((rho - SOFT_HINT_FROM) / (1 - SOFT_HINT_FROM)); }
    return SOFT_HINT * (1 - smooth((rho - 1) / SOFT_REACH));
  }
  function softBase(rho) {
    rho = Math.abs(rho);
    return rho <= 1 ? outerBase(rho) : outerBase(1) * (1 - smooth((rho - 1) / SOFT_REACH));
  }
  const softSteps = () => {
    const out = [];
    for (let i = 0; i <= RIM_STEPS; i++) out.push(i / RIM_STEPS);
    for (let j = 1; j < SOFT_OUT_STEPS; j++) out.push(1 + (SOFT_REACH * j) / SOFT_OUT_STEPS);
    out.push(1 + SOFT_REACH);
    return out;
  };
  const SOFT_PROFILE = { lim: 1 + SOFT_REACH, alpha: (rho, mid, n) => softAlpha(rho, mid, n), shade: softCloudShade, flat: softRimShade, base: softBase, tone: (pal, st) => mix(pal.core, pal.dark, rimOf(st) * softCloudShade()), steps: softSteps() };

  // --- the wisps: a field of 0 to 1 over the plane in world metres, from value noise on a hashed lattice (no table, no random numbers): the same storm and bucket give the same field. A wisp
  // is where it is high. Two scales of smooth lobes and a billow (the absolute value of a third, which rounds the lobes and creases between them), pushed apart a little so the dust
  // comes in clusters of puffs. x and y are metres from the outer zone's centre along its heading and across it, so the pattern goes with the storm. ---
  const lattice = (seed, bucket, oct, ix, iy) => (hash32(hash32(seed, bucket, 101 + oct), ix, iy) >>> 0) / 4294967296;
  function valueNoise(seed, bucket, oct, x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const top = lattice(seed, bucket, oct, x0, y0) * (1 - fx) + lattice(seed, bucket, oct, x0 + 1, y0) * fx;
    const bot = lattice(seed, bucket, oct, x0, y0 + 1) * (1 - fx) + lattice(seed, bucket, oct, x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bot * fy;
  }
  function wispNoise(seed, bucket, xm, ym) {
    const L = valueNoise(seed, bucket, 0, xm / WISP_M[0], ym / WISP_M[0]);
    const M = valueNoise(seed, bucket, 1, xm / WISP_M[1], ym / WISP_M[1]);
    const B = Math.abs(2 * valueNoise(seed, bucket, 2, (xm + 311) / (WISP_M[1] * 1.15), (ym - 173) / (WISP_M[1] * 1.15)) - 1);
    return smooth((0.55 * L + 0.25 * M + 0.2 * B - 0.28) / 0.44);
  }
  // the field at a moment: the bucket's field, crossfaded into the next bucket's over the whole bucket (a quintic ease, so it is continuous and has no corner at the end of a bucket)
  const bucketOf = (t) => { const k = Math.floor(t / WISP_BUCKET_S); const f = t / WISP_BUCKET_S - k; return { k, w: f * f * f * (f * (f * 6 - 15) + 10) }; };
  function wisp(seed, t, xm, ym) {
    const { k, w } = bucketOf(t);
    const a = wispNoise(seed, k, xm, ym);
    return w === 0 ? a : a * (1 - w) + wispNoise(seed, k + 1, xm, ym) * w;
  }
  // The field of one bucket on the outer zone's square, a Float32Array of WISP_GRID squared (row after row, cell centres at -SOFT_EDGE + (i + 0.5) * 2 * SOFT_EDGE / WISP_GRID half extents),
  // for a zone whose half length and half width are hlm and hwm metres: a cell at (a, b) half extents is at (a * hlm, b * hwm) metres. Kept between frames.
  const wispGrids = new Map();
  function wispGrid(seed, bucket, hlm, hwm) {
    const key = seed + '|' + bucket + '|' + hlm.toFixed(2) + '|' + hwm.toFixed(2);
    let g = wispGrids.get(key);
    if (g) return g;
    g = new Float32Array(WISP_GRID * WISP_GRID);
    for (let j = 0; j < WISP_GRID; j++) {
      const b = -SOFT_EDGE + ((j + 0.5) * 2 * SOFT_EDGE) / WISP_GRID;
      for (let i = 0; i < WISP_GRID; i++) g[j * WISP_GRID + i] = wispNoise(seed, bucket, (-SOFT_EDGE + ((i + 0.5) * 2 * SOFT_EDGE) / WISP_GRID) * hlm, b * hwm);
    }
    if (wispGrids.size > 24) wispGrids.clear();
    wispGrids.set(key, g);
    return g;
  }
  // The soft cut of the outer zone at a moment: its alpha (0 to 255) on that square. Inside the line it is the cut up to the line (outerAlpha); beyond it the fall-off, as long as the wisps say.
  function softMask(seed, t, hlm, hwm, mid) {
    const { k, w } = bucketOf(t);
    const g0 = wispGrid(seed, k, hlm, hwm), g1 = w === 0 ? g0 : wispGrid(seed, k + 1, hlm, hwm);
    const out = new Uint8ClampedArray(WISP_GRID * WISP_GRID);
    for (let j = 0; j < WISP_GRID; j++) {
      const b = -SOFT_EDGE + ((j + 0.5) * 2 * SOFT_EDGE) / WISP_GRID;
      for (let i = 0; i < WISP_GRID; i++) {
        const a = -SOFT_EDGE + ((i + 0.5) * 2 * SOFT_EDGE) / WISP_GRID;
        const c = j * WISP_GRID + i;
        out[c] = Math.round(255 * softAlpha(Math.hypot(a, b), mid, g0[c] * (1 - w) + g1[c] * w));
      }
    }
    return out;
  }

  // The shade of the flat boxes (Animated storm cloud off): the outer zone's ellipse filled with a gradient that gets darker toward its edge, in the theme's dark brown. The
  // ellipse is set on the screen by its own axes (pt projects a world point). The shade eases down past the edge . Returns the number of steps of the gradient.
  function drawEdgeShade(ctx, sh, zone, pt, dark) {
    const [cx, cy] = pt(zone.cx, zone.cy);
    const [ax, ay] = pt(zone.cx + sh.ux * zone.halfLength, zone.cy + sh.uy * zone.halfLength);
    const [bx, by] = pt(zone.cx + sh.vx * zone.halfWidth, zone.cy + sh.vy * zone.halfWidth);
    const tone = palette(dark).dark;
    const E = SOFT_PROFILE;
    const lim = E.lim;
    ctx.save();
    ctx.transform(ax - cx, ay - cy, bx - cx, by - cy, cx, cy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, lim);
    const steps = E.steps;
    for (const r of steps) g.addColorStop(r / lim, rgba(tone, FLAT_RIM * E.flat(r)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, lim, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return steps.length;
  }

  // The soft ellipse a zone's dust is cut to: 1 in the middle, falling smoothly to 0 at EDGE (rho is the distance from the centre in half extents, along any direction).
  const MASK_STOPS = [[0, 1], [0.4, 0.96], [0.7, 0.8], [1, 0.4], [EDGE, 0]];
  function ellipseAlpha(rho, stops) {
    stops = stops || MASK_STOPS;
    rho = Math.abs(rho);
    if (rho >= stops[stops.length - 1][0]) return 0;
    for (let i = 1; i < stops.length; i++) {
      if (rho <= stops[i][0]) {
        const [r0, a0] = stops[i - 1], [r1, a1] = stops[i];
        return a0 + (a1 - a0) * smooth((rho - r0) / (r1 - r0));
      }
    }
    return 0;
  }

  // Where layer k of a zone is at a moment. L: the zone's length along the heading on the screen in pixels; sf: the storm's speed factor; seed: its seed; t: seconds.
  // Returns the tile size in pixels, the turn, the shift along and across the heading (px) and the opacity of the layer.
  function layerParams(k, t, L, sf, seed, st) {
    const ly = LAYERS[k];
    const P = clamp((L / TILE_PERIOD) * (k === 0 && st ? st.f0 : ly.f), TILE_MIN, TILE_MAX);
    const r = rng(hash32(seed, k, 11));
    const ph = [r() * P, r() * P, r() * 6.283, r() * 6.283, r() * 6.283];
    const along = ph[0] + ly.v * sf * P * t + ly.warp * 0.5 * P * Math.sin(ly.wv * 0.7 * t + ph[2]);
    const across = ph[1] + ly.warp * P * Math.sin(ly.wv * t + ph[3]);
    const alpha = ly.alpha * (1 - ly.boil + ly.boil * Math.sin(ly.v * sf * 6.283 * 3 * t + ph[4])); // the dust of a layer thickens and thins as it passes
    return { P, rot: ly.rot, along, across, alpha };
  }

  // --- the pictures of the zones: one per storm and zone, kept between frames ---
  const buffers = new Map();
  const reset = () => { buffers.clear(); tiles.clear(); fields.clear(); atlases.clear(); layouts.clear(); wispGrids.clear(); }; // (the texture is a pure table: it is kept)
  function pixelsInUse(t, except) {
    let n = 0;
    for (const [k, b] of buffers) if (k !== except && Math.abs(t - b.used) < 1.5) n += b.cv.width * b.cv.height;
    return n;
  }
  function forget(t) {
    for (const [k, b] of buffers) if (Math.abs(t - b.used) > 8) { b.cv.width = 0; b.cv.height = 0; buffers.delete(k); }
    if (buffers.size > 48) buffers.clear();
  }

  // The rectangle of a zone (or the ground ahead) as a path, corners in world space projected by pt.
  function rectCorners(sh, pt, cx, cy, hl, hw) {
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => pt(cx + sh.ux * hl * a + sh.vx * hw * b, cy + sh.uy * hl * a + sh.vy * hw * b));
  }
  function rectPath(ctx, sh, pt, cx, cy, hl, hw) {
    ctx.beginPath();
    rectCorners(sh, pt, cx, cy, hl, hw).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  // the ground the storm has still to cross before it ends: outlined ahead of its front, as wide as it is. st: {stroke, fill, width, dash}
  // st.fade (the cloud's own call): the near end of the rectangle is not drawn and the outline and fill fade in from nothing at the front over a stretch of the storm's length, so no
  // straight line lies across the wisps in front of the cloud; the sides and the far end are as before. st.stroke0 and st.fill0 are the same colours with no opacity.
  function drawAhead(ctx, sh, e, pt, st) {
    if (!(sh.ahead > 0)) return;
    const mid = sh.front + sh.ahead / 2;
    const cx = e.x + sh.ux * mid, cy = e.y + sh.uy * mid;
    let stroke = st.stroke, fill = st.fill;
    if (st.fade && st.stroke0 && st.fill0) {
      const ramp = Math.min(sh.ahead, 0.4 * (sh.length > 0 ? sh.length : sh.ahead));
      const [x0, y0] = pt(e.x + sh.ux * sh.front, e.y + sh.uy * sh.front), [x1, y1] = pt(e.x + sh.ux * (sh.front + ramp), e.y + sh.uy * (sh.front + ramp));
      if (Math.hypot(x1 - x0, y1 - y0) > 1e-6) {
        stroke = ctx.createLinearGradient(x0, y0, x1, y1);
        stroke.addColorStop(0, st.stroke0);
        stroke.addColorStop(1, st.stroke);
        fill = ctx.createLinearGradient(x0, y0, x1, y1);
        fill.addColorStop(0, st.fill0);
        fill.addColorStop(1, st.fill);
      }
    }
    rectPath(ctx, sh, pt, cx, cy, sh.ahead / 2, sh.wide);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = st.width;
    ctx.setLineDash(st.dash);
    if (st.fade) { // the corners are [far, side], [far, other side], [near, other side], [near, side]: the outline goes round the three sides that are not the near end
      const q = rectCorners(sh, pt, cx, cy, sh.ahead / 2, sh.wide);
      ctx.beginPath();
      ctx.moveTo(q[3][0], q[3][1]);
      ctx.lineTo(q[0][0], q[0][1]);
      ctx.lineTo(q[1][0], q[1][1]);
      ctx.lineTo(q[2][0], q[2][1]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // The layers of ONE storm for the flat boxes . The game's storm is a stack of nested volumes (the gust front, the storm wall, the body and the top), all ellipses, and the page used to
  // outline every one of them as its own rectangle: three or four gold boxes on top of each other for one storm. A layer is listed once (the Body and the Top are two components of one size and
  // place), the outer one (the gust front, the line the game counts the character in by) first and the layers inside it biggest first.
  const SAME_CM = 100; // zones whose centre and size agree to a metre are one layer
  function layers(zones) {
    const list = [];
    for (const z of zones || []) {
      if (!(z.halfLength > 0 && z.halfWidth > 0)) continue;
      if (list.some((o) => Math.abs(o.cx - z.cx) <= SAME_CM && Math.abs(o.cy - z.cy) <= SAME_CM && Math.abs(o.halfLength - z.halfLength) <= SAME_CM && Math.abs(o.halfWidth - z.halfWidth) <= SAME_CM)) continue;
      list.push(z);
    }
    const outer = outerZone(list);
    const inner = list.filter((z) => z !== outer).sort((a, b) => b.halfLength * b.halfWidth - a.halfLength * a.halfWidth);
    return { outer, inner };
  }
  // one zone's ellipse as the current path, on the screen (pt projects a world point): its two half axes are the heading's and the side's
  function ellipsePath(ctx, sh, pt, z) {
    const c = pt(z.cx, z.cy), p1 = pt(z.cx + sh.ux * z.halfLength, z.cy + sh.uy * z.halfLength), p2 = pt(z.cx + sh.vx * z.halfWidth, z.cy + sh.vy * z.halfWidth);
    const ax = p1[0] - c[0], ay = p1[1] - c[1];
    ctx.beginPath();
    ctx.ellipse(c[0], c[1], Math.max(Math.hypot(ax, ay), 0.01), Math.max(Math.hypot(p2[0] - c[0], p2[1] - c[1]), 0.01), Math.atan2(ay, ax), 0, Math.PI * 2);
  }
  // One storm as one shape: the outer layer filled and outlined once, the layers inside it only filled (so the dust reads denser toward the middle, with no line of their own). st: {stroke, width, fill, innerFill}.
  // Returns how many ellipses it drew.
  function drawLayers(ctx, sh, pt, st) {
    const L = layers(sh.zones);
    if (!L.outer) return 0;
    ellipsePath(ctx, sh, pt, L.outer);
    ctx.fillStyle = st.fill;
    ctx.fill();
    for (const z of L.inner) {
      ellipsePath(ctx, sh, pt, z);
      ctx.fillStyle = st.innerFill;
      ctx.fill();
    }
    ellipsePath(ctx, sh, pt, L.outer);
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = st.width;
    ctx.stroke();
    return 1 + L.inner.length;
  }
  // the heading: a line from the centre along the way it goes, with a head
  function drawArrow(ctx, sh, e, pt, st) {
    const [x0, y0] = pt(e.x, e.y);
    const reach = Math.max(sh.front, 4000) + Math.min(sh.ahead, 20000) * 0.15;
    const [x1, y1] = pt(e.x + sh.ux * reach, e.y + sh.uy * reach);
    const ang = Math.atan2(y1 - y0, x1 - x0);
    ctx.strokeStyle = st.stroke;
    ctx.lineWidth = st.width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 - 10 * Math.cos(ang - 0.45), y1 - 10 * Math.sin(ang - 0.45));
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - 10 * Math.cos(ang + 0.45), y1 - 10 * Math.sin(ang + 0.45));
    ctx.stroke();
  }

  // The darker, denser front of the gust front as a gradient along the heading (frame pixels; el: the zone's half length): nothing before LEAD_FROM of it, eased up to all of it at LEAD_AT,
  // then eased out to nothing at LEAD_END. It used to stop at LEAD_AT and stay at full strength to the end of the picture: a straight kink across the whole width of the cloud .
  const LEAD_FROM = 0.3, LEAD_AT = 0.98, LEAD_END = 1.6, LEAD_STEPS = 16;
  function leadGradient(c, el, col, amount) {
    const g = c.createLinearGradient(LEAD_FROM * el, 0, LEAD_END * el, 0);
    for (let i = 0; i <= LEAD_STEPS; i++) {
      const x = LEAD_FROM + ((LEAD_END - LEAD_FROM) * i) / LEAD_STEPS;
      const f = x <= LEAD_AT ? smooth((x - LEAD_FROM) / (LEAD_AT - LEAD_FROM)) : 1 - smooth((x - LEAD_AT) / (LEAD_END - LEAD_AT));
      g.addColorStop(i / LEAD_STEPS, rgba(col, amount * f));
    }
    return g;
  }

  // The picture of one zone's dust, made into its buffer: the layers of puffs, the shade of the front and of the core, then cut to the soft ellipse. The buffer's pixels are the frame
  // of the zone (x along the heading, y across it, origin at the zone's centre, in screen pixels) from (g.fx0, g.fy0), g.r pixels to a frame pixel.
  // With a look (g.st; ) the zone starts with a solid body, the sheets' puffs (g.atlas) are laid over the layers, the edge is the look's feather with trails beyond it, and the
  // ground that stands above the fog (g.peaks) is cut out of it last.
  function paint(b, g, tile, pal, t, seed, rank, dn) {
    const c = b.g;
    const st = g.st;
    const W = b.cv.width, H = b.cv.height;
    const sf = dn / DRIFT;
    const tm = st ? t * st.motion : t; // a look rolls, sways and thickens faster than the game's own numbers
    const edge = st ? st.edge : EDGE;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, W, H);
    if (st) { // a solid body of the look's colour: the middle has no holes; it ends before the zone's edge so the edge is made of the dust alone
      c.setTransform(g.r * g.el, 0, g.r * g.q, g.r * g.w, -g.r * g.fx0, -g.r * g.fy0);
      const body = c.createRadialGradient(0, 0, 0, 0, 0, FILL_TO);
      body.addColorStop(0, rgba(pal.core, st.fill));
      body.addColorStop(0.55, rgba(pal.core, st.fill * 0.85));
      body.addColorStop(1, rgba(pal.core, 0));
      c.fillStyle = body;
      c.fillRect(-FILL_TO - 0.01, -FILL_TO - 0.01, 2 * FILL_TO + 0.02, 2 * FILL_TO + 0.02);
    }
    if (!b.pat || b.patTile !== tile) { b.pat = c.createPattern(tile, 'repeat'); b.patTile = tile; }
    c.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'medium';
    for (let k = 0; k < LAYERS.length; k++) {
      const p = layerParams(k, tm, g.L, sf, hash32(seed, rank, 5), st);
      const sc = (p.P / TEX) * g.r; // buffer pixels per texel
      const cs = Math.cos(p.rot) * sc, sn = Math.sin(p.rot) * sc;
      const e = g.r * (p.along - g.fx0), f = g.r * (p.across - g.fy0);
      // where the buffer's corners are in the texture, to fill just that much of it
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [X, Y] of [[0, 0], [W, 0], [W, H], [0, H]]) {
        const u = (cs * (X - e) + sn * (Y - f)) / (sc * sc), v = (-sn * (X - e) + cs * (Y - f)) / (sc * sc);
        if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
      }
      c.setTransform(cs, sn, -sn, cs, e, f);
      c.globalAlpha = clamp(p.alpha * (st ? st.layerAlpha : 1), 0, 1);
      c.fillStyle = b.pat;
      c.fillRect(Math.floor(x0) - 1, Math.floor(y0) - 1, Math.ceil(x1 - x0) + 3, Math.ceil(y1 - y0) + 3);
    }
    c.globalAlpha = 1;
    if (st && g.atlas && g.atlas.body) paintSprites(c, g, st, t, seed, rank, dn); // the sheets' puffs, over the layers
    // frame -> buffer
    c.setTransform(g.r, 0, 0, g.r, -g.r * g.fx0, -g.r * g.fy0);
    if (g.front) { // the leading edge: the dust at the front of the gust-front zone is denser and shaded
      const lead = st ? st.lead : { shade: LEAD_SHADE, dense: LEAD_DENSE };
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = leadGradient(c, g.el, pal.dark, lead.shade);
      c.fillRect(g.fx0, g.fy0, g.fx1 - g.fx0, g.fy1 - g.fy0);
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = leadGradient(c, g.el, pal.core, lead.dense);
      c.fillRect(g.fx0, g.fy0, g.fx1 - g.fx0, g.fy1 - g.fy0);
      if (st && g.atlas && g.atlas.wall) paintWall(c, g, st, t, seed, rank);
    }
    if (g.depth > 0) { // where zones nest the middle is darker
      // The frame transform is set again here: the wall's sprites (paintWall) are drawn turned a quarter, and the tint used to be laid with that transform left on, so it covered only a
      // rotated part of the picture and ended in a straight edge across the cloud, dark on one side and clean on the other .
      c.setTransform(g.r, 0, 0, g.r, -g.r * g.fx0, -g.r * g.fy0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = rgba(pal.dark, (st ? st.tint : TINT) * g.depth);
      c.fillRect(g.fx0, g.fy0, g.fx1 - g.fx0, g.fy1 - g.fy0);
    }
    // the soft ellipse: the unit disc of half extents (a, b) is the frame by [[el, q], [0, w]]
    c.setTransform(g.r * g.el, 0, g.r * g.q, g.r * g.w, -g.r * g.fx0, -g.r * g.fy0);
    if (g.outer) { // the outermost zone: under its dust a base that thickens toward its line, so the line is read from the dust ; both ease out over the wisps' reach past the line 
      const E = SOFT_PROFILE;
      const lim = E.lim;
      const rim = rimOf(st);
      c.globalCompositeOperation = 'source-atop';
      const shade = c.createRadialGradient(0, 0, 0, 0, 0, lim);
      for (const r of E.steps) shade.addColorStop(r / lim, rgba(pal.dark, rim * E.shade(r)));
      c.fillStyle = shade;
      c.fillRect(-lim - 0.01, -lim - 0.01, 2 * lim + 0.02, 2 * lim + 0.02);
      c.globalCompositeOperation = 'destination-over';
      const base = c.createRadialGradient(0, 0, 0, 0, 0, lim);
      for (const r of E.steps) base.addColorStop(r / lim, rgba(E.tone(pal, st, r), E.base(r)));
      c.fillStyle = base;
      c.fillRect(-lim - 0.01, -lim - 0.01, 2 * lim + 0.02, 2 * lim + 0.02);
    }
    c.globalCompositeOperation = 'destination-in';
    if (g.outer) { // the soft cut: a grid of the zone's mask, its wisps laid out in metres, put on the unit square 
      if (!b.mask) { const cv = g.make(WISP_GRID, WISP_GRID); cv.__storm = 'mask'; b.mask = { cv, g: cv.getContext('2d') }; }
      const cells = softMask(seed, t, g.hlm, g.hwm, g.solo ? 1 : OUTER_MASK_MIN);
      const mg = b.mask.g;
      let img = mg.createImageData ? mg.createImageData(WISP_GRID, WISP_GRID) : null;
      if (!img || !img.data) img = { data: new Uint8ClampedArray(WISP_GRID * WISP_GRID * 4) };
      for (let i = 0; i < cells.length; i++) img.data[i * 4 + 3] = cells[i]; // black, with the alpha of the cut
      if (mg.putImageData) mg.putImageData(img, 0, 0);
      c.imageSmoothingEnabled = true;
      c.drawImage(b.mask.cv, -SOFT_EDGE, -SOFT_EDGE, 2 * SOFT_EDGE, 2 * SOFT_EDGE);
    } else {
      const stops = st ? st.stops : MASK_STOPS;
      const steps = 12;
      const m = c.createRadialGradient(0, 0, 0, 0, 0, edge);
      for (let i = 0; i <= steps; i++) m.addColorStop(i / steps, 'rgba(0, 0, 0, ' + ellipseAlpha((i / steps) * edge, stops).toFixed(3) + ')');
      c.fillStyle = m;
      c.fillRect(-edge - 1, -edge - 1, 2 * edge + 2, 2 * edge + 2);
    }
    if (st && st.trails) paintTrails(c, g, st, pal, t, seed, rank, dn); // the long thin wisps beyond the edge, drawn after the cut
    if (st && g.peaks) { // the ground above the fog stands out of it
      c.setTransform(g.peaks.m[0], g.peaks.m[1], g.peaks.m[2], g.peaks.m[3], g.peaks.m[4], g.peaks.m[5]);
      c.globalCompositeOperation = 'destination-out';
      c.drawImage(g.peaks.mask, 0, 0);
    }
    // anything the unit-disc rectangle did not reach is outside the ellipse too
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  // the puffs of the sheet that is the body, laid over the layers: each one a frame of the flipbook, two frames cross-faded as the flipbook runs, drifting along the heading
  function paintSprites(c, g, st, t, seed, rank, dn) {
    const at = g.atlas.body;
    c.save();
    const list = spriteLayout(seed, rank, g.nBody);
    const base = Math.min(g.el, Math.abs(g.w)) * 1.7;
    c.imageSmoothingEnabled = true;
    for (const p of list) {
      const pos = spriteAt(p, t * st.motion, (dn / DRIFT) * SPRITE_DRIFT);
      if (pos.fade <= 0.01) continue;
      const fr = flipFrame(t, st.sprites.fps, at.n, p.ph);
      const S = base * p.sz;
      const x = pos.a * g.el + pos.b * g.q, y = pos.b * g.w;
      for (const [fi, wgt] of [[fr.i, 1 - fr.mix], [fr.j, fr.mix]]) {
        if (wgt <= 0.01) continue;
        c.setTransform(g.r * Math.cos(pos.rot), g.r * Math.sin(pos.rot), -g.r * Math.sin(pos.rot), g.r * Math.cos(pos.rot), g.r * (x - g.fx0), g.r * (y - g.fy0));
        c.globalAlpha = clamp(st.sprites.alpha * p.al * pos.fade * wgt, 0, 1);
        c.drawImage(at.cv, (fi % at.cols) * at.fw, Math.floor(fi / at.cols) * at.fh, at.fw, at.fh, -S / 2, -S / 2, S, S);
      }
    }
    c.restore();
    c.globalAlpha = 1;
  }

  // the front wall: a row of frames of the wall sheet along the leading edge, each as wide as its share of the zone's width, turned so the sheet's length runs across the heading
  function paintWall(c, g, st, t, seed, rank) {
    const at = g.atlas.wall;
    const n = g.nWall;
    if (!(n > 0)) return;
    c.save();
    const r = rng(hash32(seed, rank, 43));
    const span = 2 * Math.abs(g.w) * 0.95;
    const wide = (span / n) * 2.2; // neighbours overlap
    const high = wide * (at.fh / at.fw);
    c.imageSmoothingEnabled = true;
    for (let i = 0; i < n; i++) {
      const jitter = (r() - 0.5) * 0.04;
      const b = -0.92 + (1.84 * i) / Math.max(1, n - 1) + jitter;
      const ph = r(), sway = 0.02 * Math.sin(0.5 * t + ph * 6.283);
      const back = (r() - 0.5) * 0.12 + 0.04 * Math.cos(1.7 * b + 6.283 * ph); // each puff stands a little ahead or behind its neighbours: the row is not a line 
      const x = (0.9 + sway + back) * g.el + b * g.q, y = b * g.w;
      const fr = flipFrame(t, st.sprites.fps * 0.8, at.n, ph);
      for (const [fi, wgt] of [[fr.i, 1 - fr.mix], [fr.j, fr.mix]]) {
        if (wgt <= 0.01) continue;
        c.setTransform(0, g.r, -g.r, 0, g.r * (x - g.fx0), g.r * (y - g.fy0)); // texture x runs across the heading
        c.globalAlpha = clamp(st.sprites.wallAlpha * wgt, 0, 1);
        c.drawImage(at.cv, (fi % at.cols) * at.fw, Math.floor(fi / at.cols) * at.fh, at.fw, at.fh, -wide / 2, -high / 2, wide, high);
      }
    }
    c.restore();
    c.globalAlpha = 1;
  }

  // the trails: a few long thin soft bands beyond the zone's flanks, running along the heading and slipping slowly backwards, pale where the storm is thin. Drawn in the zone's unit disc.
  const TRAIL_PUFFS = 9;
  function paintTrails(c, g, st, pal, t, seed, rank, dn) {
    const r = rng(hash32(seed, rank, 17));
    c.globalCompositeOperation = 'source-over';
    for (let i = 0; i < st.trails; i++) {
      const side = i % 2 ? 1 : -1;
      const b = side * (0.62 + 0.6 * r()), len = 0.5 + 0.7 * r(), thick = 0.035 + 0.03 * r();
      const a0 = (r() * 2 - 1) * 0.8, sp = 0.3 + 0.5 * r(), ph = r() * 6.283;
      const a = a0 + 0.04 * Math.sin(0.3 * t + ph) - (dn / DRIFT) * sp * 0.03 * t;
      const al = st.trailAlpha * (0.55 + 0.45 * Math.sin(0.5 * t + ph));
      // One long lens was a straight light streak across the cloud . A trail is now a chain of TRAIL_PUFFS soft blobs along a gentle curve, strongest and thickest in the middle and
      // tapering away at both ends, so it is a wisp: no ruler line anywhere in it.
      const rad = (len * 2.2) / TRAIL_PUFFS;
      for (let j = 0; j < TRAIL_PUFFS; j++) {
        const s = (j / (TRAIL_PUFFS - 1)) * 2 - 1;
        const env = Math.pow(Math.max(0, 1 - s * s), 0.7) * (0.75 + 0.25 * Math.sin(5 * s + ph));
        if (env < 0.04) continue;
        const aj = a + s * len, bj = b + 0.075 * Math.sin(1.9 * s + ph * 1.3) + 0.03 * Math.sin(5.1 * s + ph);
        c.setTransform(g.r * g.el * rad, 0, g.r * g.q * rad, g.r * g.w * rad, g.r * (aj * g.el + bj * g.q - g.fx0), g.r * (bj * g.w - g.fy0));
        c.transform(1, 0, 0, (thick * (0.7 + 0.6 * env)) / rad, 0, 0); // thin across
        const gr = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        gr.addColorStop(0, rgba(pal.pale, clamp(al * env, 0, 1)));
        gr.addColorStop(0.5, rgba(pal.haze, clamp(al * env * 0.45, 0, 1)));
        gr.addColorStop(1, rgba(pal.haze, 0));
        c.fillStyle = gr;
        c.fillRect(-1.01, -1.01, 2.02, 2.02);
      }
    }
  }

  // The cloud of one storm. sh is the page's stormShape of it; o: {pt, t (seconds), seed, dark, width, height, left (streaks this frame can still use), look (LOOK, the game's own storm; none draws the cloud of ), canvas (a maker, for a test)}.
  // Returns {seen, particles, pixels, renders, paintMs}: seen is whether any of it is on the screen; particles the streaks drawn; pixels those of the pictures used; renders how many were made again,
  // and paintMs the time they took (the page's frame log).
  function drawCloud(ctx, sh, e, o) {
    const st = o.look ? LOOK : null;
    const pal = st ? lookPalette(o.dark) : palette(o.dark);
    const edge = st ? st.edge : EDGE;
    const outer = outerZone(sh.zones);
    const zones = plan(sh.zones, st ? st.core : CORE_ALPHA, OUTER_PEAK_MIN, outer);
    const make = o.canvas || defaultCanvas;
    const live = [];
    const pad = 4;
    for (const it of zones) {
      const z = it.z;
      const C = o.pt(z.cx, z.cy);
      const p1 = o.pt(z.cx + sh.ux * z.halfLength, z.cy + sh.uy * z.halfLength);
      const p2 = o.pt(z.cx + sh.vx * z.halfWidth, z.cy + sh.vy * z.halfWidth);
      const ex = [p1[0] - C[0], p1[1] - C[1]], ey = [p2[0] - C[0], p2[1] - C[1]];
      const reach = z === outer ? Math.max(edge, SOFT_EDGE) : edge; // the outer zone's wisps reach further than its look's own edge
      const rx = reach * (Math.abs(ex[0]) + Math.abs(ey[0])), ry = reach * (Math.abs(ex[1]) + Math.abs(ey[1]));
      if (C[0] + rx < -pad || C[1] + ry < -pad || C[0] - rx > o.width + pad || C[1] - ry > o.height + pad) continue; // nothing of it on the screen
      live.push({ it, C, ex, ey, reach, areaPx: Math.abs((2 * edge) * (2 * edge) * (ex[0] * ey[1] - ex[1] * ey[0])) });
    }
    ctx.save();
    // the ground ahead stays, faintly
    drawAhead(ctx, sh, e, o.pt, { stroke: rgba(pal.ahead, 0.4), fill: rgba(pal.ahead, 0.04), stroke0: rgba(pal.ahead, 0), fill0: rgba(pal.ahead, 0), fade: true, width: 1.2, dash: [6, 5] });
    if (!live.length) { ctx.restore(); return (api.last = { seen: false, particles: 0, pixels: 0, renders: 0, sprites: 0 }); }
    forget(o.t);
    const tq = Math.floor(o.t * (1000 / RENDER_MS)) / (1000 / RENDER_MS); // the cloud as it was at the last 20th of a second
    const dn = driftOf(sh.speed);
    let front = live[0];
    for (const l of live) if (l.it.z.halfLength + (l.it.z.cx - e.x) * sh.ux + (l.it.z.cy - e.y) * sh.uy > front.it.z.halfLength + (front.it.z.cx - e.x) * sh.ux + (front.it.z.cy - e.y) * sh.uy) front = l;
    let pixels = 0, renders = 0, paintMs = 0;
    const tile = tileFor(o.dark, make, st);
    const atlas = st && sheets ? { body: atlasFor('roll', o.dark, make), wall: atlasFor('wall', o.dark, make) } : null; // null: the layers alone (no sheets, or none that loaded)
    let sprites = 0;
    const pk = st && o.peaks && o.peaks.mask && o.peaks.w > 0 && o.peaks.h > 0 ? o.peaks : null;
    const pkM = pk ? (() => { // the mask's pixels on the screen: its corners are placed like any point of the map
      const p0 = o.pt(pk.minX, pk.minY), p1 = o.pt(pk.maxX, pk.minY), p2 = o.pt(pk.minX, pk.maxY);
      return [(p1[0] - p0[0]) / pk.w, (p1[1] - p0[1]) / pk.w, (p2[0] - p0[0]) / pk.h, (p2[1] - p0[1]) / pk.h, p0[0], p0[1]];
    })() : null;
    for (const l of live) {
      const { it, C, ex, ey, reach } = l;
      const el = Math.hypot(ex[0], ex[1]);
      if (!(el > 0.5)) continue;
      const eh = [ex[0] / el, ex[1] / el], nn = [-eh[1], eh[0]];
      const q = ey[0] * eh[0] + ey[1] * eh[1], w = ey[0] * nn[0] + ey[1] * nn[1];
      if (!(Math.abs(w) > 0.5)) continue;
      // the part of the zone's frame the screen shows
      const hx = reach * (el + Math.abs(q)), hy = reach * Math.abs(w);
      let vx0 = Infinity, vy0 = Infinity, vx1 = -Infinity, vy1 = -Infinity;
      for (const [px, py] of [[0, 0], [o.width, 0], [o.width, o.height], [0, o.height]]) {
        const dx = px - C[0], dy = py - C[1];
        const fx = dx * eh[0] + dy * eh[1], fy = dx * nn[0] + dy * nn[1];
        if (fx < vx0) vx0 = fx; if (fx > vx1) vx1 = fx; if (fy < vy0) vy0 = fy; if (fy > vy1) vy1 = fy;
      }
      const cx0 = Math.max(-hx, vx0 - 6), cy0 = Math.max(-hy, vy0 - 6), cx1 = Math.min(hx, vx1 + 6), cy1 = Math.min(hy, vy1 + 6);
      const rw = cx1 - cx0, rh = cy1 - cy0;
      if (!(rw > 1 && rh > 1)) continue;
      // how many pixels the picture gets: about half the screen's, a quarter at most reduction, within a side's cap and what the other pictures have left of the frame's
      const key = o.seed + '|' + it.rank;
      let r = clamp(RES_TARGET / Math.max(rw, rh), 0.25, 1);
      r = Math.min(r, MAX_DIM / rw, MAX_DIM / rh);
      const free = Math.max(PIXEL_CAP - pixelsInUse(o.t, key), 40000);
      if (rw * r * rh * r > free) r *= Math.sqrt(free / (rw * r * rh * r));
      const W = Math.max(16, Math.ceil((rw * r) / 16) * 16), H = Math.max(16, Math.ceil((rh * r) / 16) * 16);
      const fx0 = (cx0 + cx1) / 2 - W / r / 2, fy0 = (cy0 + cy1) / 2 - H / r / 2; // centred on what the screen shows
      let b = buffers.get(key);
      if (!b) {
        const cv = make(W, H);
        cv.__storm = 'cloud';
        b = { cv, g: cv.getContext('2d'), sig: '' };
        buffers.set(key, b);
      }
      b.used = o.t;
      if (b.cv.width !== W || b.cv.height !== H) { b.cv.width = W; b.cv.height = H; b.sig = ''; b.pat = null; }
      const g = { r, fx0, fy0, fx1: fx0 + W / r, fy1: fy0 + H / r, el, q, w, L: 2 * el, outer: it.z === outer, solo: zones.length === 1, hlm: it.z.halfLength / 100, hwm: it.z.halfWidth / 100, make, front: l === front, depth: it.z === outer ? Math.max(it.depth, OUTER_DEPTH) : it.depth, st, atlas, nBody: atlas && atlas.body ? spriteBudget(st, l.areaPx) : 0, nWall: atlas && atlas.wall ? wallBudget(st, l.areaPx) : 0 };
      let pkSig = '';
      if (pkM) { // the mask laid on this picture: picture pixel -> screen -> mask pixel, the other way round
        const bs = [eh[0] / r, eh[1] / r, nn[0] / r, nn[1] / r, C[0] + fx0 * eh[0] + fy0 * nn[0], C[1] + fx0 * eh[1] + fy0 * nn[1]];
        const inv = matInv(bs);
        if (inv) { g.peaks = { mask: pk.mask, m: matMul(inv, pkM) }; pkSig = g.peaks.m.map((v) => v.toFixed(3)).join(',') + '|' + (pk.ver || 0); }
      }
      const sig = [W, H, r.toFixed(4), fx0.toFixed(1), fy0.toFixed(1), el.toFixed(2), q.toFixed(2), w.toFixed(2), o.dark ? 1 : 0, tq, g.depth.toFixed(3), l === front ? 1 : 0, g.outer ? (g.solo ? 2 : 1) : 0, dn.toFixed(4), st ? 'look' : '-', atlas ? sheetsVer + ':' + g.nBody + ':' + g.nWall : '-', pkSig].join('|');
      if (b.sig !== sig) {
        const p0 = clock();
        paint(b, g, tile, pal, tq, o.seed, it.rank, dn);
        paintMs += clock() - p0;
        b.sig = sig;
        renders++;
        sprites += g.nBody + g.nWall;
      }
      pixels += W * H;
      // the picture onto the screen: buffer pixel (X, Y) is at C + (fx0 + X / r) * eh + (fy0 + Y / r) * nn
      ctx.save();
      ctx.globalAlpha = it.peak;
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'low'; // the picture is only ever scaled up: bilinear is enough
      ctx.transform(eh[0] / r, eh[1] / r, nn[0] / r, nn[1] / r, C[0] + fx0 * eh[0] + fy0 * nn[0], C[1] + fx0 * eh[1] + fy0 * nn[1]);
      ctx.drawImage(b.cv, 0, 0, W, H);
      ctx.restore();
    }
    // the blown sand: a few faint short streaks in front of the front edge of the gust front, no more
    let used = 0;
    {
      const { it, C, ex, ey, areaPx } = front;
      const n = Math.min(budget(areaPx), Math.max(0, o.left));
      if (n) {
        const parts = field(o.seed, it.rank);
        const size = Math.sqrt(areaPx);
        const len = (4 + 4 * Math.min(1, (sh.speed || 0) / 1000)) * Math.min(1.8, 0.8 + size / 500);
        const el = Math.hypot(ex[0], ex[1]) || 1;
        const dx = (ex[0] / el) * len, dy = (ex[1] / el) * len;
        const A0 = 0.8;
        const buckets = [[], []];
        for (let i = 0; i < n; i++) {
          const p = parts[i];
          const pos = particleAt(p, o.t, dn * 2.6);
          const a = A0 + ((pos.a + EDGE) / (2 * EDGE)) * (EDGE - A0), bb = pos.b * 0.9;
          const f = edgeFade(a, bb) * p.al * smooth((a - A0) / 0.12);
          if (f < 0.05) continue;
          const x = C[0] + ex[0] * a + ey[0] * bb, y = C[1] + ex[1] * a + ey[1] * bb;
          buckets[p.tone].push(x, y, p.sz, f);
          if (o.trace) o.trace.push({ zone: it.rank, i, x, y });
          used++;
        }
        ctx.lineCap = 'round';
        ctx.lineWidth = 1;
        buckets.forEach((list, bi) => {
          if (!list.length) return;
          for (let i = 0; i < list.length; i += 4) {
            ctx.strokeStyle = rgba(bi ? pal.pale : pal.dark, STREAK_ALPHA * list[i + 3]);
            ctx.beginPath();
            ctx.moveTo(list[i], list[i + 1]);
            ctx.lineTo(list[i] - dx * list[i + 2], list[i + 1] - dy * list[i + 2]);
            ctx.stroke();
          }
        });
      }
    }
    ctx.restore();
    return (api.last = { seen: true, particles: used, pixels, renders, sprites, paintMs });
  }

  // The time the clock says, in milliseconds; a test (or anything that must be repeatable) replaces it.
  let clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  const api = {
    MARGIN, EDGE, PER_ZONE_MAX, FRAME_MAX, FRAME_MS, RENDER_MS, CORE_ALPHA, TEX, LAYERS, PIXEL_CAP, MAX_DIM,
    OUTER_PEAK_MIN, OUTER_DEPTH, OUTER_BASE_IN, OUTER_BASE_EDGE, OUTER_MASK_MIN, RIM_FROM, RIM_DEFAULT, FLAT_RIM,
    outerZone, outerAlpha, outerBase, rimShade, drawEdgeShade,
    softProfile: SOFT_PROFILE, softReach, softAlpha, softMask, wisp, wispNoise, wispGrid,
    SOFT: { FEATHER: SOFT_FEATHER, AMP: SOFT_AMP, REACH: SOFT_REACH, EDGE: SOFT_EDGE, HINT_FROM: SOFT_HINT_FROM, HINT: SOFT_HINT, WISP_M, BUCKET_S: WISP_BUCKET_S, GRID: WISP_GRID },
    hash32, field, particleAt, edgeFade, driftOf, budget, plan, palette, rgba, createTracker, rectPath, drawAhead, drawArrow, drawCloud, layers, drawLayers,
    generateTexture, ellipseAlpha, layerParams, pixelsInUse, reset, fadeFlatBase, leadGradient, LEAD: { FROM: LEAD_FROM, AT: LEAD_AT, END: LEAD_END }, TRAIL_PUFFS,
    LOOK, SPRITE_MAX, WALL_MAX, PEAK_PCT, TILE_RUN,
    lookPalette, featherAlpha, tintSheet, setSheets, sheets: () => sheets, spriteLayout, spriteAt, spriteBudget, wallBudget, flipFrame, peaksMask, fogTopOf, dropTileBlocks, groundAboveFog, matMul, matInv,
    dropPictures() { for (const [, b] of buffers) { b.cv.width = 0; b.cv.height = 0; } buffers.clear(); }, // added by the port: frees the cloud's pictures (tiles and sheets stay)
    now: () => clock(),
    setClock: (f) => { clock = f; },
  };
  return api;
})();

export default StormBase;

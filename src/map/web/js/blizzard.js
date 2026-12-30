// blizzard.js -- the Polar Sink's storm in the Survey looks (#414). It is the desert storm's cloud, recoloured by its own light and dark
// into cold colours (so its billows stay), with gusts and snow driving sideways through it. The cloud is drawn once for a storm and then
// only moved and scaled, and the snow is two ready-made sheets that slide, so it costs less to draw than the desert storm.
export const BLIZZARD = Object.freeze({ cloudSide: 512, outSide: 768, alpha: 0.86, slope: 0.3, headingStep: 5 });

const TILE = 256;
const STOPS = [[0, [18, 34, 66]], [0.38, [58, 100, 158]], [0.68, [160, 196, 235]], [1, [255, 255, 255]]];
const LUT = new Uint8ClampedArray(256 * 3);
for (let v = 0; v < 256; v++) {
  const t = v / 255, hi = STOPS.findIndex(([at], i) => i > 0 && t <= at), [a, from] = STOPS[hi - 1], [b, to] = STOPS[hi];
  for (let c = 0; c < 3; c++) LUT[v * 3 + c] = Math.round(from[c] + (to[c] - from[c]) * ((t - a) / (b - a)));
}
export const blizzardTone = (v) => [LUT[v * 3], LUT[v * 3 + 1], LUT[v * 3 + 2]];

// the cloud's light and dark, stretched so the billows stand out, then coloured; its transparency is left as it is
function recolour(g, w, h) {
  let px = null;
  try { px = g.getImageData(0, 0, w, h); } catch (e) { px = null; }
  if (!px || !px.data || px.data.length !== w * h * 4) { // a canvas that cannot be read: a plain white-out
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(236,244,252,0.920)"; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "source-over";
    return;
  }
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = Math.max(0, Math.min(255, Math.round((lum - 128) * 3.4 + 128)));
    d[i] = LUT[v * 3]; d[i + 1] = LUT[v * 3 + 1]; d[i + 2] = LUT[v * 3 + 2];
  }
  g.putImageData(px, 0, 0);
}

// a tile of slanted flakes that joins with itself on every side; the same every time
function flakes(makeCanvas, count, length, width, alpha, seed) {
  const c = makeCanvas(TILE, TILE), g = c.getContext("2d");
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const along = Math.cos(BLIZZARD.slope), down = Math.sin(BLIZZARD.slope);
  g.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const x = r() * TILE, y = r() * TILE, l = length * (0.5 + r()), a = alpha * (0.4 + 0.6 * r());
    g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; g.lineWidth = width * (0.6 + 0.8 * r());
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + l * along, y + oy + l * down); g.stroke(); }
  }
  return c;
}

// long soft bands of thicker snow
function gusts(makeCanvas) {
  const c = makeCanvas(TILE, TILE), g = c.getContext("2d");
  for (const [x, y, rx, ry, a] of [[60, 50, 120, 16, 0.55], [190, 130, 90, 11, 0.45], [40, 200, 140, 20, 0.5]]) {
    for (const ox of [-TILE, 0, TILE]) {
      g.save(); g.translate(x + ox, y); g.scale(rx / ry, 1);
      const fill = g.createRadialGradient(0, 0, 0, 0, 0, ry);
      fill.addColorStop(0, `rgba(235,245,255,${a})`); fill.addColorStop(1, "rgba(235,245,255,0)");
      g.fillStyle = fill; g.fillRect(-ry, -ry, ry * 2, ry * 2);
      g.restore();
    }
  }
  return c;
}

const SPEEDS = [150, 320]; // screen px a second: the far sheet, the near one
const KEPT_SHEETS = 3;
const mod = (v, m) => ((v % m) + m) % m;

export function createBlizzard({ makeCanvas }) {
  let tiles = null; // [far tiles, near tiles]
  const snowTiles = () => (tiles ||= [[gusts(makeCanvas), flakes(makeCanvas, 520, 1, 1.4, 0.85, 7)], [flakes(makeCanvas, 170, 5, 2.1, 0.95, 99), flakes(makeCanvas, 46, 11, 3.6, 1, 1234)]]);
  const sheets = new Map(); // "size,side" -> the two sliding sheets, as big as the largest picture; a few are kept, so two storms do not remake each other's
  const release = (pair) => { for (const c of pair) { c.width = 0; c.height = 0; } };

  function snowSheets(side, west) {
    const key = `${side},${west}`, size = BLIZZARD.outSide + side;
    const have = sheets.get(key);
    if (have) { sheets.delete(key); sheets.set(key, have); return have; }
    if (sheets.size >= KEPT_SHEETS) { const [old, pair] = sheets.entries().next().value; sheets.delete(old); release(pair); }
    const pair = snowTiles().map((layer) => {
      const c = makeCanvas(size, size), g = c.getContext("2d");
      g.save();
      if (west) { g.translate(size, 0); g.scale(-1, 1); } // mirrored: the flakes slant the other way
      for (const tile of layer) for (let y = 0; y < size; y += side) for (let x = 0; x < size; x += side) g.drawImage(tile, x, y, side, side);
      g.restore();
      return c;
    });
    sheets.set(key, pair);
    return pair;
  }

  // snow only where there is cloud, moving east, or west when the storm heads west
  function drive(g, k, o) {
    const west = Number.isFinite(o.heading) && Math.cos((o.heading * Math.PI) / 180) < -0.2;
    const side = Math.max(32, Math.round((TILE * k) / 16) * 16), pair = snowSheets(side, west); // in steps, so a pan does not remake them
    g.globalCompositeOperation = "source-atop";
    pair.forEach((sheet, i) => {
      // counted in tiles, not pixels, so a change of the picture's size does not throw the snow somewhere else
      const tiles = o.reduced ? 0 : (o.t / 1000) * (SPEEDS[i] / TILE);
      g.drawImage(sheet, (mod((west ? -tiles : tiles) * Math.cos(BLIZZARD.slope), 1) - 1) * side, (mod(tiles * Math.sin(BLIZZARD.slope), 1) - 1) * side);
    });
    g.globalCompositeOperation = "source-over";
  }

  // entry: this storm's kept pictures; box: the part of the screen it covers; reach: screen px from the storm's middle to the edge of its
  // cloud; paint(g, o, dx, dy, w, h): the desert cloud onto g
  function draw(ctx, entry, o, box, reach, paint, epoch) {
    const step = BLIZZARD.headingStep, heading = Number.isFinite(o.heading) ? mod(Math.round(o.heading / step) * step, 360) : o.heading;
    const sig = ["b", o.Ruu, o.zones ? o.zones.sig : "-", Number.isFinite(heading) ? heading : "-", epoch].join();
    const S = BLIZZARD.cloudSide;
    if (entry.sig !== sig) {
      if (entry.canvas.width !== S || entry.canvas.height !== S) { entry.canvas.width = S; entry.canvas.height = S; }
      // read back once, on a canvas made for that; the finished cloud is kept on an ordinary one, which is quick to lay down
      const read = makeCanvas(S, S), r = read.getContext("2d", { willReadFrequently: true });
      r.clearRect(0, 0, S, S);
      // the whole storm, its middle in the middle of the picture: the same cloud whatever the view
      paint(r, { ...o, heading, sx: S / 2, sy: S / 2, R: (o.R * S) / (2 * reach), t: 0, width: S, height: S }, 0, 0, S, S);
      recolour(r, S, S);
      const g = entry.canvas.getContext("2d");
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.drawImage(read, 0, 0);
      entry.sig = sig;
    }
    const { x0, y0, ow, oh } = box;
    const k = Math.min(1, BLIZZARD.outSide / Math.max(ow, oh)), w = Math.max(1, Math.ceil(ow * k)), h = Math.max(1, Math.ceil(oh * k));
    if (!entry.out) entry.out = makeCanvas(w, h);
    if (entry.out.width !== w || entry.out.height !== h) { entry.out.width = w; entry.out.height = h; }
    const g = entry.out.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, w, h);
    const per = S / (2 * reach); // picture px for a screen px
    g.drawImage(entry.canvas, (x0 - (o.sx - reach)) * per, (y0 - (o.sy - reach)) * per, ow * per, oh * per, 0, 0, w, h);
    drive(g, k, o);
    ctx.save(); ctx.globalAlpha = BLIZZARD.alpha; ctx.drawImage(entry.out, x0, y0, ow, oh); ctx.restore();
  }

  // nothing to draw any more: the sheets go (the small tiles stay)
  function drop() { for (const pair of sheets.values()) release(pair); sheets.clear(); }

  return { draw, drop };
}

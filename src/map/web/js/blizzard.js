// blizzard.js -- the Polar Sink's storm in the Survey looks (#414). It is the desert storm's cloud, recoloured by its own light and dark
// into cold colours (so its billows stay), with gusts and snow driving sideways through it. The cloud picture is small and remade a few
// times a second; only the snow moves every frame, so it costs less to draw than the desert storm.
export const BLIZZARD = Object.freeze({ cloudSide: 384, outSide: 768, rebuildMs: 100, alpha: 0.86, slope: 0.3 });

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

// a tile of flakes that joins with itself on every side; the same every time
function flakes(makeCanvas, count, length, width, alpha, seed) {
  const c = makeCanvas(TILE, TILE), g = c.getContext("2d");
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const x = r() * TILE, y = r() * TILE, l = length * (0.5 + r()), a = alpha * (0.4 + 0.6 * r());
    g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; g.lineWidth = width * (0.6 + 0.8 * r());
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + l, y + oy); g.stroke(); }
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

export function createBlizzard({ makeCanvas }) {
  let layers = null; // [picture, speed in screen px a second]
  const snowLayers = () => (layers ||= [[gusts(makeCanvas), 260], [flakes(makeCanvas, 520, 1, 1.4, 0.85, 7), 90], [flakes(makeCanvas, 170, 5, 2.1, 0.95, 99), 210], [flakes(makeCanvas, 46, 11, 3.6, 1, 1234), 390]]);

  // snow only where there is cloud, moving east, or west when the storm heads west
  function drive(g, w, h, k, o, patterns) {
    const west = Number.isFinite(o.heading) && Math.cos((o.heading * Math.PI) / 180) < -0.2;
    const half = Math.hypot(w, h) / (2 * k) + TILE;
    g.globalCompositeOperation = "source-atop";
    g.save(); g.translate(w / 2, h / 2); g.rotate(west ? Math.PI - BLIZZARD.slope : BLIZZARD.slope); g.scale(k, k);
    snowLayers().forEach(([picture, speed], i) => {
      const off = o.reduced ? 0 : ((o.t / 1000) * speed) % TILE, lift = o.reduced ? 0 : Math.sin(o.t / 500 + speed) * 9;
      patterns[i] ||= g.createPattern(picture, "repeat");
      g.save(); g.translate(off, lift); g.fillStyle = patterns[i]; g.fillRect(-half - off, -half - lift, half * 2, half * 2); g.restore();
    });
    g.restore();
    g.globalCompositeOperation = "source-over";
  }

  // entry: this storm's kept pictures; box: the part of the screen it covers; paint(g, o, dx, dy, w, h): the desert cloud onto g
  function draw(ctx, entry, o, box, paint, epoch) {
    const frame = o.reduced ? 0 : Math.floor(o.t / BLIZZARD.rebuildMs), near = (v) => Math.round(v / 8);
    // a drifting storm does not remake the cloud each frame: the last picture is moved with it
    const sig = ["b", frame, near(o.sx), near(o.sy), near(o.width || 0), near(o.height || 0), o.R.toFixed(1), o.Ruu, o.zones ? o.zones.sig : "-", Number.isFinite(o.heading) ? Math.round(o.heading) : "-", o.reduced ? 1 : 0, epoch].join();
    if (entry.sig !== sig) {
      const wide = { x0: box.x0 - 10, y0: box.y0 - 10, ow: box.ow + 20, oh: box.oh + 20 }; // room to move before the next one
      const c = Math.min(1, BLIZZARD.cloudSide / Math.max(wide.ow, wide.oh)), cw = Math.max(1, Math.ceil(wide.ow * c)), ch = Math.max(1, Math.ceil(wide.oh * c));
      if (entry.canvas.width !== cw || entry.canvas.height !== ch) { entry.canvas.width = cw; entry.canvas.height = ch; }
      const g = entry.canvas.getContext("2d", { willReadFrequently: true });
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, cw, ch);
      paint(g, c < 1 ? { ...o, sx: o.sx * c, sy: o.sy * c, R: o.R * c } : o, wide.x0 * c, wide.y0 * c, cw, ch);
      recolour(g, cw, ch);
      entry.sig = sig; entry.box = wide; entry.at = [o.sx, o.sy];
    }
    const { x0, y0, ow, oh } = entry.box;
    const k = Math.min(1, BLIZZARD.outSide / Math.max(ow, oh)), w = Math.max(1, Math.ceil(ow * k)), h = Math.max(1, Math.ceil(oh * k));
    if (!entry.out) { entry.out = makeCanvas(w, h); entry.patterns = []; }
    if (entry.out.width !== w || entry.out.height !== h) { entry.out.width = w; entry.out.height = h; }
    const g = entry.out.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, w, h);
    g.drawImage(entry.canvas, 0, 0, w, h);
    drive(g, w, h, k, o, entry.patterns);
    ctx.save(); ctx.globalAlpha = BLIZZARD.alpha; ctx.drawImage(entry.out, x0 + o.sx - entry.at[0], y0 + o.sy - entry.at[1], ow, oh); ctx.restore();
  }

  return { draw };
}

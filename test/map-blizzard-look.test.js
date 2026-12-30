// The Polar Sink's blizzard in the Survey looks (#414): the cloud's own billows in cold colours, with snow driving through it, at no more
// cost than the desert storm.
import test from "node:test";
import assert from "node:assert/strict";
import { createStormCloud } from "../src/map/web/js/stormCloud.js";
import { BLIZZARD, blizzardTone } from "../src/map/web/js/blizzard.js";
import { stormZones } from "../src/map/web/js/stormZones.js";

// Canvases that record what is done to them. `pixels` is what getImageData gives (a fill of one grey and alpha), or null for a canvas that cannot be read.
function rig({ grey = 160, alpha = 200, readable = true } = {}) {
  const log = { asked: [], put: [], laid: [], fills: [], made: [] };
  const makeCanvas = (w, h) => {
    const store = { canvas: null, globalAlpha: 1, globalCompositeOperation: "source-over" };
    const cv = { width: w, height: h };
    log.made.push(cv);
    const g = new Proxy(store, {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "canvas") return cv;
        if (k === "getImageData") return (x, y, a, b) => {
          if (!readable) return null;
          const data = new Uint8ClampedArray(a * b * 4);
          for (let i = 0; i < data.length; i += 4) data.set([grey, grey, grey, alpha], i);
          return { data, width: a, height: b };
        };
        if (k === "putImageData") return (p) => log.put.push(p.data.slice(0, 4));
        if (k === "createImageData") return (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b });
        if (k === "createRadialGradient") return () => ({ addColorStop() {} });
        if (k === "createPattern") return () => "pattern";
        if (k === "drawImage") return (...args) => log.laid.push({ on: cv, alpha: t.globalAlpha, op: t.globalCompositeOperation, args });
        if (k === "fillRect") return () => log.fills.push(String(t.fillStyle));
        return () => {};
      },
      set(t, k, v) { t[k] = v; return true; }
    });
    cv.getContext = () => g;
    return cv;
  };
  const storm = { LOOK: {}, drawCloud(ctx, sh, e, o) { log.asked.push({ w: o.width, h: o.height }); return {}; }, setSheets() {} };
  const cloud = createStormCloud({ makeCanvas, storm });
  const screen = makeCanvas(2560, 1440);
  const draw = (extra = {}) => cloud.draw(screen.getContext(), { key: "s", sx: 1280, sy: 720, R: 2000, Ruu: 424000, zones: stormZones("PolarCap"), heading: 270, t: 1000, skin: "survey", look: "polar", reduced: false, width: 2560, height: 1440, ...extra });
  const onScreen = () => log.laid.filter((d) => d.on === screen);
  return { log, draw, onScreen, forget: (keys) => cloud.forget(new Set(keys)) };
}
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

test("blizzard colours run from a deep cold blue to white, never warm", () => {
  let last = -1;
  for (let v = 0; v <= 255; v += 1) {
    const [r, g, b] = blizzardTone(v);
    assert.ok(b >= g && g >= r, `${v}: ${[r, g, b]}`);
    assert.ok(lum([r, g, b]) >= last, `${v}: not darker than the step below`);
    last = lum([r, g, b]);
  }
  assert.ok(lum(blizzardTone(0)) < 60);
  assert.deepEqual(blizzardTone(255), [255, 255, 255]);
});

test("the cloud's own pixels are recoloured, so its billows stay; its soft edge is left alone", () => {
  const { log, draw } = rig({ grey: 110, alpha: 77 });
  draw();
  assert.equal(log.put.length, 1);
  const [r, g, b, a] = log.put[0];
  assert.ok(b > r, `${[r, g, b]}`);
  assert.equal(a, 77);
});

test("it costs no more than the desert storm: the cloud is drawn once for a storm, then only moved and scaled", () => {
  const { log, draw, onScreen } = rig();
  for (let i = 0; i < 60; i += 1) draw({ t: 1000 + i * 100, sx: 1280 + i * 9, sy: 720 - i * 4, R: 2000 + i * 30, heading: 270 + (i % 2) });
  assert.equal(log.asked.length, 1, "one cloud for sixty frames of drifting, panning and zooming");
  assert.equal(log.put.length, 1, "read back once");
  assert.ok(Math.max(log.asked[0].w, log.asked[0].h) <= BLIZZARD.cloudSide, `${log.asked[0].w}x${log.asked[0].h}`);
  draw({ heading: 300 });
  assert.equal(log.asked.length, 2, "a storm that turns is drawn again");
  assert.ok(onScreen().every((d) => d.alpha === BLIZZARD.alpha), "laid on the map at the blizzard's strength");
});

test("the snow drives sideways: it slides every frame, stands still for reduced motion, and follows the storm east or west", () => {
  const snow = (extra) => { const r = rig(); r.draw(extra); return r.log.laid.filter((d) => d.op === "source-atop").map((d) => d.args.slice(1)); };
  assert.equal(snow({}).length, 2, "two sheets, clipped to the cloud");
  assert.notDeepEqual(snow({ t: 1000 }), snow({ t: 1050 }));
  assert.deepEqual(snow({ t: 1000, reduced: true }), snow({ t: 9000, reduced: true }));
  const step = (heading) => snow({ heading, t: 1020 })[0][0] - snow({ heading, t: 1000 })[0][0];
  assert.ok(step(0) > 0, `east ${step(0)}`);
  assert.ok(step(180) < 0, `west ${step(180)}`);
});

test("a canvas that cannot be read still gets a white-out, and nothing throws", () => {
  const { log, draw, onScreen } = rig({ readable: false });
  draw();
  assert.equal(log.put.length, 0);
  assert.ok(log.fills.includes("rgba(236,244,252,0.920)"), log.fills.join(" "));
  assert.equal(onScreen().length, 1);
});

// where the snow stands, as a part of one tile: what the eye sees as its phase
const phases = (log) => log.laid.filter((d) => d.op === "source-atop").map((d) => { const side = d.args[0].width - BLIZZARD.outSide; return [(d.args[1] + side) / side, (d.args[2] + side) / side]; });

test("zooming or a drifting edge does not throw the snow somewhere else: its phase does not depend on the picture's size", () => {
  const at = (width) => { const r = rig(); r.draw({ t: 600000, width, sx: width / 2 }); return phases(r.log); };
  const a = at(2560), b = at(2572); // the wider side of the screen sizes the picture
  a.forEach(([x, y], i) => {
    assert.ok(Math.abs(x - b[i][0]) < 0.02, `x ${x} ${b[i][0]}`);
    assert.ok(Math.abs(y - b[i][1]) < 0.02, `y ${y} ${b[i][1]}`);
  });
});

test("two storms heading different ways keep their own snow: nothing is remade every frame", () => {
  const { log, draw } = rig();
  const frame = (i) => { draw({ key: "a", heading: 0, t: 1000 + i * 16 }); draw({ key: "b", heading: 180, t: 1000 + i * 16 }); };
  frame(0); frame(1);
  const made = log.made.length;
  for (let i = 2; i < 20; i += 1) frame(i);
  assert.equal(log.made.length, made, "no new canvases after the first frames");
});

test("leaving the storm behind releases the snow's memory", () => {
  const { log, draw, forget } = rig();
  draw();
  const sheets = log.laid.filter((d) => d.op === "source-atop").map((d) => d.args[0]);
  assert.ok(sheets.every((c) => c.width > BLIZZARD.outSide));
  forget([]);
  assert.ok(sheets.every((c) => c.width === 0 && c.height === 0), "sheets released");
});

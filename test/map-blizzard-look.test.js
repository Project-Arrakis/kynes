// The Polar Sink's blizzard in the Survey looks (#414): the cloud's own billows in cold colours, with snow driving through it, at no more
// cost than the desert storm.
import test from "node:test";
import assert from "node:assert/strict";
import { createStormCloud } from "../src/map/web/js/stormCloud.js";
import { BLIZZARD, blizzardTone } from "../src/map/web/js/blizzard.js";
import { stormZones } from "../src/map/web/js/stormZones.js";

// Canvases that record what is done to them. `pixels` is what getImageData gives (a fill of one grey and alpha), or null for a canvas that cannot be read.
function rig({ grey = 160, alpha = 200, readable = true } = {}) {
  const log = { asked: [], moves: [], turns: [], put: [], laid: [], fills: [] };
  const makeCanvas = (w, h) => {
    const store = { canvas: null, globalAlpha: 1, globalCompositeOperation: "source-over" };
    const cv = { width: w, height: h };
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
        if (k === "translate") return (x, y) => log.moves.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
        if (k === "rotate") return (a) => log.turns.push(a);
        if (k === "drawImage") return () => log.laid.push({ on: cv, alpha: t.globalAlpha });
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
  return { log, draw, onScreen };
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

test("it costs no more than the desert storm: a small cloud picture, remade at most every rebuild interval", () => {
  const { log, draw, onScreen } = rig();
  for (let t = 1000; t < 1000 + BLIZZARD.rebuildMs; t += 16) draw({ t });
  assert.equal(log.asked.length, 1, "one cloud for all the frames of an interval");
  assert.ok(Math.max(log.asked[0].w, log.asked[0].h) <= BLIZZARD.cloudSide, `${log.asked[0].w}x${log.asked[0].h}`);
  draw({ t: 1000 + 3 * BLIZZARD.rebuildMs });
  assert.equal(log.asked.length, 2);
  assert.ok(onScreen().every((d) => d.alpha === BLIZZARD.alpha), "laid on the map at the blizzard's strength");
});

test("the snow drives sideways: it moves every frame, stands still for reduced motion, and follows the storm east or west", () => {
  const at = (extra) => { const r = rig(); r.draw(extra); return r.log; };
  assert.notDeepEqual(at({ t: 1000 }).moves, at({ t: 1050 }).moves);
  assert.deepEqual(at({ t: 1000, reduced: true }).moves, at({ t: 9000, reduced: true }).moves);
  const east = at({ heading: 0 }).turns[0], west = at({ heading: 180 }).turns[0];
  assert.ok(Math.cos(east) > 0.9 && Math.cos(west) < -0.9, `${east} ${west}`);
});

test("a canvas that cannot be read still gets a white-out, and nothing throws", () => {
  const { log, draw, onScreen } = rig({ readable: false });
  draw();
  assert.equal(log.put.length, 0);
  assert.ok(log.fills.includes("rgba(236,244,252,0.920)"), log.fills.join(" "));
  assert.equal(onScreen().length, 1);
});

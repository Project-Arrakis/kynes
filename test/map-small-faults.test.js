// Small faults that visitors met. Each part names its issue. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

// The chart on a canvas that only notes what is asked of it.
function chart(t, { items = [], skin = "survey", image = null } = {}) {
  const before = { document: globalThis.document, Path2D: globalThis.Path2D };
  t.after(() => Object.assign(globalThis, before));
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { calls.push([String(name), ...args]); }),
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: makeCanvas, querySelectorAll: () => [] };
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  const bounds = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  const cam = createCamera();
  cam.setBounds(bounds);
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0
  };
  const view = { skin, reduced: true, layers: { counts: true, labels: false, grid: false, picture: false, trails: false, rings: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  return { calls, cam, renderer, view, draw() { calls.length = 0; renderer.draw(0, 0); return calls; } };
}
const rings = (calls) => calls.filter((c) => c[0] === "ellipse").length;

test("#488: the plain chart has no rings in Survey; Thumper keeps its own, and the notice stays", (t) => {
  const survey = chart(t).draw();
  assert.equal(rings(survey), 0);
  assert.ok(survey.some((c) => c[0] === "fillText" && String(c[1]).includes("Map picture not available")));
  assert.equal(rings(chart(t, { skin: "thumper" }).draw()), 12);
});

// #471: the config refused at the start is asked for again.
const refused = (status) => Object.assign(new Error("refused"), status ? { status } : {});
// `answers` are given one a try: an Error is thrown, anything else is the config.
async function start(answers, random = () => 0) {
  const { askAgain } = await import("../src/map/web/js/startConfig.js");
  const seen = { tries: 0, waits: [], said: 0 };
  const load = async () => { const a = answers[Math.min(seen.tries, answers.length - 1)]; seen.tries += 1; if (a instanceof Error) throw a; return a; };
  const done = askAgain(load, { random, wait: async (ms) => { seen.waits.push(ms); }, onWait: () => { seen.said += 1; } });
  return { seen, done };
}

test("#471: a refused config is asked for again after a growing pause, and the page opens when it answers", async () => {
  for (const status of [429, 502, 503, 408, undefined]) { // undefined: no answer at all
    const { seen, done } = await start([refused(status), refused(status), "config"]);
    assert.equal(await done, "config", String(status));
    assert.deepEqual([seen.tries, seen.waits, seen.said], [3, [2000, 5000], 2], String(status));
  }
});

test("#471: a lasting refusal ends after a limit of tries, which reach past the server's one-minute window", async () => {
  const last = refused(429);
  const { seen, done } = await start([last]);
  await assert.rejects(done, (e) => e === last);
  assert.deepEqual([seen.tries, seen.waits], [6, [2000, 5000, 10000, 20000, 40000]]);
  assert.ok(seen.waits.reduce((a, b) => a + b, 0) > 60_000);
});

test("#471: pages refused together do not come back together", async () => {
  const { seen, done } = await start([refused(429), "config"], () => 0.999);
  await done;
  assert.ok(seen.waits[0] > 2900 && seen.waits[0] < 3000, String(seen.waits[0]));
});

test("#471: an answer that asking again cannot change is not asked again", async () => {
  for (const status of [400, 401, 403, 404]) {
    const { seen, done } = await start([refused(status)]);
    await assert.rejects(done);
    assert.deepEqual([seen.tries, seen.waits], [1, []], String(status));
  }
});

test("#471: the page says that it is trying again, and says it is connecting once the config is in", () => {
  const main = read("src/map/web/js/main.js");
  assert.match(main, /await askAgain\(\(\) => store\.loadConfig\(\), \{ onWait: \(\) => \{ \$\("status"\)\.textContent = "The table is not lit yet\. Trying again\."; \} \}\);\s*\$\("status"\)\.textContent = "Connecting";/);
  assert.match(main, /"The table could not be lit\. Try again shortly\."/);
});

// Small faults that visitors met. Each part names its issue. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { fiefItem, FIEF_KIND } from "../src/map/web/js/fiefs.js";
import { PLATES } from "../src/map/web/js/icons.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

// The chart on a canvas that only notes what is asked of it.
function chart(t, { items = [], skin = "survey", image = null } = {}) {
  const before = { document: globalThis.document, Path2D: globalThis.Path2D, Image: globalThis.Image };
  t.after(() => Object.assign(globalThis, before));
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { calls.push([String(name), ...args]); }),
    set: (_, name, value) => { props[name] = value; if (name === "globalAlpha") calls.push([name, value]); return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: makeCanvas, querySelectorAll: () => [] };
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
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
const refused = (status) => Object.assign(new Error("refused"), status ? { status } : { unanswered: true });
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

test("#471: a fault that is not the request's ends at once", async () => {
  for (const fault of [new SyntaxError("not JSON"), new TypeError("a fault of our own")]) {
    const { seen, done } = await start([fault, "config"]);
    await assert.rejects(done, (e) => e === fault);
    assert.deepEqual([seen.tries, seen.waits], [1, []], fault.name);
  }
});

test("#471: a request that failed or timed out is told apart from an answer that cannot be read", async () => {
  const { createStore } = await import("../src/map/web/js/store.js");
  const failure = (fetchImpl) => createStore({ fetchImpl }).loadConfig().then(() => assert.fail("it answered"), (e) => e);
  const answer = (body) => async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw body; } });
  for (const error of [new TypeError("Failed to fetch"), new DOMException("timed out", "TimeoutError")]) {
    assert.equal((await failure(async () => { throw error; })).unanswered, true, error.name);
  }
  assert.equal((await failure(answer(new TypeError("the connection broke in the answer")))).unanswered, true);
  assert.equal((await failure(answer(new SyntaxError("not JSON")))).unanswered, undefined);
});

test("#471: the page says that it is trying again, and says it is connecting once the config is in", () => {
  const main = read("src/map/web/js/main.js");
  assert.match(main, /await askAgain\(\(\) => store\.loadConfig\(\), \{ onWait: \(\) => \{ \$\("status"\)\.textContent = "The map can't be loaded right now\. Trying again\."; \} \}\);\s*\$\("status"\)\.textContent = "Connecting";/);
  assert.match(main, /"The map can't be loaded\. Reload the page in a few minutes\."/);
});

// #457: sub-fiefs close together are one marker; on the spot of a marker of another kind it is moved aside from its place.
const fief = (id, x, y) => fiefItem({ id, name: `Example Hold ${id}`, x, y });
const camp = (id, x, y) => ({ uid: id, kk: "enemy-enemycamp", cat: "enemy", group: "enemy", title: "Enemy Camp", kindLabel: "Enemy Camp", x, y });
const FIEFS = [fief("1", 1000, 2000), fief("2", 3000, 2000)];
// The fief marker as drawn (where its pointer ends), its true place, and whether a line runs from the place to that end.
function pointer(t, items, hoverKind = null) {
  const c = chart(t, { items });
  c.view.hoverKind = hoverKind;
  c.cam.zoom = c.cam.fitZoom * 2; c.cam.fitted = false; [c.cam.cx, c.cam.cy] = [2000, 3000];
  const calls = c.draw();
  const mark = c.renderer.stops().find((s) => s.kk === FIEF_KIND);
  assert.equal(mark.cluster, true, "the two sub-fiefs are one marker at this zoom");
  const [, , left, top, size] = calls.find((a) => a[0] === "drawImage" && a.length === 6 && a[4] === a[5] && Math.abs(a[2] + a[4] / 2 - mark.sx) < 0.01 && Math.abs(a[3] + a[4] / 2 - mark.sy) < 0.01);
  const { fit, tip } = PLATES[FIEF_KIND];
  const end = [left + size / 2, top + size * ((fit[1] + tip * fit[2]) / 64)];
  const place = c.cam.toScreen(mark.x, mark.y);
  const near = (a, p) => Math.abs(a[1] - p[0]) < 0.01 && Math.abs(a[2] - p[1]) < 0.01;
  const led = calls.some((a, i) => a[0] === "moveTo" && near(a, place) && calls[i + 1]?.[0] === "lineTo" && near(calls[i + 1], end));
  const line = calls.findIndex((a, i) => a[0] === "moveTo" && near(a, place) && calls[i + 1]?.[0] === "lineTo");
  const alpha = calls.slice(0, line).findLast((a) => a[0] === "globalAlpha")?.[1];
  return { off: Math.hypot(end[0] - place[0], end[1] - place[1]), led, alpha };
}

test("#457: a sub-fief pointer that gives way to a marker is tied to its place by a line", (t) => {
  const fanned = pointer(t, [...FIEFS, camp("c1", 1000, 2000), camp("c2", 3000, 2000)]);
  assert.ok(fanned.off > 5, `the marker is moved aside (${fanned.off} px)`);
  assert.equal(fanned.led, true);
});

test("#513: the line of a pointer is as faint as the pointer while another row is pointed at", (t) => {
  const items = [...FIEFS, camp("c1", 1000, 2000), camp("c2", 3000, 2000)];
  assert.deepEqual([pointer(t, items).alpha, pointer(t, items, "enemy-enemycamp").alpha], [1, 0.16]);
});

test("#457: a sub-fief pointer that stands on its place has no line", (t) => {
  const alone = pointer(t, FIEFS);
  assert.ok(alone.off < 0.01, String(alone.off));
  assert.equal(alone.led, false);
});

const css = () => read("src/map/web/map.css");
const phoneCss = () => css().split("@media (max-width: 900px), (max-width: 56.25em) {")[1];

test("#420: on a narrow window each row of the top bar holds its 44 px buttons, and the bar holds two such rows", () => {
  // the buttons are 44 px whatever the text size; a row sized in rem alone is 38.5 px at the default size, and the rows then run into each other
  assert.match(phoneCss(), /\.bar \{[^}]*grid-template-rows: minmax\(max\(2\.75rem, 44px\), 1fr\) minmax\(max\(2\.75rem, 44px\), 1fr\);/);
  assert.match(phoneCss(), /:root \{ --bar-h: max\(6\.25rem, 101px\); /); // 2 x 44, a 4 px gap, 8 px of padding and the 1 px rule
});

// ---- #421: two texts of light Survey ---------------------------------------------------------------------------------
const ruleOf = (selector) => css().split("\n").find((l) => l.startsWith(`${selector} {`)) || "";
const survey = (name) => [...css().split("\n.skin-survey {")[1].split("\n}")[0].matchAll(/(--[a-z0-9-]+): (#[0-9a-f]{6})/g)].find((m) => m[1] === name)[2];
const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test("#421: the style's name on the open Map style button is not faded, so it keeps 4.5:1", () => {
  assert.match(ruleOf('.look-btn[aria-expanded="true"] .look-btn-now'), /opacity: 1;/);
  assert.ok(contrast(survey("--accent-ink"), survey("--accent")) >= 4.5);
});

test("#421: a place under the pointer in a details card is 4.5:1 on light Survey's sheet, and the dark look keeps its colour", () => {
  const ink = /color: (#[0-9a-f]{6});/.exec(ruleOf(".skin-survey .dossier li button:hover"))?.[1];
  assert.ok(ink, "light Survey has its own colour for it");
  assert.ok(contrast(ink, survey("--solid")) >= 4.5);
  assert.match(css(), /^[^\n]*\.skin-survey\.lk-dark \.dossier li button:hover[^\n]*\{ color: var\(--accent\); \}/m);
});

const html = () => read("src/map/web/index.html");

test("#423: the Help text is a named region that takes the keyboard, so it can be scrolled", () => {
  assert.match(html(), /<div class="dlg-body" tabindex="0" role="region" aria-labelledby="help-title">/);
});

test("#424: the zoom card, the status bar and the Map style panel are landmarks", () => {
  assert.match(html(), /<div class="look" id="look" role="region" aria-label="Map style" hidden>/);
  // the zoom card stays the group "Zoom" and the status bar a plain element (#154): one landmark goes round both
  assert.match(html(), /<section aria-label="Zoom and status">\n<div class="maptools" id="maptools" role="group" aria-label="Zoom">[\s\S]*?<div class="strip" id="strip">[\s\S]*?\n<\/div>\n<\/section>\n/);
});

test("#424: the card's headings step from the page's h1 by one level", () => {
  const panels = read("src/map/web/js/panels.js");
  assert.match(panels, /h\("h3", \{ "aria-level": "2" \}, item\.title\)/); // on a phone no level 2 stands before the card's title
  assert.equal([...panels.matchAll(/h\("h4", \{ "aria-level": "3" \}, "(Within 1 km|Nearest destinations)"\)/g)].length, 2);
});

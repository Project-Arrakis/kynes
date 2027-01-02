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

// Sub-fiefs close together are one marker (#457), which stands on one of them.
const fief = (id, x, y) => fiefItem({ id, name: `Example Hold ${id}`, x, y });
const camp = (id, x, y) => ({ uid: id, kk: "enemy-enemycamp", cat: "enemy", group: "enemy", title: "Enemy Camp", kindLabel: "Enemy Camp", x, y });
const FIEFS = [fief("1", 1000, 2000), fief("2", 3000, 2000)];
// How far the end of the fief marker's pointer is from its place, as drawn.
function pointer(t, items) {
  const c = chart(t, { items });
  c.cam.zoom = c.cam.fitZoom * 2; c.cam.fitted = false; [c.cam.cx, c.cam.cy] = [2000, 3000];
  const calls = c.draw();
  const mark = c.renderer.stops().find((s) => s.kk === FIEF_KIND);
  assert.equal(mark.cluster, true, "the two sub-fiefs are one marker at this zoom");
  const [, , left, top, size] = calls.find((a) => a[0] === "drawImage" && a.length === 6 && a[4] === a[5] && Math.abs(a[2] + a[4] / 2 - mark.sx) < 0.01 && Math.abs(a[3] + a[4] / 2 - mark.sy) < 0.01);
  const { fit, tip } = PLATES[FIEF_KIND];
  const end = [left + size / 2, top + size * ((fit[1] + tip * fit[2]) / 64)];
  const place = c.cam.toScreen(mark.x, mark.y);
  return { off: Math.hypot(end[0] - place[0], end[1] - place[1]) };
}

test("#513: a sub-fief pointer stands on its place, also where a marker of another kind is: that one gives way", (t) => {
  for (const items of [FIEFS, [...FIEFS, camp("c1", 1000, 2000), camp("c2", 3000, 2000)]]) assert.ok(pointer(t, items).off < 0.01);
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

// ---- #532: every colour a control takes under the pointer, on focus or when pressed is readable in all four looks ---------------
const LOOK_BLOCKS = { survey: [".skin-survey"], "survey-dark": [".skin-survey", ".skin-survey.lk-dark"], thumper: [".skin-thumper"], "thumper-light": [".skin-thumper", ".skin-thumper.lk-light"] };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const colourOf = (v) => (v.startsWith("#") ? { c: rgb(v), a: 1 } : (([r, g, b, a]) => ({ c: [r, g, b], a }))(v.match(/[\d.]+/g).map(Number)));
const laid = (top, under) => top.c.map((v, i) => v * top.a + under[i] * (1 - top.a));
const cssRules = () => [...css().replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1].trim().split(/\s*,\s*/), body: m[2] }));
const varsOf = (look) => Object.fromEntries(LOOK_BLOCKS[look].flatMap((sel) => [...cssRules().find((r) => r.selectors.length === 1 && r.selectors[0] === sel).body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])));
const surfacesOf = (vars) => {
  const bg = rgb(vars["--bg"]);
  const s = { card: laid(colourOf(vars["--card"]), bg), solid: rgb(vars["--solid"]), "solid-2": rgb(vars["--solid-2"]), accent: rgb(vars["--accent"]) };
  const input = laid(colourOf(vars["--card-2"]), s.card);
  return { ...s, "chip on card": laid(colourOf(vars["--chip"]), s.card), "chip on solid": laid(colourOf(vars["--chip"]), s.solid), "chip on input": laid(colourOf(vars["--chip"]), input) };
};
// Every rule that gives a control a colour of its own in one of these states, with what the control lies on. A new such rule fails until it is here.
const STATE_CONTROLS = {
  ".home:hover": ["solid", "solid-2"],
  ".q-clear:hover": ["chip on input"],
  ".dossier .close:hover": ["chip on card", "chip on solid"],
  ".fiefs .close:hover": ["chip on card", "chip on solid"],
  ".dossier li button:hover": ["card", "solid"],
  ".presc-list li.go:hover": ["card", "solid"],
  ".maptools button:hover": ["chip on card", "chip on solid"],
  "button.info:hover": ["card", "solid"],
  'button.info[aria-expanded="true"]': ["card", "solid"],
  '.map-btn[aria-expanded="true"]': ["accent"],
  '.look-btn[aria-expanded="true"]': ["accent"],
  '.look-opt[aria-pressed="true"]': ["accent"],
  '.mobile-nav button[aria-expanded="true"]': ["accent"]
};
const STATE = /:hover|:focus|:active|\[aria-(pressed|expanded|current|selected|checked)="true"\]/;
const LOOK_PREFIX = /^\.skin-(survey|thumper)(\.lk-(dark|light))?\s+/;

test("#532: a control's colour under the pointer, on focus or pressed is 4.5:1 in all four looks", () => {
  const stateful = cssRules().filter((r) => /(^|;)\s*color:/.test(r.body));
  const found = new Set(stateful.flatMap((r) => r.selectors).filter((s) => STATE.test(s)).map((s) => s.replace(LOOK_PREFIX, "")));
  assert.deepEqual([...found].sort(), Object.keys(STATE_CONTROLS).sort(), "every such rule is judged");
  const low = [];
  for (const look of Object.keys(LOOK_BLOCKS)) {
    const vars = varsOf(look);
    const surfaces = surfacesOf(vars);
    for (const [control, on] of Object.entries(STATE_CONTROLS)) {
      let value = null; let rank = -1;
      for (const r of stateful) for (const sel of r.selectors) {
        const prefix = LOOK_PREFIX.exec(sel)?.[0].trim() ?? "";
        if (sel.replace(LOOK_PREFIX, "") !== control || (prefix && !LOOK_BLOCKS[look].includes(prefix))) continue;
        const at = prefix ? LOOK_BLOCKS[look].indexOf(prefix) + 1 : 0;
        if (at >= rank) { rank = at; value = /(?:^|;)\s*color:\s*([^;]+)/.exec(r.body)[1].trim(); }
      }
      const ink = colourOf(value.startsWith("var(") ? vars[value.slice(4, -1)] : value).c;
      // a sign alone (the crosses that close and clear) needs 3:1; in the light looks they take the readable colour too
      const sign = /close|q-clear/.test(control) && (look === "thumper" || look === "survey-dark");
      for (const name of on) {
        const got = contrast(hexOf(ink), hexOf(surfaces[name]));
        if (got < (sign ? 3 : 4.5)) low.push(`${look} ${control} on ${name}: ${got.toFixed(2)}`);
      }
    }
    // the focus ring is a line, not text: 3:1 against what it lies on
    for (const name of ["card", "solid", "solid-2"]) if (contrast(hexOf(surfaces.accent), hexOf(surfaces[name])) < 3) low.push(`${look} focus ring on ${name}`);
  }
  assert.deepEqual(low, []);
});

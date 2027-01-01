// The Deep Desert grid matches the reference map's grid (#130): thin lines, each square named in its top left corner in plain text, the square
// under the pointer only in the readout, and nothing the grid draws takes part in hover, click or touch (#129).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { SECTOR_GRID } from "../src/map/web/js/place.js";
import { nameSize, sectorLines, sectorNames } from "../src/map/web/js/gridLabels.js";

const web = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8");
const G = SECTOR_GRID;
const BOUNDS = { minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 };
const W = 1200; const H = 900;

// A camera by hand: the whole grid fitted into a window, world +Y down the page.
const fitted = (zoomBy = 1, centre = [G.x0 + (G.cellX * G.divisions) / 2, G.yTop - (G.cellY * G.divisions) / 2]) => {
  const fit = Math.min(W / (G.cellX * G.divisions), H / (G.cellY * G.divisions));
  const zoom = fit * zoomBy;
  return { zoom, toScreen: (x, y) => [(x - centre[0]) * zoom + W / 2, (y - centre[1]) * zoom + H / 2] };
};
const squareCentre = (r, c) => [G.x0 + (c + 0.5) * G.cellX, G.yTop - (r + 0.5) * G.cellY];

test("names: every square is named letter then number, A the bottom row, at its top left corner, in reading order from the top row", () => {
  const c = fitted();
  const names = sectorNames({ grid: G, toScreen: c.toScreen, w: W, h: H });
  assert.equal(names.length, 81, "the whole map in view: all 81 squares are named");
  assert.equal(new Set(names.map((n) => n.text)).size, 81);
  const byText = Object.fromEntries(names.map((n) => [n.text, n]));
  const [l, t] = c.toScreen(G.x0, G.yTop - 9 * G.cellY); // I1's top left corner
  assert.ok(byText.I1.x >= l && byText.I1.x < l + 30 && byText.I1.y >= t && byText.I1.y < t + 30, "I1 sits just inside its top left corner");
  assert.ok(byText.A1.y > byText.I1.y, "A is the bottom row");
  assert.ok(byText.A9.x > byText.A1.x, "9 is the right-hand column");
  for (const n of names) assert.ok(n.size >= 11 && n.size <= 30, `${n.text} is ${n.size}px`);
});

test("names: a square out of the window has no name, and the size follows the square (11 px floor, 30 px top, as the reference map)", () => {
  const c = fitted(6, squareCentre(4, 3)); // zoomed in on E4
  const names = sectorNames({ grid: G, toScreen: c.toScreen, w: W, h: H });
  assert.ok(names.length > 0 && names.length < 81);
  assert.ok(names.some((n) => n.text === "E4") && !names.some((n) => n.text === "A1"));
  const cellPx = G.cellX * c.zoom;
  assert.equal(nameSize(cellPx), Math.max(11, Math.min(30, cellPx * 0.11)));
  assert.equal(nameSize(20), 11, "a tiny square: the text floor");
  assert.equal(nameSize(100000), 30, "a huge square: the top size");
});

test("lines: ten vertical and ten horizontal lines, one weight, edge to edge of the grid", () => {
  const c = fitted();
  const segs = sectorLines({ grid: G, toScreen: c.toScreen });
  const vertical = segs.filter(([x1, , x2]) => x1 === x2); const horizontal = segs.filter(([, y1, , y2]) => y1 === y2);
  assert.equal(vertical.length, 10); assert.equal(horizontal.length, 10);
  assert.equal(segs.length, 20, "no heavier block lines: nothing else");
  const [left, top] = c.toScreen(G.x0, G.yTop - 9 * G.cellY); const [right, bottom] = c.toScreen(G.x0 + 9 * G.cellX, G.yTop);
  for (const [x1, y1, x2, y2] of vertical) assert.ok(y1 === top && y2 === bottom && x1 >= left && x1 <= right);
  for (const [x1, y1, x2, y2] of horizontal) assert.ok(x1 === left && x2 === right && y1 >= top && y1 <= bottom);
});

test("page: the ruler strip, the name chips, the marked square and the hover chip are gone, and no pointer state is kept for the grid", () => {
  assert.equal(existsSync(new URL("../src/map/web/js/gridRulers.js", import.meta.url)), false, "gridRulers.js is removed");
  const r = web("js/render.js");
  for (const gone of [/drawGridNames/, /hoverTab\(/, /rulerTabs\(/, /squareNameTabs\(/, /squareBox\(/, /gridPoint/, /gridRulers/, /occupied/]) assert.doesNotMatch(r, gone, String(gone));
  const m = web("js/main.js");
  for (const gone of [/gridPoint/, /RULER_STRIP/, /rulerStrip/, /gridRulers/]) assert.doesNotMatch(m, gone, String(gone));
  assert.match(r, /sectorLines\(/); assert.match(r, /sectorNames\(/, "the grid is drawn from the pure geometry");
});

test("page: the grid is drawn before the marks, so nothing it draws lies above a marker", () => {
  const r = web("js/render.js");
  const grid = r.indexOf("drawSectorGrid(S);");
  const marks = r.indexOf("drawStatic(S, perf, storms, reduced);");
  assert.ok(grid > 0 && marks > grid, "drawSectorGrid runs before drawStatic");
  assert.doesNotMatch(r.slice(marks, r.indexOf("const notice = chartNotice")), /drawSectorGrid|sectorNames/, "and not again after the marks");
});

// ---- hover, click and touch pick a marker first, wherever the grid is (#129) ---------------------------------------------------------
function fakeBrowser() {
  const calls = []; const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  return { calls, canvas: makeCanvas() };
}
function chart(items, { z, centre, skin = "thumper", grid = true, pointer = null }) {
  const { calls, canvas } = fakeBrowser();
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  cam.resize(W, H, { l: 0, t: 0, r: 0, b: 0 });
  const store = {
    s: { config: {}, mapDef: { key: "DeepDesert", label: "The Deep Desert", bounds: BOUNDS, grid: true, image: "dd.png" }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => Date.now()
  };
  const view = { skin, reduced: true, layers: { counts: false, labels: false, grid, picture: true, trails: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  if (pointer) view.gridPoint = pointer; // the field the page used to keep for the marked square; ignored once the grid has no marked square
  const renderer = createRenderer({ canvas, cam, store, view, onNeedFrame() {} });
  renderer.resize(W, H, 1, { l: 0, t: 0, r: 0, b: 0 });
  cam.zoom = cam.fitZoom * z; cam.fitted = false; [cam.cx, cam.cy] = centre;
  renderer.draw(0, Date.now());
  return { renderer, cam, calls };
}
const marker = (uid, kk, x, y) => ({ uid, kk, kindLabel: kk, cat: kk.startsWith("poi") ? "cave" : "ore", group: kk.startsWith("poi") ? "poi" : "resource", title: uid, x, y });

test("hover (#129): a marker inside a grid square is picked at every zoom, the nearest of two close markers wins, and a marker under a square's name is still picked", () => {
  const [ex, ey] = squareCentre(4, 3); // E4
  const cornerX = G.x0 + 3 * G.cellX + 2000; const cornerY = G.yTop - 5 * G.cellY + 2000; // just inside E4's top left corner, where its name is drawn
  const items = [marker("a", "res-azurite", ex, ey), marker("b", "res-basalt", ex + 4000, ey), marker("corner", "poi-cave", cornerX, cornerY)];
  for (const z of [1, 3, 8]) {
    const { renderer, cam } = chart(items, { z, centre: [ex, ey] });
    // where it is drawn: of two that would cover one another, one gives way by half a picture at the most (#513)
    const at = (it) => { const s = renderer.stops().find((m) => m.item?.uid === it.uid); return s ? [s.sx, s.sy] : cam.toScreen(it.x, it.y); };
    for (const it of items) {
      const [sx, sy] = at(it);
      if (sx < 0 || sy < 0 || sx > W || sy > H) continue;
      const hit = renderer.pick(sx, sy, 5);
      assert.ok(hit, `z${z}: ${it.uid} is hit where it is drawn`);
      const got = hit.cluster ? null : hit.item.uid;
      if (!hit.cluster) assert.equal(got, it.uid, `z${z}: the pointer on ${it.uid} picks ${it.uid}, not a grid square`);
    }
  }
  const z8 = chart(items, { z: 8, centre: [ex, ey] });
  const [ax, ay] = z8.cam.toScreen(items[0].x, items[0].y); const [bx, by] = z8.cam.toScreen(items[1].x, items[1].y);
  assert.ok(Math.hypot(ax - bx, ay - by) > 6, "the two are apart on screen at this zoom");
  assert.equal(z8.renderer.pick(ax + (bx - ax) * 0.25, ay + (by - ay) * 0.25, 5).item.uid, "a", "nearer to a: a");
  assert.equal(z8.renderer.pick(ax + (bx - ax) * 0.75, ay + (by - ay) * 0.75, 5).item.uid, "b", "nearer to b: b");
});

test("touch and click (#129): a finger's wider reach also finds the marker inside a grid square, and a pointer well away from every marker finds nothing, not a square", () => {
  const [ex, ey] = squareCentre(2, 6); // C7
  const items = [marker("m", "res-azurite", ex, ey)];
  const { renderer, cam } = chart(items, { z: 3, centre: [ex, ey] });
  const [sx, sy] = cam.toScreen(ex, ey);
  const hit = renderer.pick(sx + 14, sy, 13);
  assert.equal(hit?.item?.uid, "m", "a tap 14 px off still picks it (touch slack)");
  assert.equal(renderer.pick(sx + 200, sy + 200, 5), null, "empty ground inside a grid square picks nothing");
  assert.equal(renderer.pick(sx + 200, sy + 200, 13), null);
});

test("drawing (#129): nothing is drawn above the last marker while the pointer is over a grid square: no chip, tint, bracket or ruler", () => {
  const [ex, ey] = squareCentre(4, 3);
  const items = [marker("a", "res-azurite", ex, ey), marker("b", "res-basalt", ex + 60000, ey + 40000)];
  for (const z of [1, 3, 8]) {
    const [sx, sy] = fitted(z).toScreen(ex, ey);
    const { calls } = chart(items, { z, centre: [ex, ey], pointer: { x: sx, y: sy } });
    const markerDraw = (c) => c[0] === "drawImage" && typeof c[4] === "number" && c[4] === c[5] && c[1] && c[1].naturalWidth === undefined;
    const last = calls.map(markerDraw).lastIndexOf(true);
    assert.ok(last > 0, `z${z}: markers were drawn`);
    const above = calls.slice(last + 1).filter((c) => ["fillRect", "strokeRect", "fillText"].includes(c[0]));
    assert.deepEqual(above, [], `z${z}: nothing above the markers`);
  }
});

test("skins: the accent chip's ink still reads at 4.5:1 on the accent in every skin (other controls use the pair)", async () => {
  const { SKINS } = await import("../src/map/web/js/render.js");
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, S] of Object.entries(SKINS)) assert.ok(ratio(S.accentInk, S.accent) >= 4.5, `${name}: ${ratio(S.accentInk, S.accent).toFixed(2)}:1`);
});

test("reference values: the grid is drawn with the reference map's own numbers (font, outline, colours, offsets, line weight); the only decided difference is the line colour on light skins", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../src/map/web/js/${f}`, import.meta.url), "utf8");
  const render = read("render.js").replace(/\r\n/g, "\n");
  const labels = read("gridLabels.js").replace(/\r\n/g, "\n");
  const draw = /function drawSectorGrid\(S\) \{([\s\S]*?)\n  \}\n/.exec(render)[1];
  assert.match(draw, /ctx\.lineWidth = 1; ctx\.strokeStyle = S\.gridEdge;/, "lines: 1 px");
  assert.match(draw, /ctx\.lineJoin = "round"; ctx\.lineWidth = 3;/, "outline: 3 px, round join");
  assert.match(draw, /ctx\.font = `bold \$\{n\.size\.toFixed\(1\)\}px system-ui, sans-serif`;/, "font: bold system-ui, sans-serif, one decimal");
  assert.match(draw, /ctx\.strokeStyle = "rgba\(40, 28, 10, 0\.85\)"; ctx\.strokeText/, "outline colour");
  assert.match(draw, /ctx\.fillStyle = "#f2dc9a"; ctx\.fillText/, "fill colour");
  assert.match(draw, /ctx\.textAlign = "left"; ctx\.textBaseline = "top";/, "anchor: top left");
  assert.match(labels, /x: px \+ size \* 0\.3, y: py \+ size \* 0\.25/, "offset 0.3 and 0.25 of the size");
  assert.match(labels, /NAME_PER_CELL = 0\.11/); assert.match(labels, /NAME_MAX_PX = 30/); assert.match(labels, /NAME_MIN_PX = 11/);
  assert.match(render, /gridEdge: "rgba\(255,255,255,\.59\)"/, "dark skins: white at 0.59");
  assert.equal([...render.matchAll(/gridEdge: "rgba\(255,255,255,\.59\)"/g)].length, 2, "Survey Dark and Thumper");
  assert.match(render, /gridEdge: "rgba\(58,42,20,\.59\)"/, "Survey (light): a dark line at the same 0.59");
  assert.match(render, /gridEdge: "rgba\(10,107,73,\.59\)"/, "Thumper Light: a dark line at the same 0.59");
});

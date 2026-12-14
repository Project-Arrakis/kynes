// The grid square names (issue 50): rulers A-I down the left and 1-9 along the top, always; the square under the pointer is
// marked with brackets and an accent chip; every square carries its own name only at high zoom. All drawn above the markers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAMES_AT_PX, RULER_STRIP, TAB, freeArea, hoverTab, rowLetter, rulerTabs, squareAt, squareNameTabs } from "../src/map/web/js/gridRulers.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { SECTOR_GRID } from "../src/map/web/js/place.js";
import { SKINS } from "../src/map/web/js/render.js";

const src = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8");
const G = SECTOR_GRID;
const W = G.cellX * G.divisions; const H = G.cellY * G.divisions;
const gridCentre = [G.x0 + W / 2, G.yTop - H / 2];
// A camera by hand: world +Y is down the page; `area` is the free area, the strip lies above and left of it.
const cam = (zoom, centre = gridCentre, area = { l: 360, t: 90, r: 1420, b: 820 }) => ({
  zoom, area,
  toScreen: (x, y) => [(x - centre[0]) * zoom + (area.l + area.r) / 2, (y - centre[1]) * zoom + (area.t + area.b) / 2]
});
const fit = () => cam(Math.min((1060) / W, (730) / H));
const rect = (t) => ({ l: t.x - TAB / 2, r: t.x + TAB / 2, t: t.y - TAB / 2, b: t.y + TAB / 2 });
const overlap = (a, b) => !(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t);

test("rulers: at the whole map there are nine column tabs 1 to 9 left to right and nine row tabs I to A top to bottom, in the strip outside the free area", () => {
  const c = fit();
  const { cols, rows } = rulerTabs({ grid: G, toScreen: c.toScreen, area: c.area });
  assert.deepEqual(cols.map((t) => t.text), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  assert.deepEqual(rows.map((t) => t.text), ["I", "H", "G", "F", "E", "D", "C", "B", "A"], "I is the top row, A the bottom row");
  for (const t of cols) assert.equal(t.y, c.area.t - RULER_STRIP / 2, "column tabs ride the strip above the map");
  const mapLeft = c.toScreen(G.x0, 0)[0];
  assert.ok(mapLeft > c.area.l + 100, "the whole map is narrower than the free area here, so the map does not touch the strip");
  for (const t of rows) assert.equal(t.x, mapLeft - 3 - TAB / 2, "row tabs hug the map's left edge when the map stops short of the strip");
  assert.ok(cols.every((t, i) => i === 0 || t.x > cols[i - 1].x) && rows.every((t, i) => i === 0 || t.y > rows[i - 1].y));
  const all = [...cols, ...rows].map(rect);
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) assert.ok(!overlap(all[i], all[j]), `tabs ${i} and ${j} overlap`);
  assert.equal(rowLetter(0), "A");
});

test("rulers: zoomed in, the tabs of the squares in view stay pinned to the strip, never under the Atlas, and a tab is centred on the visible part of its square", () => {
  const c = cam(Math.min(1060 / W, 730 / H) * 6, [G.x0 + G.cellX * 4.5, G.yTop - G.cellY * 4.5]);
  const { cols, rows } = rulerTabs({ grid: G, toScreen: c.toScreen, area: c.area });
  assert.ok(cols.length > 0 && cols.length < 9 && rows.length > 0 && rows.length < 9, "only the squares in view have a tab");
  for (const t of cols) { assert.ok(t.x - TAB / 2 >= c.area.l && t.x + TAB / 2 <= c.area.r, `column ${t.text} sits inside the free width`); assert.equal(t.y, c.area.t - RULER_STRIP / 2); }
  for (const t of rows) { assert.ok(t.y - TAB / 2 >= c.area.t && t.y + TAB / 2 <= c.area.b, `row ${t.text} sits inside the free height`); assert.equal(t.x, c.area.l - RULER_STRIP / 2); }
  assert.ok(cols.some((t) => t.text === "5") && rows.some((t) => t.text === "E"), "the centre square's tabs are there");
  const all = [...cols, ...rows].map(rect);
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) assert.ok(!overlap(all[i], all[j]), "no overlap");
});

test("rulers: a square whose visible sliver is narrower than a tab has no tab, and a square wholly out of view has none", () => {
  const z = Math.min(1060 / W, 730 / H) * 6;
  const cellPx = G.cellX * z;
  // put column 3 (index 2) so that only 8 px of it show at the left edge of the free area
  const c0 = cam(z, gridCentre);
  const [x3r] = c0.toScreen(G.x0 + 3 * G.cellX, 0);
  const shift = (c0.area.l + 8) - x3r; // move the world right by `shift` px: column 3's right edge lands 8 px inside the area
  const c = cam(z, [gridCentre[0] - shift / z, gridCentre[1]]);
  const texts = rulerTabs({ grid: G, toScreen: c.toScreen, area: c.area }).cols.map((t) => t.text);
  assert.ok(!texts.includes("3"), "an 8 px sliver is no place for a tab: " + texts);
  assert.ok(texts.includes("4"));
  assert.ok(!texts.includes("1") && !texts.includes("9"), "squares out of view have none; a square is " + cellPx.toFixed(0) + " px wide");
});

test("hover: the square under a world point is named; outside the grid there is none; its chip is clamped into the free area and sits above everything", () => {
  assert.deepEqual(squareAt(G, G.x0 + G.cellX * 3.5, G.yTop - G.cellY * 5.5), { r: 5, c: 3, name: "F4" });
  assert.equal(squareAt(G, G.x0 - 1, G.yTop - 10), null);
  assert.equal(squareAt(G, G.x0 + 10, G.yTop + 10), null);
  assert.equal(squareAt(G, G.x0 + 10, G.yTop - 10).name, "A1");
  const c = fit();
  const sq = squareAt(G, G.x0 + G.cellX * 0.5, G.yTop - G.cellY * 0.5); // A1: bottom left
  const tab = hoverTab({ grid: G, toScreen: c.toScreen, area: c.area, sq });
  assert.equal(tab.text, "A1");
  assert.ok(tab.x - tab.w / 2 >= c.area.l && tab.y - TAB / 2 >= c.area.t && tab.y + TAB / 2 <= c.area.b);
  assert.ok(tab.w >= 30, "wide enough for two characters at 12px");
  // zoomed so that the square's corner is far out of view: the chip rides the visible corner
  const z = cam(Math.min(1060 / W, 730 / H) * 6, [G.x0 + G.cellX * 0.9, G.yTop - G.cellY * 0.9]);
  const t2 = hoverTab({ grid: G, toScreen: z.toScreen, area: z.area, sq });
  assert.ok(t2.x - t2.w / 2 >= z.area.l && t2.y - TAB / 2 >= z.area.t, "never under the Atlas or above the free area");
  assert.equal(hoverTab({ grid: G, toScreen: c.toScreen, area: c.area, sq: null }), null);
});

test("square names: only when a square is wide enough to hold its name apart from its neighbours; then one per visible square, in the visible top left corner", () => {
  const c = fit();
  assert.deepEqual(squareNameTabs({ grid: G, toScreen: c.toScreen, area: c.area }), [], "not at the whole map");
  const z = cam(NAMES_AT_PX / G.cellX + 1e-9, gridCentre);
  const tabs = squareNameTabs({ grid: G, toScreen: z.toScreen, area: z.area });
  assert.ok(tabs.length > 0 && tabs.length <= 81);
  for (const t of tabs) assert.ok(t.x - t.w / 2 >= z.area.l && t.x + t.w / 2 <= z.area.r && t.y - TAB / 2 >= z.area.t && t.y + TAB / 2 <= z.area.b, t.text + " is inside the free area");
  assert.ok(tabs.some((t) => t.text === "E5") && new Set(tabs.map((t) => t.text)).size === tabs.length);
  const under = cam((NAMES_AT_PX - 1) / G.cellX, gridCentre);
  assert.deepEqual(squareNameTabs({ grid: G, toScreen: under.toScreen, area: under.area }), [], "just under the threshold: none");
  assert.ok(NAMES_AT_PX >= 90, "the threshold keeps the names clear of the rulers' own");
});

test("skins: the accent chip's ink reads at 4.5:1 on the accent in both instruments, and the ruler tabs keep the chip colours", () => {
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, S] of Object.entries(SKINS)) {
    assert.match(S.accentInk, /^#[0-9a-f]{6}$/i, `${name}: accentInk`);
    assert.ok(ratio(S.accentInk, S.accent) >= 4.5, `${name}: ${ratio(S.accentInk, S.accent).toFixed(2)}:1`);
  }
});

test("page: the rulers and the hover chip are drawn above the marks and their names; the square chips are gone from the grid; the strip is in the free area; text is 12px", () => {
  const r = src("js/render.js");
  assert.doesNotMatch(r, /function cellChips\(/, "no chip in every square any more");
  assert.doesNotMatch(r, /cellChips\(S\)/);
  assert.match(r, /drawPlates\(S, chips\);\n    drawGridNames\(S, occupied\);/, "after every mark, plate and name");
  assert.match(r, /function drawGridNames\(S, occupied = \[\]\)/);
  assert.match(r, /rulerTabs\(/); assert.match(r, /hoverTab\(/); assert.match(r, /squareNameTabs\(/);
  assert.match(r, /if \(def\.grid && view\.layers\.grid\) drawGridNames\(S\)|def\.grid && view\.layers\.grid/, "belongs to the grid switch");
  const g = src("js/gridRulers.js");
  assert.doesNotMatch(g, /\b(1[01]|[1-9])px\s+\$\{/, "no type under 12px");
  assert.match(g, /export const TAB = 20/);
  const m = src("js/main.js");
  assert.match(m, /RULER_STRIP/, "the free area leaves the strip");
  assert.match(m, /view\.gridPoint/, "the pointer (or the last tap) marks a square");
  assert.match(m, /pointerleave[^\n]*gridPoint/, "leaving the map clears the marked square");
});

test("page: a tap marks the world point that was touched, so the marked square stays put when a tap flies the map; the hover bracket has a light underlay", () => {
  const m = src("js/main.js");
  assert.match(m, /if \(touch\) \{ const \[wx, wy\] = cam\.toWorld\(x, y\); view\.gridPoint = \{ wx, wy \};/);
  const r = src("js/render.js");
  assert.match(r, /gp\.wx !== undefined \? \[gp\.wx, gp\.wy\] : cam\.toWorld\(gp\.x, gp\.y\)/);
  assert.match(r, /ctx\.strokeStyle = S\.chipBg; ctx\.lineWidth = 6; corners\(\);/, "an underlay for the accent corners");
});

test("rulers: tabs hug the map's edge while the map stops short of the free area (a phone: the map is as wide as the screen, not as tall), and ride the strip once it fills it", () => {
  // a free area much taller than the map: the map sits in the middle, a gap above it
  const area = { l: 30, t: 130, r: 384, b: 700 };
  const z = (area.r - area.l) / W;
  const c = { toScreen: (x, y) => [(x - gridCentre[0]) * z + (area.l + area.r) / 2, (y - gridCentre[1]) * z + (area.t + area.b) / 2] };
  const mapTop = c.toScreen(0, G.yTop - G.divisions * G.cellY)[1];
  assert.ok(mapTop > area.t + 100, "there is a gap above the map");
  const { cols, rows } = rulerTabs({ grid: G, toScreen: c.toScreen, area });
  for (const t of cols) assert.equal(t.y, mapTop - 3 - TAB / 2, "column tabs sit just above the map, not at the far top of the free area");
  for (const t of rows) assert.equal(t.x, area.l - RULER_STRIP / 2, "the map is as wide as the free area: row tabs are in the strip");
  // zoomed so the map's top edge is far above the free area: back to the strip
  const z2 = cam(Math.min(1060 / W, 730 / H) * 4, gridCentre);
  for (const t of rulerTabs({ grid: G, toScreen: z2.toScreen, area: z2.area }).cols) assert.equal(t.y, z2.area.t - RULER_STRIP / 2);
});

// ---- review of the first version (Copilot, PR 99) ------------------------------------------------------------------------------------------------
const rectOf = (t) => ({ l: t.x - t.w / 2, r: t.x + t.w / 2, t: t.y - t.h / 2, b: t.y + t.h / 2 });

test("rulers: at the smallest zoom a phone allows (a square about 14 px) all nine column and nine row tabs are still there, made smaller to keep apart, and never under 12 px", () => {
  for (const pitch of [14, 13, 20, 29]) {
    const c = cam(pitch / G.cellX, gridCentre, { l: 6 + RULER_STRIP, t: 100, r: 384, b: 700 });
    const { cols, rows } = rulerTabs({ grid: G, toScreen: c.toScreen, area: c.area });
    assert.equal(cols.length, 9, `pitch ${pitch}: columns`); assert.equal(rows.length, 9, `pitch ${pitch}: rows`);
    const all = [...cols, ...rows].map(rectOf);
    for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) assert.ok(!overlap(all[i], all[j]), `pitch ${pitch}: tabs ${i} and ${j} overlap`);
    for (const t of [...cols, ...rows]) { assert.ok(t.w >= 12 && t.h >= 12, `pitch ${pitch}: ${t.text} is ${t.w}x${t.h}`); assert.ok(t.w <= TAB && t.h <= TAB); }
    if (pitch >= 21) assert.ok(cols.every((t) => t.w === TAB) && rows.every((t) => t.h === TAB), "a roomy ruler keeps its full tab");
  }
  // a sliver of a bigger square is still no place for a tab (the existing rule), only a whole small square is kept
  const z = cam(14 / G.cellX, gridCentre, { l: 6 + RULER_STRIP, t: 100, r: 384, b: 700 });
  const [mapLeft] = z.toScreen(G.x0, 0);
  const clipped = rulerTabs({ grid: G, toScreen: z.toScreen, area: { ...z.area, l: mapLeft + 5 * 14 + 4 } }).cols.map((t) => t.text);
  assert.ok(clipped.length < 9 && !clipped.includes("1"), "columns left of the area have no tab: " + clipped);
});

test("rulers: the free area is the camera's own, with a bottom sheet taken off, so no tab or chip is placed behind a sheet", () => {
  const c = { inset: { l: 28, t: 100, r: 6, b: 220 }, fw: 356, fh: 524, sheet: 300, w: 390, h: 844 };
  assert.deepEqual(freeArea(c), { l: 28, t: 100, r: 384, b: 100 + Math.max(40, 524 - 300) });
  assert.deepEqual(freeArea({ ...c, sheet: 0 }), { l: 28, t: 100, r: 384, b: 624 }, "no sheet: window minus the dock");
  assert.equal(freeArea({ ...c, sheet: 900 }).b, 140, "a sheet taller than the area leaves the camera's 40 px minimum");
  const real = createCamera(); real.setBounds({ minX: 0, maxX: 1000, minY: 0, maxY: 1000 }); real.resize(390, 844, { l: 28, t: 100, r: 6, b: 220 }); real.setSheet(300);
  const a = freeArea(real);
  assert.equal(a.t + (a.b - a.t) / 2, real.oy, "the centre of the area is where the camera centres the map");
  const r = src("js/render.js");
  assert.match(r, /const area = freeArea\(cam\);/); assert.doesNotMatch(r, /const area = \{ l: cam\.inset\.l, t: cam\.inset\.t, r: cam\.w - cam\.inset\.r, b: cam\.h - cam\.inset\.b \};/);
});

test("zoom: a saved zoom is relative to the fit, and a change of the ruler strip changes the fit, so the relative zoom is carried over", () => {
  const cam1 = createCamera();
  cam1.setBounds({ minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 });
  cam1.resize(390, 844, { l: 6, t: 100, r: 6, b: 220 }); // the page link is restored before the map is known: no strip yet
  cam1.zoom = cam1.fitZoom * 2; cam1.fitted = false;
  const kept = cam1.keptZoom();
  assert.ok(Math.abs(kept - 2) < 1e-9);
  cam1.resize(390, 844, { l: 6 + RULER_STRIP, t: 100 + RULER_STRIP, r: 6, b: 220 }); // then the Deep Desert is known and the strip appears
  assert.ok(Math.abs(cam1.zoom / cam1.fitZoom - 2) > 0.05, "without the carry-over the same link opens at another zoom (the bug)");
  cam1.restoreZoom(kept);
  assert.ok(Math.abs(cam1.zoom / cam1.fitZoom - 2) < 1e-9, "carried over: z=2 stays z=2");
  const fitted = createCamera(); fitted.setBounds({ minX: 0, maxX: 1000, minY: 0, maxY: 1000 }); fitted.resize(390, 844, { l: 6, t: 100, r: 6, b: 220 });
  assert.equal(fitted.keptZoom(), null, "an automatic fit is refitted by the resize, nothing to carry");
  fitted.restoreZoom(null);
  const m = src("js/main.js");
  assert.match(m, /function syncStrip\(\) \{[^}]*keptZoom\(\)[^}]*restoreZoom\(/, "the strip change keeps the relative zoom");
});

test("hover chip: it moves to a free corner of the square instead of hiding a marker, and keeps the top left when no corner is free", () => {
  const c = cam(NAMES_AT_PX * 2 / G.cellX, gridCentre);
  const sq = squareAt(G, gridCentre[0], gridCentre[1]);
  const plain = hoverTab({ grid: G, toScreen: c.toScreen, area: c.area, sq });
  const box = (t) => ({ l: t.x - t.w / 2, r: t.x + t.w / 2, t: t.y - TAB / 2, b: t.y + TAB / 2 });
  const marker = { l: plain.x - 6, r: plain.x + 6, t: plain.y - 6, b: plain.y + 6 }; // a marker in the top left corner
  const moved = hoverTab({ grid: G, toScreen: c.toScreen, area: c.area, sq, avoid: [marker] });
  assert.ok(!overlap(box(moved), marker), "the chip is clear of the marker");
  assert.ok(moved.x !== plain.x || moved.y !== plain.y);
  assert.equal(moved.text, plain.text);
  const sqBox = (() => { const v = c.toScreen(G.x0 + 4 * G.cellX, G.yTop - 5 * G.cellY); const w = c.toScreen(G.x0 + 5 * G.cellX, G.yTop - 4 * G.cellY); return { l: v[0], t: v[1], r: w[0], b: w[1] }; })();
  assert.ok(box(moved).l >= sqBox.l - 1 && box(moved).r <= sqBox.r + 1 && box(moved).t >= sqBox.t - 1 && box(moved).b <= sqBox.b + 1, "still inside its own square");
  const everywhere = [{ l: -1e6, r: 1e6, t: -1e6, b: 1e6 }];
  const stuck = hoverTab({ grid: G, toScreen: c.toScreen, area: c.area, sq, avoid: everywhere });
  assert.deepEqual([stuck.x, stuck.y], [plain.x, plain.y], "no free corner: the top left, above everything, as before");
});

test("square names: a name that would lie over a marker is left out (the rulers name the square anyway); the others stay", () => {
  const c = cam(NAMES_AT_PX * 1.5 / G.cellX, gridCentre);
  const all = squareNameTabs({ grid: G, toScreen: c.toScreen, area: c.area });
  assert.ok(all.length >= 2);
  const victim = all[0];
  const marker = { l: victim.x - 4, r: victim.x + 4, t: victim.y - 4, b: victim.y + 4 };
  const some = squareNameTabs({ grid: G, toScreen: c.toScreen, area: c.area, avoid: [marker] });
  assert.ok(!some.some((t) => t.text === victim.text), "the covered one is gone");
  assert.equal(some.length, all.length - 1, "only that one");
  const r = src("js/render.js");
  assert.match(r, /drawPlates\(S, chips\);\n    drawGridNames\(S, occupied\);/);
  assert.match(r, /const occupied = \[/, "markers and plates are collected before the plates are drawn and cleared");
});

test("rulers: on a very narrow screen (a square about 11 px) the tabs are thinned to every other one rather than overlapped, and the first and last stay", () => {
  const c = cam(10.8 / G.cellX, gridCentre, { l: 6 + RULER_STRIP, t: 100, r: 306, b: 700 });
  const { cols, rows } = rulerTabs({ grid: G, toScreen: c.toScreen, area: c.area });
  assert.deepEqual(cols.map((t) => t.text), ["1", "3", "5", "7", "9"]);
  assert.deepEqual(rows.map((t) => t.text), ["I", "G", "E", "C", "A"]);
  const all = [...cols, ...rows].map(rectOf);
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) assert.ok(!overlap(all[i], all[j]));
  for (const t of [...cols, ...rows]) assert.ok(t.w >= 12 && t.h >= 12);
});

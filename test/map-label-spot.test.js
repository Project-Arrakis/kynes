// The name beside a live mark (a worm, a storm) must stay readable over the sector plates (kynes#31).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickLabelSpot } from "../src/map/web/js/labelSpot.js";

const bounds = { l: 0, t: 0, r: 390, b: 700 };
const base = { w: 60, h: 15, sx: 200, sy: 300, r: 12, labels: [], plates: [], bounds };
const hits = (box, o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t;
const box = (s, w = 60, h = 15) => ({ l: s.l, t: s.t, r: s.l + w, b: s.t + h });

test("label spot: with nothing in the way the name goes below the mark", () => {
  const s = pickLabelSpot(base);
  assert.equal(Math.round(s.l), 170);
  assert.equal(Math.round(s.t), 315);
});

test("label spot: a sector plate under the first spot moves the name to a spot that covers no plate", () => {
  const plate = { l: 160, t: 312, r: 240, b: 332 };
  const s = pickLabelSpot({ ...base, plates: [plate] });
  assert.ok(s, "a spot is found");
  assert.ok(!hits(box(s), plate), "the name does not sit on the plate");
});

test("label spot: when every spot is covered the one covering least wins, and the name is still drawn", () => {
  const plates = [{ l: 100, t: 250, r: 300, b: 350 }];
  const s = pickLabelSpot({ ...base, plates });
  assert.ok(s, "a worm's name is never dropped because of a plate");
});

test("label spot: another label in the way is never covered", () => {
  const labels = [{ l: 150, t: 310, r: 250, b: 330 }, { l: 150, t: 270, r: 250, b: 290 }];
  const s = pickLabelSpot({ ...base, labels });
  assert.ok(s);
  for (const o of labels) assert.ok(!hits(box(s), o));
  assert.equal(pickLabelSpot({ ...base, labels: [{ l: 0, t: 0, r: 390, b: 700 }] }), null, "no free spot: no name");
});

test("label spot: the name stays inside the free area of the chart", () => {
  const s = pickLabelSpot({ ...base, sx: 5, sy: 5, bounds });
  assert.ok(s.l >= 0 && s.t >= 0 && s.l + 60 <= 390 && s.t + 15 <= 700);
});

test("render: live names are drawn on top; the sector names are plain corner names drawn with the grid, under every mark (#130), with no chip, no ruler and no faint big letters", () => {
  const src = readFileSync(new URL("../src/map/web/js/render.js", import.meta.url), "utf8");
  assert.match(src, /liveLabels\.push\(\{ text: item\.title/);
  assert.ok(!/item\.cat === "worm" \|\| view\.hoverUid/.test(src), "a worm has no permanent name: only hover or select");
  assert.match(src, /view\.hoverUid === item\.uid \|\| view\.selectedUid === item\.uid\)\) liveLabels\.push\(\{ text: item\.title, sx, sy, r: 14/, "a storm shows its name on hover or select only");
  assert.match(src, /item\.st === "breaching"\) breachPlate\(/, "only 'Breaching' is written beside a breach");
  assert.ok(src.indexOf("function drawPlates(S, chips = []) {\n    drawLiveLabels(S, chips);") > 0, "names are drawn first thing in drawPlates, which runs after the marks");
  assert.match(src, /drawSelection\(S, perf, objects, wall, reduced\);\n    drawOrigin\(S\);\n(    if \(skin === "survey"\) drawVignette\(S, perf, reduced, "over"\);\n)?(    \/\/ [^\n]*\n    const occupied = [^\n]*\n)?    drawPlates\(S, chips\);/);
  assert.doesNotMatch(src, /drawSectorLabels|sectorChips|bands\.push/, "the old band ruler is gone");
  assert.doesNotMatch(src, /ctx\.globalAlpha = 0\.13;/, "the big faint sector letters are gone");
  assert.match(src, /function drawSectorGrid\(S\)/);
  assert.doesNotMatch(src, /drawGridNames/, "no ruler, chip or marked square is drawn above the marks any more");
  assert.match(src, /drawPlates\(S, chips\);\n    const notice = chartNotice\(/, "the plates are the last thing drawn above the marks, bar the notice");
});

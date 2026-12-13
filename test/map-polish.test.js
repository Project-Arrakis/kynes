// Small fixes: the readout box keeps its size (54), a category highlights all its markers (66), a spice field says its size (68), the Chronicle reads easily (71).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeMark } from "../src/map/web/js/describe.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = text("src/map/web/map.css");
const rule = (sel) => { const m = new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css); assert.ok(m, `rule ${sel}`); return m[2]; };

test("readout (54): two lines always, a fixed size, no wrapping inside a number, the dash placeholder the same size", () => {
  const r = rule(".readout");
  assert.match(r, /white-space:\s*pre/);
  assert.match(r, /height:\s*2\.4em/);
  assert.match(r, /line-height:\s*1\.2/);
  assert.match(r, /width:\s*19ch/);
  assert.doesNotMatch(r, /overflow-wrap:\s*anywhere/);
  const page = text("src/map/web/js/main.js");
  assert.match(page, /\$\{sector \|\| ""\}\\n\$\{Math\.round\(wx \/ 100\)\} m, \$\{Math\.round\(wy \/ 100\)\} m` : "—\\n"/);
  assert.match(text("src/map/web/index.html"), /id="readout"[^>]*>—\n<\/div>/);
  // the longest position a map can have still fits the width (about 7.2 px a character at 12 px, 19 ch wide)
  assert.ok("-12700 m, -12700 m".length <= 19);
});

test("category hover (66): the header of a category highlights every kind it holds, and a single row still highlights its own kind", () => {
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /view\.hoverKind = new Set\(keys\)/);
  assert.match(panels, /overCategory\(head, keys\);/);
  assert.match(panels, /overCategory\(liveGrp\.querySelector\("\.head"\), liveKeys\)/);
  assert.match(panels, /view\.hoverKind = row\.key/);
  const render = text("src/map/web/js/render.js");
  assert.match(render, /const hoverHas = \(kk\) => !view\.hoverKind \|\| \(typeof view\.hoverKind === "string" \? kk === view\.hoverKind : view\.hoverKind\.has\(kk\)\)/);
  assert.match(render, /function lit\(item\) \{ return hoverHas\(item\.kk\); \}/);
  assert.match(render, /const on = hoverHas\(g\.kk\);/);
  assert.doesNotMatch(render, /g\.kk === view\.hoverKind/);
  assert.doesNotMatch(render, /item\.kk === view\.hoverKind/);
  assert.match(render, /const on = hoverHas\(g\.topKk\);/, "the +N plates follow the highlight too");
  assert.match(panels, /if \(force && view\.hoverKind\) \{ view\.hoverKind = null; app\.invalidate\(\); \}/);
});

test("spice size (68): a field's card says Large, Medium or Small next to its kind, and nothing when the size is unknown", () => {
  const mark = (sub, cat = "spice") => ({ item: { title: "Spice field", kind: "Spice Fields", sector: "C4", cat, sub } });
  assert.equal(describeMark(mark("large")).detail, "Spice Fields · Large · C4");
  assert.equal(describeMark(mark("MEDIUM")).detail, "Spice Fields · Medium · C4");
  assert.equal(describeMark(mark("small", "spice_active")).detail, "Spice Fields · Small · C4");
  assert.equal(describeMark(mark("")).detail, "Spice Fields · C4");
  assert.equal(describeMark(mark("huge")).detail, "Spice Fields · C4");
  assert.equal(describeMark(mark("large", "ore")).detail, "Spice Fields · C4", "only spice fields carry a size");
  // the title often says the size already ("Large spice field"): the card does not repeat it
  const titled = mark("large"); titled.item.title = "Large spice field";
  assert.equal(describeMark(titled).detail, "Spice Fields · C4");
  // a group of fields is per size
  assert.equal(describeMark({ cluster: true, n: 5, label: "Spice Fields", sub: "medium" }, "around C4").title, "5 x Spice Fields (Medium)");
  assert.equal(describeMark({ cluster: true, n: 5, label: "Spice Fields" }, "around C4").title, "5 x Spice Fields");
});

test("Chronicle (71): the newest entry has the whole row under the title, whole words, up to three lines; the list has a clear time column; no flash under reduced motion", () => {
  assert.match(rule(".chron-head button"), /flex-wrap:\s*wrap/);
  const latest = rule(".chron-latest");
  assert.match(latest, /flex:\s*1 1 100%/);
  assert.match(latest, /-webkit-line-clamp:\s*3/);
  assert.match(latest, /overflow-wrap:\s*break-word/);
  assert.doesNotMatch(latest, /overflow-wrap:\s*anywhere/);
  assert.match(css, /grid-template-columns:\s*56px 20px minmax\(0, 1fr\)/);
  assert.match(rule(".chron-list time"), /white-space:\s*nowrap/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.chron-list li\.fresh \{ animation: none; \} \}/);
});

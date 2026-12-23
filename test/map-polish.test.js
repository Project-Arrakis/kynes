// Small fixes: the readout box keeps its size (54), a category highlights all its markers (66), a spice field says its size (68), the Prescience list reads easily (71).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeMark } from "../src/map/web/js/describe.js";
import { buildClusters, groupMark } from "../src/map/web/js/cluster.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { MAPS, DD_LAYOUT_FRAME } from "../src/map/catalog.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = text("src/map/web/map.css");
// the body of the first rule whose selector is exactly `sel` (plain string search: no pattern is built from the selector)
const rule = (sel) => { const at = css.indexOf(`\n${sel} {`); assert.ok(at >= 0, `rule ${sel}`); const from = at + sel.length + 3; return css.slice(from, css.indexOf("}", from)); };

test("category hover (66): the header of a category highlights every kind it holds, and a single row still highlights its own kind", () => {
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /view\.hoverKind = new Set\(keys\)/);
  assert.match(panels, /overCategory\(head, keys\);/);
  assert.match(panels, /overCategory\(liveGrp\.querySelector\("\.head"\), liveKeys\)/);
  assert.match(panels, /view\.hoverKind = row\.key/);
  const render = text("src/map/web/js/render.js");
  assert.match(render, /const hoverHas = \(kk, sz = ""\) => !view\.hoverKind \|\| \(typeof view\.hoverKind === "string" \? kk === view\.hoverKind \|\| \(sz && sz === view\.hoverKind\) : view\.hoverKind\.has\(kk\) \|\| \(sz && view\.hoverKind\.has\(sz\)\)\)/);
  assert.match(render, /function lit\(item\) \{ return hoverHas\(item\.kk, item\.sz\); \}/);
  assert.match(render, /const on = hoverHas\(g\.kk, g\.items\?\.\[0\]\?\.sz\);/);
  assert.doesNotMatch(render, /g\.kk === view\.hoverKind/);
  assert.doesNotMatch(render, /item\.kk === view\.hoverKind/);
  assert.match(render, /const on = hoverHas\(g\.topKk\);/, "the +N plates follow the highlight too");
  assert.match(panels, /treeSig = sig;\n[^\n]*\n\s*if \(view\.hoverKind\) \{ view\.hoverKind = null; app\.invalidate\(\); \}/, "cleared whenever the headers are rebuilt, not only when forced");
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
  // a group of fields is per size: built the way the page builds it (real rows -> real items -> real groups -> the group's mark)
  const field = (id, size, x) => classifyStatic({ type: "spice", id, subtype: size, name: "", x, y: 0, sector: "C4" });
  const items = [field(1, "Large", 0), field(2, "Large", 10), field(3, "Small", 20), field(4, "Small", 30)];
  const groups = buildClusters(items, 100000);
  // (spice fields are keyed by their own id when grouped, so a real group holds one field; its mark still carries the field's size)
  assert.equal(groups.length, 4);
  const titles = groups.map((g) => describeMark(groupMark(g), "around C4").title);
  assert.equal(titles.filter((t) => /\blarge\b/i.test(t)).length, 2, titles.join(" | "));
  assert.equal(titles.filter((t) => /\bsmall\b/i.test(t)).length, 2, titles.join(" | "));
  assert.deepEqual(groups.map((g) => groupMark(g).sub).sort(), ["large", "large", "small", "small"]);
  assert.equal(describeMark({ cluster: true, n: 5, label: "Spice Fields", sub: "medium" }, "around C4").title, "5 x Spice Fields (Medium)");
  assert.equal(describeMark({ cluster: true, n: 5, label: "Ore" }, "around C4").title, "5 x Ore", "no size, no brackets");
  assert.match(text("src/map/web/js/render.js"), /drawn\.push\(\{ \.\.\.groupMark\(g\), sx, sy/, "the page's drawn group is that mark");
});

test("Prescience (71): the rows keep whole words and a clear time column", () => {
  assert.match(css, /\.presc-list \.pname \{[^}]*overflow-wrap: break-word/);
  assert.match(css, /grid-template-columns:\s*20px minmax\(0, 1fr\) auto auto/);
  assert.match(rule(".presc-list .pleft"), /text-align:\s*right/);
  assert.match(css, /\.presc-list \.pplace, \.presc-list \.pleft \{[^}]*white-space: nowrap/);
});

// #159: a Prescience row that has a place is <li class="go"><button class="presc-go">...</button></li>. When the list item is a four-column grid too,
// the button is its only child and lands in the 20 px column, and the name is drawn one letter per line. The grid belongs to the button (a row without
// a place is a plain <li> that holds the four cells itself); the list item of a row with a place is a plain block.
test("Prescience row with a place (159): only the button is the grid, never the list item that holds it", () => {
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /const go = h\("button", \{ type: "button", class: "presc-go"[^}]*\}, \.\.\.cells\)/, "the row with a place is one button holding the four cells");
  assert.match(panels, /return h\("li", \{ class: "go", "data-key": row\.key \}, go\)/, "and the list item holds that one button");
  assert.match(panels, /if \(row\.x === undefined\) return h\("li", \{ title: row\.title, "data-key": row\.key \}, \.\.\.cells\)/, "a row without a place is a plain list item holding the cells");
  const gridSelectors = [];
  for (const m of css.matchAll(/(?:^|\n)([^{}\n]*) \{([^}]*)\}/g)) {
    if (!/\bdisplay:\s*grid\b/.test(m[2])) continue;
    for (const s of m[1].split(",").map((x) => x.trim())) if (s.includes("presc-list")) gridSelectors.push(s);
  }
  assert.ok(gridSelectors.includes(".presc-list .presc-go"), `the button is a grid (found: ${gridSelectors.join(" | ")})`);
  assert.ok(gridSelectors.some((s) => /\bli:not\(\.go\)$/.test(s)), "a plain row's list item is a grid");
  const bad = gridSelectors.filter((s) => /\bli(\.go)?$/.test(s));
  assert.deepEqual(bad, [], "no grid rule may match the list item of a row with a place (li or li.go)");
  assert.doesNotMatch(css, /\.presc-list li\.go \{[^}]*display:\s*grid/);
});

// The button of a row with a place takes its type from its list item (`font: inherit`), so the type size and the line height must sit on EVERY list item, not
// only on the ones that are a grid: otherwise a row with a place is set larger than the Coriolis row beside it (the review of the first fix found it).
test("Prescience rows (159): every list item sets the type size and line height, the row with a place and the row without alike", () => {
  const body = /(?:^|\n)\.presc-list li \{([^}]*)\}/.exec(css);
  assert.ok(body, "a rule for every `.presc-list li`");
  assert.match(body[1], /font-size:\s*0\.8125rem/);
  assert.match(body[1], /line-height:\s*1\.35/);
  assert.match(css, /\.presc-list \.presc-go \{[^}]*font: inherit/, "the button takes its type from the list item");
});

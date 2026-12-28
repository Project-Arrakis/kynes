// #297 and #293, found on the live page at v0.4.0.
// #297: the 0.4.0 notes say a fixed shipwreck is called "Wreck sites" in the left panel; the row still said "Shipwreck" (the place's own title). The row's label is
// `kindLabel` of the classified place, the same value the filter list is built from, so it is read here from the real classifier.
// #293: the filter list showed a 1 px horizontal scrollbar, and the dark looks drew the browser's light scrollbars.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyStatic } from "../src/map/web/js/names.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("#297: the left-panel row of a fixed shipwreck says Wreck sites, whichever way the Console files it", () => {
  for (const row of [{ id: "w1", type: "poi", subtype: "Shipwreck", x: 1, y: 2 }, { id: "w2", type: "scrap", subtype: "Shipwreck", x: 3, y: 4 }]) {
    const it = classifyStatic(row);
    assert.equal(it.cat, "wreck", row.type);
    assert.equal(it.kindLabel, "Wreck sites", `${row.type}: the row label`);
    assert.equal(it.kk, "poi-wreck", "the row key (and with it the picture, the switch and a saved filter) is unchanged");
    assert.equal(it.group, "poi");
    assert.equal(it.kind, "Wreck sites", "the second line of a search result");
  }
});

test("#297: the other rows keep their labels, and the place's own title still finds the wreck", () => {
  assert.equal(classifyStatic({ id: "c", type: "poi", subtype: "Cave", x: 1, y: 2 }).kindLabel, "Cave");
  assert.equal(classifyStatic({ id: "s", type: "poi", subtype: "Sietch", x: 1, y: 2 }).kindLabel, "Sietch");
  const w = classifyStatic({ id: "w", type: "poi", subtype: "Shipwreck", x: 1, y: 2 });
  assert.equal(w.title, "Shipwreck", "the card and the search result keep the game's name for the place");
  assert.match(w.hay, /shipwreck/);
  assert.match(w.hay, /wreck sites/);
});

test("#293: the filter list never scrolls sideways", () => {
  const css = text("src/map/web/map.css");
  const rule = css.split("\n").find((l) => /^\.filters \{/.test(l)) || "";
  assert.match(rule, /overflow-y: auto/);
  assert.match(rule, /overflow-x: hidden/);
});

test("#293: each look tells the browser its brightness, so the scrollbars and controls match it", () => {
  const css = text("src/map/web/map.css");
  const block = (sel) => { const i = css.indexOf(`\n${sel} {`); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf("\n}", i)); };
  assert.match(block(".skin-survey"), /color-scheme: light;/);
  assert.match(block(".skin-survey.lk-dark"), /color-scheme: dark;/);
  assert.match(block(".skin-thumper"), /color-scheme: dark;/);
  assert.match(block(".skin-thumper.lk-light"), /color-scheme: light;/);
});

test("the changelog says both, and the 0.4.1 correction names the 0.4.0 wording", () => {
  const unreleased = text("CHANGELOG.md").split("\n## [0.4.1]")[0].split("\n## [0.4.0]")[0];
  assert.match(unreleased, /#297\b/);
  assert.match(unreleased, /#293\b/);
});

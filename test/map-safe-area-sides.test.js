// A notch at a side edge (#204): the top bar, the Alerts strip and the first-visit card, the dock and the open sheets keep the left and right safe-area insets, while the page still uses the whole
// screen behind them (the backgrounds run to the edges; what is drawn on them stays inside). Source-level checks (the suite has no browser); scripts/map-layout-check.py runs the phone sizes held wide with
// simulated insets in a real browser and measures each of them. The status bar and the zoom card were done in #155 (test/map-safe-area.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("src/map/web/map.css");
const check = read("scripts/map-layout-check.py");
const L = "env(safe-area-inset-left, 0px)";
const R = "env(safe-area-inset-right, 0px)";
const phone = css.slice(css.indexOf("@media (max-width: 900px), (max-width: 56.25em) {"), css.indexOf("/* A short window (a phone held wide"));
const wide = css.slice(0, css.indexOf("@media"));

// The body of the first rule in `block` whose selector is exactly `sel` (the rules may run over several lines).
const body = (block, sel) => { const i = block.search(new RegExp(`(^|\\n)\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`)); if (i < 0) return null; const j = block.indexOf("{", i); return block.slice(j + 1, block.indexOf("}", j)); };

test("#204 top bar: its items keep the insets on the phone's grid and on the wide bar; its background runs to the edges", () => {
  const w = body(wide, ".bar");
  assert.ok(w.includes(`padding: 0 calc(14px + ${R}) 0 calc(14px + ${L});`), w);
  assert.ok(w.includes("left: 0; right: 0;"), "the bar's own box still runs to both edges");
  const p = body(phone, ".bar");
  assert.ok(p.includes(`padding: 4px calc(8px + ${R}) 4px calc(8px + ${L});`), p);
});

test("#204 the strip and the first-visit card: the column's edges keep the insets on a phone, the card and the look panel on a wide window", () => {
  const notes = body(phone, ".map-notes");
  assert.ok(notes.includes(`left: calc(var(--gap) + ${L});`), notes);
  assert.ok(notes.includes(`right: calc(var(--gap) + ${R});`), notes);
  assert.ok(body(wide, ".hint").includes(`right: calc(var(--gap) + ${R});`), "the card at the right of a wide window");
  assert.ok(body(wide, ".look").includes(`right: calc(var(--gap) + ${R});`), "the Map style panel at the right of a wide window");
  assert.ok(body(phone, ".look").includes(`left: calc(var(--gap) + ${L}); right: calc(var(--gap) + ${R});`), "and on a phone, both sides");
});

test("#204 open sheets: the sheet's box runs to the edges, what is in it keeps the insets (the Atlas, the dossier, the Prescience sheet)", () => {
  assert.match(body(phone, ".panel, .rail > .panel"), /left: 0; right: 0;/, "the sheet is still as wide as the screen");
  assert.ok(body(phone, ".atlas").includes(`padding: 0 calc(12px + ${R}) 8px calc(12px + ${L});`), body(phone, ".atlas"));
  assert.ok(body(phone, ".rail > .dossier").includes(`padding: 0 calc(14px + ${R}) 12px calc(14px + ${L});`), body(phone, ".rail > .dossier"));
  assert.ok(body(phone, ".presc .sheet-head").includes(`padding: 0 calc(12px + ${R}) 0 calc(12px + ${L});`), body(phone, ".presc .sheet-head"));
  const pb = body(phone, ".presc .presc-body");
  assert.ok(pb.includes(`padding-left: calc(12px + ${L});`) && pb.includes(`padding-right: calc(12px + ${R});`), pb);
});

test("#204 the wide window's side panels and the dock keep the insets", () => {
  assert.ok(body(wide, ".atlas").includes(`left: calc(var(--gap) + ${L});`), "the Atlas at the left");
  assert.ok(body(wide, ".rail").includes(`right: calc(var(--gap) + ${R});`), "the rail at the right");
  assert.ok(body(wide, ".rail-tab").includes(`left: calc(var(--gap) + var(--side-w) - 1px + ${L});`), "the Atlas's tab stays at the Atlas's edge");
  assert.ok(body(wide, ".alerts").includes(`+ 34px + ${L});`), "the Alerts strip stays right of the Atlas's tab");
  assert.ok(body(phone, ".dock").includes(`padding: 4px calc(8px + ${R}) env(safe-area-inset-bottom, 0px) calc(8px + ${L});`), body(phone, ".dock"));
});

test("#204 no bare pixel edge is left on the rules above", () => {
  for (const [block, sel] of [[wide, ".hint"], [wide, ".look"], [wide, ".atlas"], [wide, ".rail"], [phone, ".look"], [phone, ".map-notes"]]) {
    assert.doesNotMatch(body(block, sel), /(^|[ ;])(left|right): (var\(--gap\)|\d+px);/, `${sel} has no bare side edge`);
  }
});

test("#204 guard: the layout check measures the top bar's items, the strip, the card, the Map style panel, the dock's buttons and the parts of an open sheet inside the insets", () => {
  for (const want of ["#bar .brand, #tabs button, #status, #look-btn, #help-btn, #sietch-btn", "#alerts .alert", "'#hint'", "'.look'", "#dock .mobile-nav button", "document.querySelectorAll('.panel')"]) assert.ok(check.includes(want), want);
  assert.ok(check.includes("the open sheet"), "a part of a sheet under the notch is named");
  assert.ok(check.includes("lies under the notch at the left") && check.includes("lies under the notch at the right"));
});

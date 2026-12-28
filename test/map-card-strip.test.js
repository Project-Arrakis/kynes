// The first-visit card and the Alerts strip on a phone (#199): the card never lies over the strip, and the short-window rule is for a phone held wide only.
// Source-level checks (the suite has no browser); scripts/map-layout-check.py measures both in a real browser, and presses the strip while the card is shown.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const check = read("scripts/map-layout-check.py");
const phoneBlock = css.slice(css.indexOf("@media (max-width: 900px), (max-width: 56.25em) {"));
// The body of the first one-line rule in `block` whose selector is exactly `sel` (plain string search: the rules here are one line each).
const rule = (block, sel) => { const line = block.split("\n").find((l) => l.trimStart().startsWith(`${sel} {`)); return line ? line.slice(line.indexOf("{") + 1, line.lastIndexOf("}")) : null; };

test("#199 markup: the Alerts strip and the first-visit card share one holder, the strip first, so a phone stacks the card under the strip", () => {
  const holder = html.match(/<div class="map-notes" id="map-notes">([\s\S]*?)\n<\/div>\n/);
  assert.ok(holder, "one holder for the two notes over the map");
  const inner = holder[1];
  assert.ok(inner.includes('<section class="alerts" id="alerts" aria-label="Alerts" hidden>'), "the strip is in it, hidden to start");
  assert.ok(inner.includes('<div class="hint" id="hint" role="note" hidden>'), "the card is in it, hidden to start");
  assert.ok(inner.indexOf('id="alerts"') < inner.indexOf('id="hint"'), "the strip comes first: the card goes under it");
  assert.doesNotMatch(holder[0], /style=|onclick=|<script/i, "the page's CSP forbids inline script and style");
  assert.equal(html.match(/id="alerts"/g).length, 1); assert.equal(html.match(/id="hint"/g).length, 1);
});

test("#199 style: on a wide window the holder makes no box (each note keeps its own place); on a phone it is one column under the top bar that lets the map be pressed between the notes", () => {
  const wide = rule(css.slice(0, css.indexOf("@media")), ".map-notes");
  assert.ok(wide, "a wide-window rule for the holder");
  assert.match(wide, /display: contents;/, "no box of its own: the strip stays at the left, the card at the right");
  const phone = rule(phoneBlock, ".map-notes");
  assert.ok(phone, "a phone rule for the holder");
  for (const want of [/position: absolute;/, /top: calc\(var\(--bar-h\) \+ var\(--gap\)\);/, /left: calc\(var\(--gap\) \+ env\(safe-area-inset-left, 0px\)\);/, /right: calc\(var\(--gap\) \+ env\(safe-area-inset-right, 0px\)\);/, /display: flex;/, /flex-direction: column;/, /gap: var\(--gap\);/, /pointer-events: none;/]) assert.match(phone, want);
  // No z-index and not fixed: the holder makes no stacking context of its own, so each note keeps its own layer (the strip under the sheets, the card over the zoom card, as before).
  assert.doesNotMatch(phone, /z-index|position: fixed/);
  const kids = rule(phoneBlock, ".map-notes > .alerts, .map-notes > .hint");
  assert.ok(kids, "a phone rule for the two notes");
  assert.match(kids, /position: relative;/, "the notes take their place in the column, so neither can lie over the other, and keep their own z-index");
  assert.doesNotMatch(kids, /z-index/, "the strip keeps z-index 3 and the card 7 from their own rules");
  assert.match(kids, /inset: auto;/, "the wide-window top, left and right of each note are not read as offsets of a relative box");
  assert.match(kids, /pointer-events: auto;/, "each note can still be pressed");
  assert.doesNotMatch(phoneBlock.slice(0, phoneBlock.indexOf("\n}\n")), /\.hint \{[^}]*top:/, "the card has no top of its own on a phone any more");
  assert.doesNotMatch(css, /\.map-notes[^{]*\{[^}]*!important/);
});

test("#199 short window: the rule is for a window held wide only, so a portrait phone at a large text size keeps the full-width strip", () => {
  const q = css.match(/@media ([^{]*max-height: 26em[^{]*)\{/);
  assert.ok(q, "the short-window rule is still there");
  const branches = q[1].split(",").map((s) => s.trim());
  assert.equal(branches.length, 2);
  for (const b of branches) assert.match(b, /^\(max-width: (900px|56\.25em)\) and \(max-height: 26em\) and \(orientation: landscape\)$/, b);
  const body = css.slice(css.indexOf(q[0]) + q[0].length, css.indexOf("\n}\n", css.indexOf(q[0])));
  assert.match(body, /\.map-notes \{ right: calc\(var\(--gap\) \+ 170px \+ env\(safe-area-inset-right, 0px\)\);[^}]*\}/, "the column, strip and card both, stops short of the zoom card");
});

test("#199 layout check: it measures the card against the strip, presses the strip with the card shown, and checks the strip's width on a portrait phone", () => {
  assert.match(check, /"hint": "#hint"/, "the card is measured");
  assert.match(check, /\("alerts", "hint"\)/, "the strip and the card must not overlap");
  assert.match(check, /\("hint-shown", \["hint"\]\)/, "a state with the card shown");
  assert.match(check, /PRESS_ALERT/, "a press on the strip while the card is shown");
  assert.match(check, /the Alerts strip is squeezed on a portrait window/, "a portrait phone keeps the full-width strip");
});

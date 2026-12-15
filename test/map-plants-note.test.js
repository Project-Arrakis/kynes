// The plant layer is thinned on purpose (the feed's size cap): the page says so in plain words, visibly, not only in a tooltip (issue 81).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plantsThinnedText } from "../src/map/web/js/resources.js";

const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8");

test("plants note (81): the words say plants, thinned, and how many are not drawn; nothing when none were left out", () => {
  assert.equal(plantsThinnedText(0), "");
  assert.equal(plantsThinnedText(-4), "");
  assert.equal(plantsThinnedText(NaN), "");
  assert.equal(plantsThinnedText(undefined), "");
  assert.equal(plantsThinnedText(1.5), "", "a count is a whole number");
  const t = plantsThinnedText(74306);
  assert.match(t, /^Plants thinned: /);
  assert.match(t, /74,306 not drawn/, "the count is grouped by thousands and says not drawn");
  assert.equal(plantsThinnedText(1), "Plants thinned: 1 not drawn");
});

test("plants note (81): the Resources group shows the note as a visible line under its head, not only as a tooltip, and the tooltip uses the same words", () => {
  assert.match(panels, /plantsThinnedText\(s\.resourcesOmitted\)/, "the page builds the note from the omitted count");
  assert.match(panels, /class: "grp-note"/, "a visible line, not only the count's title");
  assert.match(panels, /const thinned = g\.key === "resource" \? plantsThinnedText\(s\.resourcesOmitted\) : ""/, "only the Resources group carries it");
  assert.match(panels, /if \(thinned\) grp\.append\(h\("p", \{ class: "grp-note" \}, thinned\)\)/, "the line is the same words as the tooltip");
  assert.doesNotMatch(panels, /Plants are thinned to keep the map light/, "the old tooltip-only sentence is gone");
});

test("plants note (81): the line is readable at the page's text floor and wraps rather than being cut", () => {
  const rule = css.match(/\.layers \.grp-note\s*\{([^}]*)\}/);
  assert.ok(rule, "a rule for .grp-note");
  const body = rule[1];
  assert.match(body, /font-size:\s*0\.75rem/, "12px, the page's floor for other text");
  assert.doesNotMatch(body, /text-overflow:\s*ellipsis|white-space:\s*nowrap/, "never cut");
  assert.match(body, /overflow-wrap:\s*anywhere|overflow-wrap:\s*break-word/);
});

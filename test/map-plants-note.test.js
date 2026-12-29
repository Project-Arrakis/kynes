// The plant layer is thinned on purpose (the feed's size cap): the page says so in plain words, in the tooltip of the Resources count (issue 81).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plantsThinnedText } from "../src/map/web/js/resources.js";

const panels = readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8");

test("plants note (81): the words say that not every plant is shown; nothing when none were left out", () => {
  assert.equal(plantsThinnedText(0), "");
  assert.equal(plantsThinnedText(-4), "");
  assert.equal(plantsThinnedText(NaN), "");
  assert.equal(plantsThinnedText(undefined), "");
  assert.equal(plantsThinnedText(1.5), "", "a count is a whole number");
  assert.equal(plantsThinnedText(74306), "Not every plant is shown");
  assert.equal(plantsThinnedText(1), "Not every plant is shown");
});

test("plants note (81): the words are in the Resources count's tooltip, with no line of their own in the panel (operator, 2026-12-28)", () => {
  assert.match(panels, /const thinned = g\.key === "resource" \? plantsThinnedText\(s\.resourcesOmitted\) : ""/, "only the Resources group carries it");
  assert.match(panels, /\(thinned \? `\. \$\{thinned\}` : ""\)/, "in the count's title");
  assert.doesNotMatch(panels, /class: "grp-note" \}, thinned/, "no visible line");
});

test("plants note (81): the other group notes are readable at the page's text floor and wraps rather than being cut", () => {
  const rule = css.match(/\.layers \.grp-note\s*\{([^}]*)\}/);
  assert.ok(rule, "a rule for .grp-note");
  const body = rule[1];
  assert.match(body, /font-size:\s*0\.75rem/, "12px, the page's floor for other text");
  assert.doesNotMatch(body, /text-overflow:\s*ellipsis|white-space:\s*nowrap/, "never cut");
  assert.match(body, /overflow-wrap:\s*anywhere|overflow-wrap:\s*break-word/);
});

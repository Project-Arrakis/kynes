// Fixes from the beta.2 UI review (kynes#32 to #38): source-level checks, because the page is plain files with no browser in the suite.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const web = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8");
const phoneBlock = (css) => css.slice(css.indexOf("@media (max-width: 900px)"));

test("#32 first-time hint: a slim card on a phone, gone on the first drag, tap or scroll on the map", () => {
  const main = web("js/main.js");
  assert.match(main, /canvas\.addEventListener\("pointerdown", \(e\) => \{\n  if \(!\$\("hint"\)\.hidden\) hideHint\(\);/);
  assert.match(main, /canvas\.addEventListener\("wheel", \(e\) => \{\n  e\.preventDefault\(\);\n  if \(!\$\("hint"\)\.hidden\) hideHint\(\);/);
  const phone = phoneBlock(web("map.css"));
  assert.match(phone, /\.hint \{[^}]*padding: 8px 12px/);
  assert.match(phone, /\.hint p \{[^}]*font-size: 13px/);
  assert.match(phone, /\.hint-actions \.btn \{[^}]*min-height: 44px/, "the buttons keep a 44px target");
});

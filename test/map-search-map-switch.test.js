// #9: a search term does not follow a visitor to another map. Typed on one map it hides every marker that does not match; on the next map the visitor sees an empty map and does not know why.
// Switching to another map clears the term (and the box and the link's q). The first open of the page (a link that carries q), and a switch of sietch within the same map, keep it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const main = text("src/map/web/js/main.js");
const body = main.slice(main.indexOf("async function switchMap("), main.indexOf("// ---- pointer input"));

test("switchMap clears the search term when the map changes, before the new map's marks are asked for", () => {
  assert.match(body, /openedMap !== null && openedMap !== def\.key && view\.query/);
  assert.match(body, /\$\("q"\)\.value = ""; setQuery\(""\)/);
  assert.ok(body.indexOf('setQuery("")') < body.indexOf("panels.openMap("), "cleared before the new map's panels open");
});

test("the first open and a switch of sietch inside the same map keep the term: the guard is the previous map, not every call", () => {
  assert.match(main, /let openedMap = null;/);
  assert.match(body, /openedMap = def\.key;/);
  // the clearing is inside the one guard, so a call with the same map key (a sietch switch) or the first call (openedMap null) never reaches it
  const guard = body.slice(body.indexOf("if (openedMap !== null"), body.indexOf("openedMap = def.key;"));
  assert.ok(guard.includes('setQuery("")'));
  assert.equal(guard.split("setQuery(").length - 1, 1);
});

test("the docs and the changelog say the term is cleared on a map switch", () => {
  assert.match(text("docs/map.md"), /clears the search/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#9\b/);
});

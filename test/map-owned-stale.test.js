// #184: after a failed poll of the player's own places the page must not keep drawing the marks of the last good poll.
// Source-level checks, because the page is plain files with no browser in the suite (as in map-ui-fixes.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
const loadMine = main.slice(main.indexOf("async function loadMine()"), main.indexOf("function setSignedOut()"));

test("#184 owned layer: a refused answer (503, 429, anything not ok) clears the marks instead of keeping the old ones", () => {
  assert.ok(loadMine.length > 0, "loadMine is found");
  assert.doesNotMatch(loadMine, /if \(!r\.ok\) return;/, "the old early return that kept the marks is gone");
  assert.match(loadMine, /if \(!r\.ok\) \{ clearMine\(\); return; \}/);
});

test("#184 owned layer: a network failure or a broken answer clears the marks too", () => {
  assert.match(loadMine, /catch \{ clearMine\(\); \}/);
});

test("#184 owned layer: clearing empties the marks, resets the count on the sign-out button and redraws, and keeps the visitor signed in", () => {
  const clear = main.slice(main.indexOf("function clearMine()"), main.indexOf("async function loadMine()"));
  assert.match(clear, /view\.mine = \[\];/);
  assert.match(clear, /\$\("signout"\)\.textContent = "Sign out";/);
  assert.match(clear, /dirty = true;/);
  assert.doesNotMatch(clear, /setSignedOut|clearInterval|csrf/, "a failed poll does not sign the visitor out or stop the polling");
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hintMayShow } from "../src/map/web/js/hint.js";

// The first-visit card is a note for someone who has done nothing yet. It must not land on top of a sheet the visitor has already opened (#164).
test("#164 first-visit hint: shown to a visitor who has done nothing, never over an open sheet or the help", () => {
  assert.equal(hintMayShow({ helpOpen: false, bodyClasses: [] }), true);
  assert.equal(hintMayShow({ helpOpen: true, bodyClasses: [] }), false);
  for (const sheet of ["sheet-atlas", "sheet-presc", "sheet-dossier"]) {
    assert.equal(hintMayShow({ helpOpen: false, bodyClasses: ["x", sheet] }), false, sheet);
  }
  // A full-height flag alone is not an open sheet; and unrelated classes do not hide it.
  assert.equal(hintMayShow({ helpOpen: false, bodyClasses: ["skin-survey", "sheet-full"] }), true);
});

test("#164 first-visit hint: the page asks hintMayShow before it shows the card", () => {
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
  assert.match(main, /import \{ hintMayShow \} from "\.\/hint\.js";/);
  // a dialog open over the map, Help or the release notes (#465), keeps the card back
  assert.match(main, /if \(hintMayShow\(\{ helpOpen: \$\("help"\)\.open \|\| Boolean\(\$\("notes"\)\?\.open\), bodyClasses: document\.body\.classList \}\)\)/);
  assert.doesNotMatch(main, /if \(!\$\("help"\)\.open\) \{ \$\("hint"\)\.hidden = false/);
});

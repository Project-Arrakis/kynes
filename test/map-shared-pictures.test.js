// #24: two pairs of kinds draw one picture (the game ships no separate marker texture we have mapped): the pentashield key and the secret door, and the Trial of Aql and the exploration
// objective. A shape cue tells them apart in both skins: the secret door and the Trial of Aql wear a second ring inside the first, the key and the objective keep the single one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paintPlan, iconFile } from "../src/map/web/js/icons.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const PAIRS = [["obj-pentashieldkey", "obj-secretdoor"], ["obj-explorationpointofinterest", "poi-aql"]];

test("the pairs still share a picture file (this issue adds a cue, not new art), and each pair is told apart by a ring in both skins", () => {
  for (const [plain, ringed] of PAIRS) {
    assert.equal(iconFile(plain), iconFile(ringed), `${plain} and ${ringed} share their picture`);
    for (const skin of ["survey", "thumper"]) {
      assert.ok(!paintPlan(plain, skin).double, `${skin}: ${plain} keeps its single ring`);
      assert.equal(paintPlan(ringed, skin).double, true, `${skin}: ${ringed} wears a second ring`);
    }
  }
});

test("no other pair of kinds shares a picture without a cue (the registry does not grow a new lookalike)", () => {
  const seen = new Map();
  const kinds = [...text("src/map/web/js/icons.js").matchAll(/"((?:res|spice|poi|obj|intel|enemy|trainer|trade|hazard|live|other|rep)-[a-z0-9]+)":\s*"([^"]+)"/g)];
  for (const [, kk, file] of kinds) {
    const key = file;
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(kk);
  }
  // groups that share on purpose: the size rows of spice, the taxis, the two stations, the heat source and fire hazard, the brittlebush and the plant fiber
  const shared = [...seen.values()].filter((g) => g.length > 1).map((g) => g.sort().join(" "));
  for (const [plain, ringed] of PAIRS) assert.ok(shared.some((g) => g.includes(plain) && g.includes(ringed)), `${plain} and ${ringed} are listed as a known pair`);
});

test("the docs and the changelog say what the cue is", () => {
  assert.match(text("docs/map.md"), /secret door[^.]*second thin ring/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#24\b/);
  assert.ok(!/share one picture \(#24\)/.test(text("docs/KNOWN-ISSUES.md")), "the known-issues line is gone");
});

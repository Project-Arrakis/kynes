// The Overmap landing places wear the game's own landing-platform marker, not a plain dot (kynes#408).

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { ICON_BY_KIND, PLAIN_KINDS, iconFile, paintPlan } from "../src/map/web/js/icons.js";

const read = (p) => readFileSync(new URL(`../src/map/web/icons/${p}`, import.meta.url));

test("landing: the kind has a picture of its own, painted on a disc in both looks, and listed in the manifest as the game's texture", () => {
  assert.equal(iconFile("trade-landing"), "landingplatform.png");
  assert.equal(PLAIN_KINDS["trade-landing"], undefined, "no longer a plain marker");
  assert.equal(Object.values(ICON_BY_KIND).filter((f) => f === "landingplatform.png").length, 1, "only the landing places use it");
  for (const skin of ["survey", "thumper"]) assert.ok(paintPlan("trade-landing", skin).backing, skin);
  const entry = JSON.parse(read("MANIFEST.json")).files.find((f) => f.file === "landingplatform.png");
  assert.equal(entry.source, "game-texture");
  assert.equal(entry.texture, "T_UI_IconMapMarkerLandingPLatform_D");
  assert.equal(createHash("sha256").update(read("landingplatform.png")).digest("hex"), entry.sha256);
});

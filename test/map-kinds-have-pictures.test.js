// Every kind the map data holds, on each of the three maps, has a picture or a stated reason for its plain dot (kynes#207).
// The older icon test let any "other-" kind fall to a dot without a word, which is how the Polar Sink's Heat Source lost its picture.
//
// The rows below are the (type, subtype) pairs the maps' data holds: the places file the operator deploys (Hagga Basin and the Deep
// Desert, counted from it), and the Console's rows of the Polar Sink (its public data route, compared kind by kind on 2026-12-13,
// plus the Core Fragments and unnamed nodes reported on 2026-12-24), spelled as the game's marker tables spell them.

import test from "node:test";
import assert from "node:assert/strict";

import { classifyStatic } from "../src/map/web/js/names.js";
import { PAINT, PLAIN_KINDS, hasIcon, hexRgb, iconFile, isHostile, paintPlan } from "../src/map/web/js/icons.js";

const ROWS = {
  HaggaBasin: [
    ["enemy", "EnemyLaborOutpost"], ["enemy", "EnemyOutpost"], ["fortress", "AtreidesFortress"], ["fortress", "HarkonnenFortress"], ["hazard", "Hazard_Drumsand"],
    ["poi", "AqlSietchDoor"], ["poi", "AqlTrialAltar"], ["poi", "AqlTrialEntrance"], ["poi", "Cave"], ["poi", "Ecolab"], ["poi", "OvermapLanding"], ["poi", "Shipwreck"], ["poi", "Sietch"], ["poi", "TradingPost"],
    ["ore", "AzuriteOre"], ["ore", "AzuritePickup"], ["ore", "BasaltOre"], ["ore", "BauxiteOre"], ["ore", "DolomiteRock"], ["ore", "ErythriteOre"], ["ore", "JasmiumOre"], ["ore", "MagnetiteOre"], ["ore", "RhyoliteOre"],
    ["scrap", "ScrapMetalWreckage"], ["scrap", "FuelCellWreckage"], ["scrap", "ScrapElectronics"], ["flora", "PlantFiber"], ["flora", "PrimroseField"], ["flora", "BrittleBush"], ["flora", "SaguaroSeed"], ["flour_sand", "FlourSand"]
  ],
  DeepDesert: [
    ["poi", "BuriedEcolab"], ["poi", "Cave"], ["poi", "Ecolab"], ["poi", "Intel"], ["poi", "PentashieldKey"], ["poi", "SecretDoor"], ["poi", "Shipwreck"],
    ["ore", "StravidiumOre"], ["ore", "TitaniumOre"], ["ore", "MagnetiteOre"], ["ore", "ErythriteOre"], ["scrap", "ScrapMetalWreckage"], ["scrap", "FuelCellWreckage"], ["flora", "PrimroseField"]
  ],
  PolarCap: [
    ["ore", "GlacialIce"], ["ore", "AzuriteOre"], ["ore", "AzuritePickup"], ["ore", "BasaltOre"], ["ore", "ErythriteOre"], ["ore", "RhyoliteOre"], ["ore", "JasmiumOre"], ["ore", "CoreFragment"], ["ore", "PoorIce"],
    ["scrap", "IrradiatedParts"], ["scrap", "SalvagedPlastic"], ["scrap", "ScrapMetalWreckage"], ["scrap", "FuelCellWreckage"],
    ["flora", "BrittleBush"], ["flora", "PrimroseField"],
    ["poi", "HeatSource"], ["poi", "PolarCave"], ["poi", "Cave"], ["poi", "Dungeon"], ["poi", "Shipwreck"], ["enemy", "EnemyOutpost"], ["enemy", "EnemyCamp"]
  ]
};
const kindOf = (type, subtype) => classifyStatic({ id: "t", type, subtype, name: subtype, x: 0, y: 0, z: 0 });

test("every kind the data of each map holds has a picture, or is plain with a stated reason (no silent dot, 'other-' kinds included)", () => {
  const silent = [];
  for (const [map, rows] of Object.entries(ROWS)) {
    for (const [type, subtype] of rows) {
      const it = kindOf(type, subtype);
      if (!hasIcon(it.kk) && !Object.hasOwn(PLAIN_KINDS, it.kk)) silent.push(`${map} ${type}/${subtype} -> ${it.kk}`);
    }
  }
  assert.deepEqual(silent, [], `kinds that fall to a dot without a reason:\n${silent.join("\n")}`);
});

test("Heat Source (Polar Sink) wears the game's heat-source picture, on the map, in the group tooltip and in its filter row", () => {
  const it = kindOf("poi", "HeatSource");
  assert.equal(it.kk, "other-heatsource");
  assert.equal(it.kindLabel, "Heat Source");
  // the game's marker table gives HeatSource the texture T_Ui_Debuff_Burning_Icon_D, the very file the fire hazard already ships
  assert.equal(iconFile(it.kk), "hazard_fire.png");
  assert.equal(paintPlan(it.kk, "survey").style, "glyph");
  assert.equal(isHostile(it.kk), false, "a heat source is a place to warm up, not a danger: no danger ring");
  // the flame is red in the colour looks, to read as heat (#413); its ring is the ordinary one, and Thumper stays one colour
  const lum = (hex) => hexRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  for (const [skin, red] of [["survey", "#b3261e"], ["survey-dark", "#ff6a50"]]) {
    const plan = paintPlan(it.kk, skin);
    assert.equal(plan.hi, red, skin);
    assert.equal(plan.ring, PAINT[skin].ring, `${skin}: the ordinary ring`);
    assert.ok(contrast(red, plan.backing) >= 4.5, `${skin}: ${contrast(red, plan.backing).toFixed(2)}:1`);
  }
  for (const skin of ["thumper", "thumper-light"]) assert.equal(paintPlan(it.kk, skin).hi, PAINT[skin].ink, skin);
});

test("core fragments and poor ice, which the game has no picture for, wear the project's own marks (#410)", () => {
  for (const [sub, file] of [["CoreFragment", "corefragments.webp"], ["PoorIce", "poorice.webp"]]) {
    const kk = kindOf("ore", sub).kk;
    assert.equal(iconFile(kk), file, kk);
    assert.equal(PLAIN_KINDS[kk], undefined, kk);
  }
});


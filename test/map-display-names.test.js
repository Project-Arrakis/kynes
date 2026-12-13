// Display names (#86): one table of internal names, the game's own names everywhere, and no internal name on the page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyStatic, shownName } from "../src/map/web/js/names.js";
import { NODE_NAMES, RESOURCE_INFO } from "../src/map/web/js/resources.js";
import { nodeResource } from "../src/map/web/js/kinds.js";

// Every (type, subtype) the public data of the three maps held on 2026-12-13 -> the game's display name for it (its own marker tables, "XX_" placeholder
// prefix removed) and for a pickup the same name; a pickup's title says "(loose)". When a map's data gains a subtype this fails until the table has it.
const CENSUS = [
  ["ore", "AzuriteOre", "Copper Ore"], ["ore", "AzuritePickup", "Copper Ore"], ["ore", "BasaltOre", "Basalt Stone"], ["ore", "BauxiteOre", "Aluminum Ore"],
  ["ore", "DolomiteOre", "Carbon Ore"], ["ore", "ErythriteOre", "Erythrite Crystal"], ["ore", "GlacialIce", "Glacial Ice"], ["ore", "IrradiatedParts", "Chromium Wreckage"],
  ["ore", "JasmiumOre", "Jasmium Crystal"], ["ore", "MagnetiteOre", "Iron Ore"], ["ore", "RhyoliteOre", "Granite Stone"], ["ore", "RhyolitePickup", "Granite Stone"],
  ["ore", "SalvagedPlastic", "Salvaged Plastic"], ["ore", "StravidiumOre", "Stravidium Mass"], ["ore", "TitaniumOre", "Titanium Ore"],
  ["scrap", "FuelCellPart", "Fuel Cell"], ["scrap", "FuelCellWreckage", "Fuel Cell"], ["scrap", "ScrapElectronics", "Salvaged Metal"], ["scrap", "ScrapElectronicsWreckage", "Salvaged Metal"], ["scrap", "ImpureFuel", "Fuel Cell"],
  ["scrap", "ScrapMetal", "Salvaged Metal"], ["scrap", "ScrapMetalPart", "Salvaged Metal"], ["scrap", "ScrapMetalWreckage", "Salvaged Metal"],
  ["flora", "BrittleBush", "Brittle Bush"], ["flora", "PrimroseField", "Primrose Field"], ["flora", "Saguaro", "Agave Seeds"]
];
const slugOf = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

test("display names (86): every internal subtype the three maps hold has an entry in the one table, and the right game name", () => {
  for (const [type, sub, name] of CENSUS) {
    assert.ok(Object.hasOwn(NODE_NAMES, slugOf(sub)), `${type}/${sub} has no entry in NODE_NAMES (a subtype with no display name)`);
    const info = nodeResource(sub);
    assert.equal(RESOURCE_INFO[info.slug].name, name, `${sub} is ${name}`);
    const item = classifyStatic({ id: "t", type, subtype: sub, name: sub, x: 0, y: 0 });
    assert.equal(item.kindLabel, name, `${sub}: the legend row`);
    assert.equal(item.title, `${name}${info.loose ? " (loose)" : ""}`, `${sub}: the hover title and the card`);
  }
});

test("display names (86): no title, legend row or card line is an internal name (CamelCase, underscores, a Part or Wreckage suffix)", () => {
  const internal = /[a-z][A-Z]|_|Wreckage|Pickup|\bPart\b/;
  for (const [type, sub] of CENSUS) {
    // the Polar Sink's rows carry name = the internal subtype; the card's Name line used to show it
    const item = classifyStatic({ id: "t", type, subtype: sub, name: sub, x: 0, y: 0 });
    for (const text of [item.title, item.kindLabel]) assert.ok(!internal.test(text.replace("Chromium Wreckage", "")), `${sub}: "${text}" reads as an internal name`);
    assert.equal(shownName(item), "", `${sub}: the internal name is not shown as a Name line`);
  }
});

test("display names (86): a real place name still shows, and a name that only repeats the subtype does not", () => {
  const cave = classifyStatic({ id: "c", type: "poi", subtype: "Cave", name: "Among the Stones", x: 0, y: 0 });
  assert.equal(shownName(cave), "Among the Stones");
  const camp = classifyStatic({ id: "e", type: "enemy", subtype: "EnemyCamp", name: "EnemyCamp", x: 0, y: 0 });
  assert.equal(shownName(camp), "", "a place whose name is its subtype repeated");
  assert.equal(shownName({ name: "Salvaged Metal", title: "Salvaged Metal", cat: "scrap", subtype: "ScrapElectronics" }), "");
  assert.equal(shownName(null), "");
});

test("display names (86): the table agrees with the resource list: every target is a known resource and every resource has a key", () => {
  for (const [k, [slug]] of Object.entries(NODE_NAMES)) assert.ok(slug in RESOURCE_INFO, `${k} -> ${slug} is a known resource`);
  const targets = new Set(Object.values(NODE_NAMES).map((v) => v[0]));
  for (const slug of Object.keys(RESOURCE_INFO)) if (slug !== "flour") assert.ok(targets.has(slug), `${slug} has an internal name in the table`);
  // keys are the lower-case letters-and-digits form the lookup uses
  for (const k of Object.keys(NODE_NAMES)) assert.equal(k, slugOf(k));
});

test("display names (86): a subtype not in the table still finds its resource by its beginning, and an unknown one is tidied, never internal", () => {
  assert.equal(classifyStatic({ id: "t", type: "scrap", subtype: "ScrapMetalDebris", x: 0, y: 0 }).kk, "res-scrapmetal", "a new spelling of a known node");
  const unknown = classifyStatic({ id: "t", type: "scrap", subtype: "ShinyNewThing", x: 0, y: 0 });
  assert.equal(unknown.title, "Shiny New Thing", "tidied into words");
});

test("display names (86): the card reads its Name line from shownName", () => {
  assert.match(readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8"), /if \(shownName\(item\)\) dd\.push/);
});

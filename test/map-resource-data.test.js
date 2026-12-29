// Which resources each map can have, what the game calls them, and what is on the map at all (issues 62, 63, 64).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAP_RESOURCES, RESOURCE_INFO, aliasSub, insidePlayable, playableArea, resourceAllowed, resourceName, resourceTip } from "../src/map/web/js/resources.js";
import { CANONICAL, canonicalFor, staticKind } from "../src/map/web/js/kinds.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { onMap } from "../src/map/staticStore.js";
import { MAPS } from "../src/map/catalog.js";
import { SECTOR_GRID } from "../src/map/web/js/place.js";
import { ICON_BY_KIND, PLAIN_KINDS } from "../src/map/web/js/icons.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// One sample node per resource: the legend lists what a map's data has, so a test gives it data.
const SAMPLE = { azurite: ["ore", "AzuriteOre"], basalt: ["ore", "BasaltOre"], bauxite: ["ore", "BauxiteOre"], dolomite: ["ore", "DolomiteOre"], erythrite: ["ore", "ErythriteOre"], jasmium: ["ore", "JasmiumOre"], magnetite: ["ore", "MagnetiteOre"], rhyolite: ["ore", "RhyoliteOre"], stravidium: ["ore", "StravidiumOre"], titanium: ["ore", "TitaniumOre"], glacialice: ["ore", "GlacialIce"], scrapmetal: ["scrap", "ScrapMetal"], fuelcell: ["scrap", "FuelCellWreckage"], salvagedplastic: ["scrap", "SalvagedPlastic"], irradiatedparts: ["scrap", "IrradiatedParts"], primrose: ["flora", "PrimroseField"], brittlebush: ["flora", "BrittleBush"], saguaro: ["flora", "Saguaro"], flour: ["flour_sand", null, "Flour Sand"] };
const itemsFor = (list) => list.map((s, i) => classifyStatic({ id: `s${i}`, type: SAMPLE[s][0], ...(SAMPLE[s][1] ? { subtype: SAMPLE[s][1] } : {}), ...(SAMPLE[s][2] ? { name: SAMPLE[s][2] } : {}), x: 0, y: 0 }));
const rowsOf = (mapKey, items = itemsFor(MAP_RESOURCES[mapKey])) => buildTree({ mapKey, items }).groups.find((g) => g.key === "resource")?.rows ?? [];

test("resource names (64): every resource the page can list has the game's display name and a short tip, with no marker-table leftovers", () => {
  for (const [slug, info] of Object.entries(RESOURCE_INFO)) {
    assert.ok(info.name && /^[A-Z][A-Za-z ()]+$/.test(info.name), `${slug}: ${info.name}`);
    assert.ok(!/^XX_/.test(info.name) && !/scrap electronics/i.test(info.name));
    assert.equal(info.tip, undefined, `${slug}: no hand-written mechanics claim`);
    const tip = resourceTip(slug);
    if (Object.values(MAP_RESOURCES).some((l) => l.includes(slug))) assert.match(tip, /^Marked on: [A-Za-z ,]+\.$/, `${slug}: the tip says where it is marked, nothing else`);
    else assert.equal(tip, "", `${slug}: a retired kind no map lists has no tip`);
    assert.ok(!/refin|ingot|gives|drop|craft|base material/i.test(tip));
    assert.equal(resourceName(slug), info.name);
  }
  // the names the game's own map legend and item tables use
  const game = { azurite: "Copper Ore", basalt: "Basalt Stone", bauxite: "Aluminum Ore", dolomite: "Carbon Ore", erythrite: "Erythrite Crystal", jasmium: "Jasmium Crystal", magnetite: "Iron Ore", rhyolite: "Granite Stone", stravidium: "Stravidium Mass", titanium: "Titanium Ore", glacialice: "Glacial Ice", scrapmetal: "Salvaged Metal", fuelcell: "Fuel Cell", flour: "Flour Sand", primrose: "Primrose Field", brittlebush: "Brittle Bush", saguaro: "Agave Seeds", salvagedplastic: "Salvaged Plastic", irradiatedparts: "Chromium Wreckage" };
  for (const [slug, name] of Object.entries(game)) assert.equal(RESOURCE_INFO[slug].name, name, slug);
  assert.deepEqual(Object.keys(RESOURCE_INFO).sort(), Object.keys(game).sort(), "no resource without a game name");
});

test("resource names (64): the nodes, the rows and the list say the same name; every listed kind has a picture or a reason it has none", () => {
  // the piles the game calls scrap electronics are filed under Salvaged Metal (one row, one picture), and impure fuel under Fuel Cell, as the operator's own map files them
  assert.equal(aliasSub("scrapelectronicswreckage"), "scrapmetalwreckage"); assert.equal(aliasSub("impurefuel"), "fuelcell"); assert.equal(aliasSub("azuriteore"), "azuriteore");
  for (const sub of ["ScrapElectronics", "ScrapElectronicsWreckage", "ScrapElectronicsPart"]) assert.deepEqual(staticKind("scrap", sub, "x"), { key: "res-scrapmetal", group: "resource", label: "Salvaged Metal" }, sub);
  assert.equal(staticKind("scrap", "ImpureFuel", "x").key, "res-fuelcell");
  assert.equal(staticKind("ore", "AzuriteOre", "x").label, "Copper Ore");
  assert.equal(staticKind("flora", "BrittleBush", "x").label, "Brittle Bush");
  assert.equal(staticKind("scrap", "IrradiatedParts", "x").label, "Chromium Wreckage");
  for (const rows of Object.values(CANONICAL).filter(Array.isArray)) for (const [key] of rows) assert.ok(key in ICON_BY_KIND || key in PLAIN_KINDS || !key.startsWith("res-"), `${key} has a picture or a decided plain marker`);
  const rows = rowsOf("DeepDesert");
  assert.ok(rows.find((r) => r.key === "res-titanium").tip.length > 0, "a row carries its tip");
  assert.match(text("src/map/web/js/panels.js"), /title: row\.tip \? `\$\{row\.tip\} \$\{title\}`/);
});

test("per-map resources (63): the legend lists what the map's data has (no hand-kept rows); Jasmium is not in the Deep Desert", () => {
  for (const key of Object.keys(MAP_RESOURCES)) { assert.equal(canonicalFor(key).resource.length, 0, `${key}: no resource row without data`); assert.equal(rowsOf(key, []).length, 0, `${key}: no data, no rows`); }
  const keys = (m) => rowsOf(m).map((r) => r.key.replace(/^res-/, ""));
  assert.ok(keys("HaggaBasin").includes("jasmium") && keys("PolarCap").includes("jasmium") && !keys("DeepDesert").includes("jasmium"));
  assert.ok(keys("DeepDesert").includes("titanium") && keys("DeepDesert").includes("stravidium"));
  assert.ok(!keys("HaggaBasin").includes("titanium") && !keys("HaggaBasin").includes("stravidium") && !keys("PolarCap").includes("titanium"));
  assert.ok(keys("PolarCap").includes("salvagedplastic") && !keys("HaggaBasin").includes("salvagedplastic"));
  for (const [map, list] of Object.entries(MAP_RESOURCES)) {
    assert.deepEqual(keys(map).sort(), [...list].sort(), map);
    for (const slug of list) assert.ok(slug in RESOURCE_INFO, `${map}: ${slug} is a known resource`);
  }
  assert.deepEqual(MAP_RESOURCES.DeepDesert.filter((s) => !["brittlebush", "saguaro"].includes(s)).sort(), ["azurite", "basalt", "bauxite", "dolomite", "erythrite", "flour", "fuelcell", "magnetite", "rhyolite", "scrapmetal", "stravidium", "titanium"]);
  assert.equal(canonicalFor("Nowhere"), CANONICAL, "an unknown map keeps the whole list");
  assert.equal(buildTree({}).groups.find((g) => g.key === "resource").rows.length, Object.keys(RESOURCE_INFO).length, "no map named: every resource");
});

test("per-map resources (63): resourceAllowed judges by map and lets an unknown kind through", () => {
  assert.equal(resourceAllowed("DeepDesert", "res-jasmium"), false);
  assert.equal(resourceAllowed("HaggaBasin", "res-jasmium"), true);
  assert.equal(resourceAllowed("DeepDesert", "res-something-new"), true);
  assert.equal(resourceAllowed("Unknown", "res-jasmium"), true);
  assert.equal(onMap("DeepDesert", { type: "ore", subtype: "JasmiumOre", x: 0, y: 0 }), false);
  assert.equal(onMap("DeepDesert", { type: "ore", subtype: "TitaniumOre", x: 0, y: 0 }), true);
  assert.equal(onMap("DeepDesert", { type: "poi", subtype: "Cave", x: 9e9, y: 0 }), true, "only resource nodes are judged");
});

test("markers outside the map (62): the Deep Desert's area is its sector grid, the others' their frame; a node outside is dropped", () => {
  const g = SECTOR_GRID;
  const dd = playableArea("DeepDesert", null);
  assert.deepEqual(dd, { minX: g.x0, maxX: g.x0 + 9 * g.cellX, minY: g.yTop - 9 * g.cellY, maxY: g.yTop });
  for (const [x, y] of [[0, 0], [dd.minX, dd.minY], [dd.maxX, dd.maxY]]) assert.equal(insidePlayable(dd, x, y), true);
  // beyond the grid at the bottom (world +y is down: the top is the larger y... the grid's low y edge) and the right
  for (const [x, y] of [[dd.maxX + 1, 0], [0, dd.minY - 1], [0, dd.maxY + 1], [dd.minX - 1, 0]]) assert.equal(insidePlayable(dd, x, y), false, `${x},${y}`);
  assert.equal(onMap("DeepDesert", { type: "ore", subtype: "BasaltOre", x: dd.maxX + 5000, y: 0 }), false);
  assert.equal(onMap("DeepDesert", { type: "scrap", subtype: "ScrapMetalWreckage", x: 0, y: dd.minY - 5000 }), false);
  assert.equal(onMap("DeepDesert", { type: "ore", subtype: "BasaltOre", x: 1000, y: 1000 }), true);
  const h = MAPS.HaggaBasin;
  assert.equal(onMap("HaggaBasin", { type: "ore", subtype: "BasaltOre", x: h.maxX + 1, y: 0 }), false);
  assert.equal(onMap("HaggaBasin", { type: "ore", subtype: "BasaltOre", x: h.minX + 1, y: h.maxY - 1 }), true);
  assert.equal(insidePlayable(null, 1e12, 1e12), true, "no area to judge by: on the map");
});

test("per-map rows (review): a retired kind no map lists passes; the subtype-or-name is judged like the page; a shipwreck place is never dropped; places files are filtered too", () => {
  assert.equal(resourceAllowed("DeepDesert", "res-scrapelectronics"), true, "a retired kind passes (no node produces it any more)");
  assert.equal(onMap("HaggaBasin", { type: "scrap", subtype: "ScrapElectronics", x: 0, y: 0 }), true);
  assert.equal(onMap("DeepDesert", { type: "ore", name: "JasmiumOre", x: 0, y: 0 }), false, "no subtype: the name decides, as on the page");
  const dd = playableArea("DeepDesert", null);
  assert.equal(onMap("DeepDesert", { type: "scrap", subtype: "Shipwreck", x: dd.maxX + 9000, y: 0 }), true, "a shipwreck is a place");
  assert.equal(onMap("DeepDesert", { type: "scrap", subtype: "ScrapMetalWreckage", x: dd.maxX + 9000, y: 0 }), false, "a wreckage is a node");
  assert.equal(staticKind("flora", "BrittleThing", "x").label, "Brittle Bush");
});

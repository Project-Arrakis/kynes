import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { CANONICAL, GROUPS, LIVE_LAYERS, MATERIALS } from "../src/map/web/js/kinds.js";
import {
  AREA_SYMBOLS, ICON_BASE, ICON_BY_KIND, PAINT, PLAIN_KINDS, badgeText, dotColor, dotPaint, hasIcon, hexRgb, iconFile, iconUrl, isHostile, isLandmark, paintPlan, remap, styleOf, tintPixels
} from "../src/map/web/js/icons.js";
import { CELL_CAP, CLUSTER_STEPS, FIELD_PX, LEVELS, MAX_MARKERS, buildClusters, cellWorld, countMarkers, countBudget, createClusterCache, fieldPx, fieldScale, groupKey, groupMaxPx, groupPx, groupScale, layoutCells, levelFor, levelIndexFor } from "../src/map/web/js/cluster.js";
import { describeMark, markIconKind, nextStopIndex, stepText, summaryText } from "../src/map/web/js/describe.js";
import { createIconPainter } from "../src/map/web/js/iconPaint.js";
import { POI, RESOURCE_SUBS } from "../scripts/map-fake-console.js";
import { SUBTYPES as PLACE_SUBTYPES } from "../scripts/places-from-export.js";
import { OPT_DEFAULTS, decodeFilters, defaultState, encodeFilters } from "../src/map/web/js/filters.js";
import { fiefItem } from "../src/map/web/js/fiefs.js";
import { SKINS, createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

const here = (p) => new URL(`../${p}`, import.meta.url);
const text = (p) => readFileSync(here(p), "utf8");
const ICON_DIR = here("src/map/web/icons/");

function luminance(hex) {
  const lin = hexRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---- every kind the page can show ----------------------------------------------------------------------------------------------
const stat = (type, subtype) => classifyStatic({ id: "t", type, subtype, name: subtype, x: 0, y: 0, z: 0 });
const ORES = ["AzuriteOre", "BasaltOre", "BauxiteOre", "DolomiteOre", "ErythriteOre", "JasmiumOre", "MagnetiteOre", "RhyoliteOre", "StravidiumOre", "TitaniumOre", "AzuritePickup", "DolomiteRock", "CoreFragment", "GlacialIce", "PoorIce"];
const HOUSES = ["Alexin", "Argosaz", "Dyvetz", "Ecaz", "Hagal", "Hurata", "Imota", "Kenola", "Lindaren", "Maros", "Mikarrol", "Moritani", "Mutelli", "Novebruns", "Richese", "Sor", "Spinette", "Taligari", "Thorvald", "Tseida", "Varota", "Vernius", "Wallach", "Wayku", "Wydras"];
// Every (type, subtype) the page knows by name (docs/map.md, "Subtypes the page knows" and "Kinds the file adds").
const KNOWN_ROWS = [
  ...ORES.map((s) => ["ore", s]),
  ["scrap", "ScrapMetal"], ["scrap", "ScrapMetalWreckage"], ["scrap", "FuelCellWreckage"], ["scrap", "ScrapElectronics"], ["scrap", "SalvagedPlastic"],
  ["flora", "PrimroseField"], ["flora", "BrittleBush"], ["flora", "Saguaro"], ["flora", "SaguaroSeed"],
  ["flour_sand", "FlourSand"], ["spice", "Large"], ["spice_active", "Large"],
  ["poi", "Cave"], ["poi", "Sietch"], ["poi", "Ecolab"], ["poi", "BuriedEcolab"], ["poi", "Shipwreck"], ["poi", "Dungeon"], ["poi", "TradingPost"], ["poi", "TaxiService"], ["poi", "Taxi"],
  ["poi", "OvermapLanding"], ["poi", "AqlTrialAltar"], ["poi", "AqlTrialEntrance"], ["poi", "AqlSietchDoor"], ["poi", "ExplorationPointOfInterest"], ["poi", "PentashieldKey"], ["poi", "SecretDoor"],
  ["poi", "SurveyPoint"], ["poi", "Intel"], ["poi", "HeatSource"],
  ["trainer", "TrainerBeneGesserit"], ["trainer", "TrainerMentat"], ["trainer", "TrainerPlanetologist"], ["trainer", "TrainerSwordmaster"], ["trainer", "TrainerTrooper"],
  ...HOUSES.map((h) => ["house_representative", `HouseRepresentative${h}`]),
  ["fortress", "AtreidesFortress"], ["fortress", "HarkonnenFortress"], ["enemy", "EnemyCamp"], ["enemy", "EnemyOutpost"], ["enemy", "EnemyLaborOutpost"],
  ["hazard", "Hazard_Quicksand"], ["hazard", "Hazard_Drumsand"], ["hazard", "Hazard_Radiation"], ["hazard", "Hazard_Fire"], ["hazard", "Hazard_Poison"]
];
const LIVE_ROWS = LIVE_LAYERS.flatMap((l) => l.rows.map((r) => r.key));
const CANON = Object.values(CANONICAL).flatMap((rows) => rows.map(([key]) => key));
// What the fake Console and its fake resource feed emit: the nearest thing to recorded names (they mirror the real feeds' types).
const FEED_ROWS = [...Object.entries(POI).flatMap(([type, subs]) => subs.map((s) => [type, s])), ...Object.entries(RESOURCE_SUBS).flatMap(([type, subs]) => subs.map((s) => [type, s]))];
// What the places file can carry: every subtype the converter of the game-data export lets through (scripts/places-from-export.js), as the page sees it.
const PLACE_ROWS = [...Object.entries(PLACE_SUBTYPES).map(([sub, spec]) => [spec.type, spec.to || sub]), ["poi", "BuriedEcolab"]];
const EMITTED = new Set([...KNOWN_ROWS.map(([t, s]) => stat(t, s).kk), ...FEED_ROWS.map(([t, s]) => stat(t, s).kk), ...PLACE_ROWS.map(([t, s]) => stat(t, s).kk), ...CANON, ...LIVE_ROWS,
  ...["worm", "breach", "storm", "coriolis", "field", "ship"].map((k) => classifyLive({ i: "x:1", k, c: "large", x: 0, y: 0, z: 0 }).kk), fiefItem({ id: "1", name: "x", x: 0, y: 0 }).kk]);

test("icons: every kind of the filter panel and every kind the row mapper can emit has an icon, or is plain on purpose", () => {
  for (const kk of CANON) assert.ok(hasIcon(kk) || Object.hasOwn(PLAIN_KINDS, kk), `${kk} is a canonical row and has no icon and is not plain on purpose`);
  for (const kk of LIVE_ROWS) assert.ok(hasIcon(kk), `${kk} is a live row and has no icon`);
  for (const kk of EMITTED) {
    if (hasIcon(kk)) continue;
    assert.ok(Object.hasOwn(PLAIN_KINDS, kk), `${kk} has no icon and is not listed as plain (PLAIN_KINDS) in icons.js (an "other-" kind too: that is how the Heat Source lost its picture, #207)`);
  }
});

test("icons: every (type, subtype) the page knows, the fake feeds send or the places file carries has a picture or a stated reason: no kind falls to a grey dot unnoticed (#207)", () => {
  const silent = [...KNOWN_ROWS, ...FEED_ROWS, ...PLACE_ROWS].map(([t, s]) => [t, s, stat(t, s).kk]).filter(([, , kk]) => !hasIcon(kk) && !Object.hasOwn(PLAIN_KINDS, kk));
  assert.deepEqual(silent, [], `kinds with neither a picture nor a reason: ${silent.map((r) => r.join(" -> ")).join(", ")}`);
  // a subtype from a future update is the one kind that may be a dot without a reason, and it is told apart by its group colour
  assert.equal(hasIcon(stat("poi", "SomethingFromAFutureUpdate").kk), false);
});

test("icons: the kinds without an icon say so explicitly, and fall back to a dot in the colour of their group", () => {
  for (const [kk, why] of Object.entries(PLAIN_KINDS)) {
    assert.equal(hasIcon(kk), false, `${kk} is listed as plain but has an icon`);
    assert.ok(why.length > 8, `${kk} needs a reason`);
    assert.ok(EMITTED.has(kk), `${kk} is listed as plain but nothing emits it`);
  }
  assert.ok("obj-surveypoint" in PLAIN_KINDS, "the game has no picture for a survey point");
  assert.equal(iconFile("poi-dungeon"), "dungeon.png", "a dungeon wears the game's dungeon marker (#324)");
  assert.equal(iconFile("something-unknown"), null);
  assert.equal(iconFile("__proto__"), null);
  assert.equal(iconFile(undefined), null);
  assert.equal(dotColor("poi-newkind"), GROUPS.find((g) => g.key === "poi").color);
  assert.equal(dotColor("trade-newkind"), GROUPS.find((g) => g.key === "trade").color);
  assert.equal(dotColor("other-whatever"), GROUPS.find((g) => g.key === "other").color);
  assert.equal(paintPlan("obj-surveypoint", "survey"), null);
});

test("icons: no registered kind is an orphan (each is a row the page can show), and a kind never has two pictures", () => {
  for (const kk of Object.keys(ICON_BY_KIND)) assert.ok(EMITTED.has(kk), `${kk} has an icon but no row can show it`);
  assert.match(String(iconFile("spice-active")), /spicefieldlarge/);
  assert.equal(iconFile("spice-active"), iconFile("spice-idle"));
  assert.equal(iconFile("spice-active"), iconFile("spice-live"), "spice has ONE picture for every blow state");
  for (const m of Object.keys(MATERIALS)) assert.ok(hasIcon(`res-${m}`) || Object.hasOwn(PLAIN_KINDS, `res-${m}`), `ore ${m} has a picture or a stated reason it has none`);
});

test("icons: the Prescience card's rows wear the picture of the kind they are about", () => {
  for (const k of ["live-storm", "spice-live", "live-ship"]) assert.ok(hasIcon(k), `${k} has a picture`);
  assert.equal(Object.hasOwn(PLAIN_KINDS, "live-ship"), false);
});


test("icons: a subtype the feed spells differently still finds its kind and its picture (Wreckage suffixes, every name the fake feeds emit)", () => {
  for (const [type, sub, kk] of [
    ["scrap", "ScrapElectronics", "res-scrapmetal"], ["scrap", "ScrapElectronicsWreckage", "res-scrapmetal"],
    ["scrap", "SalvagedPlastic", "res-salvagedplastic"], ["scrap", "SalvagedPlasticWreckage", "res-salvagedplastic"],
    ["scrap", "ScrapMetalWreckage", "res-scrapmetal"], ["scrap", "FuelCellWreckage", "res-fuelcell"],
    ["flora", "PlantFiber", "res-plantfiber"], ["flora", "SaguaroSeed", "res-saguaro"]
  ]) {
    const got = stat(type, sub).kk;
    assert.equal(got, kk, `${type}/${sub}`);
    assert.ok(hasIcon(got), `${got} has a picture`);
  }
  // every (type, subtype) the fake Console and the fake resource feed can send has a picture, or is plain on purpose
  for (const [type, sub] of FEED_ROWS) {
    const kk = stat(type, sub).kk;
    assert.ok(hasIcon(kk) || Object.hasOwn(PLAIN_KINDS, kk), `${type}/${sub} -> ${kk} has neither a picture nor a plain-on-purpose entry`);
  }
  // an enemy base the page has no name for wears the enemy-camp picture and is still a danger; an unknown place is a plain dot
  assert.equal(iconFile("enemy-somenewcamp"), iconFile("enemy-enemycamp"));
  assert.equal(isHostile("enemy-somenewcamp"), true);
  assert.equal(hasIcon(stat("poi", "SomethingFromAFutureUpdate").kk), false);
});

// ---- the files ----------------------------------------------------------------------------------------------------------------
const MANIFEST = JSON.parse(text("src/map/web/icons/MANIFEST.json"));
const onDisk = () => readdirSync(ICON_DIR).filter((f) => f !== "MANIFEST.json").sort();

test("icons: every file the registry names exists and is in the manifest; the folder and the manifest agree both ways", () => {
  const listed = MANIFEST.files.map((f) => f.file);
  assert.equal(new Set(listed).size, listed.length, "a file is listed twice");
  assert.deepEqual([...listed].sort(), onDisk(), "a file in src/map/web/icons/ is missing from MANIFEST.json, or the manifest lists a file that is not there");
  for (const [kk, file] of Object.entries({ ...ICON_BY_KIND, ...AREA_SYMBOLS })) assert.ok(listed.includes(file), `${kk} -> ${file} is not in the manifest`);
  const used = new Set([...Object.values(ICON_BY_KIND), ...Object.values(AREA_SYMBOLS)]);
  for (const file of listed) assert.ok(used.has(file), `${file} is shipped but no kind uses it`);
  assert.ok(ICON_BASE.startsWith("/") && iconUrl("cave.webp") === "/icons/cave.webp");
});

test("icons: the manifest records each file's SHA-256 and a source, and every file is small", () => {
  let total = 0;
  for (const f of MANIFEST.files) {
    const bytes = readFileSync(new URL(f.file, ICON_DIR));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), f.sha256, `${f.file}: the file changed, the manifest did not`);
    assert.match(f.file, /^[A-Za-z0-9_]+\.(png|webp)$/);
    assert.ok(Object.hasOwn(MANIFEST.sources, f.source), `${f.file}: unknown source ${f.source}`);
    if (f.source === "game-texture" || f.source === "framed-game-texture") assert.match(f.texture, /^T_[A-Za-z0-9_]+_D$/, `${f.file} names its game texture`);
    else assert.equal(f.texture, null);
    assert.ok(bytes.length <= 32_000, `${f.file} is ${bytes.length} bytes`);
    total += statSync(new URL(f.file, ICON_DIR)).size;
  }
  assert.ok(total <= 800_000, `the icons weigh ${total} bytes`);
});

test("icons: the notice says Funcom's art, not covered by the project licence, removed on request; the manifest names where the console set comes from", () => {
  const notice = text("NOTICE");
  assert.match(notice, /src\/map\/web\/icons\//);
  assert.match(notice, /Funcom\s+art/);
  assert.match(notice, /not\s+covered\s+by\s+this\s+project's\s+licence/);
  assert.match(notice, /removed\s+on\s+request/);
  assert.match(MANIFEST.notice, /Funcom/);
  assert.match(MANIFEST.notice, /removed on request/);
  assert.match(MANIFEST.sources["console-marker-set"], /Red-Blink\/dune-awakening-selfhost-docker/, "the console set names the project it was copied from");
  assert.match(MANIFEST.sources["console-marker-set"], /unchanged/);
});

test("icons: the statements that said 'no pictures' now name the one exception (the marker icons), so no document contradicts the repository", () => {
  for (const f of ["Dockerfile", "docs/deploy.md", "docs/map.md", "CONTRIBUTING.md", ".github/PULL_REQUEST_TEMPLATE.md", ".gitignore"]) {
    assert.match(text(f), /src\/map\/web\/icons\//, `${f} still says there are no pictures at all`);
  }
});

test("icons: nothing private is written in the manifest, the registry or the other new modules (paths, machines)", () => {
  for (const [name, body] of [["manifest", JSON.stringify(MANIFEST)], ["registry", text("src/map/web/js/icons.js")], ["painter", text("src/map/web/js/iconPaint.js")], ["clusters", text("src/map/web/js/cluster.js")], ["describe", text("src/map/web/js/describe.js")]]) {
    assert.ok(!/(?<![A-Za-z])[A-Za-z]:[\\/]|\/Users\/|\/home\/|\.lan\b/.test(body), `${name} names a path or a machine`);
  }
});

// ---- skins change the paint, never the shape --------------------------------------------------------------------------------------------
test("skins: both skins draw the same file for every kind; only the colours differ", () => {
  for (const kk of Object.keys(ICON_BY_KIND)) {
    const s = paintPlan(kk, "survey");
    const t = paintPlan(kk, "thumper");
    assert.equal(s.file, t.file, kk);
    assert.equal(s.style, t.style, kk);
    assert.equal(s.file, iconFile(kk), kk);
  }
});

test("skins: Survey keeps a coloured badge as it is and draws a glyph as ink on parchment; Thumper makes everything phosphor, amber for danger", () => {
  const badge = paintPlan("poi-cave", "survey");
  assert.equal(badge.style, "badge");
  assert.equal(badge.recolour, false, "Survey keeps the badge's colours");
  const glyph = paintPlan("intel-intel", "survey");
  assert.deepEqual([glyph.style, glyph.backing, glyph.hi], ["glyph", PAINT.survey.backing, PAINT.survey.ink]);
  const tBadge = paintPlan("poi-cave", "thumper");
  assert.deepEqual([tBadge.recolour, tBadge.levels, tBadge.hi], [true, true, PAINT.thumper.ink]);
  const tGlyph = paintPlan("intel-intel", "thumper");
  assert.deepEqual([tGlyph.backing, tGlyph.hi, tGlyph.ring], [PAINT.thumper.backing, PAINT.thumper.ink, PAINT.thumper.ring]);
  for (const kk of ["enemy-enemycamp", "enemy-atreidesfortress", "hazard-hazardquicksand", "live-worm", "live-storm"]) {
    assert.ok(isHostile(kk), kk);
    assert.equal(paintPlan(kk, "thumper").hi, PAINT.thumper.hostile, `${kk} is amber in Thumper`);
  }
  for (const kk of ["res-azurite", "poi-cave", "trainer-trainermentat", "rep-houserepresentativeecaz", "spice-idle", "intel-intel"]) assert.equal(isHostile(kk), false, kk);
  assert.notEqual(PAINT.thumper.hostile, PAINT.thumper.ink);
  assert.equal(styleOf("a.png"), "glyph");
  assert.equal(styleOf("a.webp"), "badge");
});

test("skins: a danger is told by more than its colour: a thick ring on a glyph, a ring round a badge, in both skins", () => {
  for (const skin of ["survey", "thumper"]) {
    const glyph = paintPlan("hazard-hazardquicksand", skin);
    assert.equal(glyph.ring, PAINT[skin].hostile);
    assert.ok(glyph.ringW > paintPlan("intel-intel", skin).ringW, `${skin}: the danger ring is thicker`);
    for (const kk of ["enemy-enemycamp", "enemy-atreidesfortress", "enemy-enemylaboroutpost"]) {
      const p = paintPlan(kk, skin);
      assert.ok(p.frame && p.frame.color === PAINT[skin].hostile, `${skin} ${kk}: a ring round the badge`);
    }
    assert.equal(paintPlan("poi-cave", skin).frame, null, "a place that is no danger has no danger ring");
  }
});

test("skins: in Thumper the Sietch has a double ring and the Cave does not, so the two never look alike; Survey tells them by colour", () => {
  assert.ok(paintPlan("poi-sietch", "thumper").frame?.double);
  assert.equal(paintPlan("poi-cave", "thumper").frame, null);
  assert.equal(paintPlan("poi-sietch", "survey").frame, null);
  assert.notEqual(iconFile("poi-sietch"), iconFile("poi-cave"));
});

test("skins: a plain dot is the group's colour in Survey and a phosphor outline in Thumper (amber only for a danger)", () => {
  const s = dotPaint("poi-newkind", "survey");
  assert.equal(s.fill, dotColor("poi-newkind"));
  const t = dotPaint("poi-newkind", "thumper");
  assert.deepEqual([t.fill, t.stroke], [PAINT.thumper.backing, PAINT.thumper.ring]);
  assert.equal(dotPaint("enemy-futurecamp", "thumper").stroke, PAINT.thumper.hostile);
  assert.equal(dotPaint("obj-surveypoint", "thumper").stroke, PAINT.thumper.ring, "not the colour of its group");
  assert.ok(contrast(PAINT.thumper.ring, PAINT.thumper.backing) >= 4.5);
});

test("skins: the paint colours are the skins' own chip colours, and each reads at 4.5:1 or better (7:1 for the glyph itself)", () => {
  for (const name of Object.keys(PAINT)) {
    assert.equal(PAINT[name].backing, SKINS[name].chipBg, `${name}: backing`);
    assert.equal(PAINT[name].ink, SKINS[name].ink, `${name}: ink`);
    assert.ok(contrast(PAINT[name].ink, PAINT[name].backing) >= 7, `${name}: glyph ${contrast(PAINT[name].ink, PAINT[name].backing).toFixed(2)}:1`);
    assert.ok(contrast(PAINT[name].ring, PAINT[name].backing) >= 4.5, `${name}: ring`);
    assert.ok(contrast(PAINT[name].hostile, PAINT[name].backing) >= 4.5, `${name}: danger colour ${contrast(PAINT[name].hostile, PAINT[name].backing).toFixed(2)}:1`);
  }
  // the count badge is drawn in the plates' colours
  for (const [name, S] of Object.entries(SKINS)) assert.ok(contrast(S.chipInk, S.chipBg) >= 4.5, `${name}: badge text`);
  // in Thumper amber means a danger and nothing else: the worm's arrow is the danger colour, the spice event is not
  assert.equal(SKINS.thumper.worm, PAINT.thumper.hostile);
});

test("skins: Thumper's recolouring stretches a dark badge so its glyph still shows, and keeps alpha", () => {
  const lo = hexRgb(PAINT.thumper.backing); const hi = hexRgb(PAINT.thumper.ink);
  // a murky badge: fill 20, glyph 70 (on a 0..255 scale), plus a transparent corner
  const px = new Uint8ClampedArray(100 * 4);
  for (let i = 0; i < 100; i += 1) { const v = i < 60 ? 20 : i < 95 ? 70 : 0; px.set([v, v, v, i < 95 ? 255 : 0], i * 4); }
  remap(px, lo, hi, { levels: true });
  const glyph = px[70 * 4 + 1]; const fill = px[10 * 4 + 1];
  assert.ok(glyph - fill >= 0.6 * (hi[1] - lo[1]), `glyph ${glyph} vs fill ${fill}: not stretched`);
  assert.equal(px[97 * 4 + 3], 0, "a transparent pixel stays transparent");
  assert.equal(px[10 * 4 + 3], 255);
  // without levels a white pixel is the light colour and a black one the dark colour (a glyph)
  const g = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  remap(g, hexRgb("#f0e4c2"), hexRgb("#3a2a14"));
  assert.deepEqual([...g], [0x3a, 0x2a, 0x14, 255, 0xf0, 0xe4, 0xc2, 255]);
});

// ---- groups -----------------------------------------------------------------------------------------------------------------------------
// A made-up field: three kinds, some clumps near each other and some far apart.
function field() {
  const items = [];
  let id = 0;
  const clump = (kk, n, x, y, spread, extra = {}) => { for (let i = 0; i < n; i += 1) items.push({ uid: `s:${id++}`, kk, kindLabel: kk === "res-azurite" ? "Copper" : kk, cat: "ore", group: "resource", x: x + ((i * 37) % 11) * spread / 11, y: y + ((i * 53) % 13) * spread / 13, ...extra }); };
  clump("res-azurite", 40, 200000, 200000, 3000);
  clump("res-basalt", 25, 201000, 201000, 3000);
  clump("res-azurite", 10, 700000, 700000, 2000);
  clump("res-azurite", 6, 730000, 700000, 2000);
  items.push({ uid: `s:${id++}`, kk: "poi-cave", kindLabel: "Caves", cat: "cave", group: "poi", title: "Cave", kind: "Caves", x: 500000, y: 100000 });
  return items;
}
const resourcesOf = (items) => items.filter((i) => i.group === "resource");

test("groups: the cell is a power of two, 44 to 90 screen pixels wide, and there is none at a high zoom", () => {
  for (const [z, px] of [[0.4, 90], [1, 90], [2, 64], [3, 44]]) {
    assert.equal(levelFor(z).px, px, `z=${z}`);
  }
  assert.equal(levelFor(4).px, 0);
  assert.equal(levelFor(30).px, 0);
  for (const z of [0.1, 0.4, 1, 3]) assert.equal(levelFor(z).dots, false, "every zoom keeps the pictures: a group is never a plain circle");
  assert.deepEqual(LEVELS.map((l) => l.px), [90, 90, 64, 44, 0]);
  for (const fit of [0.0004, 0.0009]) {
    for (let z = 0.35; z < 4; z *= 1.07) {
      const lvl = levelFor(z);
      const w = cellWorld(lvl.px, fit * z);
      assert.ok(Number.isInteger(Math.log2(w)), "a power of two");
      assert.ok(w * fit * z >= lvl.px * 0.7 && w * fit * z <= lvl.px * 1.42, `z=${z.toFixed(2)}: ${(w * fit * z).toFixed(1)} px for ${lvl.px}`);
    }
  }
  assert.equal(cellWorld(0, 0.001), 0);
  assert.equal(buildClusters(field(), 0), null, "no grouping at a high zoom");
});

test("groups: a zoom that hovers on a boundary keeps its level and its cell (hysteresis), a clear move changes them", () => {
  assert.equal(levelIndexFor(1.5), 2);
  assert.equal(levelIndexFor(1.49), 1);
  assert.equal(levelIndexFor(1.52, 1), 1, "just past the boundary: the level it had");
  assert.equal(levelIndexFor(1.52, 2), 2);
  assert.equal(levelIndexFor(1.49, 2), 2, "just under the boundary: the level it had");
  assert.equal(levelIndexFor(1.7, 1), 2, "a clear move changes it");
  assert.equal(levelIndexFor(3.9, 3), 3);
  assert.equal(levelIndexFor(4.1, 3), 3, "grouping does not stop at the first frame past 4");
  assert.equal(levelIndexFor(4.5, 3), 4);
  assert.equal(levelIndexFor(0.62, 0), 0);
  // the cell: from a flip point, a nudge keeps the cell it had
  const fit = 0.0004;
  const zoomAt = (t) => (90 / 2 ** t); // the zoom at which px / zoom is 2^t
  assert.equal(cellWorld(90, zoomAt(14.49)), 2 ** 14);
  assert.equal(cellWorld(90, zoomAt(14.51)), 2 ** 15);
  assert.equal(cellWorld(90, zoomAt(14.51), 2 ** 14), 2 ** 14, "kept");
  assert.equal(cellWorld(90, zoomAt(14.8), 2 ** 14), 2 ** 15, "moved on");
  assert.ok(fit > 0);
});

test("groups: the totals equal the sum of the members at every zoom, and kinds never merge", () => {
  const items = field();
  for (const cell of [262144, 131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512, 64, 4, 1]) {
    const groups = buildClusters(items, cell);
    assert.equal(groups.reduce((a, g) => a + g.n, 0), items.length, `cell ${cell}`);
    for (const g of groups) {
      assert.equal(g.items.length, g.n);
      assert.ok(g.items.every((i) => i.kk === g.kk), "a group holds one kind");
    }
    const ids = groups.flatMap((g) => g.items.map((i) => i.uid));
    assert.equal(new Set(ids).size, items.length, "every place is in exactly one group");
    const keys = groups.map((g) => `${g.kk}|${g.cell}`);
    assert.equal(new Set(keys).size, keys.length, "one marker per kind per cell");
  }
});

test("groups: negative coordinates fall in the cell below zero, and a place that is not a number is skipped, not counted", () => {
  const items = [{ uid: "a", kk: "res-azurite", x: -1, y: -1 }, { uid: "b", kk: "res-azurite", x: 1, y: 1 }, { uid: "c", kk: "res-azurite", x: -1000, y: -900 }, { uid: "d", kk: "res-azurite", x: NaN, y: 5 }, { uid: "e", kk: "res-azurite", x: 5, y: Infinity }, { uid: "f", kk: "res-azurite", x: undefined, y: 1 }];
  const groups = buildClusters(items, 1024);
  assert.equal(groups.reduce((a, g) => a + g.n, 0), 3, "three places have a position");
  assert.deepEqual(groups.map((g) => g.n).sort(), [1, 2], "-1 and -1000 share the cell below zero; +1 is in the cell above");
  const neg = groups.find((g) => g.n === 2);
  assert.ok(neg.x < 0 && neg.y < 0);
  assert.deepEqual(buildClusters([], 1024), []);
  assert.deepEqual(layoutCells([]), { marks: [], markers: 0 });
});

test("groups: zooming in only splits groups (each finer group lies inside one coarser group), down to single places", () => {
  const items = field();
  const cells = [262144, 65536, 16384, 4096, 1024, 256, 16, 1];
  let before = null;
  let count = 0;
  for (const cell of cells) {
    const groups = buildClusters(items, cell);
    assert.ok(groups.length >= count, `${groups.length} groups at ${cell}, ${count} before`);
    count = groups.length;
    if (before) {
      const parent = new Map();
      for (const [i, g] of before.entries()) for (const it of g.items) parent.set(it.uid, i);
      for (const g of groups) assert.equal(new Set(g.items.map((it) => parent.get(it.uid))).size, 1, `a group at ${cell} spans two groups of the zoom before`);
    }
    before = groups;
  }
  const finest = buildClusters(items, 1);
  assert.equal(finest.length, items.length);
  assert.ok(finest.every((g) => g.n === 1));
  // the two clumps of azurite at (700000,700000) and (730000,700000) are one group when far out and two when close
  const nearAzurite = (cell) => buildClusters(items, cell).filter((g) => g.kk === "res-azurite" && g.x > 600000);
  assert.equal(nearAzurite(262144).length, 1);
  assert.equal(nearAzurite(262144)[0].n, 16);
  const split = nearAzurite(8192);
  assert.deepEqual(split.map((g) => g.n).sort((a, b) => a - b), [6, 10]);
  assert.equal(split.reduce((a, g) => a + g.n, 0), 16);
});

test("groups: a group stands on one of its own places, in the part of the cell that holds the most of them (#513); a lone place stays where it is", () => {
  const items = [{ uid: "a", kk: "res-azurite", x: 100, y: 100 }, { uid: "b", kk: "res-azurite", x: 3300, y: 3500 }, { uid: "c", kk: "res-azurite", x: 3320, y: 3540 }, { uid: "d", kk: "res-basalt", x: 250, y: 400 }, { uid: "e", kk: "poi-cave", x: 200, y: 300 }];
  const { marks } = layoutCells(buildClusters(items, 4096));
  const az = marks.find((g) => g.kk === "res-azurite");
  assert.equal(az.n, 3);
  assert.ok(["b", "c"].includes(az.at.uid), "two of the three are in that corner");
  assert.deepEqual([az.x, az.y], [az.at.x, az.at.y]);
  const cave = marks.find((g) => g.kk === "poi-cave");
  assert.deepEqual([cave.x, cave.y], [200, 300]);
});

// twelve kinds with two places each in one cell, plus whatever `extra` adds
function crowd(extra = []) {
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush"];
  const items = [];
  kinds.forEach((kk, k) => { for (let i = 0; i < 2 + (k % 3); i += 1) items.push({ uid: `c:${kk}:${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: 20000 + k * 700 + i * 90, y: 30000 + k * 300 }); });
  for (const e of extra) items.push({ group: "enemy", cat: "enemy", kindLabel: e.kk, ...e });
  return items;
}

// the same crowd made of places that can fold (resources never do: see test/map-resource-switches.test.js)
function crowdPlaces(extra = []) {
  const reps = ["alexin", "argosaz", "dyvetz", "ecaz", "hagal", "hurata", "imota", "kenola", "lindaren", "maros", "mikarrol", "moritani"].map((h) => `rep-houserepresentative${h}`);
  const was = [...new Set(crowd().map((i) => i.kk))];
  return crowd(extra).map((i) => (i.kk.startsWith("res-") ? { ...i, kk: reps[was.indexOf(i.kk)], group: "poi" } : i));
}

test("groups: a cell shows at most six markers; the rest fold into one '+N' plate that says how many places", () => {
  const items = crowd();
  const { marks, markers } = layoutCells(buildClusters(items, 262144), { cap: CELL_CAP });
  assert.equal(CELL_CAP, 6);
  assert.equal(markers, CELL_CAP);
  const fold = marks.find((m) => m.fold);
  assert.ok(fold, "a '+N' plate");
  assert.equal(marks.filter((m) => m.fold).length, 1, "one plate, not one per kind");
  assert.equal(marks.reduce((a, m) => a + m.n, 0), items.length, "nothing is lost: the shown groups and the plate add up to every place");
  assert.equal(fold.kinds, 12 - (CELL_CAP - 1));
  assert.ok(fold.topKk && fold.topN >= 2 && fold.topItem, "the plate knows the largest kind it holds, so it can wear its picture");
  // the biggest groups keep their own marker
  const kept = marks.filter((m) => !m.fold).map((m) => m.n);
  assert.ok(Math.min(...kept) >= 3, `the kept groups are the large ones: ${kept}`);
  assert.ok(fold.topN <= Math.min(...kept), "the plate's largest kind is no larger than the smallest kept");
  // a cell with exactly the cap folds nothing, and one over it folds at least two (a plate for one group would only hide it)
  assert.equal(layoutCells(buildClusters(crowd().filter((i) => !/res-(?:jasmium|magnetite|rhyolite|stravidium|titanium|primrose)/.test(i.kk)), 262144), { cap: CELL_CAP }).marks.some((m) => m.fold), false);
});

test("groups: a danger, a landmark and spice are never folded; the rest of the cell is", () => {
  const items = crowd([{ uid: "e1", kk: "enemy-enemycamp", x: 21000, y: 30500 }, { uid: "e2", kk: "enemy-enemycamp", x: 21100, y: 30500 }, { uid: "c1", kk: "poi-cave", group: "poi", cat: "cave", x: 22000, y: 30500 }, { uid: "c2", kk: "poi-cave", group: "poi", cat: "cave", x: 22100, y: 30500 }]);
  const { marks } = layoutCells(buildClusters(items, 262144), { cap: 4, exempt: (kk) => isHostile(kk) || isLandmark(kk) });
  assert.ok(marks.some((m) => m.kk === "enemy-enemycamp" && !m.fold), "the camp has its own marker");
  assert.ok(marks.some((m) => m.kk === "poi-cave"), "the cave has its own marker");
  assert.ok(marks.some((m) => m.fold), "and the ores were folded");
  const spice = crowd([{ uid: "sp1", kk: "spice-idle", group: "spice", x: 21000, y: 30500 }, { uid: "sp2", kk: "spice-idle", group: "spice", x: 21100, y: 30500 }]);
  const kept = layoutCells(buildClusters(spice, 262144), { cap: 4, priority: (kk) => (kk.startsWith("spice-") ? 0 : 1) }).marks;
  assert.ok(kept.some((m) => m.kk === "spice-idle" && !m.fold), "spice ranks before the ores");
});

test("groups: the groups are rebuilt only when the zoom step or the list changes, not per frame; the step in use is the last dropped", () => {
  const items = field();
  const cache = createClusterCache(3);
  const a = cache.get(items, "sig", 4096);
  assert.equal(cache.get(items, "sig", 4096), a, "the same step gives the same groups");
  assert.notEqual(cache.get(items, "sig", 8192), a);
  assert.equal(cache.size(), 2);
  for (const c of [1, 2, 4, 16]) { cache.get(items, "sig", c); cache.get(items, "sig", 8192); }
  assert.ok(cache.size() <= 3, "a few steps are kept, no more");
  assert.equal(cache.get(items, "sig", 8192), cache.get(items, "sig", 8192), "the step that is used stays");
  const b = cache.get(items, "other", 4096);
  assert.notEqual(b, a, "a changed filter or search rebuilds");
  assert.equal(cache.size(), 1);
  assert.notEqual(cache.get([...items], "other", 4096), b, "a new list rebuilds");
  assert.ok(Array.isArray(b.marks) && b.markers === b.marks.length);
});

test("groups: the markers of a cell width are counted without building it, and the count matches the layout", () => {
  const kinds = ["res-azurite", "res-basalt", "res-scrapmetal", "res-primrose", "poi-cave", "enemy-enemycamp", "res-titanium", "spice-idle"];
  let seed = 11;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const items = Array.from({ length: 4000 }, (_, i) => ({ uid: `c:${i}`, kk: kinds[i % kinds.length], cat: "ore", x: -300000 + rnd() * 600000, y: -300000 + rnd() * 600000 }));
  items.push({ uid: "bad", kk: "res-azurite", x: NaN, y: 0 });
  const layout = { cap: CELL_CAP, exempt: (kk) => kk.startsWith("enemy-") || kk === "poi-cave", priority: (kk) => (kk.startsWith("spice-") ? 0 : 1) };
  for (const cell of [524288, 131072, 32768, 4096, 512]) {
    assert.equal(countMarkers(items, cell, layout), layoutCells(buildClusters(items, cell), layout).markers, `cell ${cell}`);
  }
  const cache = createClusterCache(CLUSTER_STEPS, layout);
  assert.equal(cache.markers(items, "s", 32768), layoutCells(buildClusters(items, 32768), layout).markers);
  assert.equal(cache.size(), 0, "counting builds nothing");
  const built = cache.get(items, "s", 32768);
  assert.equal(cache.markers(items, "s", 32768), built.markers, "a built step answers from its own layout");
  assert.equal(cache.markers(items, "other", 32768), countMarkers(items, 32768, layout));
  assert.equal(cache.size(), 0, "a changed filter drops what was built");
});

test("chart: a crowded view settles its cell width from counts and builds the groups once, not once per width it tried", () => {
  const kinds = Array.from({ length: 20 }, (_, i) => `res-kind${i}`);
  let seed = 5;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const items = Array.from({ length: 8000 }, (_, i) => ({ uid: `d:${i}`, kk: kinds[i % kinds.length], kindLabel: "Kind", cat: "ore", group: "resource", x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  const { renderer } = chartAt(items, { z: 1, centre: [0, 0] });
  assert.equal(renderer.groupSteps(), 1, "one zoom step, one build");
  assert.ok(renderer.visibleCount() > 0);
  assert.ok(renderer.visibleCount() <= MAX_MARKERS * 1.5, `${renderer.visibleCount()} markers in a crowded view`);
});

test("groups: the cache holds the zoom range, so going back and forth across a step builds nothing again", () => {
  const items = field();
  const cache = createClusterCache();
  const cells = [131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024].slice(0, CLUSTER_STEPS);
  const built = cells.map((c) => cache.get(items, "z", c));
  assert.equal(cache.size(), cells.length, "one step for each cell width of the range");
  for (let i = 0; i < 20; i += 1) for (const c of [cells[3], cells[4]]) assert.equal(cache.get(items, "z", c), built[cells.indexOf(c)], "no rebuild while crossing a step");
  assert.equal(cache.get(items, "z", cells[0]), built[0], "the whole range is still there");
});

test("groups: the badge always carries the total, short enough for a small plate", () => {
  assert.deepEqual([1, 2, 9, 90, 999].map(badgeText), ["1", "2", "9", "90", "999"]);
  assert.deepEqual([1000, 1234, 9999, 10000, 25400].map(badgeText), ["1k", "1.2k", "9.9k", "10k", "25k"]);
});

test("groups: 30,000 places group in tens of milliseconds a rebuild (numbers in the test log)", (t) => {
  const kinds = ["res-azurite", "res-basalt", "res-scrapmetal", "res-primrose", "res-flour", "poi-cave", "res-titanium", "res-magnetite", "res-saguaro", "res-brittlebush"];
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const items = Array.from({ length: 30000 }, (_, i) => ({ uid: `s:${i}`, kk: kinds[i % kinds.length], cat: "ore", x: -1270000 + rnd() * 2438400, y: -1270000 + rnd() * 2438400 }));
  const lines = [];
  for (const cell of [131072, 32768, 8192]) {
    const t0 = performance.now();
    const groups = buildClusters(items, cell);
    const { marks } = layoutCells(groups, { exempt: (kk) => kk === "poi-cave" });
    const ms = performance.now() - t0;
    lines.push(`cell ${cell}: ${groups.length} groups, ${marks.length} markers, ${ms.toFixed(1)} ms`);
    assert.equal(groups.reduce((a, g) => a + g.n, 0), 30000);
    assert.equal(marks.reduce((a, g) => a + g.n, 0), 30000, "the folded plates keep every place counted");
    assert.ok(ms < 800, `${ms} ms for a rebuild`);
  }
  t.diagnostic(lines.join("; "));
});

// ---- the chart (a recording canvas stands in for the browser) --------------------------------------------------------------------------
function fakeBrowser({ record = true } = {}) {
  const calls = [];
  const fonts = [];
  const props = {};
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      if (!record) return noop;
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; if (name === "font") fonts.push(value); return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  return { ctx, calls, fonts, canvas: makeCanvas() };
}

function chartAt(items, { off = new Set(), counts = true, labels = false, hoverUid = null, live = [], z, centre, skin = "survey", hoverKind = null, selectedUid = null, tokens = [], reduced = true, record = true, perf = 0, frames = 1, bounds = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 } }) {
  const { calls, fonts, canvas } = fakeBrowser({ record });
  const cam = createCamera();
  cam.setBounds(bounds);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => live, serverNow: () => Date.now()
  };
  const view = { skin, reduced, layers: { counts, labels, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off, tokens, hoverKind, hoverUid, selectedUid, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas, cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  cam.zoom = cam.fitZoom * z; // after the resize: an automatic fit would put it back
  cam.fitted = false;
  [cam.cx, cam.cy] = centre;
  for (let i = 0; i < frames; i += 1) renderer.draw(perf, Date.now());
  const plates = renderer.plates();
  return { renderer, plates, badges: plates.map((p) => p.text), calls, fonts, cam, view };
}

const onScreen = (items, cam) => items.filter((i) => { const [x, y] = cam.toScreen(i.x, i.y); return x >= -40 && y >= -40 && x <= cam.w + 40 && y <= cam.h + 40; }).length;
// the draws of a marker's picture: a bitmap of the painter, square, never the painter's own work on an Image or a plate
const markerDraws = (calls) => calls.filter((c) => c[0] === "drawImage" && typeof c[4] === "number" && c[4] === c[5] && c[1] && c[1].naturalWidth === undefined);
const sumOf = (badges) => badges.reduce((a, b) => a + Number(b), 0);

test("chart: every resource marker carries its count, and the counts add up to the resource places on screen, in both skins", () => {
  const items = field();
  for (const [z, centre] of [[0.5, [0, 0]], [1, [0, 0]], [2, [0, 0]], [3, [0, 0]]]) {
    for (const skin of ["survey", "thumper"]) {
      const { badges, cam } = chartAt(items, { z, centre, skin });
      assert.equal(sumOf(badges), onScreen(resourcesOf(items), cam), `z=${z} ${skin}: ${badges.join(",")}`);
      assert.ok(badges.length >= 1, "a group is badged");
    }
  }
});

test("chart: at a high zoom a single resource place carries the badge 1 (the requirement of #22), a place that is no resource does not", () => {
  const items = [];
  for (let i = 0; i < 5; i += 1) items.push({ uid: `r${i}`, kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", x: 100000 + i * 6000, y: 100000 });
  items.push({ uid: "cave", kk: "poi-cave", kindLabel: "Caves", cat: "cave", group: "poi", title: "Cave", x: 100000, y: 140000 });
  const { renderer, plates, cam } = chartAt(items, { z: 12, centre: [112000, 110000] });
  assert.equal(renderer.visibleCount(), onScreen(items, cam));
  assert.deepEqual(plates.map((p) => p.text), ["1", "1", "1", "1", "1"], "five resources, five badges; the cave has none");
});

test("chart: a lone resource place always keeps its 1, unless another plate sits on exactly the same spot (then the larger count stays); the biggest count is placed first", () => {
  const items = Array.from({ length: 16 }, (_, i) => ({ uid: `r${i}`, kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", x: 715000 + (i % 4) * 500, y: 700000 + Math.floor(i / 4) * 500 }));
  const { renderer, plates } = chartAt(items, { z: 12, centre: [715000, 700000] });
  assert.equal(renderer.visibleCount(), 16, "sixteen places, sixteen markers");
  assert.equal(plates.length, 16, "sixteen places a few pixels apart, sixteen counts: none is hidden by a neighbour");
  assert.ok(plates.every((p) => p.text === "1"));
  const stacked = [...items.slice(0, 3), { ...items[0], uid: "twin", x: items[0].x, y: items[0].y }, { ...items[1], uid: "twin2" }];
  const same = chartAt(stacked, { z: 12, centre: [715000, 700000] }).plates;
  assert.equal(same.length, 3, "two places on exactly one spot share one plate: five places, three plates");
  const mixed = [...items.slice(0, 5).map((i, k) => ({ ...i, uid: `m${k}`, kk: "res-basalt", x: i.x + 2000 })), ...items];
  const big = chartAt(mixed, { z: 1, centre: [715000, 700000] }).plates;
  assert.deepEqual(big.map((p) => p.n), [...big.map((p) => p.n)].sort((a, b) => b - a), "the biggest counts are placed first (and so drawn last)");
});

test("chart: the badge hangs off the marker's top right corner and never covers its middle", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ uid: `r${i}`, kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", x: 200000 + i * 100, y: 200000 }));
  const { renderer, cam, calls } = chartAt(items, { z: 1, centre: [200000, 200000] });
  const [sx, sy] = cam.toScreen(200550, 200000);
  const hit = renderer.pick(sx, sy);
  assert.ok(hit?.cluster && hit.n === 12);
  const plate = calls.filter(([n, , , , w, h]) => n === "drawImage" && h === 16 && w >= 18).at(-1);
  const [, , px, py, w] = plate;
  const size = markerDraws(calls).at(-1)[4];
  const centreX = px + w / 2; const centreY = py + 8;
  assert.ok(Math.abs(centreX - (hit.sx + size / 2 + w / 2 - 6)) < 1.5, `badge centre x ${centreX} vs marker ${hit.sx}`);
  assert.ok(Math.abs(centreY - (hit.sy - size / 2 - 2)) < 1.5, `badge centre y ${centreY} vs marker ${hit.sy}`);
  assert.ok(px >= hit.sx - size / 2 + size * 0.5, "the plate starts right of the middle of the picture");
});

test("chart: a high zoom draws every place where it is, and zooming in splits a group into groups that each show their own count", () => {
  const items = field();
  const high = chartAt(items, { z: 12, centre: [715000, 700000] });
  assert.equal(high.renderer.visibleCount(), onScreen(items, high.cam));
  assert.equal(high.renderer.visibleCount(), 16);
  const wide = chartAt(items, { z: 1, centre: [715000, 700000] });
  const close = chartAt(items, { z: 3, centre: [715000, 700000] });
  assert.ok(wide.badges.includes("16"), `wide: ${wide.badges}`);
  assert.ok(close.badges.includes("10") && close.badges.includes("6"), `close: ${close.badges}`);
  assert.equal(sumOf(close.badges), onScreen(resourcesOf(items), close.cam));
});

test("chart: pointing at a group is answered with its kind, its count and where it is; a click target is at least 28 px", () => {
  const items = field();
  const { renderer, cam } = chartAt(items, { z: 1, centre: [0, 0] });
  const [sx, sy] = cam.toScreen(200500, 200500);
  const hit = renderer.pick(sx, sy - 11); // two kinds share the cell: azurite is the upper of the two
  assert.ok(hit?.cluster, "the clump of azurite is one group");
  assert.equal(hit.kk, "res-azurite");
  assert.equal(hit.n, 40);
  assert.ok(hit.x > 199000 && hit.x < 206000);
  assert.equal(hit.label, "Copper");
  assert.ok(hit.r * 2 >= 28, `${hit.r * 2}px across`);
});

test("chart: a finger reaches a marker 8 px further out than a pointer does", () => {
  const items = field();
  const { renderer, cam } = chartAt(items, { z: 1, centre: [0, 0] });
  const hit = renderer.pick(...cam.toScreen(500000, 100000), 5);
  assert.equal(hit?.item?.kk, "poi-cave");
  const off = (d) => [hit.sx + d, hit.sy];
  assert.equal(renderer.pick(...off(hit.r + 10)), null, "10 px beyond the marker: no pointer hit");
  assert.equal(renderer.pick(...off(hit.r + 10), 13)?.item?.kk, "poi-cave", "but a touch is");
  assert.equal(renderer.pick(...off(hit.r + 14), 13), null);
});

test("chart: a cave is drawn larger than the ore around it, and after it", () => {
  const items = [{ uid: "o", kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", x: 100000, y: 100000 }, { uid: "c", kk: "poi-cave", kindLabel: "Caves", cat: "cave", group: "poi", title: "Cave", kind: "Caves", x: 100400, y: 100000 }];
  const { calls } = chartAt(items, { z: 12, centre: [100200, 100000] });
  const sizes = markerDraws(calls).map((c) => c[4]);
  const small = Math.min(...sizes); const large = Math.max(...sizes);
  assert.equal(large - small, 6, `${sizes}`);
  assert.ok(sizes.lastIndexOf(large) > sizes.lastIndexOf(small), "the landmark is drawn last");
  assert.ok(isLandmark("poi-cave") && isLandmark("poi-sietch") && isLandmark("poi-station") && isLandmark("poi-wreck") && !isLandmark("res-azurite"));
});

test("chart: a crowded cell shows four markers and one '+N' plate, a danger is never folded, and the view stays under the marker budget", () => {
  const items = crowdPlaces([{ uid: "e1", kk: "enemy-enemycamp", x: 21000, y: 30500 }, { uid: "e2", kk: "enemy-enemycamp", x: 21100, y: 30500 }]);
  const { renderer, plates } = chartAt(items, { z: 1, centre: [20000, 30000] });
  const entries = renderer.stops();
  assert.ok(entries.some((s) => s.fold && /^\d+ more kinds$/.test(s.label)), "a plate for the folded kinds");
  assert.ok(entries.some((s) => s.kk === "enemy-enemycamp" && !s.fold), "the camp keeps its own marker");
  assert.ok(plates.some((p) => /^\+\d+$/.test(p.text) && p.must));
  assert.equal(entries.reduce((n, s) => n + s.n, 0), items.length, "the markers and the folded ones add up to every place"); // a number that would lie under a bigger one is left out
  assert.equal(Number(plates.find((p) => p.text.startsWith("+")).text.slice(1)), entries.find((s) => s.fold).n);
  // a whole map of many kinds: the markers in view stay within the budget (the cell grows)
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush", "res-saguaro", "res-scrapmetal", "res-fuelcell", "res-flour"];
  let seed = 11;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const many = Array.from({ length: 12000 }, (_, i) => ({ uid: `m${i}`, kk: kinds[i % kinds.length], kindLabel: kinds[i % kinds.length], cat: "ore", group: "resource", x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  for (const z of [1, 2, 3]) {
    const r = chartAt(many, { z, centre: [0, 0] });
    assert.ok(r.renderer.visibleCount() <= MAX_MARKERS * 1.2, `z=${z}: ${r.renderer.visibleCount()} markers`);
    assert.equal(sumOf(r.plates.filter((p) => !p.text.startsWith("+")).map((p) => p.text)) <= many.length, true);
  }
});

test("chart: the markers of one resource are the same with every other resource switched on or off, at every zoom", () => {
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush", "res-saguaro", "res-scrapmetal", "res-fuelcell", "res-flour"];
  let seed = 23;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const many = Array.from({ length: 12000 }, (_, i) => ({ uid: `m${i}`, kk: kinds[i % kinds.length], kindLabel: kinds[i % kinds.length], cat: "ore", group: "resource", x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  // the groups of the kind: their counts and where they stand in the world (the picture of a group in a crowded cell is seated apart, see the test below)
  const of = (r, kk) => r.renderer.stops(Infinity).filter((s) => s.kk === kk).map((s) => [s.n, Math.round(s.x), Math.round(s.y)]).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
  for (const z of [1, 2, 3]) {
    const all = chartAt(many, { z, centre: [0, 0] });
    for (const kk of ["res-titanium", "res-azurite", "res-flour"]) {
      const alone = chartAt(many, { z, centre: [0, 0], off: new Set(kinds.filter((k) => k !== kk)) });
      assert.ok(of(alone, kk).length > 0, `${kk} shows at z=${z}`);
      // every group of the kind seen alone is there, in the same place and of the same size, with all the others on (kinds that share a cell are seated apart, so a
      // group that a neighbour of its own kind would cover when alone may be uncovered with the others on: extras are fine, a lost or moved group is not)
      const withAll = of(all, kk).map((g) => g.join());
      for (const g of of(alone, kk)) assert.ok(withAll.includes(g.join()), `${kk} at z=${z}: group ${g.join()} is shown with all the others on`);
    }
    assert.ok(all.renderer.visibleCount() <= MAX_MARKERS * 1.5, `z=${z}: ${all.renderer.visibleCount()} markers with every resource on`);
  }
});

test("chart: resource kinds that share one cell are seated apart, so each can be seen and clicked", () => {
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush", "res-saguaro", "res-flour", "res-scrapmetal", "res-fuelcell"];
  const blob = kinds.flatMap((kk, k) => Array.from({ length: 6 }, (_, i) => ({ uid: `${kk}${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: 5000 + k * 3 + i, y: 7000 + k * 2 + i })));
  const r = chartAt(blob, { z: 1, centre: [5000, 7000] });
  const stops = r.renderer.stops(Infinity).filter((s) => kinds.includes(s.kk));
  assert.equal(stops.length, kinds.length, "one group per kind, none folded");
  for (let i = 0; i < stops.length; i += 1) for (let j = i + 1; j < stops.length; j += 1) {
    const d = Math.hypot(stops[i].sx - stops[j].sx, stops[i].sy - stops[j].sy);
    assert.ok(d >= 6, `${stops[i].kk} and ${stops[j].kk} are ${d.toFixed(1)} px apart`); // sixteen on one spot, none more than half a picture from it
  }
  for (const s of stops) assert.equal(r.renderer.pick(s.sx, s.sy, 0)?.kk, s.kk, `a click on ${s.kk} finds it`);
  // alone in a cell a kind stands exactly on its place
  const one = chartAt(blob.filter((n) => n.kk === "res-titanium"), { z: 1, centre: [5000, 7000] });
  const s1 = one.renderer.stops(Infinity)[0];
  assert.deepEqual([Math.round(s1.sx), Math.round(s1.sy)], [Math.round((s1.x - one.cam.cx) * one.cam.zoom + one.cam.ox), Math.round((s1.y - one.cam.cy) * one.cam.zoom + one.cam.oy)]);
});

test("chart: the worst case, every resource on and the nodes crowded into a few places, stays within the marker budget at every zoom", () => {
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush", "res-saguaro", "res-flour", "res-scrapmetal", "res-fuelcell"];
  let seed = 5;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const blobs = Array.from({ length: 60 }, () => [-1100000 + rnd() * 2200000, -1100000 + rnd() * 2200000]);
  const many = Array.from({ length: 12000 }, (_, i) => { const [bx, by] = blobs[i % blobs.length]; return { uid: `w${i}`, kk: kinds[(i * 7) % kinds.length], kindLabel: "x", cat: "ore", group: "resource", x: bx + rnd() * 40000, y: by + rnd() * 40000 }; });
  // (zoomed in far enough the page draws every node on its own, up to its own larger cap: that case is not a grouping one)
  for (const z of [0.6, 1, 2, 3]) {
    const r = chartAt(many, { z, centre: [0, 0] });
    assert.ok(r.renderer.visibleCount() <= MAX_MARKERS, `z=${z}: ${r.renderer.visibleCount()} markers (cap ${MAX_MARKERS}), cell ${r.renderer.cellWidth()}, groups ${r.renderer.stops(Infinity).length}`);
  }
});

test("chart: the place that is selected is drawn on its own and is not counted twice by its group", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ uid: `r${i}`, kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", title: `Copper ${i}`, kind: "Ore", x: 200000 + i * 100, y: 200000 }));
  const plain = chartAt(items, { z: 1, centre: [200000, 200000] });
  assert.deepEqual(plain.plates.map((p) => p.text), ["12"]);
  const picked = chartAt(items, { z: 1, centre: [200000, 200000], selectedUid: "r3" });
  assert.ok(picked.plates.some((p) => p.text === "11"), "the group counts 11, not 12");
  assert.ok(!picked.plates.some((p) => p.text === "12"));
  assert.equal(picked.renderer.visibleCount(), 2);
});

test("chart: selecting one spice field leaves every other field of its grid cell drawn, and one large cave leaves the ordinary ones counted (#379)", () => {
  const fields = Array.from({ length: 4 }, (_, i) => ({ uid: `sf${i}`, kk: "spice-idle", cat: "spice", group: "spice", sub: "small", title: `Field ${i}`, kind: "Spice", kindLabel: "Spice field", x: 200000 + i * 3000, y: 200000 }));
  const opts = { z: 1, centre: [200000, 200000] };
  const plain = chartAt(fields, opts);
  assert.equal(plain.renderer.visibleCount(), 4);
  assert.equal(chartAt(fields, { ...opts, selectedUid: "sf1" }).renderer.visibleCount(), 4, "the other three are not hidden");
  const cave = (uid, x, cs) => ({ uid, kk: "poi-cave", cat: "cave", group: "poi", cs, title: uid, kind: "Cave", kindLabel: "Caves", x, y: 200000 });
  const caves = [cave("a", 200000, "cave-large"), cave("b", 200100, ""), cave("c", 200200, "")];
  const picked = chartAt(caves, { ...opts, selectedUid: "a" });
  assert.ok(picked.plates.every((p) => p.text !== "1"), `the two ordinary caves are still counted as two: ${picked.badges}`);
});

test("chart: a hovered kind dims the others and a switched-off kind is not drawn", () => {
  const items = field();
  const base = chartAt(items, { z: 1, centre: [0, 0] });
  const hovered = chartAt(items, { z: 1, centre: [0, 0], hoverKind: "poi-cave" });
  assert.equal(hovered.badges.length, base.badges.length, "dimmed, not removed");
  assert.ok(hovered.calls.some(([n]) => n === "arc"), "the kind is ringed");
  assert.ok(hovered.calls.some(([n]) => n === "drawImage"));
});

test("chart: the keyboard focus is a ring round the marker, and the view's markers are listed nearest the centre first, with a summary", () => {
  const items = field();
  const { renderer, cam, calls, view } = chartAt(items, { z: 1, centre: [200000, 200000] });
  const stops = renderer.stops();
  assert.ok(stops.length >= 3 && stops.length <= 60);
  assert.deepEqual(stops.map((s) => s.dist), [...stops.map((s) => s.dist)].sort((a, b) => a - b));
  const first = stops[0];
  assert.ok(first.cluster && first.n >= 25, "the nearest is a big group");
  assert.ok(first.kk && first.label && Number.isFinite(first.x));
  const sum = renderer.summary();
  assert.equal(sum.places, onScreen(items, cam));
  assert.ok(sum.top[0].n >= sum.top.at(-1).n);
  assert.match(summaryText(sum), /^In view: \d+ places of \d+ kinds\. Most: /);
  view.focus = { x: first.x, y: first.y, kk: first.kk };
  const before = calls.length;
  renderer.draw(0, Date.now());
  const arcs = calls.slice(before).filter(([n, , , r]) => n === "arc" && r >= 21);
  assert.equal(arcs.length, 2, "an outline and the ring");
  assert.ok(arcs[0][3] > 18, "clear of the picture of a big group");
  assert.ok(Math.abs(arcs[0][1] - first.sx) < 0.5 && Math.abs(arcs[0][2] - first.sy) < 0.5, "the ring is round the marker as drawn, not the group's true place");
});

test("chart: with reduced motion two frames at different times are identical (groups and badges are static)", () => {
  const items = field();
  const a = chartAt(items, { z: 2, centre: [200000, 200000], perf: 0, reduced: true });
  const b = chartAt(items, { z: 2, centre: [200000, 200000], perf: 4500, reduced: true });
  assert.deepEqual(a.calls.map((c) => c.map((v) => (typeof v === "object" ? "o" : v))), b.calls.map((c) => c.map((v) => (typeof v === "object" ? "o" : v))));
});

test("chart: no text the chart draws is below 12 px, in either skin, grouped or not", () => {
  const items = field();
  for (const skin of ["survey", "thumper"]) for (const z of [0.5, 1, 3, 12]) {
    const { fonts } = chartAt(items, { z, centre: [200000, 200000], skin });
    for (const f of fonts) assert.ok(Number(/(\d+(?:\.\d+)?)px/.exec(f)[1]) >= (/^bold [\d.]+px system-ui, sans-serif$/.test(f) ? 11 : 12), `${skin} z=${z}: ${f}`); // the grid names are the reference map's own: 11 px floor; every other text 12 px
  }
});

test("chart: a frame at 25,000 rows costs a few milliseconds of script, grouped or not (numbers in the test log)", (t) => {
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium", "res-primrose", "res-brittlebush", "res-saguaro", "res-scrapmetal", "res-fuelcell", "poi-cave"];
  let seed = 5;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const items = Array.from({ length: 25000 }, (_, i) => ({ uid: `s:${i}`, kk: kinds[i % kinds.length], kindLabel: kinds[i % kinds.length], cat: i % 16 === 15 ? "cave" : "ore", group: i % 16 === 15 ? "poi" : "resource", title: "x", kind: "x", x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  const lines = [];
  for (const z of [1, 2, 3.5, 8]) {
    const run = chartAt(items, { z, centre: [0, 0], record: false }); // the first frame builds the groups and the plates; the rest are what a pan costs
    const frames = 8;
    const t0 = performance.now();
    for (let i = 0; i < frames; i += 1) run.renderer.draw(i * 16, Date.now());
    const ms = (performance.now() - t0) / frames;
    lines.push(`z=${z}: ${run.renderer.visibleCount()} markers, ${ms.toFixed(2)} ms a frame`);
    assert.ok(ms < 150, `z=${z}: ${ms.toFixed(1)} ms a frame`);
  }
  t.diagnostic(lines.join("; "));
});

// ---- the page's side: describing a marker, stepping with the keyboard ---------------------------------------------------------------------
test("page: a marker is described the same way everywhere (card, toast, live region): kind, count, grid square", () => {
  const where = "around sector E4";
  assert.deepEqual(describeMark({ cluster: true, n: 90, label: "Copper", sp: 0 }, where), { title: "90 x Copper", detail: where, spoken: "90 x Copper, around sector E4" });
  assert.equal(describeMark({ cluster: true, n: 1234, label: "Copper", sp: 60 }, where).title, "1,234 x Copper (60 spent)", "the badge counts spent nodes; the words say how many");
  assert.equal(describeMark({ cluster: true, fold: true, n: 12, kinds: 4 }, where).spoken, "+12 more places of 4 more kinds, around sector E4");
  const single = describeMark({ item: { title: "Titanium", kind: "Ore", sector: "C3", spent: true } }, "");
  assert.equal(single.spoken, "Titanium, Ore · C3, spent");
  assert.equal(stepText(0, 5, { cluster: true, n: 38, label: "Azurite" }, where), "1 of 5: 38 x Azurite, around sector E4. Press Enter to zoom in.");
  assert.match(stepText(2, 5, { item: { title: "Cave", kind: "Caves" } }, ""), /^3 of 5: Cave, Caves\. Press Enter to open it\.$/);
  assert.equal(summaryText({ places: 412, kinds: 9, top: [{ label: "Copper", n: 90 }, { label: "Titanium", n: 61 }] }), "In view: 412 places of 9 kinds. Most: Copper 90, Titanium 61.");
  assert.equal(summaryText({ places: 1, kinds: 1, top: [{ label: "Cave", n: 1 }] }), "In view: 1 place of 1 kind. Most: Cave 1.");
  assert.match(summaryText({ places: 0, kinds: 0, top: [] }), /^Nothing in view/);
});

test("page: Tab steps through the markers in view, Shift+Tab goes back, and past either end Tab leaves the map", () => {
  assert.equal(nextStopIndex(5, -1, false), 0, "the first Tab on the map goes to the first marker");
  assert.equal(nextStopIndex(5, 0, false), 1);
  assert.equal(nextStopIndex(5, 4, false), -1, "past the last: leave");
  assert.equal(nextStopIndex(5, 3, true), 2);
  assert.equal(nextStopIndex(5, 0, true), -1, "before the first: leave");
  assert.equal(nextStopIndex(5, -1, true), -1);
  assert.equal(nextStopIndex(0, -1, false), -1, "nothing in view: Tab behaves as usual");
});

// ---- the painter: one picture for the chart and the page, failure, density, repaint -----------------------------------------------------
function fakeDom({ fail = new Set(), failFirst = new Set() } = {}) {
  const nodes = [];
  const requests = [];
  const ctxCalls = [];
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name === "getImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
      return (...args) => { ctxCalls.push([String(name), ...args]); };
    },
    set: () => true
  });
  const make = (tag) => {
    const node = { tag, width: 300, height: 150, dataset: {}, className: "", attrs: {}, vars: {}, style: { setProperty(k, v) { node.vars[k] = v; } }, setAttribute(k, v) { node.attrs[k] = v; }, getContext: () => ctx };
    nodes.push(node);
    return node;
  };
  const doc = {
    createElement: make,
    querySelectorAll: (sel) => (sel.startsWith("canvas") ? nodes.filter((n) => n.tag === "canvas" && n.dataset.icon !== undefined) : nodes.filter((n) => n.tag === "span" && n.dataset.dot !== undefined))
  };
  const seen = new Map();
  globalThis.Image = class {
    constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; }
    set src(url) {
      requests.push(url);
      const file = url.slice(ICON_BASE.length);
      const times = (seen.get(file) || 0) + 1; seen.set(file, times);
      const bad = fail.has(file) || (failFirst.has(file) && times === 1);
      if (bad) { this.complete = true; this.naturalWidth = 0; this.onerror?.(); } else { this.complete = true; this.naturalWidth = 64; this.naturalHeight = 64; this.onload?.(); }
    }
  };
  return { doc, nodes, requests, ctxCalls };
}

test("page: every picture of the page comes from /icons/ and is the registry's file for its kind, at the size asked for", () => {
  const dom = fakeDom();
  const painter = createIconPainter({ doc: dom.doc });
  const made = Object.keys(ICON_BY_KIND).map((kk) => [kk, painter.node(kk, 20)]);
  for (const [kk, el] of made) {
    assert.equal(el.tag, "canvas", kk);
    assert.equal(el.dataset.icon, kk);
    assert.equal(el.attrs["aria-hidden"], "true");
    assert.equal(el.width, 20);
  }
  assert.ok(dom.requests.length >= 60, `${dom.requests.length} files asked for`);
  for (const url of dom.requests) assert.match(url, /^\/icons\/[A-Za-z0-9_]+\.(png|webp)$/, url);
  assert.deepEqual([...new Set(dom.requests)].sort(), [...new Set(Object.values(ICON_BY_KIND))].map(iconUrl).sort(), "every file asked for is the registry's, and each once");
  const big = painter.node("poi-cave", 52, { big: true });
  assert.match(big.className, /big/);
  const dot = painter.node("obj-surveypoint", 20);
  assert.equal(dot.tag, "span", "a kind with no picture is a dot");
  assert.equal(dot.vars["--dot"], dotPaint("obj-surveypoint", "survey").fill);
});

test("page: a change of skin repaints every picture and dot of the page (Survey colours to Thumper phosphor)", () => {
  const dom = fakeDom();
  const painter = createIconPainter({ doc: dom.doc });
  const icon = painter.node("res-azurite", 20);
  const dot = painter.node("obj-surveypoint", 20);
  assert.equal(dot.vars["--dot-edge"], PAINT.survey.ink);
  const before = dom.ctxCalls.filter(([n]) => n === "drawImage").length;
  painter.setSkin("thumper");
  assert.ok(dom.ctxCalls.filter(([n]) => n === "drawImage").length > before, "the picture was painted again");
  assert.equal(dot.vars["--dot-edge"], PAINT.thumper.ring);
  assert.equal(dot.vars["--dot"], PAINT.thumper.backing);
  assert.equal(painter.skin, "thumper");
  assert.equal(icon.dataset.icon, "res-azurite");
  painter.setSkin("nonsense");
  assert.equal(painter.skin, "survey", "an unknown skin is Survey");
});

test("page: a picture that fails to load shows the kind's dot, not a blank gap, and is asked for once more a few seconds later", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const dom = fakeDom({ failFirst: new Set(["cave.webp"]) });
  const painter = createIconPainter({ doc: dom.doc });
  painter.on(() => painter.repaint()); // as the page does
  const el = painter.node("poi-cave", 20);
  assert.equal(painter.failed("cave.webp"), true);
  const arcs = dom.ctxCalls.filter(([n]) => n === "arc").length;
  assert.equal(arcs, 1, "a dot was drawn where the picture should be");
  assert.equal(dom.ctxCalls.filter(([n]) => n === "drawImage").length, 0);
  assert.equal(dom.requests.filter((u) => u.endsWith("cave.webp")).length, 1);
  t.mock.timers.tick(4000);
  assert.equal(dom.requests.filter((u) => u.endsWith("cave.webp")).length, 2, "one more try");
  t.mock.timers.tick(100);
  assert.equal(painter.failed("cave.webp"), false, "it arrived");
  assert.ok(dom.ctxCalls.filter(([n]) => n === "drawImage").length >= 1, "and the picture is drawn now");
  void el;
  // a picture that never arrives is tried twice in all, never in a loop
  const never = fakeDom({ fail: new Set(["cave.webp"]) });
  const p2 = createIconPainter({ doc: never.doc });
  p2.node("poi-cave", 20);
  t.mock.timers.tick(4000); t.mock.timers.tick(20000);
  assert.equal(never.requests.filter((u) => u.endsWith("cave.webp")).length, 2);
});

test("page: seventy pictures arriving together repaint the page once, not seventy times", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const dom = fakeDom();
  const painter = createIconPainter({ doc: dom.doc });
  let told = 0;
  painter.on(() => { told += 1; });
  for (const kk of Object.keys(ICON_BY_KIND)) painter.node(kk, 20);
  assert.equal(told, 0, "nothing yet within the frame");
  t.mock.timers.tick(20);
  assert.equal(told, 1);
});

test("page: a sharp screen gets a sharp picture (the canvas has the screen's pixels, the big picture a bigger bitmap) and a change of density is followed", () => {
  const dom = fakeDom();
  const painter = createIconPainter({ doc: dom.doc });
  const had = globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio = 3;
    const big = painter.node("poi-cave", 52, { big: true });
    assert.equal(big.width, 156);
    const drawn = dom.ctxCalls.filter(([n]) => n === "drawImage").at(-1);
    assert.equal(drawn[1].width, 128, "a 128 px bitmap for a 156 px canvas");
    const small = painter.node("res-azurite", 20);
    assert.equal(small.width, 60);
    globalThis.devicePixelRatio = 1; // the window moved to another screen
    painter.repaint();
    assert.equal(big.width, 52);
    assert.equal(small.width, 20);
    assert.equal(dom.ctxCalls.filter(([n]) => n === "drawImage").at(-1)[1].width, 64);
  } finally { globalThis.devicePixelRatio = had; }
});

test("page: the paint of the picture is the plan: Thumper remaps pixels, Survey leaves a badge's colours alone, a danger gets its ring", () => {
  const dom = fakeDom();
  const painter = createIconPainter({ doc: dom.doc });
  painter.node("poi-cave", 20);
  const survey = dom.ctxCalls.filter(([n]) => n === "putImageData").length;
  assert.equal(survey, 0, "Survey does not recolour a coloured badge");
  painter.setSkin("thumper");
  painter.node("poi-cave", 20);
  assert.ok(dom.ctxCalls.filter(([n]) => n === "putImageData").length > survey, "Thumper recolours it");
  const arcs = dom.ctxCalls.filter(([n]) => n === "arc").length;
  painter.node("enemy-enemycamp", 20);
  assert.ok(dom.ctxCalls.filter(([n]) => n === "arc").length > arcs, "a danger badge is ringed");
});

test("page: the CSP stays strict and no new module writes an inline style attribute or sets text below 12px", () => {
  for (const f of ["render.js", "iconPaint.js", "icons.js", "cluster.js", "main.js", "panels.js", "describe.js", "stepper.js"]) {
    const src = text(`src/map/web/js/${f}`);
    assert.ok(!/setAttribute\(\s*["']style["']|cssText/.test(src), `${f} writes an inline style`);
  }
  const css = text("src/map/web/map.css");
  for (const m of css.matchAll(/font-size:\s*([\d.]+)rem/g)) assert.ok(Number(m[1]) * 16 >= 12, `map.css has font-size ${m[1]}rem`);
  assert.match(text("src/map/web/index.html"), /id="chart-sr"[^>]*aria-live="polite"/, "the live region of the chart exists");
});

test("page: no animation or timer was added by the group and icon modules (reduced motion has nothing to switch off)", () => {
  for (const f of ["cluster.js", "icons.js", "describe.js"]) assert.ok(!/requestAnimationFrame|setInterval|setTimeout|transition|animation/i.test(text(`src/map/web/js/${f}`)), f);
  assert.ok(!/@keyframes\s+(?:badge|cluster|icon)/i.test(text("src/map/web/map.css")));
});

// ---- issue #25: the picture of a group grows with its count; spice fields by size; nothing is an anonymous circle ----------------------------------
test("size: a group's picture grows with its count (monotone), a lone place keeps the base size, and the cap is the Large spice field", () => {
  assert.equal(groupScale(1), 1);
  assert.equal(groupScale(0), 1);
  assert.equal(groupScale(NaN), 1);
  let prev = 0;
  for (let n = 1; n <= 5000; n += 1) {
    const g = groupScale(n);
    assert.ok(g >= prev, `monotone at ${n}`);
    prev = g;
  }
  for (const z of [0.05, 0.3, 0.6, 1, 2, 3.9, 8]) {
    let last = 0;
    for (const n of [1, 2, 3, 5, 9, 17, 33, 65, 129, 513, 1e4, 1e6, Infinity]) {
      const px = groupPx(20, n, z);
      assert.ok(px >= last, `z=${z} n=${n}: ${px} follows ${last}`);
      assert.ok(px <= groupMaxPx(z), `THE RULE: no resource group is larger than a Large spice field (z=${z} n=${n}: ${px} vs ${groupMaxPx(z)})`);
      assert.ok(px <= fieldPx("large", z));
      last = px;
    }
    assert.equal(groupPx(20, 1, z), 20, "a lone place is the base size");
  }
  assert.equal(groupPx(20, 1e6, 1), 36, "the richest group is a Large field's size at full scale");
  assert.ok(groupPx(20, 2, 1) > 20 && groupPx(20, 8, 1) > groupPx(20, 2, 1), "visibly graded");
  assert.ok(groupPx(20, 100, 1) >= 35, "reached by a rich field of about a hundred");
  assert.equal(groupMaxPx(1), FIELD_PX.large);
});

test("size: a spice field is sized by its class, 36 / 28 / 20 px (a flour sand field 26), shrinking to 60 percent when zoomed far out", () => {
  assert.deepEqual({ ...FIELD_PX }, { large: 36, medium: 28, small: 20, flour: 26 });
  assert.deepEqual([fieldScale(0), fieldScale(0.1), fieldScale(0.55), fieldScale(1), fieldScale(9)], [0.6, 0.6, 1, 1, 1]);
  assert.deepEqual(["large", "medium", "small", "flour", "huh", undefined].map((s) => fieldPx(s, 1)), [36, 28, 20, 26, 36, 36], "an unknown size is taken as Large, as its title says");
  assert.equal(fieldPx("large", 0.05), 22);
  assert.ok(fieldPx("small", 1) >= 20 && fieldPx("small", 0.05) < fieldPx("large", 0.05));
});

test("groups: a spice field is never grouped (each keeps its own place and size), a group of resources is", () => {
  const spice = Array.from({ length: 30 }, (_, i) => ({ uid: `sp${i}`, kk: "spice-idle", group: "spice", sub: i < 3 ? "large" : i % 2 ? "medium" : "small", x: 1000 + i * 10, y: 1000 }));
  const groups = buildClusters(spice, 262144);
  assert.equal(groups.length, 30);
  assert.ok(groups.every((g) => g.n === 1 && g.kk === "spice-idle"));
  assert.notEqual(groupKey(spice[0]), groupKey(spice[1]));
  const ore = spice.map((s, i) => ({ ...s, uid: `o${i}`, kk: "res-azurite", group: "resource" }));
  assert.equal(buildClusters(ore, 262144).length, 1);
  assert.equal(layoutCells(groups, { cap: CELL_CAP, exempt: (kk) => kk.startsWith("spice-") }).marks.length, 30, "none folded");
  assert.equal(countMarkers(spice, 262144, { cap: CELL_CAP, exempt: (kk) => kk.startsWith("spice-") }), 30);
});

test("chart: richer groups are drawn larger at the overview, never above a Large spice field, and the plate follows the picture's corner", () => {
  const grp = (kk, n, x, y, spread) => Array.from({ length: n }, (_, i) => ({ uid: `${kk}:${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: x + (i % 10) * spread, y: y + Math.floor(i / 10) * spread }));
  const items = [...grp("res-azurite", 3, -300000, -300000, 40), ...grp("res-basalt", 9, 300000, -300000, 40), ...grp("res-bauxite", 40, -300000, 300000, 40), ...grp("res-dolomite", 900, 300000, 300000, 30)];
  const { renderer, calls, plates, cam } = chartAt(items, { z: 1, centre: [0, 0] });
  const hits = renderer.stops().filter((s) => s.cluster);
  const sizeOf = (kk) => { const s = hits.find((h) => h.kk === kk); return { s, px: Math.round(2 * renderer.pick(s.sx, s.sy).r - 12) }; };
  const px = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite"].map((k) => sizeOf(k).px);
  assert.ok(px[0] < px[1] && px[1] < px[2] && px[2] <= px[3], `sizes follow the counts: ${px}`);
  assert.ok(px[3] <= FIELD_PX.large, `${px[3]} is no larger than a Large spice field`);
  assert.equal(px[3], FIELD_PX.large, "900 places: the cap");
  assert.ok(px[0] > 20 && px[0] < 28, "a group of three is a little larger than a place");
  const draws = markerDraws(calls).map((c) => c[4]);
  assert.ok(Math.max(...draws) <= FIELD_PX.large && draws.includes(FIELD_PX.large));
  // the plate hangs off the corner of the picture as drawn: the bigger the picture, the further out
  const big = hits.find((h) => h.kk === "res-dolomite"); const small = hits.find((h) => h.kk === "res-azurite");
  const plateOf = (h) => calls.filter(([n, , , , w, hh]) => n === "drawImage" && hh === 16 && w >= 18).map(([, , x, y, w]) => ({ cx: x + w / 2, cy: y + 8 })).find((p) => Math.abs(p.cx - h.sx) < 40 && Math.abs(p.cy - h.sy) < 30);
  const pb = plateOf(big); const ps = plateOf(small);
  assert.ok(pb && ps, "both have a plate");
  assert.ok(pb.cx - big.sx > ps.cx - small.sx - 4 && pb.cy - big.sy < ps.cy - small.sy, "the plate sits further out and up on the bigger picture");
  assert.ok(plates.every((p) => p.text), "no plate is empty");
});

test("chart: the hit area is the picture's real size (a big group is easier to hit, a small one is not widened)", () => {
  const grp = (kk, n, x) => Array.from({ length: n }, (_, i) => ({ uid: `${kk}:${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: x + (i % 10) * 30, y: Math.floor(i / 10) * 30 }));
  const { renderer } = chartAt([...grp("res-azurite", 3, -300000), ...grp("res-basalt", 700, 300000)], { z: 1, centre: [0, 0] });
  const [a, b] = ["res-azurite", "res-basalt"].map((k) => renderer.stops().find((s) => s.kk === k));
  assert.ok(renderer.pick(b.sx + 24, b.sy)?.kk === "res-basalt", "24 px out is still on the 36 px picture (and its margin)");
  assert.equal(renderer.pick(a.sx + 24, a.sy), null, "24 px out is off the small one");
  assert.ok(renderer.pick(a.sx + 10, a.sy)?.kk === "res-azurite");
});

test("chart: the '+N' plate wears the picture of the largest kind it holds, with the +N on its corner, and says so on hover", () => {
  const items = crowdPlaces();
  const { renderer, calls, plates } = chartAt(items, { z: 1, centre: [24000, 31000] });
  const fold = renderer.stops().find((s) => s.fold);
  assert.ok(fold, "a crowded cell folds");
  assert.ok(fold.topKk && hasIcon(fold.topKk), "the plate has a picture");
  assert.ok(fold.topLabel && fold.topN >= 2);
  assert.ok(plates.some((p) => p.must && /^\+\d+$/.test(p.text)), "the +N plate");
  const d = describeMark(fold, "around sector E4");
  assert.match(d.spoken, /^\+\d+ more places of \d+ more kinds, largest: .+ \(\d+\), around sector E4$/);
  assert.ok(markerDraws(calls).length >= CELL_CAP, "the plate's picture is drawn like any marker");
});

test("chart: no group is a circle or a number alone at any zoom: every kind of a dense field draws a picture", () => {
  const kinds = [...Object.keys(ICON_BY_KIND)].filter((k) => k.startsWith("res-"));
  assert.ok(kinds.length >= 10);
  const items = kinds.flatMap((kk, k) => Array.from({ length: 30 }, (_, i) => ({ uid: `${kk}:${i}`, kk, kindLabel: kk, cat: "ore", group: "resource", x: -400000 + k * 70000 + (i % 6) * 60, y: -20000 + Math.floor(i / 6) * 60 })));
  for (const skin of ["survey", "thumper"]) {
    for (const z of [0.3, 1, 2.5]) {
      const { renderer, calls } = chartAt(items, { z, centre: [-100000, 0], skin });
      const marks = renderer.stops().filter((s) => s.cluster);
      assert.ok(marks.length > 0);
      assert.ok(markerDraws(calls).length >= marks.length, `${skin} z=${z}: a picture for each of the ${marks.length} groups`);
      assert.ok(!calls.some(([n, , , r]) => n === "arc" && r === 4), `${skin} z=${z}: no plain dot`);
    }
  }
});

test("chart: spice fields are drawn by size class (36, 28, 20 px) with no letter, and are never grouped", () => {
  const sp = (id, sub, x) => ({ uid: `s:${id}`, kk: "spice-idle", kindLabel: "Idle spice fields", cat: "spice", group: "spice", sub, title: `${sub} spice field`, x, y: 0 });
  const items = [sp("a", "large", -300000), sp("b", "medium", 0), sp("c", "small", 300000), sp("d", "small", 340000)];
  const { renderer, calls, plates } = chartAt(items, { z: 1, centre: [0, 0] });
  const sizes = markerDraws(calls).map((c) => c[4]).sort((a, b) => b - a);
  assert.deepEqual(sizes, [36, 28, 20, 20]);
  assert.deepEqual(plates, [], "the picture tells the size: no letter and no count on a spice field");
  assert.equal(renderer.stops().filter((s) => s.cluster).length, 0, "four places, four singles");
});

// ---- review of PR 26: the budget, the absolute cap, spice rows without a size, the letter on top, live fields --------------------------------
test("budget: spice fields (and other fixed markers) do not coarsen the resource groups; the cell width is the one the resources alone would get", () => {
  let seed = 3;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium"];
  const ore = Array.from({ length: 24000 }, (_, i) => ({ uid: `o${i}`, kk: kinds[i % 10], kindLabel: "Ore", cat: "ore", group: "resource", x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  const spice = (n) => Array.from({ length: n }, (_, i) => ({ uid: `sp${i}`, kk: "spice-idle", kindLabel: "Spice", cat: "spice", group: "spice", sub: ["large", "medium", "small"][i % 3], x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 }));
  for (const z of [0.7, 1, 1.4, 2.2]) {
    const base = chartAt(ore, { z, centre: [0, 0] }).renderer.cellWidth();
    assert.ok(base > 0, `z=${z}: grouped`);
    for (const n of [24, 347, 800]) {
      const w = chartAt([...ore, ...spice(n)], { z, centre: [0, 0] }).renderer.cellWidth();
      assert.equal(w, base, `z=${z}: ${n} spice fields leave the cell at ${base}, not ${w}`);
    }
  }
  const exempt = (kk) => kk.startsWith("spice-") || kk.startsWith("enemy-");
  const layout = { cap: CELL_CAP, exempt };
  const mix = [...ore.slice(0, 3000), ...spice(500), ...Array.from({ length: 200 }, (_, i) => ({ uid: `e${i}`, kk: "enemy-enemycamp", cat: "enemy", group: "enemy", x: rnd() * 400000, y: rnd() * 400000 }))];
  for (const cell of [262144, 65536]) {
    assert.equal(countBudget(mix, cell, layout), countBudget(ore.slice(0, 3000), cell, layout), "fixed markers cost nothing of the budget");
    assert.ok(countMarkers(mix, cell, layout) > countBudget(mix, cell, layout));
  }
  const cache = createClusterCache(CLUSTER_STEPS, layout);
  assert.equal(cache.budget(mix, "s", 65536), countBudget(mix, 65536, layout));
  assert.equal(cache.size(), 0, "counting builds nothing");
});

test("size: the cap is absolute (a landmark's base size does not lift it), and a NaN zoom or count is harmless", () => {
  for (const base of [20, 26, 32, 36]) for (const z of [0.05, 0.2, 0.35, 1]) assert.ok(groupPx(base, 1e6, z) <= fieldPx("large", z), `base ${base} z=${z}`);
  assert.ok(groupPx(26, 1e6, 0.05) <= 22);
  assert.equal(fieldPx("large", NaN), 36);
  assert.equal(fieldPx("small", undefined), 20);
  assert.ok(Number.isFinite(groupPx(20, 5, NaN)) && groupPx(20, NaN, 1) === 20);
});

test("names: a spice row without a subtype takes its size from its name; with neither it is the neutral Large", () => {
  const row = (o) => classifyStatic({ id: "1", type: "spice", map: "HaggaBasin", x: 0, y: 0, z: 0, ...o });
  assert.deepEqual([row({ subtype: "Small", name: "x" }).sub, row({ subtype: "Small" }).title], ["small", "Small spice field"]);
  const named = row({ name: "Medium Spice" });
  assert.deepEqual([named.sub, named.title], ["medium", "Medium spice field"]);
  assert.equal(fieldPx(named.sub, 1), 28);
  const none = row({ name: "Spice" });
  assert.deepEqual([none.sub, none.title], ["", "Large spice field"]);
  assert.equal(fieldPx(none.sub, 1), 36);
  const active = classifyStatic({ id: "2", type: "spice_active", name: "Active Small Spice", map: "HaggaBasin", x: 0, y: 0, z: 0 });
  assert.deepEqual([active.sub, active.title], ["small", "Active small blow"]);
});

test("chart: live spice fields are drawn by size class with no letter, a flour sand field is 26 px, and the rings clear the picture", () => {
  const field = (id, c, x, st = "pre") => ({ item: { ...classifyLive({ i: id, k: "field", c, x, y: 0, z: 0 }), st, e: 0, f: 0.5 }, x, y: 0 });
  const live = [field("f1", "large", -300000), field("f2", "medium", -100000), field("f3", "small", 100000, "bloom"), field("f4", "flour", 300000, "bloom")];
  const { renderer, calls, plates } = chartAt([], { z: 1, centre: [0, 0], live });
  const sizes = markerDraws(calls).map((c) => c[4]).sort((a, b) => b - a);
  assert.deepEqual(sizes, [36, 28, 26, 20], "Large, Medium, flour sand, Small");
  const letters = calls.filter(([n, , , , w, h]) => n === "drawImage" && h === 16 && w >= 18);
  assert.equal(letters.length, 0, "no size letter on any spice field: the picture tells the size");
  const arcs = calls.filter(([n]) => n === "arc").map((c) => c[3]);
  assert.ok(arcs.includes(36 / 2 + 3), "the ring of a Large field is outside its picture");
  assert.equal(renderer.pick(...(() => { const s = renderer.stops(); return [s[0].sx, s[0].sy]; })())?.item.sub != null, true);
  assert.deepEqual(plates, [], "live fields have no count plates");
});

test("page: the picture on the hover card is the group's, the place's, or for the +N plate the largest kind it holds", () => {
  assert.equal(markIconKind({ fold: true, cluster: true, kk: "fold", topKk: "res-basalt" }), "res-basalt");
  assert.equal(markIconKind({ fold: true, cluster: true, kk: "fold" }), "fold");
  assert.equal(markIconKind({ cluster: true, kk: "res-azurite" }), "res-azurite");
  assert.equal(markIconKind({ cluster: false, kk: "poi-cave", item: { kk: "poi-cave" } }), "poi-cave");
  assert.equal(markIconKind({ item: { kk: "spice-live" } }), "spice-live");
});

// ---- issue #27: no numbers on the chart unless Show counts is on ------------------------------------------------------------------------------
test("counts: the chart carries no number plates by default; Show counts is a display switch, off to start, remembered and carried by the link", () => {
  assert.equal(OPT_DEFAULTS.counts, false);
  assert.equal(defaultState().opts.counts, false);
  assert.deepEqual(encodeFilters(defaultState()), { f: "d" }, "the default view is still the default link");
  const on = defaultState(); on.opts.counts = true;
  assert.deepEqual(encodeFilters(on), { f: "c", opt: "counts" });
  const back = decodeFilters((k) => ({ f: "c", opt: "counts" })[k] ?? null);
  assert.equal(back.opts.counts, true);
  assert.equal(decodeFilters((k) => ({ f: "c", opt: "grid" })[k] ?? null).opts.counts, false);
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /"Show counts"[\s\S]{0,600}view\.layers\.counts/, "a switch in Map display (the row's words sit between the name and the switch since the info button, #303)");
  assert.match(text("src/map/web/js/render.js"), /!top && !view\.layers\.counts\) return/, "the plates are skipped unless it is on");
});

test("counts: off, no number is drawn (groups, lone places, +N plates) but every picture, every size and every spoken count is the same", () => {
  const ore = Array.from({ length: 60 }, (_, i) => ({ uid: `o${i}`, kk: i < 40 ? "res-azurite" : "res-basalt", kindLabel: i < 40 ? "Copper" : "Basalt", cat: "ore", group: "resource", x: 5000 + (i % 10) * 25, y: 5000 + Math.floor(i / 10) * 25 }));
  const lone = { uid: "lone", kk: "res-bauxite", kindLabel: "Aluminium", cat: "ore", group: "resource", x: 400000, y: 400000 };
  const spice = { uid: "s:a", kk: "spice-idle", kindLabel: "Idle spice fields", cat: "spice", group: "spice", sub: "medium", title: "Medium spice field", x: -400000, y: 400000 };
  const items = [...ore, lone, spice, ...crowdPlaces().map((i) => ({ ...i, uid: `k${i.uid}`, x: i.x - 300000 }))];
  const off = chartAt(items, { z: 1, centre: [0, 0], counts: false });
  const on = chartAt(items, { z: 1, centre: [0, 0], counts: true });
  assert.deepEqual(off.plates.map((p) => p.text), [], "no number and no letter");
  assert.ok(on.plates.length > 3 && on.plates.some((p) => p.must), "counts on: the plates and a +N are back");
  const sizes = (c) => markerDraws(c.calls).map((x) => x[4]).sort((a, b) => a - b);
  assert.deepEqual(sizes(off), sizes(on), "the same pictures at the same sizes");
  const strip = (c) => c.renderer.stops().map((s) => [s.kk, s.n, s.label, s.fold, s.topKk]);
  assert.deepEqual(strip(off), strip(on), "the same marks, counts and names for hover, tap and keyboard");
  assert.ok(off.renderer.stops().some((s) => s.fold && s.topKk), "the +N mark keeps its picture");
  assert.equal(describeMark(off.renderer.stops().find((s) => s.kk === "res-azurite" && s.cluster), "around sector E4").spoken, "40 x Copper, around sector E4");
});

test("counts: the hit area and the place of every mark do not depend on the switch", () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ uid: `o${i}`, kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", x: (i % 6) * 30, y: Math.floor(i / 6) * 30 }));
  const a = chartAt(items, { z: 1, centre: [0, 0], counts: false }); const b = chartAt(items, { z: 1, centre: [0, 0], counts: true });
  const sa = a.renderer.stops()[0]; const sb = b.renderer.stops()[0];
  assert.deepEqual([sa.sx, sa.sy], [sb.sx, sb.sy]);
  assert.equal(a.renderer.pick(sa.sx + 20, sa.sy)?.kk, b.renderer.pick(sb.sx + 20, sb.sy)?.kk);
  assert.equal(a.plates.length, 0);
});

// ---- Labels and counts are off to start; a name shows on hover or select either way ---------------------------------------------------------
const textsDrawn = (calls) => calls.filter((c) => c[0] === "fillText").map((c) => String(c[1]));
test("labels: the switch is off to start (and the default link stays the default link); counts are off to start", () => {
  assert.equal(OPT_DEFAULTS.labels, false);
  assert.equal(defaultState().opts.labels, false);
  assert.deepEqual(encodeFilters(defaultState()), { f: "d" });
  const on = defaultState(); on.opts.labels = true;
  assert.deepEqual(encodeFilters(on), { f: "c", opt: "labels" });
  assert.equal(decodeFilters((k) => ({ f: "c", opt: "labels" })[k] ?? null).opts.labels, true);
  assert.equal(OPT_DEFAULTS.counts, false);
});

test("labels off: a place has no name on the chart, but the hovered or the selected one is named", () => {
  const items = [{ uid: "cave", kk: "poi-cave", kindLabel: "Caves", cat: "cave", group: "poi", title: "Cave of Ghosts", x: 100000, y: 140000 }];
  const opts = { z: 12, centre: [100000, 140000], labels: false };
  assert.ok(!textsDrawn(chartAt(items, opts).calls).includes("Cave of Ghosts"), "no name to start");
  assert.ok(textsDrawn(chartAt(items, { ...opts, hoverUid: "cave" }).calls).includes("Cave of Ghosts"), "named on hover");
  assert.ok(textsDrawn(chartAt(items, { ...opts, selectedUid: "cave" }).calls).includes("Cave of Ghosts"), "named on select");
  const once = textsDrawn(chartAt(items, { ...opts, labels: true, hoverUid: "cave" }).calls).filter((s) => s === "Cave of Ghosts").length;
  assert.equal(once, 1, "with Labels on it is drawn once, not twice");
});

test("counts off: no number plate of any kind is drawn (a folded +N plate keeps its picture); counts on: the plates come back", () => {
  const items = field();
  for (const z of [0.5, 1, 2]) {
    assert.equal(chartAt(items, { z, centre: [0, 0], counts: false }).plates.length, 0, "z=" + z + ": no plate with the switch off");
    assert.ok(chartAt(items, { z, centre: [0, 0], counts: true }).plates.length > 0, "z=" + z + ": plates with it on");
  }
  const src = readFileSync(new URL("../src/map/web/js/render.js", import.meta.url), "utf8");
  assert.match(src, /if \(!top && !view\.layers\.counts\) return;/, "addPlate refuses every plate (the folded +N plate too) while the switch is off");
});

test("sector text does not depend on the Labels switch: it belongs to the grid", () => {
  const src = readFileSync(new URL("../src/map/web/js/render.js", import.meta.url), "utf8");
  assert.match(src, /if \(def\.grid && view\.layers\.grid\) drawSectorGrid\(S\);/, "the square names are drawn with the grid switch, whatever Labels says");
  assert.doesNotMatch(src, /view\.layers\.labels[^\n]*drawSectorGrid|drawSectorGrid[^\n]*view\.layers\.labels/);
  assert.match(src, /if \(item\.st === "breaching"\) breachPlate\(/, "the word Breaching is a status, not a name: Labels does not hide it");
});

test("labels switch (issue 67): on, lone places are named from a modest zoom; off, only the hovered or selected one is; resource nodes are never named", () => {
  const cave = { uid: "cave", kk: "poi-cave", kindLabel: "Caves", cat: "cave", group: "poi", title: "Cave of Ghosts", x: 100000, y: 140000 };
  const shop = { uid: "shop", kk: "poi-other", kindLabel: "Points", cat: "poi", group: "poi", title: "Lonely Hut", x: 100000, y: 140000 };
  const ore = { uid: "ore", kk: "res-azurite", kindLabel: "Copper", cat: "ore", group: "resource", title: "Copper Ore", x: 100000, y: 140000 };
  const at = (item, z, labels) => textsDrawn(chartAt([item], { z, centre: [item.x, item.y], labels }).calls);
  for (const z of [1.8, 3]) {
    assert.ok(at(cave, z, true).includes("Cave of Ghosts"), `z=${z}: the cave is named with Labels on`);
    assert.ok(!at(cave, z, false).includes("Cave of Ghosts"), `z=${z}: and not with it off`);
  }
  assert.ok(at(shop, 2.4, true).includes("Lonely Hut") && !at(shop, 2.4, false).includes("Lonely Hut"));
  assert.ok(!at(shop, 1.4, true).includes("Lonely Hut"), "a plain place waits for a closer zoom");
  assert.ok(!at(ore, 6, true).includes("Copper Ore"), "a resource node is not named");
  assert.match(readFileSync(new URL("../src/map/web/js/panels.js", import.meta.url), "utf8"), /Groups and resource nodes are not named/, "the panel says what the switch controls");
});

test("icons (Polar Sink): ice and chromium wreckage carry the game's own marker pictures, framed like the ores; core fragments and poor ice stay plain, with the reason stated", () => {
  const manifest = JSON.parse(readFileSync(new URL("../src/map/web/icons/MANIFEST.json", import.meta.url), "utf8"));
  const byFile = Object.fromEntries(manifest.files.map((f) => [f.file, f]));
  // the texture is the one the game's own marker table names for that marker (DT_PolarCap_FullscreenMapMarkers)
  assert.equal(byFile["glacialice.webp"].texture, "T_UI_IconMapMarkerGlacialIce_D");
  assert.equal(byFile["irradiatedparts.webp"].texture, "T_UI_IconMapMarkerChromiumMass_D");
  for (const f of ["glacialice.webp", "irradiatedparts.webp"]) {
    assert.equal(byFile[f].source, "framed-game-texture", f);
    const bytes = readFileSync(new URL(`../src/map/web/icons/${f}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), byFile[f].sha256, `${f} matches its recorded hash`);
    // same size as the other framed resource badges (80 x 80 WebP): the RIFF header, then the VP8L chunk with width-1 and height-1 in 14 bits each
    assert.equal(bytes.subarray(0, 4).toString(), "RIFF"); assert.equal(bytes.subarray(8, 12).toString(), "WEBP");
  }
  assert.equal(iconFile("res-glacialice"), "glacialice.webp"); assert.equal(iconFile("res-irradiatedparts"), "irradiatedparts.webp");
  // the game has no picture for core fragments or poor ice: marks drawn by this project, in the same frame (#410)
  for (const [k, f] of [["res-corefragment", "corefragments.webp"], ["res-poorice", "poorice.webp"]]) {
    assert.equal(iconFile(k), f, k); assert.equal(PLAIN_KINDS[k], undefined, `${k} is no longer plain`);
    assert.equal(byFile[f].source, "project-drawn", f); assert.equal(byFile[f].texture, null, f);
    assert.equal(createHash("sha256").update(readFileSync(new URL(`../src/map/web/icons/${f}`, import.meta.url))).digest("hex"), byFile[f].sha256, `${f} matches its recorded hash`);
  }
  assert.match(MANIFEST.notice, /project-drawn/, "the notice says which pictures are not Funcom's");
});

// ---- issue 232: the fixed places are laid out the same on every sietch ------------------------------------------------------------------------
test("budget: the hazards and other fixed places are drawn the same whether a sietch has 1,900 resource rows or 24,000", () => {
  let seed = 11;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const at = () => ({ x: -1200000 + rnd() * 2300000, y: -1200000 + rnd() * 2300000 });
  const kinds = ["res-azurite", "res-basalt", "res-bauxite", "res-dolomite", "res-erythrite", "res-jasmium", "res-magnetite", "res-rhyolite", "res-stravidium", "res-titanium"];
  const ore = (n) => Array.from({ length: n }, (_, i) => ({ uid: `o${i}`, kk: kinds[i % 10], kindLabel: "Ore", cat: "ore", group: "resource", ...at() }));
  const fixed = [
    ...Array.from({ length: 40 }, (_, i) => ({ uid: `h:d${i}`, kk: "hazard-hazarddrumsand", kindLabel: "Drumsand", cat: "hazard", group: "hazard", ...at() })),
    ...Array.from({ length: 6 }, (_, i) => ({ uid: `h:q${i}`, kk: "hazard-hazardquicksand", kindLabel: "Quicksand", cat: "hazard", group: "hazard", ...at() })),
    ...Array.from({ length: 5 }, (_, i) => ({ uid: `h:r${i}`, kk: "hazard-hazardradiation", kindLabel: "Radiation", cat: "hazard", group: "hazard", ...at() }))
  ];
  const few = ore(1920);
  const many = ore(24000);
  const isFixed = (s) => !String(s.kk ?? s.item?.kk ?? "").startsWith("res-");
  for (const z of [0.8, 1, 1.4, 2.2]) {
    const a = chartAt([...fixed, ...few], { z, centre: [0, 0] });
    const b = chartAt([...fixed, ...many], { z, centre: [0, 0] });
    const ma = a.renderer.stops(Infinity).filter(isFixed).map((s) => `${s.kk ?? s.item?.kk}:${s.n ?? 1}:${Math.round(s.sx)},${Math.round(s.sy)}`).sort();
    const mb = b.renderer.stops(Infinity).filter(isFixed).map((s) => `${s.kk ?? s.item?.kk}:${s.n ?? 1}:${Math.round(s.sx)},${Math.round(s.sy)}`).sort();
    assert.ok(ma.length > 0, `z=${z}: hazards are drawn`);
    assert.deepEqual(mb, ma, `z=${z}: the same hazard markers on both sietches (resource cell ${a.renderer.cellWidth()} vs ${b.renderer.cellWidth()})`);
  }
});

test("budget: the cache lays the resources out at their cell and everything else at the fixed cell, and a lone width is the old single grid", () => {
  const layout = { cap: CELL_CAP, exempt: (kk) => kk.startsWith("hazard-"), own: (kk) => kk.startsWith("res-") };
  const items = [
    { uid: "a", kk: "res-azurite", group: "resource", x: 10, y: 10 }, { uid: "b", kk: "res-azurite", group: "resource", x: 5000, y: 10 },
    { uid: "h1", kk: "hazard-hazarddrumsand", group: "hazard", x: 10, y: 10 }, { uid: "h2", kk: "hazard-hazarddrumsand", group: "hazard", x: 5000, y: 10 }
  ];
  const cache = createClusterCache(CLUSTER_STEPS, layout);
  const one = cache.get(items, "s", 65536);
  assert.equal(one.marks.filter((m) => m.kk === "res-azurite")[0].n, 2, "one grid: both ore nodes in one group");
  assert.equal(one.marks.filter((m) => m.kk.startsWith("hazard-"))[0].n, 2);
  const two = cache.get(items, "s", 65536, 1024);
  assert.equal(two.marks.filter((m) => m.kk === "res-azurite").length, 1, "the resources keep their wide cell");
  assert.equal(two.marks.filter((m) => m.kk.startsWith("hazard-")).length, 2, "the hazards are split on the narrow fixed cell");
  assert.equal(two.markers, two.marks.length);
  assert.equal(cache.get(items, "s", 65536, 65536), one, "a fixed cell equal to the cell is the same single step");
});

// ---- the hazard areas' pictures (#460) ---------------------------------------------------------------------------------------------------
test("hazard icons: where there are areas, drumsand and quicksand show their symbols on a plate, in all four looks; radiation the game's picture in its colour", () => {
  assert.deepEqual(AREA_SYMBOLS, { "hazard-hazardquicksand": "sand_spiral.png", "hazard-hazarddrumsand": "sand_drum.png" });
  for (const file of Object.values(AREA_SYMBOLS)) {
    const bytes = readFileSync(new URL(file, ICON_DIR));
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [128, 128], `${file}: sharp on a dense screen`);
    assert.equal(MANIFEST.files.find((f) => f.file === file).source, "project-drawn", `${file} is our own drawing`);
  }
  for (const skin of Object.keys(PAINT)) {
    for (const [kk, file] of Object.entries(AREA_SYMBOLS)) {
      const plan = paintPlan(kk, skin, "desert", true);
      assert.deepEqual([plan.style, plan.file, plan.tint], ["symbol", file, undefined], `${skin} ${kk}`);
      assert.ok(plan.plate && plan.rim && plan.halo, `${skin} ${kk}: a plate for the list, a soft edge for the drum on the map`);
      // the drawing's own main colour reads on the plate
      assert.ok(contrast(kk.endsWith("drumsand") ? "#f4cd6e" : "#ec6e46", plan.plate) >= 3, `${skin} ${kk}: ${plan.plate}`);
    }
    const radiation = paintPlan("hazard-hazardradiation", skin, "desert", true).tint;
    const [R, G, B] = hexRgb(radiation.color);
    assert.ok(G > 1.6 * B && R > 0.7 * G && R < 1.1 * G, `${skin}: ${radiation.color} reads as yellow-green`);
    assert.ok(contrast(radiation.color, PAINT[skin].backing) >= 3, `${skin}: ${radiation.color}`);
  }
  assert.equal(paintPlan("hazard-hazardfire", "survey", "desert", true).tint, undefined, "a hazard with no area keeps its ink");
  for (const kk of Object.keys(AREA_SYMBOLS)) assert.notEqual(paintPlan(kk, "survey").style, "symbol", "a map without areas: the picture is as before");
});

test("hazard icons: tinting keeps the shape of the radiation sign, and its black outline goes", () => {
  const px = (...p) => new Uint8ClampedArray(p.flat());
  const art = paintPlan("hazard-hazardradiation", "survey", "desert", true).tint;
  const [, , , outline, , , , blade] = [...tintPixels(px([0, 0, 0, 128], [255, 255, 255, 255]), [200, 10, 10], art)];
  assert.deepEqual([outline, blade], [0, 255]);
});

test("hazard icons: the rows and the card show the game's picture, not a square of the page's own", () => {
  const read = (f) => readFileSync(new URL(`../src/map/web/${f}`, import.meta.url), "utf8");
  for (const f of ["js/panels.js", "js/main.js", "js/filters.js", "map.css"]) assert.equal(/hz-swatch|areaSwatch|\.swatch/.test(read(f)), false, f);
  assert.match(read("js/main.js"), /icons\(\)\.node\(areaRowKey\(area\.kind\), 20\)/);
  assert.match(read("js/panels.js"), /icons\(\)\.setAreas\(areas \? rowCounts\(areas\)\.keys\(\) : \[\]\)/);
});

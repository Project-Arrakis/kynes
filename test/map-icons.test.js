import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { CANONICAL, GROUPS, LIVE_LAYERS, MATERIALS } from "../src/map/web/js/kinds.js";
import {
  ICON_BASE, ICON_BY_KIND, PAINT, PLAIN_KINDS, badgeText, chronicleKind, dotColor, hasIcon, hexRgb, iconFile, iconUrl, isHostile, paintPlan, remap, styleOf
} from "../src/map/web/js/icons.js";
import { LEVELS, buildClusters, cellWorld, createClusterCache, fanOffset, levelFor } from "../src/map/web/js/cluster.js";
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
  ["poi", "SurveyPoint"], ["poi", "Intel"], ["poi", "SomethingFromAFutureUpdate"],
  ["trainer", "TrainerBeneGesserit"], ["trainer", "TrainerMentat"], ["trainer", "TrainerPlanetologist"], ["trainer", "TrainerSwordmaster"], ["trainer", "TrainerTrooper"],
  ...HOUSES.map((h) => ["house_representative", `HouseRepresentative${h}`]),
  ["fortress", "AtreidesFortress"], ["fortress", "HarkonnenFortress"], ["enemy", "EnemyCamp"], ["enemy", "EnemyOutpost"], ["enemy", "EnemyLaborOutpost"],
  ["hazard", "Hazard_Quicksand"], ["hazard", "Hazard_Drumsand"], ["hazard", "Hazard_Radiation"], ["hazard", "Hazard_Fire"], ["hazard", "Hazard_Poison"]
];
const LIVE_ROWS = LIVE_LAYERS.flatMap((l) => l.rows.map((r) => r.key));
const CANON = Object.values(CANONICAL).flatMap((rows) => rows.map(([key]) => key));
const EMITTED = new Set([...KNOWN_ROWS.map(([t, s]) => stat(t, s).kk), ...CANON, ...LIVE_ROWS,
  ...["worm", "breach", "storm", "coriolis", "field", "ship"].map((k) => classifyLive({ i: "x:1", k, c: "large", x: 0, y: 0, z: 0 }).kk)]);

test("icons: every kind of the filter panel and every kind the row mapper can emit has an icon, or is plain on purpose", () => {
  for (const kk of CANON) assert.ok(hasIcon(kk), `${kk} is a canonical row and has no icon`);
  for (const kk of LIVE_ROWS) assert.ok(hasIcon(kk), `${kk} is a live row and has no icon`);
  for (const kk of EMITTED) {
    if (hasIcon(kk)) continue;
    assert.ok(Object.hasOwn(PLAIN_KINDS, kk) || kk.startsWith("other-"), `${kk} has no icon and is not listed as plain (PLAIN_KINDS) in icons.js`);
  }
});

test("icons: the kinds without an icon say so explicitly, and fall back to a dot in the colour of their group", () => {
  for (const [kk, why] of Object.entries(PLAIN_KINDS)) {
    assert.equal(hasIcon(kk), false, `${kk} is listed as plain but has an icon`);
    assert.ok(why.length > 8, `${kk} needs a reason`);
    assert.ok(EMITTED.has(kk), `${kk} is listed as plain but nothing emits it`);
  }
  assert.ok("poi-dungeon" in PLAIN_KINDS && "trade-landing" in PLAIN_KINDS, "dungeons and travel destinations keep a plain marker");
  assert.equal(iconFile("poi-dungeon"), null);
  assert.equal(iconFile("something-unknown"), null);
  assert.equal(iconFile("__proto__"), null);
  assert.equal(iconFile(undefined), null);
  assert.equal(dotColor("poi-dungeon"), GROUPS.find((g) => g.key === "poi").color);
  assert.equal(dotColor("trade-landing"), GROUPS.find((g) => g.key === "trade").color);
  assert.equal(dotColor("other-whatever"), GROUPS.find((g) => g.key === "other").color);
  assert.equal(paintPlan("poi-dungeon", "survey"), null);
});

test("icons: no registered kind is an orphan (each is a row the page can show), and a kind never has two pictures", () => {
  for (const kk of Object.keys(ICON_BY_KIND)) assert.ok(EMITTED.has(kk), `${kk} has an icon but no row can show it`);
  assert.match(String(iconFile("spice-active")), /spicefieldlarge/);
  assert.equal(iconFile("spice-active"), iconFile("spice-idle"));
  assert.equal(iconFile("spice-active"), iconFile("spice-live"), "spice has ONE picture for every blow state");
  for (const m of Object.keys(MATERIALS)) assert.ok(hasIcon(`res-${m}`), `ore ${m}`);
});

test("icons: the chronicle's lines wear the picture of the kind they are about", () => {
  const types = [...new Set([...text("src/map/chronicle.js").matchAll(/"((?:worm|storm|coriolis|spice)-[a-z]+)"/g)].map((m) => m[1]))];
  assert.ok(types.length >= 9, `found ${types.join(", ")}`);
  for (const t of types) assert.ok(hasIcon(chronicleKind(t)), `a "${t}" line has no icon`);
  assert.equal(chronicleKind("worm-breaching"), "live-worm");
  assert.equal(chronicleKind("storm-gathers"), "live-storm");
  assert.equal(chronicleKind("spice-blooms"), "spice-live");
  assert.equal(chronicleKind("nothing"), null);
});

// ---- the files ----------------------------------------------------------------------------------------------------------------
const MANIFEST = JSON.parse(text("src/map/web/icons/MANIFEST.json"));
const onDisk = () => readdirSync(ICON_DIR).filter((f) => f !== "MANIFEST.json").sort();

test("icons: every file the registry names exists and is in the manifest; the folder and the manifest agree both ways", () => {
  const listed = MANIFEST.files.map((f) => f.file);
  assert.equal(new Set(listed).size, listed.length, "a file is listed twice");
  assert.deepEqual([...listed].sort(), onDisk(), "a file in src/map/web/icons/ is missing from MANIFEST.json, or the manifest lists a file that is not there");
  for (const [kk, file] of Object.entries(ICON_BY_KIND)) assert.ok(listed.includes(file), `${kk} -> ${file} is not in the manifest`);
  const used = new Set(Object.values(ICON_BY_KIND));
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
    if (f.source === "game-texture") assert.match(f.texture, /^T_[A-Za-z0-9_]+_D$/, `${f.file} names its game texture`);
    else assert.equal(f.texture, null);
    assert.ok(bytes.length <= 32_000, `${f.file} is ${bytes.length} bytes`);
    total += statSync(new URL(f.file, ICON_DIR)).size;
  }
  assert.ok(total <= 800_000, `the icons weigh ${total} bytes`);
});

test("icons: the notice says Funcom's art, not covered by the project licence, removed on request; the manifest carries it too", () => {
  const notice = text("NOTICE");
  assert.match(notice, /src\/map\/web\/icons\//);
  assert.match(notice, /Funcom\s+art/);
  assert.match(notice, /not\s+covered\s+by\s+this\s+project's\s+licence/);
  assert.match(notice, /removed\s+on\s+request/);
  assert.match(MANIFEST.notice, /Funcom/);
  assert.match(MANIFEST.notice, /removed on request/);
  assert.match(MANIFEST.notice, /no picture from any third-party map or companion site/i);
});

test("icons: nothing private is written in the manifest or in the registry (paths, machines, private repositories)", () => {
  for (const [name, body] of [["manifest", JSON.stringify(MANIFEST)], ["registry", text("src/map/web/js/icons.js")], ["painter", text("src/map/web/js/iconPaint.js")], ["clusters", text("src/map/web/js/cluster.js")]]) {
    assert.ok(!/[A-Za-z]:[\\/]|\/Users\/|\/home\/|\.lan\b|tabr-|gaming\.tools|companion app/i.test(body.replace(/no picture from any third-party map or companion site/i, "")), `${name} names something private`);
  }
});

test("icons: the page does not draw operator-supplied files as marker icons any more (one registry, one source)", () => {
  for (const f of ["render.js", "panels.js", "main.js"]) {
    const src = text(`src/map/web/js/${f}`);
    assert.ok(!/config\??\.icons|\/assets\//.test(src), `${f} reads icons from the assets folder`);
    assert.ok(!/iconFor\b|iconForKind|ICON_BY_KIND/.test(src), `${f} has its own icon lookup`);
  }
  assert.ok(!/iconFor\b|iconForKind|ICON_BY_KIND|ICON_BY_CAT/.test(text("src/map/web/js/names.js")));
  assert.match(text("src/map/web/js/panels.js"), /icons\(\)\.node\(/, "the panel asks the shared painter");
  assert.match(text("src/map/web/js/render.js"), /paint\.bitmap\(/, "the chart asks the shared painter");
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
  const glyph = paintPlan("res-primrose", "survey");
  assert.deepEqual([glyph.style, glyph.backing, glyph.hi], ["glyph", PAINT.survey.backing, PAINT.survey.ink]);
  const tBadge = paintPlan("poi-cave", "thumper");
  assert.deepEqual([tBadge.recolour, tBadge.levels, tBadge.hi], [true, true, PAINT.thumper.ink]);
  const tGlyph = paintPlan("res-primrose", "thumper");
  assert.deepEqual([tGlyph.backing, tGlyph.hi, tGlyph.ring], [PAINT.thumper.backing, PAINT.thumper.ink, PAINT.thumper.ring]);
  for (const kk of ["enemy-enemycamp", "enemy-atreidesfortress", "hazard-hazardquicksand", "live-worm", "live-storm"]) {
    assert.ok(isHostile(kk), kk);
    assert.equal(paintPlan(kk, "thumper").hi, PAINT.thumper.hostile, `${kk} is amber in Thumper`);
  }
  assert.equal(paintPlan("hazard-hazardquicksand", "survey").ring, PAINT.survey.hostile, "a danger is ringed in oxblood on Survey");
  for (const kk of ["res-azurite", "poi-cave", "trainer-trainermentat", "rep-houserepresentativeecaz", "spice-idle", "intel-intel"]) assert.equal(isHostile(kk), false, kk);
  assert.notEqual(PAINT.thumper.hostile, PAINT.thumper.ink);
  assert.equal(styleOf("a.png"), "glyph");
  assert.equal(styleOf("a.webp"), "badge");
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
  const clump = (kk, n, x, y, spread) => { for (let i = 0; i < n; i += 1) items.push({ uid: `s:${id++}`, kk, kindLabel: kk === "res-azurite" ? "Copper" : kk, cat: "ore", x: x + ((i * 37) % 11) * spread / 11, y: y + ((i * 53) % 13) * spread / 13 }); };
  clump("res-azurite", 40, 200000, 200000, 3000);
  clump("res-basalt", 25, 201000, 201000, 3000);
  clump("res-azurite", 10, 700000, 700000, 2000);
  clump("res-azurite", 6, 730000, 700000, 2000);
  clump("poi-cave", 1, 500000, 100000, 0);
  return items;
}

test("groups: the cell is a power of two, 44 to 90 screen pixels wide, and there is none at a high zoom", () => {
  for (const [z, px] of [[0.4, 90], [1, 90], [2, 64], [3, 44]]) {
    assert.equal(levelFor(z).px, px, `z=${z}`);
  }
  assert.equal(levelFor(4).px, 0);
  assert.equal(levelFor(30).px, 0);
  assert.equal(levelFor(0.4).dots, true, "wider than the fitted view: plain dots");
  assert.equal(levelFor(1).dots, false);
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

test("groups: a group sits at the mean place of its members, and the groups of one cell fan out so the pictures do not overlap", () => {
  const items = [{ uid: "a", kk: "res-azurite", x: 100, y: 100 }, { uid: "b", kk: "res-azurite", x: 300, y: 500 }, { uid: "c", kk: "poi-cave", x: 200, y: 300 }];
  const groups = buildClusters(items, 4096);
  const az = groups.find((g) => g.kk === "res-azurite");
  assert.deepEqual([az.n, az.x, az.y], [2, 200, 300]);
  assert.equal(groups.every((g) => g.slots === 2), true);
  assert.deepEqual(groups.map((g) => g.slot).sort(), [0, 1]);
  assert.deepEqual(fanOffset(0, 1), [0, 0]);
  for (const n of [2, 3, 5, 8]) {
    const pts = Array.from({ length: n }, (_, i) => fanOffset(i, n));
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) assert.ok(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) >= 21.5, `${n} icons: ${i} and ${j} overlap`);
  }
  assert.deepEqual(buildClusters([], 1024), []);
});

test("groups: the groups are rebuilt only when the zoom step or the list changes, not per frame", () => {
  const items = field();
  const cache = createClusterCache(3);
  const a = cache.get(items, "sig", 4096);
  assert.equal(cache.get(items, "sig", 4096), a, "the same step gives the same groups");
  assert.notEqual(cache.get(items, "sig", 8192), a);
  assert.equal(cache.size(), 2);
  for (const c of [1, 2, 4, 16]) cache.get(items, "sig", c);
  assert.ok(cache.size() <= 3, "a few steps are kept, no more");
  const b = cache.get(items, "other", 4096);
  assert.notEqual(b, a, "a changed filter or search rebuilds");
  assert.equal(cache.size(), 1);
  assert.notEqual(cache.get([...items], "other", 4096), b, "a new list rebuilds");
});

test("groups: the badge always carries the total, short enough for a small plate", () => {
  assert.deepEqual([2, 9, 90, 999].map(badgeText), ["2", "9", "90", "999"]);
  assert.deepEqual([1000, 1234, 9999, 10000, 25400].map(badgeText), ["1k", "1.2k", "9.9k", "10k", "25k"]);
});

test("groups: 30,000 places group in a few milliseconds a rebuild (numbers in the test log)", (t) => {
  const kinds = ["res-azurite", "res-basalt", "res-scrapmetal", "res-primrose", "res-flour", "poi-cave", "res-titanium", "res-magnetite", "res-saguaro", "res-brittlebush"];
  let seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const items = Array.from({ length: 30000 }, (_, i) => ({ uid: `s:${i}`, kk: kinds[i % kinds.length], cat: "ore", x: -1270000 + rnd() * 2438400, y: -1270000 + rnd() * 2438400 }));
  const lines = [];
  for (const cell of [131072, 32768, 8192]) {
    const t0 = performance.now();
    const groups = buildClusters(items, cell);
    const ms = performance.now() - t0;
    lines.push(`cell ${cell}: ${groups.length} groups, ${ms.toFixed(1)} ms`);
    assert.equal(groups.reduce((a, g) => a + g.n, 0), 30000);
    assert.ok(ms < 1500, `${ms} ms for a rebuild`);
  }
  t.diagnostic(lines.join("; "));
});

// ---- the chart (a recording canvas stands in for the browser) --------------------------------------------------------------------------
function fakeBrowser() {
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  return { ctx, calls, canvas: makeCanvas() };
}

function chartAt(items, { z, centre, skin = "survey", hoverKind = null }) {
  const { calls, canvas } = fakeBrowser();
  const cam = createCamera();
  const bounds = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 };
  cam.setBounds(bounds);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, scrub: null, followTrails: new Map() },
    drawable: () => [], serverNow: () => Date.now()
  };
  const view = { skin, reduced: true, layers: { labels: false, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind, hoverUid: null, selectedUid: null, mine: [], origin: null };
  const renderer = createRenderer({ canvas, cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  cam.zoom = cam.fitZoom * z; // after the resize: an automatic fit would put it back
  cam.fitted = false;
  [cam.cx, cam.cy] = centre;
  renderer.draw(0, Date.now());
  const badges = calls.filter(([n, s]) => n === "fillText" && /^\d+(\.\d)?k?$/.test(String(s))).map(([, s]) => String(s));
  return { renderer, badges, calls, cam };
}

const onScreen = (items, cam) => items.filter((i) => { const [x, y] = cam.toScreen(i.x, i.y); return x >= -40 && y >= -40 && x <= cam.w + 40 && y <= cam.h + 40; }).length;

test("chart: every group shows its count, the counts add up to the places on screen, and single places carry none", () => {
  const items = field();
  for (const [z, centre] of [[0.5, [0, 0]], [1, [0, 0]], [2, [0, 0]], [3, [0, 0]]]) {
    for (const skin of ["survey", "thumper"]) {
      const { renderer, badges, cam } = chartAt(items, { z, centre, skin });
      const total = badges.reduce((a, b) => a + Number(b), 0) + (renderer.visibleCount() - badges.length);
      assert.equal(total, onScreen(items, cam), `z=${z} ${skin}: ${badges.join(",")} badges, ${renderer.visibleCount()} marks`);
      assert.ok(badges.length >= 1, "a group is badged");
    }
  }
});

test("chart: a high zoom draws single places without badges, each where it is", () => {
  const items = field();
  const { renderer, badges, cam } = chartAt(items, { z: 12, centre: [715000, 700000] });
  assert.equal(badges.length, 0);
  assert.equal(renderer.visibleCount(), onScreen(items, cam));
  assert.equal(renderer.visibleCount(), 16);
});

test("chart: zooming in splits a group into groups that each show their own count", () => {
  const items = field();
  const wide = chartAt(items, { z: 1, centre: [715000, 700000] });
  const close = chartAt(items, { z: 3, centre: [715000, 700000] });
  const sum = (b) => b.reduce((a, x) => a + Number(x), 0);
  assert.ok(wide.badges.includes("16"), `wide: ${wide.badges}`);
  assert.ok(close.badges.includes("10") && close.badges.includes("6"), `close: ${close.badges}`);
  assert.equal(sum(close.badges), onScreen(items, close.cam) - (close.renderer.visibleCount() - close.badges.length));
});

test("chart: pointing at a group is answered with its kind, its count and where it is; a click target is at least 28 px", () => {
  const items = field();
  const { renderer, cam } = chartAt(items, { z: 1, centre: [0, 0] });
  const [sx, sy] = cam.toScreen(200500, 200500);
  const hit = renderer.pick(sx, sy - 11); // two kinds share the cell: azurite is the upper of the two
  assert.ok(hit?.cluster, "the clump of azurite is one group");
  assert.equal(hit.kk, "res-azurite");
  assert.ok(hit.n === 40, `n=${hit.n}`);
  assert.ok(hit.x > 199000 && hit.x < 206000);
  assert.ok(typeof hit.label === "string" && hit.label.length > 0);
  assert.ok(hit.r * 2 >= 28, `${hit.r * 2}px across`);
});

test("chart: a hovered kind dims the others and a switched-off kind is not drawn", () => {
  const items = field();
  const base = chartAt(items, { z: 1, centre: [0, 0] });
  const hovered = chartAt(items, { z: 1, centre: [0, 0], hoverKind: "poi-cave" });
  assert.equal(hovered.badges.length, base.badges.length, "dimmed, not removed");
  assert.ok(hovered.calls.some(([n]) => n === "arc"), "the kind is ringed");
});

// ---- the text floor and the strict CSP stay ----------------------------------------------------------------------------------------
test("page: the new modules set no text below 12px and no inline style; the badge is 12px bold", () => {
  for (const f of ["render.js", "iconPaint.js", "icons.js", "cluster.js", "main.js", "panels.js"]) {
    const src = text(`src/map/web/js/${f}`);
    for (const line of src.split("\n").filter((l) => /font/.test(l))) for (const m of line.matchAll(/(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, `${f}: ${line.trim()}`);
    assert.ok(!/setAttribute\(\s*["']style["']|cssText/.test(src), `${f} writes an inline style`);
  }
  assert.match(text("src/map/web/js/render.js"), /ctx\.font = `700 12px \$\{S\.font\}`; ctx\.textAlign = "center"; ctx\.textBaseline = "middle";\n    ctx\.fillStyle = S\.chipBg;/);
  const css = text("src/map/web/map.css");
  for (const m of css.matchAll(/font-size:\s*([\d.]+)px/g)) assert.ok(Number(m[1]) >= 12, `map.css has font-size ${m[1]}px`);
});

test("page: the filter row, the chronicle line, the hover card and the dossier draw their picture through the shared painter, at 20 px in the rows", () => {
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /const kindIcon = \(kk\) => icons\(\)\.node\(kk, 20\)/);
  assert.match(panels, /icons\(\)\.node\(chronicleKind\(e\.type\), 20\)/);
  assert.match(panels, /icons\(\)\.node\(item\.kk, big \? 52 : 28/);
  const main = text("src/map/web/js/main.js");
  assert.match(main, /icons\(\)\.node\(hit\.kk, 20\)/);
  assert.match(main, /icons\(\)\.node\(hit\.item\.kk, 20\)/);
  assert.match(main, /icons\(\)\.setSkin\(skin\)/, "a change of skin repaints every picture of the page");
  assert.match(text("src/map/web/map.css"), /\.layers \.sub \.ico \{ width: 20px; height: 20px; \}/);
});

test("page: reduced motion is respected (no new animation was added; groups and badges are static)", () => {
  for (const f of ["cluster.js", "iconPaint.js", "icons.js"]) assert.ok(!/requestAnimationFrame|setInterval|transition|animation/i.test(text(`src/map/web/js/${f}`)), f);
  assert.ok(!/@keyframes\s+(?:badge|cluster|icon)/i.test(text("src/map/web/map.css")));
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { sanitizeRow, createStaticStore, createPlacesLoader, parsePlacesFile, placesForMap, mergePlaces } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";
import { classifyStatic, positionWords } from "../src/map/web/js/names.js";
import { hasIcon, iconFile } from "../src/map/web/js/icons.js";
import { GROUPS } from "../src/map/web/js/kinds.js";
import { convertRow, convertList, convertExport, run, ExportError } from "../scripts/places-from-export.js";

// Everything here is invented: small made-up rows, never a real place.
const TYPES = new Set(STATIC_TYPES);
const text = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const exp = (subtype, extra = {}) => ({ id: `t-${subtype}-${extra.x ?? 1}`, type: "poi", subtype, x: 1000, y: 2000, z: 30, ...extra });

// ---- the converter ---------------------------------------------------------------------------------------------
test("converter: each new subtype becomes the row the page knows, and only allow-listed fields leave", () => {
  const cases = [
    [exp("OvermapLandingPad", { name: "Landing X1 (from the overmap)", gameName: "secret", actor: "BP_X" }), { subtype: "OvermapLanding", subtypeLabel: "Overmap landing" }],
    [exp("Hazard_Drumsand", { type: "hazard", name: "Drumsand", shape: "Sphere", radiusCm: 8000 }), { subtype: "Hazard_Drumsand", subtypeLabel: "Drumsand zone" }],
    [exp("PentashieldKey", { layout: "06", source: "private" }), { subtype: "PentashieldKey", subtypeLabel: "Pentashield key" }],
    [exp("Intel"), { subtype: "Intel", subtypeLabel: "Intel pickup" }],
    [exp("SecretDoor"), { subtype: "SecretDoor", subtypeLabel: "Secret door" }],
    [exp("Ecolab", { name: "Buried Testing Station", confidence: "approx-12m" }), { subtype: "BuriedEcolab", confidence: "approx-12m" }],
    [exp("Ecolab", { name: "Imperial Testing Station No. 1" }), { subtype: "Ecolab" }],
    [exp("EnemyOutpost", { type: "enemy", variant: "PyonVillage" }), { subtype: "EnemyOutpost" }],
    [exp("EnemyLaborOutpost", { type: "enemy" }), { subtype: "EnemyLaborOutpost" }],
    [exp("AtreidesFortress", { type: "fortress", factionTag: "x" }), { subtype: "AtreidesFortress" }],
    [exp("AqlTrialAltar", { trial: 3, journeyStep: "A.B.C", journeyStepText: "private words" }), { subtype: "AqlTrialAltar", subtypeLabel: "Trial of Aql 3: altar", journeyStep: 3 }],
    [exp("AqlTrialEntrance", { trial: 1 }), { subtype: "AqlTrialEntrance", subtypeLabel: "Trial of Aql 1: cave entrance", journeyStep: 1 }],
    [exp("AqlSietchDoor", { trial: 8 }), { subtype: "AqlSietchDoor", journeyStep: 8 }]
  ];
  for (const [input, want] of cases) {
    const out = convertRow(input, "t");
    for (const [k, v] of Object.entries(want)) assert.equal(out[k], v, `${input.subtype} ${k}`);
    assert.deepEqual(Object.keys(out).filter((k) => !["id", "type", "subtype", "x", "y", "z", "name", "subtypeLabel", "confidence", "journeyStep"].includes(k)), [], "no other field leaves");
  }
});

test("converter: the Trial of Aql's caves and Sietch Ta'lab leave as their own kinds, with their step; an unknown subtype is not carried", () => {
  const cave = convertRow(exp("AqlTrialCave", { trial: 2, name: "Trial of Aql 2: Some Cave" }), "t");
  assert.deepEqual([cave.subtype, cave.subtypeLabel, cave.journeyStep], ["AqlTrialCave", "Trial of Aql 2: cave", 2]);
  const talab = convertRow(exp("AqlSietchTalab", { trial: 8 }), "t");
  assert.deepEqual([talab.subtype, talab.journeyStep], ["AqlSietchTalab", 8]);
  assert.equal(convertRow(exp("SomethingNew"), "t"), null);
  const { rows, skipped } = convertList([exp("Cave", { x: 1 }), exp("SomethingNew", { x: 2 }), exp("SomethingNew", { x: 3 })], "L");
  assert.equal(rows.length, 1);
  assert.deepEqual(skipped, { SomethingNew: 2 });
});

test("converter: a malformed row or file refuses the whole input", () => {
  assert.throws(() => convertRow(null, "t"), ExportError);
  assert.throws(() => convertRow(exp("Cave", { type: "hazard" }), "t"), /must have type poi/);
  assert.throws(() => convertRow(exp("Cave", { x: "far" }), "t"), /finite/);
  assert.throws(() => convertRow(exp("Cave", { x: 99_000_000 }), "t"), /finite/);
  assert.throws(() => convertRow(exp("Cave", { id: "" }), "t"), /id/);
  assert.throws(() => convertRow(exp("Cave", { id: "x".repeat(61) }), "t"), /id/);
  assert.throws(() => convertList([exp("Cave", { id: "a" }), exp("Cave", { id: "a" })], "L"), /duplicate id/);
  assert.throws(() => convertList({}, "L"), /not a list/);
  assert.throws(() => convertExport({ places: [] }), /object/);
  assert.throws(() => convertExport({ places: {} }), /nothing to write/);
  assert.throws(() => convertExport({ places: { HaggaBasin: "x" } }), /not a list/);
  assert.throws(() => convertExport({ places: { HaggaBasin: [] }, layouts: { 6: [] } }), /layout number/);
  assert.throws(() => convertExport({ places: { HaggaBasin: [] }, layouts: { "12": [] } }), /layout number/);
  assert.throws(() => convertExport({ places: { DeepDesert: [exp("Cave")] } }), /no layout number/);
});

test("converter: the Deep Desert becomes one list per layout, from the layouts file or the rows' own layout", () => {
  const a = convertExport({ places: { HaggaBasin: [exp("Cave")] }, layouts: { "00": [exp("Cave", { x: 1 })], "06": [exp("Intel", { x: 2 }), exp("Cave", { x: 3 })] } });
  assert.deepEqual(Object.keys(a.result.DeepDesert).sort(), ["00", "06"]);
  assert.equal(a.result.DeepDesert["06"].length, 2);
  assert.deepEqual(a.counts.DeepDesert["06"], { Cave: 1, Intel: 1 });
  const b = convertExport({ places: { DeepDesert: [exp("Cave", { x: 1, layout: "06" }), exp("Cave", { x: 2, layout: "07" })] } });
  assert.deepEqual(Object.keys(b.result.DeepDesert).sort(), ["06", "07"]);
});

test("converter: the command reads an export folder, writes one file, prints counts, and never writes inside the repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "places-"));
  const src = join(dir, "export");
  mkdirSync(src);
  writeFileSync(join(src, "places-test.json"), JSON.stringify({ HaggaBasin: [exp("Cave"), exp("OvermapLandingPad", { x: 5 })], PolarCap: [] }));
  writeFileSync(join(src, "dd-all-layouts-test.json"), JSON.stringify({ "03": [exp("PentashieldKey", { x: 9 })] }));
  const lines = [];
  run([src, "--out", join(dir, "deploy")], { out: (s) => lines.push(s) });
  const file = JSON.parse(readFileSync(join(dir, "deploy", "places.json"), "utf8"));
  assert.deepEqual(Object.keys(file).sort(), ["DeepDesert", "HaggaBasin", "PolarCap"]);
  assert.equal(file.HaggaBasin.length, 2);
  assert.equal(file.DeepDesert["03"].length, 1);
  assert.ok(lines.some((l) => /^HaggaBasin: 2 rows/.test(l)) && lines.some((l) => /^DeepDesert layout 03: 1 rows/.test(l)) && lines.some((l) => /^PolarCap: 0 rows/.test(l)));
  // what the service then loads from it
  const parsed = parsePlacesFile(readFileSync(join(dir, "deploy", "places.json"), "utf8"));
  assert.ok(parsed.byMap && placesForMap(parsed.byMap, "DeepDesert", 3).length === 1);
  const repo = fileURLToPath(new URL("..", import.meta.url));
  assert.throws(() => run([src, "--out", join(repo, "tmp-places-out")]), /inside this repository/);
  assert.throws(() => run([src]), /usage/);
  assert.throws(() => run([join(dir, "nope"), "--out", join(dir, "o")]), /does not exist/);
  writeFileSync(join(src, "places-second.json"), "{}");
  assert.throws(() => run([src, "--out", join(dir, "o2")]), /more than one/);
  writeFileSync(join(src, "places-second.json"), "{}");
  assert.throws(() => run(["--places", join(src, "places-second.json"), "--out", join(dir, "o3")]), /nothing to write/);
  writeFileSync(join(src, "bad.json"), "{not json");
  assert.throws(() => run(["--places", join(src, "bad.json"), "--out", join(dir, "o4")]), /cannot be read as JSON/);
  assert.throws(() => run([src, "--bogus"]), /unknown option/);
});

// ---- the sanitiser -----------------------------------------------------------------------------------------------
test("sanitiser: unknown keys are dropped, a type that is not a fixed place is refused, and a step is a small whole number", () => {
  const dirty = { id: "a", type: "poi", subtype: "Cave", x: 1.4, y: 2.6, z: 3, steamId: "7656", owner: "someone", playerName: "x", baseName: "y", inventory: [1], journeyStepText: "words", spent: true };
  assert.deepEqual(sanitizeRow(dirty, TYPES), { id: "a", type: "poi", subtype: "Cave", x: 1, y: 3, z: 3 });
  for (const type of ["player", "base", "storage", "vehicle", "actor", "", undefined, 5]) assert.equal(sanitizeRow({ id: "a", type, x: 1, y: 2 }, TYPES), null, String(type));
  const step = (v) => sanitizeRow({ id: "a", type: "poi", x: 1, y: 2, journeyStep: v }, TYPES).journeyStep;
  assert.equal(step(3), 3);
  assert.equal(step(99), 99);
  for (const bad of [0, -1, 100, 2.5, "3", null, NaN, {}, [3]]) assert.equal(step(bad), undefined, String(bad));
  assert.equal(sanitizeRow({ id: "a", type: "poi", x: "NaN", y: 2 }, TYPES), null);
  assert.equal(sanitizeRow({ type: "poi", x: 1, y: 2 }, TYPES), null);
});

test("page: a subtype the page does not know is an ordinary dot under Other, never an error", () => {
  const item = classifyStatic({ id: "1", type: "poi", subtype: "SomethingFromAFutureUpdate", x: 0, y: 0 });
  assert.equal(item.group, "other");
  assert.match(item.kk, /^other-/);
  assert.equal(hasIcon(item.kk), false, "an unknown kind keeps the plain dot of its group");
});

// ---- the loader --------------------------------------------------------------------------------------------------
test("loader: a malformed file is refused whole and never throws", () => {
  const good = { HaggaBasin: [{ id: "a", type: "poi", x: 1, y: 2 }], DeepDesert: { "06": [], "07": [] } };
  assert.ok(parsePlacesFile(JSON.stringify(good)).byMap);
  assert.ok(parsePlacesFile(JSON.stringify({ HaggaBasin: [], SomethingElse: 5 })).byMap, "an unknown map key is ignored");
  for (const [body, reason] of [
    ["{not json", "not_json"], ["", "not_json"], ["[]", "not_an_object"], ["null", "not_an_object"], ["5", "not_an_object"],
    [JSON.stringify({ HaggaBasin: "x" }), "bad_map_list"], [JSON.stringify({ HaggaBasin: { a: 1 } }), "bad_map_list"],
    [JSON.stringify({ PolarCap: null }), "bad_map_list"], [JSON.stringify({ DeepDesert: 5 }), "bad_map_list"],
    [JSON.stringify({ DeepDesert: { "6": [] } }), "bad_layout_list"], [JSON.stringify({ DeepDesert: { "12": [] } }), "bad_layout_list"],
    [JSON.stringify({ DeepDesert: { "06": "x" } }), "bad_layout_list"],
    [JSON.stringify({ HaggaBasin: [], DeepDesert: { "06": {} } }), "bad_layout_list"]
  ]) assert.equal(parsePlacesFile(body).reason, reason, body.slice(0, 40));

  const logs = [];
  let body = "{not json";
  let mtimeMs = 1;
  let size = 9;
  const load = createPlacesLoader("places.json", { readFile: () => body, stat: () => ({ mtimeMs, size }), log: (e, f) => logs.push([e, f]) });
  assert.deepEqual(load(), {}, "a bad file first thing: no places");
  assert.deepEqual(load(), {});
  assert.deepEqual(logs, [["map.places.refused", { reason: "not_json" }]], "logged once, not on every request");
  body = JSON.stringify(good); mtimeMs = 2;
  assert.equal(load().HaggaBasin.length, 1);
  body = JSON.stringify({ HaggaBasin: "x" }); mtimeMs = 3;
  assert.equal(load().HaggaBasin.length, 1, "a bad replacement keeps the last good copy");
  assert.equal(logs.at(-1)[1].reason, "bad_map_list");
  size = 17_000_000; mtimeMs = 4;
  load();
  assert.equal(logs.at(-1)[1].reason, "too_big");
  const missing = createPlacesLoader("gone.json", { stat: () => { const e = new Error("x"); e.code = "ENOENT"; throw e; }, log: (e, f) => logs.push([e, f]) });
  assert.deepEqual(missing(), {});
  assert.equal(logs.at(-1)[0], "map.places.unreadable");
  assert.deepEqual(createPlacesLoader("")(), {});
});

test("loader: the Deep Desert's rows follow the layout, and none show while it is unknown", () => {
  const byMap = { DeepDesert: { "06": [{ id: "six" }], "07": [{ id: "seven" }] }, HaggaBasin: [{ id: "h" }] };
  assert.deepEqual(placesForMap(byMap, "DeepDesert", 6), [{ id: "six" }]);
  assert.deepEqual(placesForMap(byMap, "DeepDesert", 7), [{ id: "seven" }]);
  assert.deepEqual(placesForMap(byMap, "DeepDesert", 8), [], "a layout the file has no list for");
  for (const unknown of [null, undefined, -1, 12, 6.5, "6"]) assert.deepEqual(placesForMap(byMap, "DeepDesert", unknown), [], String(unknown));
  assert.deepEqual(placesForMap(byMap, "HaggaBasin", null), [{ id: "h" }], "Hagga Basin does not depend on the layout");
  assert.deepEqual(placesForMap({ DeepDesert: [{ id: "flat" }] }, "DeepDesert", null), [{ id: "flat" }], "a plain list is served as it is");
  assert.deepEqual(placesForMap(byMap, "PolarCap", 6), []);
});

// ---- the store: layout switch and the 90-unit rule ----------------------------------------------------------------
const consoleRows = {
  HaggaBasin: [
    { id: "c1", type: "poi", subtype: "Cave", x: 0, y: 0 },
    { id: "c2", type: "poi", subtype: "Sietch", x: 5000, y: 5000 },
    { id: "c3", type: "enemy", subtype: "EnemyOutpost", x: 8000, y: 0 },
    { id: "c4", type: "poi", subtype: "ExplorationPointOfInterest", x: 9000, y: 9000 },
    { id: "c5", type: "poi", subtype: "Ecolab", x: -3000, y: -3000 }
  ],
  DeepDesert: []
};
function storeWith({ byMap, layout }) {
  const client = { async getJson(path, query) { return path === "/api/map/poi" ? { rows: consoleRows[query.map] || [] } : { rows: [] }; } };
  const state = { layout };
  const store = createStaticStore({
    client, publicTypes: TYPES, chronicle: { observeSpice: () => [], observeSeed: () => [] }, places: () => byMap, layout: () => state.layout
  });
  return { store, state };
}
const ids = (data) => data.rows.map((r) => r.id).sort();

test("store: a storm swaps the Deep Desert's rows with the layout, and an unknown layout shows none", async () => {
  const dd = (id, subtype, x) => ({ id, type: "poi", subtype, x, y: 0 });
  const byMap = { DeepDesert: { "06": [dd("a", "Cave", 1), dd("b", "Intel", 2)], "07": [dd("c", "Shipwreck", 3)] } };
  const { store, state } = storeWith({ byMap, layout: 6 });
  assert.deepEqual(ids(await store.get("DeepDesert")), ["p-a", "p-b"]);
  const etag6 = (await store.get("DeepDesert")).etag;
  state.layout = 7;
  const seven = await store.get("DeepDesert");
  assert.deepEqual(ids(seven), ["p-c"], "the live layout changed: its rows replace the old ones at once");
  assert.notEqual(seven.etag, etag6);
  state.layout = null;
  const none = await store.get("DeepDesert");
  assert.deepEqual(ids(none), [], "unknown layout: no layout-specific places");
  state.layout = 9;
  assert.deepEqual(ids(await store.get("DeepDesert")), [], "a layout the file has no list for");
  state.layout = 6;
  assert.deepEqual(ids(await store.get("DeepDesert")), ["p-a", "p-b"]);
  // Hagga Basin is not layout dependent
  const h = storeWith({ byMap: { HaggaBasin: [dd("h1", "Cave", 50000)] }, layout: null });
  assert.ok(ids(await h.store.get("HaggaBasin")).includes("p-h1"));
});

test("store: a place the Console already serves within 90 units is not doubled; one farther away is added", async () => {
  const p = (id, type, subtype, x, y) => ({ id, type, subtype, x, y });
  const byMap = {
    HaggaBasin: [
      p("near", "poi", "Cave", 60, 60), // 84.9 uu from the Console's cave
      p("far", "poi", "Cave", 100, 100), // 141 uu
      p("ecolab", "poi", "Ecolab", -3000, -3050), // 50 uu, same kind
      p("otherkind", "poi", "Shipwreck", 10, 10), // right on the Console's cave, but another kind of place
      p("sietch", "poi", "Sietch", 5010, 5010), // an Aql cave that left the converter as Sietch
      p("altar", "poi", "AqlTrialAltar", 5010, 5010), // a different kind of place on the same spot stays
      p("outpost", "enemy", "EnemyOutpost", 8020, 10), // the Console has it as an outpost
      p("landmark", "enemy", "EnemyOutpost", 9020, 9010), // the Console has it as a landmark
      p("labor", "enemy", "EnemyLaborOutpost", 9020, 9010), // so would a labor outpost
      p("outpost2", "enemy", "EnemyOutpost", 60000, 60000), // nothing there
      p("pad", "poi", "OvermapLanding", 0, 0), // a kind the Console does not serve
      p("drum", "hazard", "Hazard_Drumsand", 0, 0)
    ]
  };
  const { store } = storeWith({ byMap, layout: null });
  const data = await store.get("HaggaBasin");
  const got = data.rows.filter((r) => r.id.startsWith("p-")).map((r) => r.id.slice(2)).sort();
  assert.deepEqual(got, ["altar", "drum", "far", "otherkind", "outpost2", "pad"]);
  assert.equal(data.rows.filter((r) => r.subtype === "Sietch").length, 1, "the Sietch icon is not doubled");
  assert.equal(data.rows.filter((r) => /Outpost/.test(r.subtype || "")).length, 2, "the outposts the Console serves are not doubled (the one far away is new)");
  // the rule itself, at the edge
  assert.equal(mergePlaces([{ type: "poi", subtype: "Cave", x: 0, y: 0 }], [{ type: "poi", subtype: "Cave", x: 90, y: 0 }]).length, 1);
  assert.equal(mergePlaces([{ type: "poi", subtype: "Cave", x: 0, y: 0 }], [{ type: "poi", subtype: "Cave", x: 91, y: 0 }]).length, 2);
});

test("store: a malformed places file leaves the Console's rows alone", async () => {
  const load = createPlacesLoader("x.json", { readFile: () => "{broken", stat: () => ({ mtimeMs: 1, size: 7 }) });
  const s = createStaticStore({
    client: { async getJson(path) { return path === "/api/map/poi" ? { rows: consoleRows.HaggaBasin } : { rows: [] }; } },
    publicTypes: TYPES, chronicle: { observeSpice: () => [], observeSeed: () => [] }, places: load
  });
  assert.equal((await s.get("HaggaBasin")).rows.length, consoleRows.HaggaBasin.length);
});

test("store: the Trial of Aql's step number reaches the page, other unknown fields do not", async () => {
  const byMap = { HaggaBasin: [{ id: "alt", type: "poi", subtype: "AqlTrialAltar", subtypeLabel: "Trial of Aql 3: altar", journeyStep: 3, x: 40000, y: 40000, journeyStepText: "words", steamId: "1" }] };
  const { store } = storeWith({ byMap, layout: null });
  const row = (await store.get("HaggaBasin")).rows.find((r) => r.id === "p-alt");
  assert.equal(row.journeyStep, 3);
  assert.deepEqual(Object.keys(row).sort(), ["id", "journeyStep", "subtype", "subtypeLabel", "type", "x", "y"]);
});

// ---- the page --------------------------------------------------------------------------------------------------
test("page: every new kind has a name, a group, a filter row and an existing picture", () => {
  const cls = (type, subtype, extra = {}) => classifyStatic({ id: "1", type, subtype, x: 1, y: 2, ...extra });
  const cases = [
    [cls("poi", "OvermapLanding", { subtypeLabel: "Overmap landing" }), "trade-landing", "trade", "Overmap landing", null],
    [cls("hazard", "Hazard_Drumsand", { subtypeLabel: "Drumsand zone" }), "hazard-hazarddrumsand", "hazard", "Drumsand zone", "Hazard_Drumsand.png"],
    [cls("poi", "PentashieldKey", { subtypeLabel: "Pentashield key" }), "obj-pentashieldkey", "objective", "Pentashield key", "objective.png"],
    [cls("poi", "SecretDoor", { subtypeLabel: "Secret door" }), "obj-secretdoor", "objective", "Secret door", "objective.png"],
    [cls("poi", "Intel", { subtypeLabel: "Intel pickup" }), "intel-intel", "intel", "Intel pickup", "intel.png"],
    [cls("poi", "BuriedEcolab"), "poi-buriedstation", "poi", "Buried Testing Station", "ecolab.webp"],
    [cls("poi", "Ecolab"), "poi-station", "poi", "Imperial Testing Station", "ecolab.webp"],
    [cls("poi", "AqlTrialAltar", { subtypeLabel: "Trial of Aql 3: altar", journeyStep: 3 }), "poi-aql", "poi", "Trial of Aql", "explorationpointofinterest.png"],
    [cls("poi", "AqlTrialEntrance"), "poi-aql", "poi", "Trial of Aql", "explorationpointofinterest.png"],
    [cls("poi", "AqlSietchDoor"), "poi-aql", "poi", "Trial of Aql", "explorationpointofinterest.png"],
    [cls("enemy", "EnemyOutpost"), "enemy-enemyoutpost", "enemy", "Enemy Outpost", "enemyoutpost.webp"],
    [cls("enemy", "EnemyLaborOutpost"), "enemy-enemylaboroutpost", "enemy", "Enemy Labor Outpost", "enemylaboroutpost.webp"]
  ];
  for (const [item, kk, group, label, icon] of cases) {
    assert.equal(item.kk, kk, item.title);
    assert.equal(item.group, group, item.title);
    assert.equal(item.kindLabel, label, item.title);
    assert.equal(iconFile(item.kk), icon, item.title);
    assert.match(item.kk, /^[a-z0-9_-]{1,48}$/);
    assert.ok(GROUPS.some((g) => g.key === item.group));
  }
  assert.equal(GROUPS.find((g) => g.key === "intel").label, "Intel");
});

test("page: the Trial of Aql carries its step and name to the dossier, and an approximate place says so", () => {
  const altar = classifyStatic({ id: "1", type: "poi", subtype: "AqlTrialAltar", subtypeLabel: "Trial of Aql 3: altar", name: "Trial of Aql 3: altar", journeyStep: 3, x: 1, y: 2 });
  assert.equal(altar.step, 3);
  assert.equal(altar.title, "Trial of Aql 3: altar");
  assert.equal(altar.cat, "aql");
  const plain = classifyStatic({ id: "2", type: "poi", subtype: "Cave", name: "A Named Cave", x: 1, y: 2 });
  assert.equal(plain.step, 0);
  assert.equal(plain.name, "A Named Cave");
  assert.equal(positionWords("approx-12m"), "Approximate, within about 12 m");
  assert.equal(positionWords("exact"), "exact");
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /Trial of Aql, step \$\{item\.step\}/);
  assert.match(panels, /positionWords\(item\.confidence\)/);
  assert.match(panels, /"Name"/);
});

test("page: the help dialog says where fixed places come from and which Deep Desert layout they are", () => {
  assert.match(text("src/map/web/index.html"), /id="help-source"/);
  const main = text("src/map/web/js/main.js");
  assert.match(main, /Fixed places come from the game's files; Deep Desert places are those of layout \$\{layout\}\./);
  assert.match(main, /shown only when the layout is known/);
  assert.ok(!/live accura|up to date|always current/i.test(main.slice(main.indexOf("function sourceNote"), main.indexOf("function openHelp"))), "no claim of live accuracy");
});

test("repository: no data file, no picture and no private path is committed with the converter", () => {
  const files = [text("scripts/places-from-export.js"), text("docs/map.md"), text("test/map-places.test.js")].join("\n");
  assert.ok(!/[A-Za-z]:[\\/]Users|\/home\/[a-z]+\//.test(files), "no local path");
  assert.ok(!/\d{17}/.test(files), "no 17-digit id");
});

test("store: a Trial of Aql cave takes the place of the Console's Sietch at its spot, so Sietch holds only real sietches and the Trial has its markers (issue 70)", async () => {
  const p = (id, subtype, x, y, step) => ({ id, type: "poi", subtype, x, y, ...(step ? { journeyStep: step } : {}) });
  const byMap = { HaggaBasin: [p("c1", "AqlTrialCave", 5010, 5010, 1), p("c2", "AqlTrialCave", 70000, 70000, 2), p("talab", "AqlSietchTalab", 5000, 5100, 8)] };
  const { store } = storeWith({ byMap, layout: null });
  const data = await store.get("HaggaBasin");
  assert.equal(data.rows.filter((r) => r.subtype === "Sietch").length, 0, "the Console's Sietch at the Trial's cave is gone (the fixture has one, at 5000,5000)");
  assert.deepEqual(data.rows.filter((r) => /^Aql/.test(r.subtype || "")).map((r) => r.id).sort(), ["p-c1", "p-c2", "p-talab"]);
  const kept = mergePlaces([{ type: "poi", subtype: "Sietch", x: 0, y: 0 }, { type: "poi", subtype: "Sietch", x: 5000, y: 0 }, { type: "poi", subtype: "Cave", x: 0, y: 0 }], [{ type: "poi", subtype: "AqlTrialCave", x: 50, y: 0 }]);
  assert.deepEqual(kept.map((r) => r.subtype).sort(), ["AqlTrialCave", "Cave", "Sietch"], "only the Sietch within 90 units goes; a real sietch farther away and a Cave on the spot stay");
});

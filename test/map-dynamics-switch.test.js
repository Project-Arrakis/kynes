// #208: the live dynamics (worms, storms, fallen ships, spice-field states) each have one documented switch. Default: everything on.
// Off (the deployment setting) means the dynamic is neither drawn nor counted nor listed in Prescience, and its filter row says so.
// The visitor's own row switch (the page option) hides it from the chart and from Prescience; the setting removes it from the page altogether.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadMapConfig, MapConfigError } from "../src/map/config.js";
import { SETTING_NAMES } from "../src/map/env.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { startFakeConsole } from "../scripts/map-fake-console.js";
import { DYNAMICS, dynamicOfCat, switchedOff, hiddenByRows } from "../src/map/web/js/dynamics.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { buildTree, liveCountText } from "../src/map/web/js/filters.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const NAMES = { worms: "KYNES_DYNAMIC_WORMS", storms: "KYNES_DYNAMIC_STORMS", ships: "KYNES_DYNAMIC_SHIPS", fields: "KYNES_DYNAMIC_FIELDS" };

function env(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-dyn-"));
  const key = join(dir, "key");
  writeFileSync(key, "dak_00000000_fake");
  return { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: key, ...extra };
}

// ---- the settings -----------------------------------------------------------------------------------------------------------------
test("settings: one switch per dynamic, all on when nothing is set, so a deployment that sets none is unchanged", () => {
  assert.deepEqual(DYNAMICS.map((d) => d.key), ["worms", "storms", "ships", "fields"]);
  for (const d of DYNAMICS) assert.ok(SETTING_NAMES.includes(NAMES[d.key].replace(/^KYNES_/, "")), `${NAMES[d.key]} is a known setting`);
  assert.deepEqual(loadMapConfig(env()).dynamics, { worms: true, storms: true, ships: true, fields: true });
  assert.deepEqual(loadMapConfig(env({ KYNES_DYNAMIC_WORMS: "", KYNES_DYNAMIC_SHIPS: "  " })).dynamics, { worms: true, storms: true, ships: true, fields: true }, "an empty value is not given");
});

test("settings: 0, false and no switch a dynamic off, 1, true and yes switch it on, and each switch touches only its own dynamic", () => {
  for (const [key, name] of Object.entries(NAMES)) {
    for (const v of ["0", "false", "no", "FALSE"]) {
      const got = loadMapConfig(env({ [name]: v })).dynamics;
      assert.equal(got[key], false, `${name}=${v}`);
      for (const other of Object.keys(NAMES).filter((k) => k !== key)) assert.equal(got[other], true, `${name}=${v} leaves ${other} on`);
    }
    for (const v of ["1", "true", "yes"]) assert.equal(loadMapConfig(env({ [name]: v })).dynamics[key], true, `${name}=${v}`);
  }
});

test("settings: any other value stops the service at start and names the setting (a typo never silently means off)", () => {
  for (const name of Object.values(NAMES)) {
    for (const v of ["off", "2", "on", "nope", "1;0"]) {
      let error = null;
      try { loadMapConfig(env({ [name]: v })); } catch (e) { error = e; }
      assert.ok(error instanceof MapConfigError, `${name}=${v} is refused`);
      assert.ok(error.message.includes(name), error.message);
    }
  }
});

test("api: /api/map/config carries the switches, all on by default, and shows the ones the deployment turned off", async (t) => {
  async function ask(dynamics) {
    const fake = await startFakeConsole({ port: 0, tickMs: 50 });
    const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
    const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
    const store = createStaticStore({ client, publicTypes: new Set(["ore"]) });
    const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "" };
    if (dynamics) config.dynamics = dynamics;
    const server = await new Promise((resolve) => { const s = createMapApp({ config, hub, store }).listen(0, "127.0.0.1", function () { resolve(this); }); });
    t.after(async () => { hub.stop(); server.closeAllConnections?.(); server.close(); await fake.close(); });
    return (await fetch(`http://127.0.0.1:${server.address().port}/api/map/config`)).json();
  }
  assert.deepEqual((await ask(undefined)).dynamics, { worms: true, storms: true, ships: true, fields: true }, "a config without the switches (an older one) is everything on");
  assert.deepEqual((await ask({ worms: true, storms: false, ships: true, fields: false })).dynamics, { worms: true, storms: false, ships: true, fields: false });
});

// ---- the page's one table ---------------------------------------------------------------------------------------------------------
test("page: every live kind belongs to one dynamic, and a config without the switches (an older server) switches nothing off", () => {
  assert.equal(dynamicOfCat("worm"), "worms");
  assert.equal(dynamicOfCat("breach"), "worms");
  assert.equal(dynamicOfCat("storm"), "storms");
  assert.equal(dynamicOfCat("coriolis"), "storms");
  assert.equal(dynamicOfCat("ship"), "ships");
  assert.equal(dynamicOfCat("field"), "fields");
  assert.equal(dynamicOfCat("player"), null);
  assert.equal(dynamicOfCat("npc"), null);
  assert.equal(switchedOff(null).size, 0);
  assert.equal(switchedOff({}).size, 0);
  assert.equal(switchedOff({ dynamics: { worms: true, storms: true, ships: true, fields: true } }).size, 0);
  assert.deepEqual([...switchedOff({ dynamics: { worms: false, storms: true, ships: false, fields: true } })].sort(), ["ships", "worms"]);
  assert.equal(switchedOff({ dynamics: { worms: "no" } }).size, 0, "only a real false switches a dynamic off");
});

test("page: the visitor's row switches hide the dynamic they belong to (fields have no row of their own)", () => {
  assert.deepEqual([...hiddenByRows(new Set())], []);
  assert.deepEqual([...hiddenByRows(new Set(["live-storm", "live-ship", "spice-idle"]))].sort(), ["ships", "storms"]);
  assert.deepEqual([...hiddenByRows(new Set(["live-worm"]))], ["worms"]);
});

// ---- Prescience -------------------------------------------------------------------------------------------------------------------
const NOW = Date.parse("2026-12-27T12:00:00Z");
const MIN = 60_000;
const base = { nextCycleAt: new Date(NOW + 90 * MIN).toISOString(), now: NOW, connected: true, stormSpawnAt: NOW - 10 * MIN, feedLive: true,
  items: [
    { cat: "field", st: "pre", uid: "f1", x: 10, y: 20, e: NOW + 5 * MIN },
    { cat: "ship", st: "falling", uid: "s1", x: 30, y: 40 },
    { cat: "ship", st: "waiting", uid: "s2", x: 50, y: 60 },
    { cat: "worm", st: "", uid: "w1", x: 70, y: 80 }
  ] };
const kinds = (rows) => rows.map((r) => r.kind).sort();

test("prescience: with nothing switched off the card has every row it had", () => {
  assert.deepEqual(kinds(prescienceRows(base)), ["coriolis", "ship", "ship", "spice", "storm"]);
  assert.deepEqual(kinds(prescienceRows({ ...base, off: new Set() })), ["coriolis", "ship", "ship", "spice", "storm"]);
});

test("prescience: a dynamic that is switched off has no row at all, and the others keep theirs", () => {
  assert.deepEqual(kinds(prescienceRows({ ...base, off: new Set(["storms"]) })), ["ship", "ship", "spice"], "both storm rows: the next sandstorm and the Coriolis storm");
  assert.deepEqual(kinds(prescienceRows({ ...base, off: new Set(["ships"]) })), ["coriolis", "spice", "storm"]);
  assert.deepEqual(kinds(prescienceRows({ ...base, off: new Set(["fields"]) })), ["coriolis", "ship", "ship", "storm"]);
  assert.deepEqual(kinds(prescienceRows({ ...base, off: new Set(["worms"]) })), ["coriolis", "ship", "ship", "spice", "storm"], "worms have no Prescience row to lose");
  assert.deepEqual(prescienceRows({ ...base, off: new Set(["storms", "ships", "fields", "worms"]) }), []);
});

// ---- the filter rows --------------------------------------------------------------------------------------------------------------
const live = [
  { cat: "worm", uid: "l:1", id: 1 }, { cat: "breach", uid: "l:b", id: "b" },
  { cat: "storm", uid: "l:2", id: 2 }, { cat: "coriolis", uid: "l:3", id: 3 },
  { cat: "ship", st: "landed", uid: "l:4", id: 4 }, { cat: "ship", st: "falling", uid: "l:5", id: 5 }, { cat: "ship", st: "waiting", uid: "l:6", id: 6 }
];
const rowOf = (tree, key) => tree.live.flatMap((l) => l.rows).find((r) => r.key === key);

test("rows: nothing switched off changes no row, and the row is not marked", () => {
  const tree = buildTree({ mapKey: "HaggaBasin", live });
  assert.equal(rowOf(tree, "live-worm").n, 1, "the row counts worms; a breach mound is not a worm in the count, as before");
  assert.equal(rowOf(tree, "live-storm").n, 2);
  assert.equal(rowOf(tree, "live-ship").n, 3);
  for (const key of ["live-worm", "live-storm", "live-ship"]) assert.ok(!rowOf(tree, key).switchedOff, key);
});

test("rows: a switched-off dynamic is not counted, its row says so in words, and its neighbours are untouched", () => {
  const tree = buildTree({ mapKey: "HaggaBasin", live, switchedOff: new Set(["storms", "ships"]) });
  for (const key of ["live-storm", "live-ship"]) {
    const row = rowOf(tree, key);
    assert.equal(row.n, 0, `${key}: not counted`);
    assert.equal(row.v, 0);
    assert.equal(row.switchedOff, true);
    assert.equal(liveCountText(row).count, "switched off here");
    assert.match(liveCountText(row).title, /switched off/i);
  }
  assert.equal(rowOf(tree, "live-worm").n, 1, "worms are still on and counted");
  assert.ok(!rowOf(tree, "live-worm").switchedOff);
  assert.notEqual(liveCountText(rowOf(tree, "live-worm")).count, "switched off here");
});

test("rows: a switched-off dynamic is not counted even if an object of it is still in the list given to the tree", () => {
  const tree = buildTree({ mapKey: "HaggaBasin", live: [{ cat: "ship", st: "landed", uid: "l:4", id: 4 }, { cat: "field", st: "pre", uid: "l:9", id: 9, sz: "spice-large", x: 1, y: 2 }], switchedOff: new Set(["ships", "fields"]) });
  assert.equal(rowOf(tree, "live-ship").n, 0);
  const spice = tree.groups.find((g) => g.key === "spice");
  assert.equal(spice.rows.filter((r) => r.key === "spice-large").reduce((a, r) => a + r.n, 0), 0, "a live field of a switched-off dynamic is in no size row");
});

// ---- the store --------------------------------------------------------------------------------------------------------------------
async function storeWith(dynamics) {
  const { createStore } = await import("../src/map/web/js/store.js");
  const listeners = new Map();
  class FakeEventSource { addEventListener(name, fn) { listeners.set(name, fn); } close() {} }
  const everything = { maps: [{ key: "HaggaBasin", label: "Hagga Basin", bounds: { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 } }], pushHz: 2, historyMinutes: 60, rows: [], frames: [], events: [], ...(dynamics ? { dynamics } : {}) };
  const store = createStore({ fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => everything }), EventSourceImpl: FakeEventSource, now: () => NOW });
  await store.loadConfig();
  await store.openMap("HaggaBasin");
  clearInterval(store.s.poll); clearInterval(store.s.framer);
  const snap = (objects) => listeners.get("snap")({ data: JSON.stringify({ t: NOW, serverT: NOW, objects, sources: [], live: true, feed: true }) });
  return { store, snap };
}
const objects = [
  { i: "w", k: "worm", c: "worm", x: 1, y: 2, z: 0 },
  { i: "s", k: "storm", c: "storm", x: 3, y: 4, z: 0 },
  { i: "c", k: "coriolis", c: "coriolis", x: 5, y: 6, z: 0 },
  { i: "f:ship:a", k: "ship", c: "smallshipwreck", x: 7, y: 8, z: 0, st: "landed", e: 0, f: -1 },
  { i: "f:field:a", k: "field", c: "large", x: 9, y: 10, z: 0, st: "pre", e: NOW + 60_000, f: -1 }
];

test("store: with no switch off every live object is kept, as before", async () => {
  for (const dynamics of [undefined, { worms: true, storms: true, ships: true, fields: true }]) {
    const { store, snap } = await storeWith(dynamics);
    snap(objects);
    assert.deepEqual([...store.s.live.keys()].sort(), ["c", "f:field:a", "f:ship:a", "s", "w"].sort());
  }
});

test("store: an object of a switched-off dynamic is never kept, so nothing can draw, count, list or search it; the rest stay", async () => {
  const { store, snap } = await storeWith({ worms: true, storms: false, ships: false, fields: true });
  snap(objects);
  assert.deepEqual([...store.s.live.keys()].sort(), ["f:field:a", "w"]);
});

test("store: the switches follow the config the page loaded, not a stale one (a new load of the config is read again)", async () => {
  const { store, snap } = await storeWith({ worms: false, storms: true, ships: true, fields: true });
  snap(objects);
  assert.ok(!store.s.live.has("w"));
  assert.ok(store.s.live.has("s"));
});

// ---- the page's wiring and the documents ------------------------------------------------------------------------------------------
test("wiring: the panel hands Prescience and the tree both kinds of switch (the deployment's and the visitor's row)", () => {
  const panels = read("src/map/web/js/panels.js");
  assert.match(panels, /prescienceRows\(\{[^}]*off: dynamicsOff\(\)/);
  assert.match(panels, /buildTree\(\{ items: s\.items, pending: pendingKinds\(\), live: \[\.\.\.s\.live\.values\(\)\], off: view\.off, mapKey: mapKey\(\), switchedOff: switchedOff\(s\.config\), areas: areasOf\(s\.config, mapKey\(\), s\.mapDef\?\.bounds\), covered: s\.covered, fiefNote: fiefNote\(\) \}\)/);
  assert.match(panels, /const dynamicsOff = \(\) => new Set\(\[\.\.\.switchedOff\(s\.config\), \.\.\.hiddenByRows\(view\.off\)\]\)/);
});

test("wiring: with storms switched off the two storm display options (storm area, lightning) are not offered either", () => {
  const panels = read("src/map/web/js/panels.js");
  assert.match(panels, /layer\.key === "weather" && !switchedOff\(s\.config\)\.has\("storms"\)\) rows\.append\(prefRow\("stormArea"/);
  assert.match(panels, /layer\.key === "weather" && !switchedOff\(s\.config\)\.has\("storms"\)\) rows\.append\(prefRow\("lightning"/);
});

test("docs: every switch is in the settings table, in the example file, and in the changelog; the default is said to be on", () => {
  const doc = read("docs/map.md");
  const example = read(".env.example");
  const log = read("CHANGELOG.md").split(/^## \[0\.3\.7\]/m)[0];
  for (const name of Object.values(NAMES)) {
    assert.match(doc, new RegExp(`\\| \`${name}\` \\| \`1\``), `${name} in the docs table with default 1`);
    assert.match(example, new RegExp(`# ${name}=1`), `${name} in .env.example`);
  }
  assert.match(log, /KYNES_DYNAMIC_WORMS/, "the changelog names the settings");
  assert.match(doc, /switched off here/);
});

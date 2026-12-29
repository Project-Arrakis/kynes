// The Overmap (#326): a chart with the game's fixed places and nothing else. It is not one of the live maps: nothing that handles live data can
// name it, the service never asks the Console or the feed about it, and the page opens no stream for it and reads no distance from it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MAPS, MAP_KEYS, CHARTS, parseMapParam, mapKeyForRealtime, mapKeyForFeed } from "../src/map/catalog.js";
import { createStaticStore, parsePlacesFile } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS, STATIC_TYPES } from "../src/map/config.js";
import { createStore } from "../src/map/web/js/store.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { iconFile } from "../src/map/web/js/icons.js";
import { canonicalFor } from "../src/map/web/js/kinds.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { convertExport } from "../scripts/places-from-export.js";

// Invented rows: never a real place.
const row = (subtype, name, i) => ({ id: `ov-${i}`, type: "poi", subtype, subtypeLabel: name, name, x: 1000 * i, y: -2000 * i, z: 10 });
const ROWS = [row("OvermapCity", "Invented City", 1), row("OvermapRegion", "Invented Region", 2), row("OvermapStory", "Invented Story", 3), row("OvermapLandmark", "Invented Rock", 4), row("OvermapDungeon", "Invented Station No. 1", 5)];
const placesOf = (byMap) => () => byMap;
const noConsole = { get: async (path) => { throw new Error(`the Console was asked: ${path}`); }, getJson: async (path) => { throw new Error(`the Console was asked: ${path}`); } };

test("the Overmap is a chart, not a live map: no live data can name it", () => {
  assert.ok(CHARTS.Overmap, "there is an Overmap chart");
  assert.deepEqual([...MAP_KEYS], ["HaggaBasin", "DeepDesert", "PolarCap"]);
  assert.equal(MAPS.Overmap, undefined);
  assert.equal(parseMapParam("Overmap"), null);
  assert.equal(parseMapParam("Overmap-1"), null);
  assert.equal(mapKeyForRealtime("overmap"), null);
  assert.equal(mapKeyForRealtime("Overmap"), null);
  assert.equal(mapKeyForFeed("Overmap"), null);
  const c = CHARTS.Overmap;
  assert.ok(c.minX < c.maxX && c.minY < c.maxY);
  assert.equal(c.image, "overmap.webp");
});

test("places file: an Overmap list is kept; a per-layout object for it refuses the file", () => {
  assert.deepEqual(parsePlacesFile(JSON.stringify({ Overmap: ROWS })).byMap.Overmap, ROWS);
  assert.equal(parsePlacesFile(JSON.stringify({ Overmap: { "00": [] } })).reason, "bad_map_list");
});

test("static store: the chart is the places file's rows, sanitised and allow-listed, and the Console is never asked", () => {
  const dirty = [...ROWS, { ...row("OvermapCity", "Invented Spare", 9), owner: "someone", type: "player" }, { ...row("OvermapCity", "Invented Two", 6), owner: "someone" }];
  const store = createStaticStore({ client: noConsole, publicTypes: STATIC_TYPES, places: placesOf({ Overmap: dirty }) });
  const chart = store.chart("Overmap");
  assert.equal(chart.rows.length, 6, "the player row is dropped");
  assert.ok(chart.rows.every((r) => r.id.startsWith("p-") && r.owner === undefined));
  assert.equal(chart.stale, false);
  assert.match(chart.etag, /^"[0-9a-f]{16}"$/);
  assert.equal(store.chart("Overmap").etag, chart.etag, "unchanged places keep their tag");
  assert.equal(store.chart("HaggaBasin"), null, "a live map is no chart");
  const none = createStaticStore({ client: noConsole, publicTypes: STATIC_TYPES });
  assert.deepEqual(none.chart("Overmap").rows, []);
});

async function serve({ places = {}, files = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kynes-ov-"));
  for (const f of files) writeFileSync(join(dir, f), "x");
  const store = createStaticStore({ client: noConsole, publicTypes: STATIC_TYPES, places: placesOf(places) });
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: STATIC_TYPES, pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "" };
  const app = createMapApp({ config, hub: { status: () => ({ connected: true }) }, store });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
  return { get, close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const chartsOf = async (s) => JSON.parse((await s.get("/api/map/config")).text).maps.filter((m) => m.chart);

test("service: with neither the picture nor places the config is as before; with either, the Overmap is listed last, marked as a chart", async () => {
  const bare = await serve();
  try {
    const maps = JSON.parse((await bare.get("/api/map/config")).text).maps;
    assert.deepEqual(maps.map((m) => m.key), ["HaggaBasin", "DeepDesert", "PolarCap"]);
    assert.equal((await bare.get("/api/map/data?map=Overmap")).status, 400, "not installed: an unknown map, as before");
  } finally { bare.close(); }
  for (const setup of [{ places: { Overmap: ROWS } }, { files: ["overmap.webp"] }]) {
    const s = await serve(setup);
    try {
      const cfg = JSON.parse((await s.get("/api/map/config")).text);
      assert.deepEqual(cfg.maps.map((m) => m.key), ["HaggaBasin", "DeepDesert", "PolarCap", "Overmap"]);
      const [chart] = await chartsOf(s);
      assert.equal(chart.label, "Overmap");
      assert.equal(chart.grid, false);
      assert.equal(chart.image, setup.files ? "/assets/overmap.webp" : null);
      assert.deepEqual(chart.bounds, { minX: CHARTS.Overmap.minX, maxX: CHARTS.Overmap.maxX, minY: CHARTS.Overmap.minY, maxY: CHARTS.Overmap.maxY });
      assert.equal(cfg.instances.Overmap, undefined, "a chart has no sietches");
      assert.ok(!Object.keys(cfg.icons).includes("overmap"), "the picture is not an icon");
    } finally { s.close(); }
  }
});

test("service: the chart's data is the places, with a tag; it has no stream, no history and no plants", async () => {
  const s = await serve({ places: { Overmap: ROWS } });
  try {
    const r = await s.get("/api/map/data?map=Overmap&nodes=apart");
    assert.equal(r.status, 200);
    const body = JSON.parse(r.text);
    assert.equal(body.map, "Overmap");
    assert.equal(body.rows.length, 5);
    assert.equal(body.resources, null);
    assert.equal(body.nodes, undefined);
    assert.equal(body.instance, undefined);
    assert.equal((await s.get("/api/map/data?map=Overmap", { "if-none-match": r.headers.etag })).status, 304);
    for (const path of ["/api/map/stream?map=Overmap", "/api/map/history?map=Overmap", "/api/map/plants?map=Overmap&z=0"]) assert.equal((await s.get(path)).status, 400, path);
  } finally { s.close(); }
});

test("page: a chart's places have their own rows, named by their own names", () => {
  const items = ROWS.map(classifyStatic);
  assert.deepEqual(items.map((i) => i.title), ["Invented City", "Invented Region", "Invented Story", "Invented Rock", "Invented Station No. 1"]);
  assert.deepEqual(items.map((i) => [i.kk, i.kindLabel, i.group]), [["poi-city", "Cities", "poi"], ["poi-region", "Regions", "poi"], ["poi-story", "Story places", "poi"], ["poi-minor", "Minor landmarks", "poi"], ["poi-chartdungeon", "Dungeons", "poi"]]);
});

test("page: the chart's filter list has the places and nothing else: no spice, resources or live layers", () => {
  assert.deepEqual(canonicalFor("Overmap"), { spice: [], resource: [] });
  const tree = buildTree({ mapKey: "Overmap", items: ROWS.map(classifyStatic) });
  assert.deepEqual(tree.groups.map((g) => g.key), ["poi"]);
  assert.equal(tree.groups[0].n, 5);
  assert.deepEqual(tree.live, []);
  assert.ok(buildTree({ mapKey: "HaggaBasin" }).live.length > 0, "a live map keeps its layers");
});

// ---- the page's store --------------------------------------------------------------------------------------------------
const settle = async () => { for (let i = 0; i < 40; i += 1) await new Promise((ok) => setTimeout(ok, 0)); };
function rig() {
  const asked = [];
  const streams = [];
  const answer = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.includes("/config")) return answer({ maps: [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "Overmap", label: "Overmap", chart: true }], historyMinutes: 60, nodesApart: true });
    if (url.includes("/history")) return answer({ frames: [] });
    return answer(url.includes("Overmap") ? { map: "Overmap", rows: ROWS } : { map: "HaggaBasin", rows: [] });
  };
  class Stream {
    constructor(url) { this.url = url; this.closed = false; this.on = {}; streams.push(this); }
    addEventListener(name, fn) { this.on[name] = fn; }
    close() { this.closed = true; }
  }
  return { asked, streams, store: createStore({ fetchImpl, EventSourceImpl: Stream, now: () => 1_000_000 }) };
}

test("page store: a chart opens no stream and reads no history or nodes, is ready once its places are in, and a live map after it streams again", async () => {
  const r = rig();
  await r.store.loadConfig();
  await r.store.openMap("HaggaBasin");
  assert.equal(r.streams.length, 1);
  r.asked.length = 0;
  await r.store.openMap("Overmap");
  await settle();
  assert.equal(r.streams.length, 1, "no stream for the chart");
  assert.ok(r.streams[0].closed, "the live map's stream is closed");
  assert.equal(r.asked.filter((u) => u.includes("Overmap")).length, 1, r.asked.join(" "));
  assert.ok(!r.asked.some((u) => u.includes("/history") || u.includes("nodes=only")), r.asked.join(" "));
  assert.equal(r.store.s.items.length, 5);
  assert.equal(r.store.s.ready, true);
  assert.equal(r.store.s.status.reason, "chart");
  assert.equal(r.store.s.live.size, 0);
  await r.store.openMap("HaggaBasin");
  assert.equal(r.streams.length, 2);
  assert.equal(r.store.s.status.reason, "connecting");
});

test("converter: an export's Overmap list becomes chart rows, by the allow-list", () => {
  const exported = { HaggaBasin: [], DeepDesert: [], PolarCap: [], Overmap: [
    { id: "a", type: "poi", subtype: "OvermapCity", name: "Invented City", x: 1, y: 2, z: 3, secret: "x" },
    { id: "b", type: "poi", subtype: "OvermapDungeon", name: "Invented Station", x: 4, y: 5 }
  ] };
  const { result: out, counts } = convertExport({ places: exported });
  assert.deepEqual(out.Overmap.map((r) => [r.subtype, r.subtypeLabel, r.secret]), [["OvermapCity", "Invented City", undefined], ["OvermapDungeon", "Invented Station", undefined]]);
  assert.deepEqual(counts.Overmap, { OvermapCity: 1, OvermapDungeon: 1 });
  assert.throws(() => convertExport({ places: { ...exported, Overmap: [{ id: "c", type: "poi", subtype: "Cave", x: 1, y: 2 }] } }), /Overmap/, "only chart kinds go on the chart");
  assert.throws(() => convertExport({ places: { ...exported, Overmap: [], HaggaBasin: [{ id: "d", type: "poi", subtype: "OvermapCity", name: "n", x: 1, y: 2 }] } }), /Overmap/, "and chart kinds go nowhere else");
  assert.throws(() => convertExport({ places: { ...exported, Overmap: [{ id: "e", type: "poi", subtype: "OvermapCity", x: 1, y: 2 }] } }), /name/, "a chart place is its name");
});

// The game draws its overland places as four coloured category diamonds; a dot there read as a missing picture.
test("page: every Overmap place wears its category's diamond, never a dot, and The Facility keeps its own marker", () => {
  const files = Object.fromEntries(ROWS.map(classifyStatic).map((i) => [i.kindLabel, iconFile(i.kk)]));
  assert.deepEqual(files, {
    Cities: "chartlocation.webp", Regions: "chartlocation.webp", "Story places": "chartstory.webp",
    "Minor landmarks": "chartlandmark.webp", Dungeons: "chartdungeon.webp"
  });
  assert.equal(iconFile("poi-dungeon"), "dungeon.png");
});

// The radar rings are a look, not a measure, on a chart.
test("page: the radar rings are not labelled with a distance on a chart", () => {
  const src = readFileSync(new URL("../src/map/web/js/render.js", import.meta.url), "utf8");
  assert.match(src, /if \(!store\.s\.mapDef\?\.chart\) ctx\.fillText\(m >= 1000/);
});

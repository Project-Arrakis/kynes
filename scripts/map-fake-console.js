#!/usr/bin/env node
// A stand-in for the Dune Docker Console, for developing and testing the map
// service without a game server:
//
//   node scripts/map-fake-console.js [--port 8088] [--key dak_00000000_fake]
//
// It answers only the routes the map service uses, requires the same Bearer
// key, and streams a moving world. It ALSO streams players and vehicles on
// purpose, so tests can prove the map service drops what it must not show.
// Everything here is invented; nothing is read from any game.

import http from "node:http";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { sectorForWorldPoint } from "../src/map/web/js/place.js";

const BOUNDS = {
  HaggaBasin: { minX: -456752, maxX: 354547, minY: -450630, maxY: 353821, realtime: "Survival_1" },
  DeepDesert: { minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416, realtime: "DeepDesert_1" },
  PolarCap_1: { minX: -203200, maxX: 203200, minY: -203200, maxY: 203200, realtime: "PolarCap_1" }
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const POI = {
  ore: ["AzuriteOre", "BasaltOre", "BauxiteOre", "DolomiteRock", "ErythriteOre", "JasmiumOre", "MagnetiteOre", "RhyoliteOre", "StravidiumOre", "TitaniumOre", "AzuritePickup"],
  scrap: ["ScrapMetalWreckage", "FuelCellWreckage"],
  flora: ["PlantFiber", "SaguaroSeed"],
  poi: ["Cave", "Dungeon", "ExplorationPointOfInterest", "Sietch", "EcoLab", "TradingPost", "Shipwreck"],
  house_representative: ["HouseRepresentativeWayku", "HouseRepresentativeSor", "HouseRepresentativeMoritani", "HouseRepresentativeKenola"],
  trainer: ["TrainerMentat", "TrainerSwordmaster", "TrainerBeneGesserit", "TrainerTrooper", "TrainerPlanetologist"],
  fortress: ["AtreidesFortress", "HarkonnenFortress"],
  hazard: ["Hazard_Quicksand", "Hazard_Radiation"],
  enemy: ["EnemyCamp", "EnemyOutpost", "EnemyLaborOutpost"]
};
const COUNTS = { ore: 90, scrap: 40, flora: 40, poi: 40, house_representative: 6, trainer: 8, fortress: 2, hazard: 12, enemy: 30 };

function place(map, r) {
  const b = BOUNDS[map];
  return { x: Math.round(b.minX + (0.04 + r() * 0.92) * (b.maxX - b.minX)), y: Math.round(b.minY + (0.04 + r() * 0.92) * (b.maxY - b.minY)) };
}

function poiRows(map) {
  const r = rng(map.length * 7919);
  const rows = [];
  for (const [type, subs] of Object.entries(POI)) {
    for (let i = 0; i < COUNTS[type]; i += 1) {
      const sub = subs[Math.floor(r() * subs.length)];
      const p = place(map, r);
      rows.push({ id: `${type}-${i}`, type, name: sub, subtype: sub, subtypeLabel: sub.replace(/([a-z])([A-Z])/g, "$1 $2"), map, ...p, z: 0, sector: map === "DeepDesert" ? sectorForWorldPoint(p.x, p.y) : null });
    }
  }
  return rows;
}

// The partition of each map's one sietch in the fake (the stream's sources are numbered alike), and the second Hagga Basin sietch of `twoSietches`.
const PARTITION_OF = { HaggaBasin: 1, DeepDesert: 2, PolarCap_1: 3 };
const SECOND_HAGGA = 37;

function spiceRows(map, t, twoSietches = false) {
  const r = rng(map.length * 104729);
  const rows = [];
  for (let i = 0; i < 18; i += 1) {
    const p = place(map, r);
    const size = i < 3 ? "Large" : i % 3 === 0 ? "Medium" : "Small"; // a few large, some medium, most small, as in the game
    rows.push({ id: `field-${i}`, type: "spice", name: `${size} Spice`, subtype: size, map, ...p, z: null, confidence: "decoded" });
    // Every field blooms for a while, on its own rhythm.
    const phase = Math.floor(t / 45_000) + i * 3;
    if (phase % 7 === 0) rows.push({ id: `field-${i}`, type: "spice_active", name: `Active ${size} Spice`, subtype: size, map, ...p, z: null, confidence: "decoded", partition_id: PARTITION_OF[map] ?? 1 });
    // The second Hagga Basin sietch is its own copy of the map: its fields bloom on their own rhythm (`--two-sietches`, #213).
    if (twoSietches && map === "HaggaBasin" && (phase + 3) % 7 === 0) rows.push({ id: `field-${i}`, type: "spice_active", name: `Active ${size} Spice`, subtype: size, map, ...p, z: null, confidence: "decoded", partition_id: SECOND_HAGGA });
    // with a partition list (the Console's shape, #213 review L6) the flour sand carries its partition as the blooming fields do
    if (phase % 11 === 0) rows.push({ id: `flour-${i}`, type: "flour_sand", name: "Flour Sand", map, ...p, z: null, confidence: "decoded", ...(twoSietches ? { partition_id: PARTITION_OF[map] ?? 1 } : {}) });
  }
  return rows;
}

// ---- the moving world -------------------------------------------------------
function makeWorld() {
  const r = rng(42);
  const objects = [];
  let id = 100;
  const add = (map, k, c, speed, count) => {
    for (let i = 0; i < count; i += 1) {
      const p = place(map, r);
      objects.push({ i: id++, k, c, map, x: p.x, y: p.y, z: 0, heading: r() * Math.PI * 2, speed });
    }
  };
  add("DeepDesert", "worm", "BP_Crea_SandwormArrakis_C", 2200, 3);
  add("HaggaBasin", "worm", "BP_Crea_SandwormArrakis_C", 1800, 2);
  add("DeepDesert", "storm", "BP_Sandstorm_C", 600, 1);
  add("HaggaBasin", "npc", "BP_Npc_SoldierBase_C", 120, 25);
  add("HaggaBasin", "npc", "BP_Npc_InfectedBase_C", 150, 15);
  add("HaggaBasin", "civilian", "BP_Npc_CivilianBase_C", 60, 8);
  // Not for the public: the map service must drop these.
  add("HaggaBasin", "player", "BP_Player_C", 400, 3);
  add("HaggaBasin", "vehicle", "BP_Buggy_C", 900, 3);
  return objects;
}

function step(world, dt, r) {
  for (const o of world) {
    o.heading += (r() - 0.5) * 0.3;
    o.x += Math.cos(o.heading) * o.speed * dt;
    o.y += Math.sin(o.heading) * o.speed * dt;
    const b = BOUNDS[o.map];
    if (o.x < b.minX || o.x > b.maxX) o.heading = Math.PI - o.heading;
    if (o.y < b.minY || o.y > b.maxY) o.heading = -o.heading;
    o.x = Math.min(b.maxX, Math.max(b.minX, o.x));
    o.y = Math.min(b.maxY, Math.max(b.minY, o.y));
  }
}

// A stand-in for the game-host reader's output (docs/map.md "Feed contract"):
// fields cycle bubbling (302 s) -> erupted -> settled, ships fall (59 s) -> landed.
const FEED_SITES = [
  ["HaggaBasin", "large", -51000, -48000, 0], ["HaggaBasin", "small", -120000, 40000, 90],
  ["HaggaBasin", "flour", 60000, -90000, 200], ["DeepDesert", "large", -2700, -238500, 30],
  ["DeepDesert", "medium", 466300, -85300, 150]
];
const FEED_SHIPS = [["HaggaBasin", -20000, 90000, 20], ["DeepDesert", -34500, 726600, 100]];
// Worm breaches (invented sites; the feed reports one map, the Deep Desert): breaching 0-22 s, breached to 70 s,
// gone to 75 s, then no longer open, on a 120 s cycle. Each is the payload of a `worm` event.
const FEED_BREACHES = [[-310000, 215000, 0], [640000, -420000, 40], [-88000, 61000, 80]];
export function breachSnap(at = Date.now()) {
  const sec = Math.floor(at / 1000);
  const out = [];
  FEED_BREACHES.forEach(([x, y, off], n) => {
    const cycle = Math.floor((sec + off) / 120);
    const p = (sec + off) % 120;
    const [state, began] = p < 22 ? ["breaching", 0] : p < 70 ? ["breached", 22] : p < 75 ? ["gone", 70] : [null, 0];
    if (state) out.push({ id: String(cycle * 10 + n), state, x, y, at: sec - (p - began) });
  });
  return out;
}
// The sandstorm spawn requests the feed's log reader would report (invented): one a hour on the Deep Desert, the newest being the last event.
// Each is the payload of a `storm-spawn` event.
export function stormSpawnEvents(at = Date.now()) {
  const sec = Math.floor(at / 1000);
  return [{ map: "DeepDesert", at: sec - ((sec + 1200) % 3600) }];
}
// Roaming worms the feed's memory reader would report (invented): a few worms that walk a slow circle, standing still for part of each lap.
// Each is the payload of a `roam` event.
const FEED_ROAMERS = [["DeepDesert", 100, 40000, 300000, 250000], ["DeepDesert", 101, -380000, 90000, 180000], ["HaggaBasin", 200, -60000, -40000, 90000]];
export function roamEvents(at = Date.now()) {
  const sec = Math.floor(at / 1000);
  return FEED_ROAMERS.map(([map, id, cx, cy, r], n) => {
    const lap = (sec + n * 37) % 240;
    const moving = lap < 180;
    const a = (Math.min(lap, 180) / 180) * Math.PI * 2;
    return { id: String(id), map, x: Math.round(cx + Math.cos(a) * r * 0.2), y: Math.round(cy + Math.sin(a) * r * 0.2), at: sec, moving };
  });
}
export function feedSnap(at = Date.now()) {
  const objects = [];
  FEED_SITES.forEach(([map, c, x, y, off], n) => {
    const p = ((at / 1000) + off) % 600;
    const base = { i: `field:${n}`, k: "field", map, c, x, y, z: 2000 };
    if (p < 302) objects.push({ ...base, st: "pre", e: at + (302 - p) * 1000 });
    else if (p < 540) objects.push({ ...base, st: "bloom", e: at + (540 - p) * 1000, f: Math.round((1 - (p - 302) / 238) * 1000) / 1000 });
    else objects.push({ ...base, st: "post" });
  });
  FEED_SHIPS.forEach(([map, x, y, off], n) => {
    const p = ((at / 1000) + off) % 300; // a ship falls for a minute, then stays landed (the feed decides when it is gone)
    objects.push({ i: `ship:${n}`, k: "ship", map, c: "smallshipwreck", x, y, z: 1500, st: p < 59 ? "falling" : "landed" });
  });
  return { t: at, objects };
}
// A few Heat Sources on the Polar Sink, as the Console lists them (type poi, subtype HeatSource; invented places), for a browser
// look at their picture (#207). Only with `--polar-heat`; the default fake Console has none.
export function polarHeatRows(map) {
  if (map !== "PolarCap_1" && map !== "PolarCap") return [];
  return [[-60000, 40000], [30000, -20000], [90000, 110000], [-120000, -90000], [10000, 150000], [140000, -140000]].map(([x, y], i) =>
    ({ id: `heat-${i}`, type: "poi", name: "HeatSource", subtype: "HeatSource", subtypeLabel: "Heat Source", map, x, y, z: 0, sector: null }));
}
// The same, with the two optional ship signals of the feed contract (#207): a falling ship carries its fall progress `p`, and three
// standing ships on the Hagga Basin (one each falling, waiting and landed, a few hundred metres apart) give a browser check something
// to look at. Only with `--ship-extras`; the default fake feed stays the one that sends neither.
export function feedSnapShipExtras(at = Date.now()) {
  const snap = feedSnap(at);
  for (const o of snap.objects) if (o.k === "ship" && o.st === "falling") o.p = Math.min(0.99, Math.max(0.01, Math.round((((at / 1000) % 59) / 59) * 100) / 100));
  const fall = Math.min(0.99, Math.max(0.01, Math.round((((at / 1000) % 40) / 40) * 100) / 100));
  snap.objects.push(
    { i: "ship:extra_falling", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: -60000, y: 60000, z: 1500, st: "falling", p: fall },
    { i: "ship:extra_waiting", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: -40000, y: 75000, z: 1500, st: "waiting" },
    { i: "ship:extra_landed", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: -75000, y: 80000, z: 1500, st: "landed" },
    { i: "ship:extra_nop", k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: -50000, y: 95000, z: 1500, st: "falling" }
  );
  return snap;
}

// A stand-in for the feed reader's live resource list (docs/map.md "Resource nodes"): invented ore, scrap and plant nodes
// spread over the map, about one in seven spent, the spent ones changing every minute. `count` rows per map.
export const RESOURCE_SUBS = {
  ore: ["AzuriteOre", "BasaltOre", "BauxiteOre", "DolomiteOre", "ErythriteOre", "JasmiumOre", "MagnetiteOre", "RhyoliteOre", "GlacialIce"],
  scrap: ["ScrapMetal", "ScrapElectronics", "FuelCellWreckage", "SalvagedPlastic"],
  flora: ["PrimroseField", "BrittleBush", "Saguaro"]
};
export function resourceBody(map, count = 600, at = Date.now()) {
  const b = BOUNDS[map === "PolarCap" ? "PolarCap_1" : map];
  if (!b) return null;
  const r = rng(map.length * 31337);
  const minute = Math.floor(at / 60_000);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const roll = r();
    const t = roll < 0.55 ? "ore" : roll < 0.7 ? "scrap" : "flora";
    const subs = RESOURCE_SUBS[t];
    const x = Math.round(b.minX + (0.02 + r() * 0.96) * (b.maxX - b.minX));
    const y = Math.round(b.minY + (0.02 + r() * 0.96) * (b.maxY - b.minY));
    rows.push({ i: `n${i}`, t, s: subs[Math.floor(r() * subs.length)], x, y, z: Math.round(r() * 3000), sp: (i * 2654435761 + minute) % 7 === 0 ? 1 : 0 });
  }
  return { map, seed: null, readAt: at, complete: true, layout: "0123456789abcdef", omitted: 0, rows };
}

// Invented accounts for the sign-in tests: SteamID64 -> its own bases and vehicles.
export const FAKE_OWNED = {
  "76561190000000001": [
    { kind: "base", id: "b1", name: "Fake Base One", map: "HaggaBasin", x: -120000, y: 40000, z: 100 },
    { kind: "vehicle", id: "v1", name: "Fake Ornithopter", map: "HaggaBasin", x: -118000, y: 41000, z: 300 }
  ],
  "76561190000000002": [
    { kind: "base", id: "b2", name: "Someone Else's Base", map: "DeepDesert", x: 5000, y: 5000, z: 0 }
  ]
};
// What `?access=all` adds (#467, #337): bases of others that the player has access to, and on each row the access and the copy. Without it the rows above, as before.
export const FAKE_SHARED = {
  "76561190000000001": [
    { kind: "base", id: "b7", name: "Fake Co-owned Hold", map: "HaggaBasin", x: -121000, y: 38000, z: 100, access: "co-owner", partition_id: 1 },
    { kind: "base", id: "b8", name: "Fake Neighbour Hold", map: "HaggaBasin", x: -116000, y: 39000, z: 100, access: "shared", partition_id: 1 }
  ]
};
export const sha256Hex = (s) => createHash("sha256").update(String(s)).digest("hex");

// `twoSietches` (#213; `--two-sietches`): the server runs a second Hagga Basin sietch (partition 37) with worms of its own, and the Console answers
// its partition list (/api/map/partitions) with a name for each Hagga Basin sietch and the placeholders the real Console sends for the others.
// Without it there is one sietch a map and no partition list (an older Console: 404), as before.
export function startFakeConsole({ port = 8088, key = "dak_00000000_fake", ownedKey = "dak_11111111_fakeowned", host = "127.0.0.1", tickMs = 200, feed = feedSnap, breaches = breachSnap, stormSpawns = stormSpawnEvents, roamers = roamEvents, consoleWorms = true, resources = (map) => resourceBody(map), extraPoi = () => [], twoSietches = false, partitionList = false, notReady = [] } = {}) {
  // `notReady` (#517): maps whose server has just restarted: their source is there and not ready, with nothing from it
  // `feed`, `breaches`, `stormSpawns` and `roamers` stand in for the feed reader's snapshot, its open breaches, its sandstorm spawn requests and its roaming worms (`consoleWorms: false` takes the worms out of the Console's own stream, so the feed's are the only ones), so a test can stage exactly what the page should see.
  const world = makeWorld().filter((o) => (consoleWorms || o.k !== "worm") && !notReady.includes(o.map));
  const r = rng(7);
  const sources = Object.entries(BOUNDS).map(([key, b], index) => ({ map: b.realtime, partition: index + 1, ready: !notReady.includes(key), n: 0 }));
  if (twoSietches) {
    for (const o of world) o.sietch = PARTITION_OF[o.map];
    sources.push({ map: "Survival_1", partition: SECOND_HAGGA, ready: true, n: 0 });
    const r2 = rng(37);
    let id = 900;
    for (const [k, c, speed, count] of [["worm", "BP_Crea_SandwormArrakis_C", 1800, 2], ["player", "BP_Player_C", 400, 1]]) {
      if (k === "worm" && !consoleWorms) continue;
      for (let n = 0; n < count; n += 1) { const p = place("HaggaBasin", r2); world.push({ i: id++, k, c, map: "HaggaBasin", sietch: SECOND_HAGGA, x: p.x, y: p.y, z: 0, heading: r2() * Math.PI * 2, speed }); }
    }
  }
  const sourceIndex = (o) => (o.sietch === SECOND_HAGGA ? sources.length - 1 : Object.keys(BOUNDS).indexOf(o.map));
  const snap = () => ({ gen: 1, t: Date.now(), sources, objects: world.map((o) => ({ i: o.i, k: o.k, c: o.c, s: sourceIndex(o), x: o.x, y: o.y, z: o.z })) });
  const clients = new Set();
  const state = { down: false, rejectKey: false, ownedAsks: [], ownedUrls: [], resourceAsks: [], resourcesDown: false };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    // Like the real Console: the owned route takes only the owned key, and that key takes nothing else.
    const wantKey = url.pathname === "/api/map/owned" ? ownedKey : key;
    if (req.headers.authorization !== `Bearer ${wantKey}` || state.rejectKey) {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end('{"error":"unauthorized"}');
    }
    if (url.pathname === "/api/map/owned") {
      // Like the real Console: the hash comes in the x-account-hash header only (a URL would reach logs); a query value is not read.
      const hash = String(req.headers["x-account-hash"] || "");
      state.ownedAsks.push(hash);
      state.ownedUrls.push(req.url);
      if (!/^[0-9a-f]{64}$/.test(hash)) { res.writeHead(400, { "content-type": "application/json" }); return res.end('{"error":"bad hash"}'); }
      const id = Object.keys(FAKE_OWNED).find((s) => sha256Hex(s) === hash);
      res.writeHead(200, { "content-type": "application/json" });
      if (url.searchParams.get("access") !== "all") return res.end(JSON.stringify(id ? { found: true, points: FAKE_OWNED[id] } : { found: false, points: [] }));
      const points = id ? [...FAKE_OWNED[id].map((p) => ({ ...p, access: "owner", partition_id: PARTITION_OF[p.map] ?? 1 })), ...(FAKE_SHARED[id] || [])] : [];
      return res.end(JSON.stringify({ found: Boolean(id), truncated: false, points }));
    }
    const map = url.searchParams.get("map") || "HaggaBasin";
    if (url.pathname === "/api/map/poi") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ capabilities: {}, rows: BOUNDS[map] ? [...poiRows(map), ...extraPoi(map)] : [] }));
    }
    if (url.pathname === "/api/map/spice") {
      res.writeHead(200, { "content-type": "application/json" });
      const t = Date.now();
      return res.end(JSON.stringify({ capabilities: {}, currentSeed: "demo-seed-1", nextCycleAt: new Date(t + 3 * 3600_000 + 17 * 60_000).toISOString(), rows: BOUNDS[map] ? spiceRows(map, t, twoSietches) : [] }));
    }
    if (url.pathname === "/api/map/partitions" && partitionList && !twoSietches) {
      // one copy per map with the Console's list (`--partition-list`): no choice on the page, every live layer kept
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ rows: [
        { map: "DeepDesert", partition_id: 2, name: "DeepDesert_1", marker_count: 12, alive: true, ready: true },
        { map: "HaggaBasin", partition_id: 1, name: "Sietch Tabr", marker_count: 40, alive: true, ready: true },
        { map: "PolarCap_1", partition_id: 3, name: "Partition 3", marker_count: 2, alive: true, ready: true }
      ] }));
    }
    if (url.pathname === "/api/map/partitions" && twoSietches) {
      // The real Console's shape (duneDb.js liveMapPartitions): the label, else the raw map name, else "Partition <id>"; a marker count the map must never show.
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ rows: [
        { map: "DeepDesert", partition_id: 2, name: "DeepDesert_1", marker_count: 12, alive: true, ready: true },
        { map: "HaggaBasin", partition_id: 1, name: "Sietch Tabr", marker_count: 40, alive: true, ready: true },
        { map: "HaggaBasin", partition_id: SECOND_HAGGA, name: "Sietch Jacurutu", marker_count: 9, alive: true, ready: true },
        { map: "PolarCap_1", partition_id: 3, name: "Partition 3", marker_count: 2, alive: true, ready: true }
      ] }));
    }
    if (url.pathname === "/api/realtime/stream") {
      if (state.down) {
        res.writeHead(503, { "content-type": "application/json" });
        return res.end('{"error":"agent down"}');
      }
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      res.write(`event: snap\ndata: ${JSON.stringify(snap())}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return undefined;
    }
    if (url.pathname === "/feed/v1/resources") {
      // Like the real feed: an entity tag, 304 for an unchanged list, 503 until it is ready. `resources(map)` stages the body (null = not ready).
      const mapName = url.searchParams.get("map") || "";
      state.resourceAsks.push({ map: mapName, ifNoneMatch: String(req.headers["if-none-match"] || "") });
      if (!BOUNDS[mapName === "PolarCap" ? "PolarCap_1" : mapName]) { res.writeHead(400, { "content-type": "application/json" }); return res.end('{"error":"unknown map"}'); }
      const body = state.resourcesDown ? null : resources(mapName);
      if (!body) { res.writeHead(503, { "content-type": "application/json", "cache-control": "no-store" }); return res.end('{"error":"not ready"}'); }
      const text = JSON.stringify(body);
      const tag = `W/"${createHash("sha1").update(JSON.stringify([body.rows, body.complete, body.omitted])).digest("hex").slice(0, 20)}"`;
      if (req.headers["if-none-match"] === tag) { res.writeHead(304, { etag: tag, "cache-control": "no-store" }); return res.end(); }
      res.writeHead(200, { "content-type": "application/json", etag: tag, "cache-control": "no-store" });
      return res.end(text);
    }
    if (url.pathname === "/feed/v1/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      const told = new Map(); // like the real feed: a breach's event goes out when its state changes
      const send = () => {
        res.write(`event: snap\ndata: ${JSON.stringify(feed())}\n\n`);
        for (const w of roamers()) res.write(`event: roam\ndata: ${JSON.stringify(w)}\n\n`);
        for (const b of breaches()) {
          if (told.get(b.id) === b.state) continue;
          told.set(b.id, b.state);
          res.write(`event: worm\ndata: ${JSON.stringify(b)}\n\n`);
        }
        for (const s of stormSpawns()) {
          if (told.get(`s:${s.map}`) === s.at) continue;
          told.set(`s:${s.map}`, s.at);
          res.write(`event: storm-spawn\ndata: ${JSON.stringify(s)}\n\n`);
        }
      };
      send();
      const iv = setInterval(send, 2000);
      req.on("close", () => clearInterval(iv));
      return undefined;
    }
    res.writeHead(404);
    return res.end();
  });

  let ticks = 0;
  const timer = setInterval(() => {
    step(world, tickMs / 1000, r);
    ticks += 1;
    const frame = ticks % 50 === 0
      ? `event: snap\ndata: ${JSON.stringify(snap())}\n\n`
      : `event: pos\ndata: ${JSON.stringify({ gen: 1, t: Date.now(), d: world.map((o) => [o.i, o.x, o.y, o.z]), r: [] })}\n\n`;
    for (const c of clients) c.write(frame);
  }, tickMs);

  return new Promise((resolve) => server.listen(port, host, () => resolve({
    url: `http://${host}:${server.address().port}`,
    key,
    ownedKey,
    state,
    world,
    close() { clearInterval(timer); for (const c of clients) c.end(); server.closeAllConnections?.(); return new Promise((done) => server.close(done)); }
  })));
}

// pathToFileURL, not a hand-built file:// string: on Windows the path has a drive letter and backslashes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  // --resources N: how many resource nodes the fake feed reports per map (default 600; the feed aims at 25000 or fewer).
  const count = Number(arg("resources", 600));
  // --polar-heat: the Polar Sink also lists a few Heat Sources (polarHeatRows)
  // --ship-extras: the feed also sends a falling ship's progress and a waiting ship (feedSnapShipExtras)
  // --two-sietches: a second Hagga Basin sietch and the Console's partition list with names (#213)
  const fake = await startFakeConsole({ twoSietches: process.argv.includes("--two-sietches"), partitionList: process.argv.includes("--partition-list"), extraPoi: process.argv.includes("--polar-heat") ? polarHeatRows : () => [], feed: process.argv.includes("--ship-extras") ? feedSnapShipExtras : feedSnap, consoleWorms: !process.argv.includes("--no-console-worms"), port: Number(arg("port", 8088)), key: arg("key", "dak_00000000_fake"), resources: (map) => resourceBody(map, count) });
  console.log(`fake console on ${fake.url}  (key ${fake.key}, owned key ${fake.ownedKey})`);
}

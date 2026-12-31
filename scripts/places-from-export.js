#!/usr/bin/env node
// Turns an operator's own export of fixed places (read from their game files) into the file KYNES_PLACES_FILE points at.
//
//   node scripts/places-from-export.js <export-folder> --out <output-folder>
//   node scripts/places-from-export.js --places <places.json> [--layouts <layouts.json>] [--sizes <cave-sizes.json>] [--ultra-loot <ids.json>] --out <output-folder>
//
// `--world-assets <world-assets.json>` is optional (#460): the export's world assets. The quicksand, drumsand and radiation areas of Hagga Basin are read
// from it and written into places.json as `hazardAreas`. None are written for the Deep Desert: the Deep Desert list marks the boundaries between its 3x3
// sector blocks, not quicksand on the surface. Run it again after a game patch. Where the places.json already in the output folder has areas for a map
// and the new one would have none, it writes nothing and says why; `--allow-areas-lost` writes it all the same.
//
// `--sizes` is optional: { "sizes": { "<place id>": "small" | "medium" | "large" } }, the size class the game gives a cave's exploration marker, matched
// to the place by the operator. It sets `caveSize` on the Cave rows it names (only those) and changes nothing else; a size that is not one of the three words refuses the file.
//
// `--ultra-loot` is optional (#431): { "layouts": { "00": ["<place id>", ...], ... } }, the Deep Desert caves of each layout that the game's files give an ultra rare loot
// spawner. It sets `ultraLoot: true` on the Cave rows it names, in that layout only, and changes nothing else.
//
// The export folder holds one `places-*.json` ({ "HaggaBasin": [...], "DeepDesert": [...], "PolarCap": [...] }) and,
// optionally, one `dd-all-layouts-*.json` ({ "00": [...], ... "11": [...] }, the Deep Desert rows of each layout). Without
// the layouts file the Deep Desert rows of the places file are grouped by their own `layout` field.
//
// It writes ONE file, `places.json`, in the shape docs/map.md describes: Hagga Basin and Polar Sink as lists, the Deep
// Desert as one list per layout. Every row is rebuilt from an allow-list of fields (so nothing else of the export can
// travel), every subtype must be one the page knows, and a row that is not what it should be refuses the whole input:
// nothing is written. The data file belongs to the operator and is never committed; this script refuses to write inside
// the repository it lives in.
//
// No dependencies beyond the map's own code; plain Node. The functions are exported for the tests, which use small invented rows.

import { chmodSync, chownSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { readAreaMap } from "../src/map/web/js/hazards.js";
import { outlineOf, toSteps } from "./hazard-outline.js";

export class ExportError extends Error {}

// What each subtype of the export becomes. `to` is the subtype the page sees; `type` the row type it must have;
// `label` the fixed title the page shows (a function of the row when the title carries a number).
// The Trial of Aql's caves (and Sietch Ta'lab) leave as their own kinds with their step in the title; the loader drops the
// Console's "Sietch" row within 90 uu of one of them, so the place is not doubled (see staticStore.js).
const trialStep = (row) => (Number.isInteger(row.trial) && row.trial >= 1 && row.trial <= 8 ? row.trial : undefined);
const trialLabel = (row, what) => (trialStep(row) ? `Trial of Aql ${trialStep(row)}: ${what}` : `Trial of Aql: ${what}`);
export const SUBTYPES = Object.freeze({
  Cave: { type: "poi" },
  Ecolab: { type: "poi" },
  Shipwreck: { type: "poi" },
  TradingPost: { type: "poi" },
  EnemyOutpost: { type: "enemy" },
  EnemyLaborOutpost: { type: "enemy" },
  AtreidesFortress: { type: "fortress" },
  HarkonnenFortress: { type: "fortress" },
  OvermapLandingPad: { type: "poi", to: "OvermapLanding", label: () => "Overmap landing" },
  Hazard_Drumsand: { type: "hazard", label: () => "Drumsand zone" },
  AqlTrialCave: { type: "poi", label: (r) => trialLabel(r, "cave"), step: trialStep },
  AqlSietchTalab: { type: "poi", label: () => "Trial of Aql: Sietch Ta'lab", step: trialStep },
  AqlTrialAltar: { type: "poi", label: (r) => trialLabel(r, "altar"), step: trialStep },
  AqlTrialEntrance: { type: "poi", label: (r) => trialLabel(r, "cave entrance"), step: trialStep },
  AqlSietchDoor: { type: "poi", label: () => "Trial of Aql: Sietch Ta'lab door", step: trialStep },
  PentashieldKey: { type: "poi", label: () => "Pentashield key" },
  Intel: { type: "poi", label: () => "Intel pickup" },
  SecretDoor: { type: "poi", label: () => "Secret door" },
  // The Overmap's places (#326): each is named by its own name, and these kinds go on no other map.
  OvermapCity: { type: "poi", chart: true, label: (r) => text(r.name, 80) },
  OvermapRegion: { type: "poi", chart: true, label: (r) => text(r.name, 80) },
  OvermapStory: { type: "poi", chart: true, label: (r) => text(r.name, 80) },
  OvermapLandmark: { type: "poi", chart: true, label: (r) => text(r.name, 80) },
  OvermapDungeon: { type: "poi", chart: true, label: (r) => text(r.name, 80) }
});
// A Deep Desert lab the game calls "Buried ..." is its own kind.
const BURIED = /^buried/i;

const MAP_KEYS = ["HaggaBasin", "DeepDesert", "PolarCap", "Overmap"];
const LAYOUT_KEY = /^(0\d|1[01])$/;
const MAX_ID = 60; // the service prefixes "p-" and keeps 64 characters
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const text = (v, n) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);

export const CAVE_SIZE_WORDS = Object.freeze(["small", "medium", "large"]);

// One row of the export -> one row of the places file, or null for a subtype this script does not carry.
// `caveSize` (from the optional sidecar, see convertExport) is carried only on a Cave row.
export function convertRow(row, where, caveSize, ultra = false) {
  if (!isObject(row)) throw new ExportError(`${where}: not an object`);
  const spec = SUBTYPES[row.subtype];
  if (!spec) return null;
  if (row.type !== spec.type) throw new ExportError(`${where}: subtype ${row.subtype} must have type ${spec.type}`);
  if (typeof row.id !== "string" || !row.id || row.id.length > MAX_ID) throw new ExportError(`${where}: id missing or longer than ${MAX_ID} characters`);
  const x = Number(row.x);
  const y = Number(row.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 10_000_000 || Math.abs(y) > 10_000_000) throw new ExportError(`${where}: x and y must be finite world centimetres`);
  const z = Number(row.z);
  let subtype = spec.to || row.subtype;
  if (row.subtype === "Ecolab" && BURIED.test(String(row.name || ""))) subtype = "BuriedEcolab";
  const out = { id: row.id, type: row.type, subtype, x: Math.round(x), y: Math.round(y) };
  if (row.z !== null && row.z !== undefined && Number.isFinite(z)) out.z = Math.round(z);
  const name = text(row.name, 80);
  if (name) out.name = name;
  const label = spec.label ? spec.label(row) : undefined;
  if (label) out.subtypeLabel = label.slice(0, 80);
  const confidence = text(row.confidence, 24);
  if (confidence && /^[a-z0-9-]+$/.test(confidence)) out.confidence = confidence;
  const step = spec.step ? spec.step(row) : undefined;
  if (step !== undefined) out.journeyStep = step;
  if (caveSize !== undefined) {
    if (!CAVE_SIZE_WORDS.includes(caveSize)) throw new ExportError(`${where}: caveSize must be small, medium or large`);
    if (row.subtype === "Cave") out.caveSize = caveSize;
  }
  if (ultra && row.subtype === "Cave") out.ultraLoot = true;
  return out;
}

// A list of export rows -> { rows, skipped: { subtype: count } }. Ids must be unique inside the list.
export function convertList(rows, where, sizes = null, report = null, ultraIds = null, ultraReport = null) {
  if (!Array.isArray(rows)) throw new ExportError(`${where}: not a list`);
  const out = [];
  const skipped = {};
  const seen = new Set();
  rows.forEach((row, i) => {
    const size = sizes && isObject(row) && typeof row.id === "string" && sizes.has(row.id) ? sizes.get(row.id) : undefined;
    const ultra = Boolean(ultraIds && isObject(row) && ultraIds.has(row.id));
    const r = convertRow(row, `${where}[${i}]`, size, ultra);
    if (ultra) { ultraReport.seen.add(row.id); if (r && r.ultraLoot) ultraReport.applied += 1; else ultraReport.notCave += 1; }
    if (size !== undefined) { report.seen.add(row.id); if (r && "caveSize" in r) report.applied += 1; else report.notCave += 1; }
    const onChart = where === "Overmap";
    if (r && Boolean(SUBTYPES[row.subtype].chart) !== onChart) throw new ExportError(`${where}[${i}]: ${onChart ? "only the Overmap's own kinds go on it" : "an Overmap kind goes on the Overmap only"}`);
    if (r && onChart && !r.name) throw new ExportError(`${where}[${i}]: an Overmap place needs a name`);
    if (!r && onChart) throw new ExportError(`${where}[${i}]: only the Overmap's own kinds go on it`);
    if (!r) { const k = String(row.subtype); skipped[k] = (skipped[k] || 0) + 1; return; }
    if (seen.has(r.id)) throw new ExportError(`${where}[${i}]: duplicate id`);
    seen.add(r.id);
    out.push(r);
  });
  return { rows: out, skipped };
}

// The cave sizes sidecar: { "sizes": { "<place id>": "small" | "medium" | "large" } } (anything else in the file is ignored). Read into a Map, so an id such as
// "__proto__" is an ordinary key. Every size must be one of the three words, or the whole file is refused.
export function readSizes(sidecar) {
  if (!isObject(sidecar) || !isObject(sidecar.sizes)) throw new ExportError("the cave sizes file must be an object with a \"sizes\" object");
  const map = new Map();
  for (const [id, size] of Object.entries(sidecar.sizes)) {
    if (!CAVE_SIZE_WORDS.includes(size)) throw new ExportError(`cave sizes file: the size of "${String(id).slice(0, 60)}" must be small, medium or large`);
    map.set(id, size);
  }
  return map;
}

// The ultra rare loot sidecar (#431): { "layouts": { "00".."11": ["<place id>", ...] } }. Read into a Map of Sets; anything else refuses the whole file.
export function readUltraLoot(sidecar) {
  if (!isObject(sidecar) || !isObject(sidecar.layouts)) throw new ExportError("the ultra loot file must be an object with a \"layouts\" object");
  const map = new Map();
  for (const [k, ids] of Object.entries(sidecar.layouts)) {
    if (!LAYOUT_KEY.test(k) || !Array.isArray(ids) || !ids.every((id) => typeof id === "string" && id)) throw new ExportError("ultra loot file: each layout (00 to 11) must be a list of place ids");
    map.set(k, new Set(ids));
  }
  return map;
}

// The game's hazard areas (#460): one data asset for each map, a list of areas of one type each, made of spheres and turned boxes. A property's name
// ends in a generated id, so it is matched by its start. A box's size is its whole width and height; its yaw is taken as it is. Each area is written
// as the outline the game's own map draws for it (hazard-outline.js), not as its shapes.
// The last number: how far a simplified edge may lie from the worked-out one, in world units; about a pixel at that map's closest zoom.
// The maps whose areas are written: the asset each is read from, and how far its simplified edge may lie from the sampled one. A map is added here.
const AREA_ASSETS = [["DA_WorldMap_AreasData_Survival_1", "HaggaBasin", 30]];
// Lists the export has and this script leaves out on purpose, with the reason it prints. The Deep Desert list marks the boundaries between its 3x3
// sector blocks, not quicksand on the surface.
const LEFT_OUT = [["DA_WorldMap_AreasData_DeepDesert_1", "DeepDesert", "the Deep Desert list marks the boundaries between its 3x3 sector blocks, not quicksand on the surface"]];
const AREA_TYPES = { NewEnumerator0: "drumsand", NewEnumerator1: "radiation-low", NewEnumerator2: "quicksand", NewEnumerator3: "radiation-high" };

function convertArea(area, where) {
  if (!isObject(area)) throw new ExportError(`${where}: not an object`);
  const get = (name) => {
    const hits = Object.keys(area).filter((k) => k.startsWith(`${name}_`));
    if (hits.length !== 1) throw new ExportError(`${where}: one ${name} property is expected, found ${hits.length}`);
    return area[hits[0]];
  };
  const type = get("Type");
  if (!Object.hasOwn(AREA_TYPES, type)) return null;
  const [spheres, radii, boxes, sizes, turns] = ["Spheres", "SpheresRadius", "Boxes", "BoxesSize", "BoxesRotation"].map((name) => {
    const list = get(name);
    if (!Array.isArray(list)) throw new ExportError(`${where}: ${name} is not a list`);
    return list;
  });
  if (spheres.length !== radii.length || boxes.length !== sizes.length || boxes.length !== turns.length) throw new ExportError(`${where}: the shape lists differ in length`);
  const num = (v) => {
    if (typeof v !== "number" || !Number.isFinite(v)) throw new ExportError(`${where}: a shape lacks a number`);
    return v;
  };
  const length = (v) => {
    if (num(v) < 0) throw new ExportError(`${where}: a shape has a size below nothing`);
    return v;
  };
  const circles = spheres.map((c, i) => [num(c?.X), num(c?.Y), length(radii[i])]);
  const rects = boxes.map((c, i) => {
    if (Math.abs(num(turns[i]?.Pitch)) > 0.5 || Math.abs(num(turns[i]?.Roll)) > 0.5) throw new ExportError(`${where}: a box is tilted, which the map cannot draw`);
    return [num(c?.X), num(c?.Y), length(sizes[i]?.X), length(sizes[i]?.Y), num(turns[i]?.Yaw)];
  });
  return { kind: AREA_TYPES[type], circles, boxes: rects }; // every shape, in the asset's order: the game joins them one after the other
}

function outlined({ kind, circles, boxes }, tolerance, where) {
  try {
    return { kind, rings: outlineOf(circles, boxes, { tolerance }).map(toSteps) };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new ExportError(`${where}: ${error.message}`);
  }
}

// The export's world assets -> { areas: { <map>: [area] }, counts: { <map>: { <kind>: n } }, points: { <map>: n }, repeated: { <map>: n },
// unknown: { <map>: n }, missing: [asset], leftOut: [map] }.
// `allowNone`: a world assets file with none of the lists is taken too (--allow-areas-lost), and gives no areas.
export function convertAreas(worldAssets, { allowNone = false } = {}) {
  if (!isObject(worldAssets) || !Array.isArray(worldAssets.assets)) throw new ExportError("the world assets file must be an object with an \"assets\" list");
  const areas = {};
  const counts = {};
  const points = {};
  const repeated = {};
  const unknown = {};
  const empty = {};
  const missing = []; // an asset renamed or gone after a game patch is said, not passed over
  for (const [id, key, tolerance] of AREA_ASSETS) {
    const asset = worldAssets.assets.find((a) => isObject(a) && a.id === id);
    if (!asset) { missing.push(id); continue; }
    const list = asset.properties?.Areas;
    if (!Array.isArray(list)) throw new ExportError(`${id}: no list of areas`);
    areas[key] = [];
    counts[key] = {};
    points[key] = 0;
    repeated[key] = 0;
    unknown[key] = 0;
    empty[key] = 0;
    const seen = new Set(); // the game lists an area twice here and there: the same shapes, one area
    list.forEach((raw, i) => {
      const shapes = convertArea(raw, `${key} area ${i}`);
      if (!shapes) { unknown[key] += 1; return; }
      const same = JSON.stringify(shapes);
      if (seen.has(same)) { repeated[key] += 1; return; }
      seen.add(same);
      const area = outlined(shapes, tolerance, `${key} area ${i}`);
      if (!area.rings.length) { empty[key] += 1; return; } // nothing to draw
      areas[key].push(area);
      counts[key][area.kind] = (counts[key][area.kind] || 0) + 1;
      points[key] += area.rings.reduce((n, ring) => n + ring.length / 2, 0);
    });
  }
  if (!Object.keys(areas).length && !allowNone) throw new ExportError(`the world assets file holds no areas: no ${AREA_ASSETS.map(([id]) => id).join(", no ")}. --allow-areas-lost writes the file without them.`);
  const checked = readAreaMap(areas);
  if (!checked.areas) throw new ExportError(`the areas are not ones the map takes (${checked.reason})`);
  const leftOut = LEFT_OUT.filter(([id]) => worldAssets.assets.some((a) => isObject(a) && a.id === id)).map(([, key]) => key);
  return { areas: checked.areas, counts, points, repeated, unknown, empty, missing, leftOut };
}

// The places file for the service, and what went into it. `sizes` is the optional cave sizes sidecar (see readSizes): the export format itself does not change.
export function convertExport({ places, layouts, sizes, ultraLoot, worldAssets, allowNoAreas = false }) {
  if (!isObject(places)) throw new ExportError("the places file must be an object with a list for each map");
  const sizeMap = sizes === undefined ? null : readSizes(sizes);
  const report = { applied: 0, notCave: 0, seen: new Set() };
  const ultraMap = ultraLoot === undefined ? null : readUltraLoot(ultraLoot);
  let ultraReport = null;
  if (ultraMap) ultraReport = { applied: 0, notCave: 0, unknownId: 0, layouts: ultraMap.size };
  const result = {};
  const counts = {};
  const skipped = {};
  for (const key of ["HaggaBasin", "PolarCap", "Overmap"]) {
    if (!(key in places)) continue;
    const r = convertList(places[key], key, sizeMap, report);
    result[key] = r.rows;
    counts[key] = bySubtype(r.rows);
    skipped[key] = r.skipped;
  }
  // The Deep Desert, one list per layout.
  const perLayout = {};
  if (layouts !== undefined) {
    if (!isObject(layouts)) throw new ExportError("the layouts file must be an object with a list for each layout");
    for (const [k, rows] of Object.entries(layouts)) {
      if (!LAYOUT_KEY.test(k)) throw new ExportError(`layouts file: "${k}" is not a layout number from 00 to 11`);
      perLayout[k] = rows;
    }
  } else if (places.DeepDesert !== undefined) {
    if (!Array.isArray(places.DeepDesert)) throw new ExportError("DeepDesert: not a list");
    places.DeepDesert.forEach((row, i) => {
      const k = isObject(row) ? row.layout : undefined;
      if (typeof k !== "string" || !LAYOUT_KEY.test(k)) throw new ExportError(`DeepDesert[${i}]: no layout number (00 to 11) on the row, and no layouts file was given`);
      (perLayout[k] ||= []).push(row);
    });
  }
  if (Object.keys(perLayout).length) {
    result.DeepDesert = {};
    counts.DeepDesert = {};
    skipped.DeepDesert = {};
    for (const k of Object.keys(perLayout).sort()) {
      const ids = ultraMap?.get(k) || null;
      const found = { applied: 0, notCave: 0, seen: new Set() };
      const r = convertList(perLayout[k], `DeepDesert layout ${k}`, sizeMap, report, ids, found);
      if (ids) { ultraReport.applied += found.applied; ultraReport.notCave += found.notCave; ultraReport.unknownId += ids.size - found.seen.size; }
      result.DeepDesert[k] = r.rows;
      counts.DeepDesert[k] = bySubtype(r.rows);
      for (const [s, n] of Object.entries(r.skipped)) skipped.DeepDesert[s] = (skipped.DeepDesert[s] || 0) + n;
    }
  }
  if (!MAP_KEYS.some((k) => k in result)) throw new ExportError("nothing to write: the export has none of HaggaBasin, DeepDesert, PolarCap, Overmap");
  const sizeReport = sizeMap ? { applied: report.applied, notCave: report.notCave, unknownId: sizeMap.size - report.seen.size } : null;
  // a layout the file names and the export does not have: all its ids match no place
  if (ultraMap) for (const [k, ids] of ultraMap) if (!perLayout[k]) ultraReport.unknownId += ids.size;
  const made = worldAssets === undefined ? null : convertAreas(worldAssets, { allowNone: allowNoAreas });
  if (made) result.hazardAreas = made.areas;
  return { result, counts, skipped, sizeReport, ultraReport, areaReport: made ? { counts: made.counts, points: made.points, repeated: made.repeated, unknown: made.unknown, empty: made.empty, missing: made.missing, leftOut: made.leftOut } : null };
}

function bySubtype(rows) {
  const c = {};
  for (const r of rows) c[r.subtype] = (c[r.subtype] || 0) + 1;
  return c;
}

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (error) { throw new ExportError(`${file}: cannot be read as JSON (${error.code || "invalid"})`); }
};

function findIn(dir, pattern, what) {
  const hits = readdirSync(dir).filter((f) => pattern.test(f)).sort();
  if (hits.length > 1) throw new ExportError(`${what}: more than one file in the export folder (${hits.join(", ")}); name one with --${what === "places file" ? "places" : "layouts"}`);
  return hits.length ? join(dir, hits[0]) : null;
}

function parseArgs(argv) {
  const args = { dir: null, places: null, layouts: null, sizes: null, "ultra-loot": null, "world-assets": null, out: null, "allow-areas-lost": false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--places" || a === "--layouts" || a === "--sizes" || a === "--ultra-loot" || a === "--world-assets" || a === "--out") {
      if (i + 1 >= argv.length) throw new ExportError(`${a} needs a value`);
      args[a.slice(2)] = argv[++i];
    } else if (a === "--allow-areas-lost") args["allow-areas-lost"] = true;
    else if (a.startsWith("--")) throw new ExportError(`unknown option ${a}`);
    else if (args.dir === null) args.dir = a;
    else throw new ExportError("only one export folder can be given");
  }
  return args;
}

// The repository this script is in, so a data file is never written into it by mistake.
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inside = (dir, path) => { const r = relative(dir, path); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); };

// The kinds of area each map has in the places file that is about to be replaced: {} where there is no file, null where it cannot be read.
function areasHeld(file) {
  try {
    const areas = JSON.parse(readFileSync(file, "utf8")).hazardAreas;
    return Object.fromEntries(Object.entries(areas || {}).filter(([, list]) => Array.isArray(list) && list.length).map(([key, list]) => [key, [...new Set(list.map((a) => a?.kind).filter((kind) => typeof kind === "string"))]]));
  } catch (error) {
    return error.code === "ENOENT" ? {} : null;
  }
}

// Why a map ends with no areas. `report` is null where no world assets were given.
function whyNoKind(key, report) {
  if (report?.unknown[key]) return `${report.unknown[key]} of its areas are of a type this script does not know`;
  if (report?.empty[key]) return `${report.empty[key]} of its areas have no shape to draw`;
  return "the export has none of that kind";
}
function whyNone(key, report) {
  if (!report) return "no --world-assets was given";
  const [asset] = AREA_ASSETS.find(([, map]) => map === key) || [];
  if (!asset) return "this script writes no areas for that map";
  if (report.missing.includes(asset)) return `the world assets file has no ${asset}`;
  if (report.unknown[key]) return `${report.unknown[key]} of its areas are of a type this script does not know`;
  if (report.empty[key]) return `none of its areas has a shape to draw`;
  return "its list of areas is empty";
}

// The new file is written beside the old one, flushed and renamed over it, so that a write that fails part way leaves the old one whole. A file already
// there keeps its mode and, where the system allows it, its owner (the map may run as another user than the one who runs this); where the name is a
// link, the file it leads to is the one replaced.
function replaceFile(target, data, { writeFile, chown, out }) {
  const failed = (error) => new ExportError(`places.json could not be written (${error.code || "error"}); what was there is as it was`);
  let path = target;
  let old = null;
  try { path = realpathSync(target); old = statSync(path); } catch (error) {
    if (error.code !== "ENOENT") throw failed(error);
    // a link whose file is gone: renaming over it would put a file where the link was
    if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw new ExportError("places.json in the output folder is a link to a file that is not there; nothing was written");
  }
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFile(temp, data, { mode: old ? old.mode & 0o777 : 0o640, flag: "wx", flush: true });
    if (old) {
      chmodSync(temp, old.mode & 0o777);
      try { chown(temp, old.uid, old.gid); } catch {
        try { chown(temp, -1, old.gid); } catch { /* the warning below says what to look at */ }
        out("warning: places.json could not be given the owner the old file had; check that the map can still read it");
      }
    }
    renameSync(temp, path);
  } catch (error) {
    try { rmSync(temp, { force: true }); } catch { /* the first error is the one to tell */ }
    throw failed(error);
  }
}

export function run(argv, { out = (s) => process.stdout.write(`${s}\n`), writeFile = writeFileSync, chown = chownSync } = {}) {
  const args = parseArgs(argv);
  if (!args.out) throw new ExportError("usage: places-from-export.js <export-folder> --out <output-folder>   (or --places FILE [--layouts FILE]) [--world-assets FILE [--allow-areas-lost]]");
  let placesFile = args.places;
  let layoutsFile = args.layouts;
  if (args.dir) {
    if (!statSync(args.dir, { throwIfNoEntry: false })?.isDirectory()) throw new ExportError("the export folder does not exist");
    placesFile ||= findIn(args.dir, /^places-.*\.json$/, "places file");
    layoutsFile ||= findIn(args.dir, /^dd-all-layouts-.*\.json$/, "layouts file");
  }
  if (!placesFile) throw new ExportError("no places file: give an export folder with a places-*.json, or --places FILE");
  const outDir = resolve(args.out);
  if (inside(REPO, outDir)) throw new ExportError("the output folder is inside this repository; the data file must never be committed");
  const { result, counts, skipped, sizeReport, ultraReport, areaReport } = convertExport({ places: readJson(placesFile), layouts: layoutsFile ? readJson(layoutsFile) : undefined, sizes: args.sizes ? readJson(args.sizes) : undefined, ultraLoot: args["ultra-loot"] ? readJson(args["ultra-loot"]) : undefined, worldAssets: args["world-assets"] ? readJson(args["world-assets"]) : undefined, allowNoAreas: Boolean(args["allow-areas-lost"]) });
  const target = join(outDir, "places.json");
  // What the new file would no longer have: a map's areas, or one kind of them. Of a file that cannot be read, every map the script writes areas for
  // is taken to have some. A map left out on purpose is no loss.
  const held = areasHeld(target);
  const had = held ? Object.keys(held).filter((key) => !LEFT_OUT.some(([, map]) => map === key)) : null;
  const lost = (had ?? AREA_ASSETS.map(([, key]) => key)).flatMap((key) => {
    const now = result.hazardAreas?.[key] || [];
    if (!now.length) return [{ name: key, why: whyNone(key, areaReport) }];
    return (held?.[key] || []).filter((kind) => !now.some((a) => a.kind === kind)).map((kind) => ({ name: `${kind} on ${key}`, why: whyNoKind(key, areaReport) }));
  });
  const lostNames = lost.map((l) => l.name).join(" and ");
  if (lost.length && !args["allow-areas-lost"]) {
    const why = lost.map((l) => `${l.name}: ${l.why}`).join("; ");
    const has = had ? "has" : "cannot be read, so it is taken to have";
    throw new ExportError(`nothing was written: the places.json in the output folder ${has} hazard areas for ${lostNames} and the new one would have none (${why}). Give --world-assets FILE from the same export, or --allow-areas-lost to write it without them.`);
  }
  mkdirSync(outDir, { recursive: true });
  replaceFile(target, `${JSON.stringify(result)}\n`, { writeFile, chown, out });
  out("places.json written");
  if (had && lost.length) out(`warning: the places.json replaced had hazard areas for ${lostNames} and this one has none`);
  for (const [key, areas] of Object.entries(result.hazardAreas || {})) if (!areas.length) out(`warning: no hazard areas for ${key}: ${whyNone(key, areaReport)}`);
  if (sizeReport) out(`cave sizes: ${sizeReport.applied} applied; ${sizeReport.unknownId} in the file match no place; ${sizeReport.notCave} name a place that is not a cave (not carried)`);
  if (!areaReport) out("no hazard areas: give --world-assets FILE (the export's world-assets.json) to draw the quicksand, drumsand and radiation areas");
  else for (const [key, c] of Object.entries(areaReport.counts)) {
    out(`hazard areas, ${key}: ${total(c)} (${list(c)}), ${areaReport.points[key]} outline points`);
    if (areaReport.repeated[key]) out(`  listed twice by the game, written once: ${areaReport.repeated[key]}`);
    if (areaReport.unknown[key]) out(`  not carried (an area type this script does not know): ${areaReport.unknown[key]}`);
    if (areaReport.empty[key]) out(`  not carried (an area with no shape to draw): ${areaReport.empty[key]}`);
  }
  for (const id of areaReport?.missing || []) out(`no hazard areas for ${AREA_ASSETS.find(([asset]) => asset === id)[1]}: the world assets file has no ${id}`);
  for (const key of areaReport?.leftOut || []) out(`hazard areas, ${key}: left out; ${LEFT_OUT.find(([, map]) => map === key)[2]}`);
  if (ultraReport) out(`ultra rare loot: ${ultraReport.applied} caves marked; ${ultraReport.unknownId} ids match no place; ${ultraReport.notCave} name a place that is not a cave (not carried)`);
  for (const key of MAP_KEYS) {
    if (!(key in counts)) continue;
    if (key === "DeepDesert") {
      for (const [k, c] of Object.entries(counts.DeepDesert).sort(([a], [b]) => a.localeCompare(b))) out(`DeepDesert layout ${k}: ${total(c)} rows (${list(c)})`);
    } else out(`${key}: ${total(counts[key])} rows (${list(counts[key])})`);
    const sk = skipped[key] || {};
    if (Object.keys(sk).length) out(`  not carried (a subtype this script does not know): ${list(sk)}`);
  }
}

const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);
const list = (c) => Object.entries(c).sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} ${n}`).join(", ");

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ExportError)) throw error;
    process.stderr.write(`places-from-export: ${error.message}\n`);
    process.exit(1);
  }
}

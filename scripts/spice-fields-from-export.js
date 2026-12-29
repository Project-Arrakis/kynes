#!/usr/bin/env node
// Turns an operator's own export of the Deep Desert's layouts (read from their game files) into the file KYNES_SPICE_FIELDS_FILE points at (#372).
//
//   node scripts/spice-fields-from-export.js --layouts <layouts.json> [--seen <seen-fields.json>] --out <output-folder>
//
// `--layouts`: { "layouts": [ { "id": "00", "instances": [ ["SpiceSand_Small", x, y, z], ... ] } ] }, world centimetres. Only the spice fields are read.
// `--seen` (optional): fields recorded as seen in the game, { "maps": { "DeepDesert": { "00": [ { "s": "Large", "x": 0, "y": 0 } ] } } }, in METRES. The layout
// assets hold no large fields, so these supply them: only the sizes a layout's list does not hold are taken; the rest is compared with the list, and counted.
//
// It writes ONE file, `spice-fields.json`, in the shape docs/map.md describes, for layouts 00 to 11 (the ones the service knows), and prints counts only,
// never a place. A row that is not what it should be, or two fields at one place, refuses the whole input: nothing is written. The data file belongs to the
// operator and is never committed; this script refuses to write inside the repository it lives in.
//
// No dependencies; plain Node. The functions are exported for the tests, which use small invented rows.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FIELD_SIZES, MATCH_UU } from "../src/map/spiceFields.js";

export class ExportError extends Error {}

const LAYOUT_KEY = /^(0\d|1[01])$/;
const INSTANCE = /^SpiceSand_(Small|Medium|Large)$/;
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isCoord = (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10_000_000;
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= MATCH_UU;

function place(size, x, y, scale, where) {
  if (!isCoord(x) || !isCoord(y)) throw new ExportError(`${where}: x and y must be finite numbers`);
  return { size, x: Math.round(x * scale), y: Math.round(y * scale) };
}

// { "00": [field, ...] } from the layout assets' export.
function fromLayouts(data) {
  if (!isObject(data) || !Array.isArray(data.layouts)) throw new ExportError("the layouts file must be an object with a \"layouts\" list");
  const byLayout = new Map();
  data.layouts.forEach((layout, i) => {
    if (!isObject(layout) || typeof layout.id !== "string" || !Array.isArray(layout.instances)) throw new ExportError(`layouts[${i}]: needs an "id" and an "instances" list`);
    if (byLayout.has(layout.id)) throw new ExportError(`layouts[${i}]: the id is there twice`);
    const fields = [];
    layout.instances.forEach((row, j) => {
      const where = `layout ${layout.id.slice(0, 8)} instance ${j}`;
      if (!Array.isArray(row) || typeof row[0] !== "string") throw new ExportError(`${where}: not a row of the export`);
      const m = INSTANCE.exec(row[0]);
      if (m) fields.push(place(m[1], row[1], row[2], 1, where));
    });
    byLayout.set(layout.id, fields);
  });
  return byLayout;
}

// { "00": [field, ...] } from the record of fields seen in the game (metres).
function fromSeen(data) {
  const maps = isObject(data) && isObject(data.maps) ? data.maps.DeepDesert : null;
  if (!isObject(maps)) throw new ExportError("the seen-fields file must be an object with \"maps\" and in it \"DeepDesert\"");
  const byLayout = new Map();
  for (const [key, rows] of Object.entries(maps)) {
    if (!Array.isArray(rows)) throw new ExportError(`seen fields, layout ${key.slice(0, 8)}: not a list`);
    byLayout.set(key, rows.map((r, i) => {
      const where = `seen fields, layout ${key.slice(0, 8)} row ${i}`;
      if (!isObject(r) || !FIELD_SIZES.includes(r.s)) throw new ExportError(`${where}: "s" must be Small, Medium or Large`);
      return place(r.s, r.x, r.y, 100, where);
    }));
  }
  return byLayout;
}

// The file for the service, a report per layout ({ total, Large, Medium, Small, seen: { agree, differ } | null }) and the layouts that are not written.
export function convertFields({ layouts, seen }) {
  const listed = fromLayouts(layouts);
  const sighted = seen === undefined ? new Map() : fromSeen(seen);
  const result = { DeepDesert: {} };
  const report = {};
  const skipped = [];
  for (const id of [...listed.keys()].sort()) {
    if (!LAYOUT_KEY.test(id)) { skipped.push(id); continue; }
    const fields = [...listed.get(id)];
    const sizes = new Set(fields.map((f) => f.size));
    let check = null;
    if (sighted.has(id)) {
      check = { agree: 0, differ: 0 };
      for (const s of sighted.get(id)) {
        if (!sizes.has(s.size)) fields.push(s);
        else if (listed.get(id).some((f) => f.size === s.size && near(f, s))) check.agree += 1;
        else check.differ += 1;
      }
    }
    if (!fields.length) continue;
    fields.sort((a, b) => a.size.localeCompare(b.size) || a.x - b.x || a.y - b.y);
    if (fields.some((f, i) => fields.slice(i + 1).some((g) => near(f, g)))) throw new ExportError(`layout ${id}: two fields at one place`);
    result.DeepDesert[id] = fields;
    report[id] = { total: fields.length, ...Object.fromEntries(["Large", "Medium", "Small"].map((s) => [s, fields.filter((f) => f.size === s).length])), seen: check };
  }
  if (!Object.keys(result.DeepDesert).length) throw new ExportError("nothing to write: no layout from 00 to 11 has a spice field");
  return { result, report, skipped };
}

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (error) { throw new ExportError(`${file}: cannot be read as JSON (${error.code || "invalid"})`); }
};

function parseArgs(argv) {
  const args = { layouts: null, seen: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a !== "--layouts" && a !== "--seen" && a !== "--out") throw new ExportError(`unknown argument ${a}`);
    if (i + 1 >= argv.length) throw new ExportError(`${a} needs a value`);
    args[a.slice(2)] = argv[++i];
  }
  return args;
}

// The repository this script is in, so a data file is never written into it by mistake.
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inside = (dir, path) => { const r = relative(dir, path); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); };

export function run(argv, { out = (s) => process.stdout.write(`${s}\n`) } = {}) {
  const args = parseArgs(argv);
  if (!args.layouts || !args.out) throw new ExportError("usage: spice-fields-from-export.js --layouts FILE [--seen FILE] --out <output-folder>");
  const outDir = resolve(args.out);
  if (inside(REPO, outDir)) throw new ExportError("the output folder is inside this repository; the data file must never be committed");
  const { result, report, skipped } = convertFields({ layouts: readJson(args.layouts), seen: args.seen ? readJson(args.seen) : undefined });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "spice-fields.json"), `${JSON.stringify(result)}\n`, { mode: 0o640 });
  out("spice-fields.json written");
  for (const [id, c] of Object.entries(report).sort(([a], [b]) => a.localeCompare(b))) {
    const none = ["Large", "Medium", "Small"].filter((s) => !c[s]);
    const notes = [
      none.length ? `no ${none.join(" or ")} field: such a field shows only while it is active` : "",
      c.seen ? `of the seen fields of the listed sizes ${c.seen.agree} agree and ${c.seen.differ} differ` : ""
    ].filter(Boolean);
    out(`layout ${id}: ${c.total} fields (Large ${c.Large}, Medium ${c.Medium}, Small ${c.Small})${notes.length ? `; ${notes.join("; ")}` : ""}`);
  }
  if (skipped.length) out(`not written (the service knows layouts 00 to 11): ${skipped.join(", ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ExportError)) throw error;
    process.stderr.write(`spice-fields-from-export: ${error.message}\n`);
    process.exit(1);
  }
}

// spiceFields.js -- the Deep Desert's spice fields of the live layout (#372).
//
// The Console's idle spice rows are the fields it remembers seeing active in a week: it can hold fields of the week before (saved while they were still up after the
// reset), and it misses the fields it has not seen. The game has a fixed list of fields for each layout, so an operator can give the service that list (KYNES_SPICE_FIELDS_FILE, made by scripts/spice-fields-from-export.js from their own game files; this repository holds no list):
//
//   { "DeepDesert": { "00": [ { "size": "Small", "x": 0, "y": 0 } ], ... "11": [ ... ] } }     // world centimetres, size Small, Medium or Large
//
// With a list for the live layout the map draws that list, and the server's rows only say which of its fields are active (applyFieldList).
// Like the places file, a file that is not valid is refused WHOLE, the last good copy stays, and reading never throws.

import { readFileSync, statSync } from "node:fs";
import { sectorForWorldPoint } from "./web/js/place.js";

export const FIELD_SIZES = Object.freeze(["Small", "Medium", "Large"]);
const MAX_FILE_BYTES = 2_000_000;
const MAX_FIELDS = 2_000; // per layout; a layout has a few hundred
const MAX_COORD = 10_000_000;
const LAYOUT_KEY = /^(0\d|1[01])$/;
// How near a server row must stand to a listed field to be that field (5 m). A list may be rounded to the metre; fields stand hundreds of metres apart.
export const MATCH_UU = 500;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isCoord = (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAX_COORD;

// Returns { byLayout } for a good file or { reason } for a refused one. Only the three fields of a row are read.
export function parseSpiceFieldsFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { reason: "not_json" }; }
  if (!isObject(data)) return { reason: "not_an_object" };
  if (!isObject(data.DeepDesert)) return { reason: "no_layouts" };
  const byLayout = {};
  for (const [key, rows] of Object.entries(data.DeepDesert)) {
    if (!LAYOUT_KEY.test(key) || !Array.isArray(rows)) return { reason: "bad_layout_list" };
    if (rows.length > MAX_FIELDS) return { reason: "too_many_fields" };
    const fields = [];
    for (const r of rows) {
      if (!isObject(r) || !FIELD_SIZES.includes(r.size) || !isCoord(r.x) || !isCoord(r.y)) return { reason: "bad_field" };
      fields.push({ size: r.size, x: Math.round(r.x), y: Math.round(r.y) });
    }
    byLayout[key] = fields;
  }
  return { byLayout };
}

export function createSpiceFieldsLoader(file, { readFile = readFileSync, stat = statSync, log = () => {} } = {}) {
  let cache = { mtime: 0, byLayout: {} };
  return function load() {
    if (!file) return cache.byLayout;
    try {
      const st = stat(file);
      if (st.mtimeMs !== cache.mtime) {
        const parsed = st.size > MAX_FILE_BYTES ? { reason: "too_big" } : parseSpiceFieldsFile(String(readFile(file, "utf8")));
        if (parsed.byLayout) cache = { mtime: st.mtimeMs, byLayout: parsed.byLayout };
        else {
          cache = { mtime: st.mtimeMs, byLayout: cache.byLayout }; // refused whole: keep the last good copy, and do not look again until the file changes
          log("map.spice_fields.refused", { reason: parsed.reason });
        }
      }
    } catch (error) {
      log("map.spice_fields.unreadable", { reason: error?.code || "invalid" });
    }
    return cache.byLayout;
  };
}

// The list of the live layout, or null: the layout is unknown, or the file has no (or an empty) list for it.
export function fieldsForLayout(byLayout, layout) {
  if (!Number.isInteger(layout) || layout < 0 || layout > 11) return null;
  const list = byLayout?.[String(layout).padStart(2, "0")];
  return Array.isArray(list) && list.length ? list : null;
}

// The server's id of a field keeps each coordinate in 20 bits and a sign bit, and the Console reads the place from the id, so a coordinate past +-1,048,575 comes
// out 2^20 away from the true one (part of the Deep Desert is that far out). Without a list that cannot be told from the id; with one it can: this is what the
// Console shows for a true coordinate, and a row that shows it is that field.
const AXIS_HALF = 2 ** 20;
export function storedAxis(v) {
  if (Math.abs(v) < AXIS_HALF) return v;
  return v > 0 ? v - AXIS_HALF : v + AXIS_HALF;
}

// The listed fields in cells of the match distance, so a row is compared with its neighbours only.
function grid(places) {
  const cells = new Map();
  for (const p of places) {
    const k = `${Math.floor(p.x / MATCH_UU)},${Math.floor(p.y / MATCH_UU)}`;
    if (cells.has(k)) cells.get(k).push(p);
    else cells.set(k, [p]);
  }
  return function nearest(x, y) {
    const cx = Math.floor(x / MATCH_UU);
    const cy = Math.floor(y / MATCH_UU);
    let best = null;
    let bestAt = MATCH_UU;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const p of cells.get(`${i},${j}`) || []) {
          const d = Math.hypot(p.x - x, p.y - y);
          if (d <= bestAt) { best = p; bestAt = d; }
        }
      }
    }
    return best;
  };
}

const isSpice = (row) => row.type === "spice" || row.type === "spice_active";
// What the card of an active field on no listed place says about its position (shown as written; the sanitiser keeps at most 24 characters of a confidence).
export const UNLISTED = "unsure, not listed";

// The server's rows of the Deep Desert (already those of one sietch) judged by the live layout's list:
//   - every listed field is drawn once: active when an active row stands on it, else as an idle field (when the operator publishes that type);
//     the place, size and sector are the list's (a depleted field is reported a size smaller, and a far one at a wrong place);
//   - the server's own idle rows are not drawn at all: the list is the known fields, so they add nothing and can be of another week;
//   - an ACTIVE row on no listed field stays, marked unsure: the server holds it up now, the list may be incomplete (large fields come from fields seen in
//     game) or the row may be a field of the week before, still up after the reset. Hiding it could hide a field that can be harvested. It is an active blow
//     only, never one of the known fields, and the mark says its place is not to be relied on (the server's place of a field is not always the true one).
// Every other row passes.
export function applyFieldList(rows, fields, { layout, idle = true } = {}) {
  const spice = rows.filter(isSpice);
  const places = fields.map((f, index) => ({ x: f.x, y: f.y, index }));
  const stored = fields.map((f, index) => ({ x: storedAxis(f.x), y: storedAxis(f.y), index })).filter((p) => p.x !== fields[p.index].x || p.y !== fields[p.index].y);
  const taken = new Set();
  const activeOn = new Array(fields.length);
  // true places first: a row that stands on a field is that field, before any row is read as a far field's stored place
  for (const nearest of [grid(places), grid(stored)]) {
    for (const row of spice) {
      if (taken.has(row)) continue;
      const hit = nearest(row.x, row.y);
      if (!hit) continue;
      taken.add(row);
      if (row.type === "spice_active") activeOn[hit.index] ||= row;
    }
  }
  const listed = [];
  const prefix = `f${String(layout).padStart(2, "0")}-`;
  fields.forEach((f, index) => {
    const active = activeOn[index];
    if (!active && !idle) return;
    const sector = sectorForWorldPoint(f.x, f.y);
    const row = active
      ? { ...active, x: f.x, y: f.y, subtype: f.size, name: `Active ${f.size} Spice` }
      : { id: `${prefix}${index}`, type: "spice", x: f.x, y: f.y, subtype: f.size, name: `${f.size} Spice` };
    delete row.confidence;
    delete row.sector;
    delete row.z;
    if (sector) row.sector = sector;
    listed.push(row);
  });
  const rest = spice.filter((row) => !taken.has(row) && row.type === "spice_active").map((row) => ({ ...row, confidence: UNLISTED }));
  return rows.filter((row) => !isSpice(row)).concat(listed, rest);
}

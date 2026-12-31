// fiefs.js -- the operator's list of members' sub-fiefs (#449, KYNES_FIEFS_DIR): what is accepted, and what the page makes of it. Pure: no DOM, no
// network. The service reads the file with the same function, so both refuse the same things.
//
// The words in the list were written by members of a community: untrusted input. It is checked whole, only the fields named here are kept, and the
// page shows them as text only.

import { at } from "./base.js";
import { cleanText } from "./hostLayers.js";

export const FIEFS_VERSION = 1;
export const MAX_FIEFS = 2000;
export const MAX_AXIS = 2_000_000; // world units: beyond every map of the game. Not the picture's own frame, which a better picture may move
export const FIEF_KIND = "fief-member"; // the row of the filter panel, and the icon
export const PICTURE_NAME = /^[0-9a-f]{32}\.webp$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// `mapKeys`: the maps this page or service has. Returns { list: { v, map, sietch, fiefs } } or { reason }, a fixed word that repeats nothing from the file.
export function readFiefs(raw, mapKeys) {
  const no = (reason) => ({ reason });
  if (!isObject(raw) || raw.v !== FIEFS_VERSION) return no("version");
  if (!mapKeys.includes(raw.map)) return no("map");
  let sietch = null;
  if (raw.sietch !== undefined && raw.sietch !== null) {
    sietch = typeof raw.sietch === "string" ? cleanText(raw.sietch) : "";
    if (!sietch) return no("sietch"); // a name that cannot be read must not turn into "every sietch"
  }
  if (!Array.isArray(raw.fiefs)) return no("fiefs");
  if (raw.fiefs.length > MAX_FIEFS) return no("too-many");
  const fiefs = [];
  const ids = new Set();
  for (const f of raw.fiefs) {
    if (!isObject(f)) return no("fief");
    if (typeof f.id !== "string" || !ID.test(f.id)) return no("id");
    if (ids.has(f.id)) return no("repeated-id");
    ids.add(f.id);
    if (typeof f.name !== "string") return no("name");
    if (f.member !== undefined && typeof f.member !== "string") return no("member");
    const { x, y } = f;
    if (![x, y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_AXIS)) return no("position");
    if (f.picture !== undefined && (typeof f.picture !== "string" || !PICTURE_NAME.test(f.picture))) return no("picture");
    const member = cleanText(f.member ?? "");
    fiefs.push({ id: f.id, name: cleanText(f.name) || "Unnamed sub-fief", ...(member ? { member } : {}), x, y, ...(f.picture ? { picture: f.picture } : {}) });
  }
  return { list: { v: FIEFS_VERSION, map: raw.map, ...(sietch ? { sietch } : {}), fiefs } };
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Do these sub-fiefs belong on what is shown: this map, and the sietch of this name? A sietch whose name is not known (null) gets none.
export const fiefsBelong = (list, mapKey, sietchName) => Boolean(list) && list.map === mapKey && (!list.sietch || (typeof sietchName === "string" && same(list.sietch, sietchName)));

// One sub-fief as a place of the chart: the shape classifyStatic gives any other place, and the member and the picture.
export function fiefItem(f) {
  return {
    uid: `m:${f.id}`, kk: FIEF_KIND, sz: "", cs: "", ul: false, group: "fief", kindLabel: "Member sub-fief", live: false, cat: "fief",
    title: f.name, kind: "Sub-fief", x: f.x, y: f.y, z: 0, sector: null, subtype: "", sub: "", confidence: "", name: f.name, step: 0, spent: false,
    member: f.member || "", picture: f.picture || "",
    hay: `${f.name} ${f.member || ""} member sub-fief subfief fief base`.toLowerCase(),
    raw: {}
  };
}
export const picturePath = (item) => (PICTURE_NAME.test(item?.picture || "") ? at(`/api/map/fiefs/${item.picture}`) : null);

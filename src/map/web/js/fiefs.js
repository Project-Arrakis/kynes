// fiefs.js -- the operator's list of members' sub-fiefs (#449, KYNES_FIEFS_DIR): what is accepted, and what the page makes of it. Pure: no DOM, no
// network. The service reads the file with the same function, so both refuse the same things.
//
// The words in the list were written by members of a community: untrusted input. It is checked whole, only the fields named here are kept, and the
// page shows them as text only.
//
// Two versions are read (#475). Version 1 is the list of one map, and of one sietch or all of them. In version 2 each sub-fief names its own map, and may
// name its sietch and the character that holds it.

import { at } from "./base.js";
import { cleanText } from "./hostLayers.js";

// Each step runs, whatever happened to the one before (#503): one that fails must not keep a member's name on the page.
export function eachOf(...steps) { for (const step of steps) { try { step(); } catch (error) { console.error(error); } } }

export const MAX_FIEFS = 2000;
export const MAX_AXIS = 2_000_000; // world units: beyond every map of the game. Not the picture's own frame, which a better picture may move
export const FIEF_KIND = "fief-member"; // the row of the filter panel, and the icon
export const FIEF_MAPS = ["HaggaBasin", "PolarCap"]; // where a register takes them (#482)
export const PICTURE_NAME = /^[0-9a-f]{32}\.webp$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAP_NAME = /^[A-Za-z]{1,40}$/;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// The name of a sietch, null when none is named (every sietch), or "" for one that cannot be read: it must not turn into "every sietch".
const readSietch = (v) => (v === undefined || v === null ? null : typeof v === "string" ? cleanText(v) : "");

// `mapKeys`: the maps this page or service has. Returns { list, skipped } or { reason }, a fixed word that repeats nothing from the file.
// `list` is { v: 1, map, sietch, fiefs } or { v: 2, fiefs }, each of its sub-fiefs then with its own map and sietch. `skipped` is how many sub-fiefs of a
// version 2 list were passed over, because they are for a map that is not here; they are checked like the others.
export function readFiefs(raw, mapKeys) {
  const no = (reason) => ({ reason });
  if (!isObject(raw) || (raw.v !== 1 && raw.v !== 2)) return no("version");
  const each = raw.v === 2; // the map and the sietch are said by each sub-fief, not by the list
  if (each ? !mapKeys.length : !mapKeys.includes(raw.map)) return no("map"); // a page that has no maps yet must not take every sub-fief for one to pass over
  const sietch = each ? null : readSietch(raw.sietch);
  if (sietch === "") return no("sietch");
  if (!Array.isArray(raw.fiefs)) return no("fiefs");
  if (raw.fiefs.length > MAX_FIEFS) return no("too-many");
  const fiefs = [];
  let skipped = 0;
  const ids = new Set();
  for (const f of raw.fiefs) {
    if (!isObject(f)) return no("fief");
    if (typeof f.id !== "string" || !ID.test(f.id)) return no("id");
    if (ids.has(f.id)) return no("repeated-id");
    ids.add(f.id);
    if (each && (typeof f.map !== "string" || !MAP_NAME.test(f.map))) return no("map");
    const own = each ? readSietch(f.sietch) : null;
    if (own === "") return no("sietch");
    if (typeof f.name !== "string") return no("name");
    if (f.member !== undefined && typeof f.member !== "string") return no("member");
    if (each && f.character !== undefined && typeof f.character !== "string") return no("character");
    const { x, y } = f;
    if (![x, y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_AXIS)) return no("position");
    if (f.picture !== undefined && (typeof f.picture !== "string" || !PICTURE_NAME.test(f.picture))) return no("picture");
    if (each && !mapKeys.includes(f.map)) { skipped += 1; continue; }
    const member = cleanText(f.member ?? "");
    const character = each ? cleanText(f.character ?? "") : "";
    fiefs.push({
      id: f.id, ...(each ? { map: f.map } : {}), ...(own ? { sietch: own } : {}), name: cleanText(f.name) || "Unnamed sub-fief",
      ...(member ? { member } : {}), ...(character ? { character } : {}), x, y, ...(f.picture ? { picture: f.picture } : {})
    });
  }
  return { list: each ? { v: 2, fiefs } : { v: 1, map: raw.map, ...(sietch ? { sietch } : {}), fiefs }, skipped };
}

export const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Does this belong on what is shown: this map, and the sietch of this name? `of` is what says the map and the sietch: a version 1 list, or one sub-fief of
// version 2. A sietch whose name is not known (null) gets only what names no sietch.
export const fiefsBelong = (of, mapKey, sietchName) => Boolean(of) && of.map === mapKey && (!of.sietch || (typeof sietchName === "string" && sameName(of.sietch, sietchName)));

// Those of `places` (one for each sub-fief of the list, in its order) that belong on what is shown.
export const placesHere = (list, places, mapKey, sietchName) => places.filter((_, i) => fiefsBelong(list.v === 1 ? list : list.fiefs[i], mapKey, sietchName));

// One sub-fief as a place of the chart: the shape classifyStatic gives any other place, and the member, the character and the picture.
export function fiefItem(f) {
  return {
    uid: `m:${f.id}`, kk: FIEF_KIND, sz: "", cs: "", ul: false, group: "fief", kindLabel: "Member sub-fief", live: false, cat: "fief",
    title: f.name, kind: "Sub-fief", x: f.x, y: f.y, z: 0, sector: null, subtype: "", sub: "", confidence: "", name: f.name, step: 0, spent: false,
    member: f.member || "", ...(f.character ? { character: f.character } : {}), picture: f.picture || "",
    hay: `${f.name} ${f.member || ""}${f.character ? ` ${f.character}` : ""} member sub-fief subfief fief base`.toLowerCase(),
    raw: {}
  };
}
// Whose it is, in words: "Example Pilot (example-one)", the one of the two that is known, or "".
export const fiefOwner = ({ character, member }) => (character && member ? `${character} (${member})` : character || member || "");
// What a member does when a session has ended or a sign-in was refused. A new token comes only from the site around the map, when that opens the map for somebody who is
// signed in there. In this order, as a map that is opened signed out deletes what was entered (#503). The panel says the same (fiefRegister.js).
export const OPEN_AGAIN = "Make sure you're signed in on the website this map belongs to, then open the map again.";
// What the filter panel says under the row of the members' sub-fiefs on a page with a register, while there are none to show (#501). They are for signed-in members.
export const FIEF_NOTES = Object.freeze({
  loading: "Loading…",
  out: "To see members' sub-fiefs, sign in on the website this map belongs to.",
  refused: `You couldn't be signed in, so members' sub-fiefs are hidden. Wait a minute. ${OPEN_AGAIN}`,
  ended: `Your session has ended, so members' sub-fiefs are hidden. ${OPEN_AGAIN}`,
  blocked: "You can't see members' sub-fiefs. If you think this is a mistake, contact an admin.",
  down: "Members' sub-fiefs can't be loaded right now."
});
export const picturePath = (item) => (PICTURE_NAME.test(item?.picture || "") ? at(`/api/map/fiefs/${item.picture}`) : null);

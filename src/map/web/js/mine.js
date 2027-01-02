// mine.js -- the signed-in player's places as /api/map/owned sends them: which each one is, and on which copy of a map it stands. No DOM.
// A private list: it is drawn and said, never stored, searched, logged or written into a link.

import { OWN_CLAIM, SHARED_KIND } from "./icons.js";
import { FIEF_KIND } from "./fiefs.js";

const BASE_WORDS = Object.freeze({ owner: "Your base", "co-owner": "Your base (co-owner)", shared: "Shared with you" });
export const VEHICLE_WORDS = "Your vehicle";
export const TRUNCATED_WORDS = "Not all of your places are shown: there are more than 200 bases or vehicles.";
export const MINE_ORDER = Object.freeze([...Object.values(BASE_WORDS), VEHICLE_WORDS]);

// A Console or service that says nothing of access sends owned things only. An access this page does not know is never taken for the player's own.
const accessOf = (p) => (p.access === undefined ? "owner" : Object.hasOwn(BASE_WORDS, p.access) ? p.access : null);
export function mineWords(p) {
  const access = accessOf(p);
  if (!access || (p.kind === "vehicle" && access !== "owner")) return null; // a vehicle is only ever the player's own
  return p.kind === "vehicle" ? VEHICLE_WORDS : BASE_WORDS[access];
}

// #337: `partition_id` is the copy of the map the thing stands on, null when it stands on none or it is not known, missing from an older Console.
// `partition` is the copy shown (null: the page does not know its number) and `count` how many copies the map has.
export function onCopy(p, { partition, count }) {
  if (p.partition_id === undefined) return true;
  if (Number.isInteger(p.partition_id) && Number.isInteger(partition)) return p.partition_id === partition;
  return count < 2;
}

// The mark of the player's own and co-owned bases: the claim plate, with its pip where members' sub-fiefs are on the map too.
export const ownKind = (fiefsOnMap) => (fiefsOnMap ? OWN_CLAIM : FIEF_KIND);

// The places to draw on the map and copy shown, as things the chart can pick. Shared bases first, so that the player's own lie on top of them.
export function minePlaces(points, mapKey, copy) {
  const places = [];
  for (const p of points || []) {
    const words = mineWords(p);
    if (!words || p.map !== mapKey || !onCopy(p, copy)) continue;
    const shape = p.kind === "vehicle" ? "vehicle" : accessOf(p) === "shared" ? "shared" : "base";
    places.push({ uid: `o:${p.kind}:${p.id}`, mine: true, shape, cat: "mine", kk: shape === "shared" ? SHARED_KIND : `mine-${shape}`, kind: words, kindLabel: words, name: p.name || "", title: p.name || words, x: p.x, y: p.y, z: p.z });
  }
  return places.sort((a, b) => (b.shape === "shared") - (a.shape === "shared"));
}

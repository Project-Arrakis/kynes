// sietch.js -- which running instance (sietch) of a map the page shows, and how the page link names it (#213). Pure: no DOM.
//
// The server lists each map's running instances in /api/map/config and in every snapshot: { key: "HaggaBasin-37", partition: 37, name, default }.
// The name is the sietch name the Console reports (or "Hagga Basin 2" when it has none). The page shows one instance at a time.

import { MAP_HAS_SHIPS, MAP_HAS_WORMS } from "./resources.js";
const INSTANCE_KEY = /^([A-Za-z]{1,20})-([1-9][0-9]{0,5})$/;

export function instancesOf(cfg, type) {
  const list = cfg?.instances?.[type];
  return Array.isArray(list) ? list.filter((i) => i && Number.isInteger(i.partition) && typeof i.name === "string") : [];
}

// #445: a listed copy that is stopped (`stopped`, only with host layers on) is offered only to a page that is framed for them.
export const offered = (list, framed) => (Array.isArray(list) ? list : []).filter((i) => framed || !i?.stopped);

// The map key a link carries: a type ("HaggaBasin") or an instance ("HaggaBasin-37"), as { type, partition } (partition null for a type), or null.
export function splitMapKey(raw) {
  if (typeof raw !== "string") return null;
  const m = INSTANCE_KEY.exec(raw);
  return m ? { type: m[1], partition: Number(m[2]) } : /^[A-Za-z]{1,20}$/.test(raw) ? { type: raw, partition: null } : null;
}

const defaultOf = (list) => list.find((i) => i.default) || list[0] || null;

// Where a page opened with `#map=<raw>` starts: { type, partition, notice }. The page names a partition to the server only when the link names a
// copy that runs AND the map has two or more copies; otherwise it asks by the type key exactly (the server's default copy), so a one-copy map's
// addresses are what they always were and a renumbered partition cannot break an open page (review H1). A copy that does not run opens the
// default with a notice.
export function resolveStart(cfg, raw) {
  const maps = Array.isArray(cfg?.maps) ? cfg.maps : [];
  const k = splitMapKey(raw);
  const type = k && maps.some((m) => m.key === k.type) ? k.type : maps[0]?.key;
  const list = instancesOf(cfg, type);
  if (!k || k.type !== type || k.partition === null || list.length === 0) return { type, partition: null, notice: "" };
  if (list.some((i) => i.partition === k.partition)) return { type, partition: list.length >= 2 ? k.partition : null, notice: "" };
  return { type, partition: null, notice: noticeFor(list) };
}

function noticeFor(list) {
  const def = defaultOf(list);
  return def ? `That sietch is not running now. Showing ${def.name}.` : "That sietch is not running now.";
}

// When the copy a page is pinned to leaves the list (it stopped, or the map has one copy left): go back to the type key, with a notice; else null.
// A copy still on the list but marked `running: false` (the default copy held while it is down, delta review N3) has not left it.
export function afterStop(list, instance) {
  if (!Number.isInteger(instance) || (Array.isArray(list) && list.some((i) => i.partition === instance))) return null;
  return { partition: null, notice: noticeFor(Array.isArray(list) ? list : []) };
}

// The server refused the copy a page is pinned to (a 400: it is not running, though a list read a few minutes ago still names it, #217): go back to the type
// key, the server's default copy, with the notice. `list` is the sietch list read again after the refusal.
export function afterRefused(list) {
  return { partition: null, notice: noticeFor(Array.isArray(list) ? list : []) };
}

// The map key for the page link: the instance only where the map has a choice of two or more, so a map with one instance keeps a link that a
// restart (a new partition id) cannot break.
export function linkMapKey(cfg, type, partition) {
  return partition !== null && partition !== undefined && instancesOf(cfg, type).length >= 2 ? `${type}-${partition}` : type;
}

// The key the page asks the server for: the instance when one is chosen, else the type (the server's default).
export const apiMapKey = (type, partition) => (Number.isInteger(partition) ? `${type}-${partition}` : type);

export function sietchLabel(cfg, type, partition) {
  return instancesOf(cfg, type).find((i) => i.partition === partition)?.name || "";
}

export function defaultPartition(cfg, type) {
  return defaultOf(instancesOf(cfg, type))?.partition ?? null;
}

// What an entry is called: the map and the sietch. A copy with no name of its own is named after its map ("Hagga Basin 2"), so the map is not
// said twice.
export function entryName(map, sietch) {
  return { map: sietch.startsWith(`${map.label} `) ? "" : map.label, sietch };
}
const shownName = (c) => Object.values(entryName(c.map, c.sietch)).filter(Boolean).join(" ");

// The entries of the one Map list (#330): one per running copy of a map, flat and A to Z by the name shown, case ignored, numbers as numbers (as
// the reference map lists them). A map with one copy (or none known) is one entry, with its name only and no partition, so its link stays the
// map type. listOf(key) is the map's copies as the page knows them.
export function mapChoices(maps, listOf) {
  return maps.flatMap((map) => {
    const list = listOf(map.key) || [];
    if (list.length < 2) return [{ key: map.key, partition: null, map, sietch: "", running: true, default: true }];
    return list.map((i) => ({ key: map.key, partition: i.partition, map, sietch: i.name, running: i.running !== false, default: Boolean(i.default) }));
  }).sort((a, b) => shownName(a).localeCompare(shownName(b), "en", { numeric: true, sensitivity: "base" }));
}

// The words the panel shows on a map with two or more running sietches while the feed does not tag its objects (#213).
export const NOT_PER_SIETCH = "Live spice fields, ship crashes and roaming worms are not available per sietch yet: it is not yet known which sietch they are in.";
export const RESOURCES_NOT_PER_SIETCH = "Live resource state is not available per sietch yet: the places are shown, without which nodes are spent.";
// The operator's interim rule (2026-12-24): on a map with two or more copies, what the feed reports is shown on the default copy only, noted so.
// #240: the feed is connected but no snapshot has been accepted for a minute, so its fields and ships are withdrawn: say that, not nothing.
export const FEED_STALE = "Live fields and ships are paused: waiting for fresh data from the feed.";
export const MAY_BE_OTHER_SIETCH = "Live spice, ships, worms and harvest status may be from a different sietch.";
// A map with no ships and no sandworms (the Polar Sink, #412) has no layer from the feed, so only the harvest state can be another sietch's.
const HARVEST_MAY_BE_OTHER = "Live harvest status may be from a different sietch.";

const nameOf = (list, pt) => list.find((i) => i.partition === pt)?.name || "";

// The one-time line a page shows when the copy it shows is on the list but not running (the held default copy), or a map-type view's copy
// is missing from a list that has copies; "" otherwise. An empty list (the stream is down, nothing known) is never "not running" (delta review N2).
export function heldNotice(list, instance, shown) {
  if (!Array.isArray(list) || list.length === 0) return "";
  const cur = Number.isInteger(instance) ? instance : shown;
  if (!Number.isInteger(cur)) return "";
  const e = list.find((i) => i.partition === cur);
  if (e ? e.running === false : instance === null || instance === undefined) return "This sietch is not running now. Its live layers are empty until it is back.";
  return "";
}

// A map-type view whose shown copy changed (the held default gave way after its grace time, or the default came back): one line, so the world
// never changes silently under the same link (review M3); "" when nothing changed or the view names its copy.
export function defaultMovedNotice(list, instance, before, now) {
  if (Number.isInteger(instance) || !Number.isInteger(before) || !Number.isInteger(now) || before === now || !Array.isArray(list)) return "";
  const name = nameOf(list, now);
  if (!name) return "";
  const old = nameOf(list, before);
  const gone = !old || list.find((i) => i.partition === before)?.running === false;
  return gone ? `Now showing ${name}: ${old || "the sietch shown before"} is not running.` : `Now showing ${name}.`;
}

// The lines under the Live layers and Resources groups (#213 and the operator's rule of 2026-12-24): on a map with two or more copies, the default
// copy shows the feed's layers with one line that they may be from a different sietch; another copy says they are not available per sietch. null: no line.
// `feedTagged`: the feed names the copy shown (#335), so its layers are this copy's own. A live resource list says nothing about them: it is read
// by another request (review of #336).
// `logQuiet`: a Deep Desert copy whose game log has sent nothing: one more line (`log`, present only then).
export const LOG_QUIET = "No worm breaches or storm warnings have come from this Deep Desert yet: the feed may not be reading its log.";
export function feedNotes({ mapKey = "", logQuiet = false, feedTagged = false, untaggedHere = true, multi = false, resourcesHere = null, feedLayers = false, feedStale = false } = {}) {
  // the one line stands under Live layers when either the layers or the harvest state may be another sietch's, and is never said twice
  const layersMayDiffer = feedLayers && multi === true && !feedTagged;
  const mayDiffer = untaggedHere !== false && (layersMayDiffer || resourcesHere === "from-one-sietch");
  const hidden = feedLayers && !feedTagged && untaggedHere === false;
  const feedless = MAP_HAS_SHIPS[mapKey] === false && MAP_HAS_WORMS[mapKey] === false;
  const differ = feedless ? HARVEST_MAY_BE_OTHER : MAY_BE_OTHER_SIETCH;
  const live = feedless ? null : hidden ? NOT_PER_SIETCH : feedLayers && feedStale === true ? FEED_STALE : mayDiffer ? MAY_BE_OTHER_SIETCH : null;
  const resources = resourcesHere === "not-per-sietch" ? RESOURCES_NOT_PER_SIETCH : resourcesHere === "from-one-sietch" && live !== differ ? differ : null;
  return logQuiet ? { live, resources, log: LOG_QUIET } : { live, resources };
}

// The status line after a pick (#330): the sietch and map picked, only while that is still what is shown (a quicker later pick takes over).
export function shownWords({ key, partition, name, label }, { mapKey, instance }) {
  return name && mapKey === key && instance === partition ? `Showing ${name}, ${label}` : "";
}

// Does a focus loss in the sietch list mean the list is left (#230)? Only when focus moved to something outside the sietch box. A loss with no new target is
// not that: a browser that does not give a tapped button focus (iOS Safari among them) reports exactly that as a tap starts, and closing then would hide the entry
// before the tap reaches it. A tap outside the box and Escape close the list by their own handlers.
export const focusLeavesSietch = (box, related) => related != null && !box.contains(related);

// #517: after a map's server restarts the Console's position source for it is there but not ready for some minutes (up to about 30), so the map
// has no live worms or sandstorms from it and would read as if there were none. What is paused, and the words for it. Only for what is not on the
// map (the feed's own worms may be), never on a map without worms, and not while the whole stream is down (the status says that).
export const PAUSE_USUAL_MS = 30 * 60_000; // past this the words name no time: a position source that cannot be read may stay away for hours
export function pausedLive({ mapKey = "", connected = false, upstream = false, sources = [], live = [], switchedOff = new Set(), kinds = null, long = false } = {}) {
  const none = { worms: false, storms: false, words: "" };
  if (!connected || !upstream || MAP_HAS_WORMS[mapKey] === false || mapKey === "Overmap") return none;
  if (!Array.isArray(sources) || !sources.length || !sources.every((s) => s?.ready === false)) return none;
  const published = (kind, dynamic) => !switchedOff.has(dynamic) && (!Array.isArray(kinds) || kinds.includes(kind));
  const worms = published("worm", "worms") && !live.some((o) => o.cat === "worm");
  const storms = published("storm", "storms") && !live.some((o) => o.cat === "storm" || o.cat === "coriolis");
  if (!worms && !storms) return none;
  const what = worms && storms ? "worms and sandstorms" : worms ? "worms" : "sandstorms";
  return { worms, storms, words: `Live ${what} are paused, which usually follows a restart of this map's server. They come back by themselves${long ? "" : ", usually within 30 minutes"}.` };
}

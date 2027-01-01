// filters.js -- the logic of the left panel: the tree and its counts, the group switches, the search ranking, what the
// page link carries, and what the browser remembers per map. Pure: no DOM, no network; storage is passed in.
//
// The state is small on purpose: `off` is the set of kind keys that are switched off (everything else is on, so a kind
// that appears later shows up), and `opts` the display options. Nothing personal is in either, so both may travel in the
// page link.

import { MAP_HAS_SHIPS, MAP_HAS_WORMS, MAP_RESOURCES, resourceName, resourceTip } from "./resources.js";
import { stormWords } from "./stormZones.js";
import { DYNAMICS, dynamicOfCat } from "./dynamics.js";
import { BETA_HIDDEN, CANONICAL, CAVE_SIZES, CAVE_SIZE_KEYS, canonicalFor, DEFAULT_OFF, EMPTY_WORDS, GROUPS, INACTIVE_ROW, KIND_KEY, LIVE_LAYERS, SIZE_LABEL, SPICE_SIZES, STATE_ONLY, spiceSizeKey, CHART_KEYS } from "./kinds.js";
import { ultraLootNote } from "./kinds.js";
import { rowCounts } from "./hazards.js";
import { FIEF_KIND } from "./fiefs.js";

export const OPT_DEFAULTS = Object.freeze({ grid: true, trails: true, rings: true, labels: false, iceShelf: true, picture: true, hover: false, stormArea: true, lightning: false, counts: false });
export const OPT_KEYS = Object.freeze(Object.keys(OPT_DEFAULTS));
export const GROUP_KEYS = Object.freeze([...GROUPS.map((g) => g.key), "live", "creatures", "weather", "ships", "display", "sets"]);

const MAX_KINDS = 200;
const alpha = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" });

export const defaultState = () => ({ off: new Set(DEFAULT_OFF), opts: { ...OPT_DEFAULTS } });

// The kind keys that switch an item off: the size row of a spice field (`sz`) and its own kind (`kk`; the spice state kinds of an older link filter nothing).
export const offKeys = (item, off) => [item.sz, item.cs, item.kk && !STATE_ONLY.has(item.kk) ? item.kk : ""].filter((k) => k && off.has(k));

// ---- the tree -------------------------------------------------------------------------------------------------
// items: the static places; live: the live objects (any array of items). Returns the live layers and the category groups.
// `areas`: the map's hazard areas (#460), or null. `fiefNote`: why no member's sub-fief is shown (#501): their row is there then, and says it.
export function buildTree({ items = [], pending = [], live = [], off = new Set(), mapKey = null, switchedOff = new Set(), covered = null, areas = null, fiefNote = "" }) {
  const rows = new Map(); // key -> row
  const groups = new Map(GROUPS.map((g) => [g.key, { ...g, rows: new Map() }]));
  const addRow = (groupKey, key, label, sample) => {
    const g = groups.get(groupKey);
    let r = g.rows.get(key);
    if (!r) { r = { key, label, group: groupKey, n: 0, v: 0, sp: 0, sample: null }; if (key === INACTIVE_ROW[0]) { r.option = true; r.tip = "Spice fields that are not blooming, drawn like the others. Each follows its size row above. Off to start with."; } if (CAVE_SIZE_KEYS.has(key)) { r.option = true; r.tip = `Show or hide the caves of this size.${key === "cave-large" ? " Large caves (the game's size class) are drawn with a larger picture." : ""} The size is the game's exploration marker class for the cave, matched to the place by name. A cave with no size is always shown.`; } if (groupKey === "resource") r.tip = resourceTip(key.replace(/^res-/, "")); g.rows.set(key, r); rows.set(key, r); }
    if (sample && !r.sample) r.sample = sample;
    return r;
  };
  for (const [groupKey, list] of Object.entries(mapKey ? canonicalFor(mapKey) : CANONICAL)) for (const [key, label] of list) addRow(groupKey, key, label, null);
  for (const item of items) {
    if (!item.kk || BETA_HIDDEN.has(item.cat) || covered?.has(item.uid)) continue; // a covered field row: the live field counted below stands for it (#377)
    // a spice field is a count of its size row (the size rows of the Spice group), and of the Inactive fields box too when it is not blooming
    const sz = item.sz || (item.group === "spice" ? spiceSizeKey(item.sub) : "");
    const row = sz ? addRow(item.group, sz, SIZE_LABEL[sz] || item.kindLabel, item) : addRow(item.group, item.kk, item.kindLabel, item);
    row.n += 1;
    if (!offKeys(item, off).length) row.v += 1;
    if (item.spent) row.sp += 1;
    if (item.cs) {
      // a cave with a size is counted in its Caves row and, as an option, in its Cave size row (shown only when some cave has a size; not part of the group total)
      const opt = addRow("poi", item.cs, CAVE_SIZES.find(([k]) => k === item.cs)?.[1] || item.cs, null);
      opt.n += 1;
      if (!offKeys(item, off).length) opt.v += 1;
    }
    if (item.kk === INACTIVE_ROW[0]) {
      // the box counts an idle field as shown only when nothing hides it: its size row too, not just the box
      const box = addRow("spice", INACTIVE_ROW[0], INACTIVE_ROW[1], null);
      box.n += 1;
      if (!offKeys(item, off).length) box.v += 1;
    }
  }
  if (fiefNote) addRow("fief", FIEF_KIND, "Member sub-fief", null);
  // #346: kinds the server counted and the page does not hold yet: listed and counted like the rest, so the rows are right before the nodes are in
  for (const { item, n } of pending) {
    if (!item.kk || BETA_HIDDEN.has(item.cat)) continue;
    const row = addRow(item.group, item.kk, item.kindLabel, item);
    row.n += n;
    if (!offKeys(item, off).length) row.v += n;
    if (item.spent) row.sp += n;
  }
  // #460: a kind drawn as areas is counted as its areas, not as its dots
  if (areas) for (const [key, { n, label }] of rowCounts(areas)) Object.assign(addRow("hazard", key, label, null), { n, v: off.has(key) ? 0 : n, sp: 0 });
  // live rows: only what the beta publishes
  const liveRows = new Map();
  const polarStorm = stormWords(mapKey); // the Polar Sink calls its storm a blizzard
  const liveLayers = LIVE_LAYERS.map((layer) => ({ ...layer, rows: layer.rows.map((r0) => { const r = polarStorm && r0.key === "live-storm" ? { ...r0, label: polarStorm.plural, title: polarStorm.layerTip } : r0; const row = r.key === "live-ship" ? { ...r, n: 0, v: 0, landed: 0, falling: 0, waiting: 0 } : { ...r, n: 0, v: 0 }; liveRows.set(r.key, row); return row; }) }));
  for (const o of live) {
    if (switchedOff.has(dynamicOfCat(o.cat))) continue; // #208: a dynamic the deployment has switched off is counted nowhere
    if (o.cat === "worm") liveRows.get("live-worm").n += 1;
    else if (o.cat === "storm" || o.cat === "coriolis") liveRows.get("live-storm").n += 1;
    else if (o.cat === "ship") {
      // every ship is counted; the three states the feed names are counted apart (a state nobody knows is in the total only)
      const r = liveRows.get("live-ship");
      r.n += 1;
      if (o.st === "landed" || o.st === "falling" || o.st === "waiting") r[o.st] += 1;
    }
    else if (o.cat === "field" && o.st !== "post") {
      const r = o.sz === "res-flour" ? addRow("resource", "res-flour", resourceName("flour"), null) : addRow("spice", o.sz || "spice-large", SIZE_LABEL[o.sz] || SIZE_LABEL["spice-large"], null);
      r.n += 1;
      if (!offKeys(o, off).length) r.v += 1;
    }
  }
  for (const row of liveRows.values()) row.v = off.has(row.key) ? 0 : row.n;
  for (const d of DYNAMICS) if (d.row && switchedOff.has(d.key)) liveRows.get(d.row).switchedOff = true; // the row says so (liveCountText)
  const out = [];
  for (const g of groups.values()) {
    const list = [...g.rows.values()].sort((a, b) => (a.option ? 1 : 0) - (b.option ? 1 : 0) || alpha(a, b)); // an option box stays last
    // an always-listed group is dropped for a map that cannot have it (the Polar Sink has no spice)
    if (!list.length && (!g.always || (mapKey && canonicalFor(mapKey)[g.key]?.length === 0))) continue;
    const counted = list.filter((r) => !r.option);
    const n = counted.reduce((a, r) => a + r.n, 0);
    const v = counted.reduce((a, r) => a + r.v, 0);
    const sp = counted.reduce((a, r) => a + r.sp, 0);
    out.push({ key: g.key, label: g.label, color: g.color, rows: list, n, v, sp, emptyWords: g.key === "fief" && fiefNote ? "not shown" : EMPTY_WORDS[g.key] || "none", note: g.key === "fief" ? fiefNote : g.key === "poi" && items.some((i) => i.ul) ? ultraLootNote(items.some((i) => i.cs === "cave-large")) : "" });
  }
  return { groups: out, live: CHART_KEYS.has(mapKey) ? [] : liveLayers.filter((l) => (l.key !== "ships" || MAP_HAS_SHIPS[mapKey] !== false) && (l.key !== "creatures" || MAP_HAS_WORMS[mapKey] !== false)) }; // a chart has no live layers (#326)
}

// A live row this map cannot have (the Polar Sink has no ships and no sandworms, kynes#412) is not carried in what a browser saved.
export function dropAbsentLive(off, mapKey) {
  const next = new Set(off);
  if (MAP_HAS_SHIPS[mapKey] === false) next.delete("live-ship");
  if (MAP_HAS_WORMS[mapKey] === false) next.delete("live-worm");
  return next;
}

// Every kind key the panel lists (for Show all and Hide all).
export function allKinds(tree) {
  return [...tree.groups.flatMap((g) => g.rows.map((r) => r.key)), ...tree.live.flatMap((l) => l.rows.map((r) => r.key))];
}

// Are the ore, scrap and plant nodes of a map needed (#346)? Yes while a kind of them is on, or something else needs them (a search, an open card,
// a link to a place). `about` is the server's count of them; before it is in (null), the kinds the map's data can have stand in (flour sand is not a
// node). `only` is a short link's list of the kinds shown, while it is not resolved yet: `off` is not yet what the visitor will see then.
export function nodesWanted({ about, mapKey, off, only = null, needed = false }) {
  const kinds = about ? about.kinds.map((k) => k.item.kk) : (MAP_RESOURCES[mapKey] || []).filter((s) => s !== "flour").map((s) => `res-${s}`);
  return needed || kinds.some((kk) => (only ? only.has(kk) : !off.has(kk)));
}

// A link to a place (sel=), when places are in: the place if it is there; else the link is kept while the place may still come (the places or the
// nodes are not in) and given up when everything is in, so it does not keep the nodes wanted for the rest of the visit.
export function linkedPlace(sel, s) {
  const item = sel ? s.byUid.get(sel) || null : null;
  const whole = !(s.fiefsAwaited && String(sel).startsWith("m:")) && s.loadedStaticOnce && (!s.nodes || s.nodesTag === s.nodes.tag);
  return { item, sel: !sel || item || whole ? null : sel };
}

// What a count says. Zero never reads as "0 / 0": it says there is nothing, and "N of M shown" says what the second number is.
export function shownText(v, n, emptyWords = "none") {
  if (!n) return emptyWords;
  return v === n ? String(n) : `${v} of ${n} shown`;
}
// Resource nodes the server reports as spent: "N nodes, M spent". Empty when none is spent, so a map without that
// information (no feed) never shows it.
export function spentText(n, sp) {
  return sp > 0 ? `${n} node${n === 1 ? "" : "s"}, ${sp} spent` : "";
}
// What a live row's count and its tooltip say. The fallen-ship row says how many have crashed and how many are falling, and how many
// wait to crash when there are some, as the reference map does; "none right now" when there is none, like the Spice rows. The other
// live rows keep their plain number. The count is what the server reports, so switching the row off changes the tooltip only.
export function liveCountText(row) {
  if (row.switchedOff) return { count: "switched off here", title: "Switched off on this map by whoever runs it: nothing of it is drawn, counted or listed" }; // #208
  if (row.key !== "live-ship") return { count: String(row.n), title: row.n ? shownTitle(row.v, row.n) : "None reported right now" };
  if (!row.n) return { count: "none right now", title: "No fallen ship reported right now" };
  const waiting = row.waiting ? ` · ${row.waiting} waiting` : "";
  const off = row.v === 0 ? "; switched off" : "";
  return {
    count: `${row.landed} crashed · ${row.falling} falling${waiting}`,
    title: `${row.landed} crashed and ${row.falling} falling${row.waiting ? `, ${row.waiting} waiting to crash` : ""}, as the server reports them now${off}`
  };
}
export function shownTitle(v, n, emptyWords = "none") {
  if (!n) return emptyWords === "none" ? "None on this map right now" : `${emptyWords[0].toUpperCase()}${emptyWords.slice(1)}`;
  return v === n ? `All ${n} shown` : `${v} of ${n} shown; the rest are switched off`;
}

// The state of a group switch: "on", "off", or "mixed" (some of its kinds are off).
export function switchState(keys, off) {
  const n = keys.filter((k) => off.has(k)).length;
  return n === 0 ? "on" : n === keys.length ? "off" : "mixed";
}
// A click on a group switch: mixed or off turns every kind on, on turns every kind off.
export function toggleKeys(keys, off) {
  const next = new Set(off);
  const turnOn = switchState(keys, off) !== "on";
  for (const k of keys) { if (turnOn) next.delete(k); else next.add(k); }
  return next;
}
export function showAll(off, tree) { const next = new Set(off); for (const k of allKinds(tree)) next.delete(k); return next; }
export function hideAll(off, tree) { const next = new Set(off); for (const k of allKinds(tree)) next.add(k); return next; }
export function turnOn(off, key) { const next = new Set(off); next.delete(key); return next; }

// ---- the search -------------------------------------------------------------------------------------------------
// cands: [{ item, x, y }]. The places that match every word, those whose kind is on first and nearest first, the ones
// whose kind is off last (marked, and a click switches the kind on). At most `cap` rows come back, with the rest counted.
export function rankResults({ cands, ref, tokens, off, cap = 40 }) {
  const rows = [];
  for (const c of cands) {
    const item = c.item;
    if (BETA_HIDDEN.has(item.cat) || !item.kk) continue;
    if (tokens.length && !tokens.every((t) => item.hay.includes(t))) continue;
    rows.push({ item, x: c.x, y: c.y, d: Math.hypot(c.x - ref.x, c.y - ref.y), on: !offKeys(item, off).length });
  }
  rows.sort((a, b) => (a.on === b.on ? a.d - b.d : a.on ? -1 : 1));
  return { rows: rows.slice(0, cap), total: rows.length, more: Math.max(0, rows.length - cap), offCount: rows.filter((r) => !r.on).length };
}

// Is an item drawn? Its kind is on, and it matches the words typed in the search box.
export function itemShown(item, off, tokens) {
  if (BETA_HIDDEN.has(item.cat)) return false;
  if (offKeys(item, off).length) return false;
  if (tokens.length && !tokens.every((t) => item.hay.includes(t))) return false;
  return true;
}

// ---- the page link --------------------------------------------------------------------------------------------------
// The link carries the filter state as the difference from the default view: `hide` (kinds that are off), `show` (kinds
// that are on although the default has them off) and `opt` (display options changed from their default, "nogrid" for a
// default-on option that is off, "hover" for a default-off one that is on). `f=d` says "the default view". Never anything
// about a person.
// The buried stations had a row of their own until #427; they share the Testing Station row now. A stored or linked "off" for the old row is dropped (the shared row's own
// switch decides), and a link that SHOWED the old row shows the shared one (see decodeFilters).
const RETIRED_STATION = "poi-buriedstation";
const validKeys = (list) => [...new Set(list.filter((k) => typeof k === "string" && KIND_KEY.test(k) && k !== RETIRED_STATION))].slice(0, MAX_KINDS);

// A long list of hidden kinds is the usual reason a link is too long to share. When the kinds on this map are known (`universe`: every kind of the panel) and
// naming the few that are SHOWN is shorter than naming the many that are hidden, the link carries `only=` (the shown kinds) instead of `hide=`/`show=`; the page
// reads it as "every kind of this map but these is off". Short lists keep the readable `hide=` form, and every older link still reads as it did.
export function encodeFilters(state, universe = null) {
  const hide = validKeys([...state.off].filter((k) => !DEFAULT_OFF.includes(k))).sort();
  const show = DEFAULT_OFF.filter((k) => !state.off.has(k)).sort();
  const opt = OPT_KEYS.filter((k) => Boolean(state.opts[k]) !== OPT_DEFAULTS[k]).map((k) => (OPT_DEFAULTS[k] ? `no${k.toLowerCase()}` : k.toLowerCase()));
  const params = {};
  if (!hide.length && !show.length && !opt.length) { params.f = "d"; return params; }
  params.f = "c";
  const longForm = [hide.join(","), show.join(",")].filter(Boolean).join(",");
  const only = Array.isArray(universe) ? validKeys(universe.filter((k) => !state.off.has(k))).sort() : null;
  // `only` is for a link that hides the most of a map; it must also carry every hidden kind the page does not list, so it is used only when nothing hidden is unknown to it
  const known = new Set(universe || []);
  if (only && hide.every((k) => known.has(k)) && only.join(",").length + 6 < longForm.length - 24) params.only = only.length ? only.join(",") : "-";
  else { if (hide.length) params.hide = hide.join(","); if (show.length) params.show = show.join(","); }
  if (opt.length) params.opt = opt.join(",");
  return params;
}

// An older link may name the retired spice state kinds in `only=`. They no longer have rows: a link that showed blooming (or idle) fields shows every size of
// them now, so the size rows are named too. Without this the link names no size row and `offFromOnly` would hide every spice field.
function retiredToSizes(keys) {
  return keys.some((k) => k === "spice-active" || k === "spice-live" || k === INACTIVE_ROW[0]) ? [...keys, ...SPICE_SIZES.map((r) => r[0])] : keys;
}

// `get` reads one parameter (URLSearchParams#get). Returns null when the link carries no filter state.
export function decodeFilters(get) {
  const f = get("f");
  if (f !== "d" && f !== "c") return null;
  const state = defaultState();
  if (f === "d") return state;
  const split = (v) => (v ? String(v).slice(0, 4000).split(",") : []);
  const hide = validKeys(split(get("hide")));
  const show = new Set(validKeys(split(get("show"))));
  state.off = new Set([...DEFAULT_OFF.filter((k) => !show.has(k)), ...hide]);
  // `only`: the kinds that are on; the rest of the map's kinds are off once the page knows them (see offFromOnly). "-" says none is on.
  const only = get("only");
  // a value with no valid kind in it (a mangled link) is ignored; only "-" means none
  if (only) { const keys = only === "-" ? [] : validKeys(split(only).map((k) => (k === RETIRED_STATION ? "poi-station" : k))); if (only === "-" || keys.length) state.only = new Set(retiredToSizes(keys)); }
  for (const token of split(get("opt"))) {
    const off = token.startsWith("no");
    const key = OPT_KEYS.find((k) => k.toLowerCase() === (off ? token.slice(2) : token));
    if (key) state.opts[key] = !off;
  }
  return state;
}

// ---- what the browser remembers, per map ----------------------------------------------------------------------------------
const REMEMBER = "kynes.filter.v1.";
const SETS = "kynes.sets.v1.";
const MAP_KEY = /^[A-Za-z0-9_-]{1,40}$/;
const read = (storage, key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
const write = (storage, key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };

function cleanOpts(opts) {
  const out = { ...OPT_DEFAULTS };
  if (opts && typeof opts === "object") for (const k of OPT_KEYS) if (typeof opts[k] === "boolean") out[k] = opts[k];
  return out;
}

export function loadRemembered(storage, mapKey) {
  if (!storage || !MAP_KEY.test(mapKey || "")) return null;
  const v = read(storage, REMEMBER + mapKey);
  if (!v || typeof v !== "object" || !Array.isArray(v.off)) return null;
  return { off: new Set(validKeys(v.off)), opts: cleanOpts(v.opts), open: Array.isArray(v.open) ? v.open.filter((k) => GROUP_KEYS.includes(k)) : null };
}
export function saveRemembered(storage, mapKey, state, open) {
  if (!storage || !MAP_KEY.test(mapKey || "")) return;
  write(storage, REMEMBER + mapKey, { off: validKeys([...state.off]), opts: state.opts, open: [...open].filter((k) => GROUP_KEYS.includes(k)) });
}

export function loadSets(storage, mapKey) {
  const empty = { list: [], def: null };
  if (!storage || !MAP_KEY.test(mapKey || "")) return empty;
  const v = read(storage, SETS + mapKey);
  if (!v || !Array.isArray(v.list)) return empty;
  const list = v.list.filter((s) => s && typeof s.name === "string" && s.name.trim() && Array.isArray(s.off)).slice(0, 12).map((s) => ({ name: s.name.trim().slice(0, 30), off: validKeys(s.off), opts: cleanOpts(s.opts) }));
  return { list, def: list.some((s) => s.name === v.def) ? v.def : null };
}
export function saveSets(storage, mapKey, sets) {
  if (!storage || !MAP_KEY.test(mapKey || "")) return;
  write(storage, SETS + mapKey, sets);
}
// Save the current state under a name (a name that exists is replaced; the newest twelve are kept).
export function withSet(sets, name, state) {
  const n = String(name || "").trim().slice(0, 30);
  if (!n) return sets;
  const list = sets.list.filter((s) => s.name !== n).concat({ name: n, off: validKeys([...state.off]), opts: cleanOpts(state.opts) }).slice(-12);
  return { list, def: sets.def };
}
export function withoutSet(sets, name) {
  const list = sets.list.filter((s) => s.name !== name);
  return { list, def: sets.def === name ? null : sets.def };
}
// The off set a link's `only=` stands for, once the kinds of the map are known: every kind but the ones named.
// The rule: a kind the page knows that the link does not name is off (the link lists what its sharer showed; the default-off kinds are on only when named).
export const offFromOnly = (only, universe) => new Set(universe.filter((k) => !only.has(k)));
// A visitor's switches while the link waits for the map's kinds: `base` is the off set the waiting page showed, `off` the one it shows now. A kind turned on joins the list, a kind turned off leaves it.
export function carryIntoOnly(only, base, off) {
  const next = new Set(only);
  for (const k of off) if (!base.has(k)) next.delete(k);
  for (const k of base) if (!off.has(k)) next.add(k);
  return next;
}
export function stateOfSet(set) { return { off: new Set(set.off), opts: cleanOpts(set.opts) }; }
// Copy one saved filter to other maps (#302): the same name on each chosen map, replacing a filter of that name there, the newest twelve kept as when saving.
// The source map, a key that is not a map key and a repeat are skipped; a name the source does not hold writes nothing. Returns the map keys written.
export function copySetToMaps(storage, fromKey, name, toKeys) {
  if (!storage || !MAP_KEY.test(fromKey || "")) return [];
  const source = loadSets(storage, fromKey).list.find((x) => x.name === name);
  if (!source) return [];
  const done = [];
  for (const key of toKeys || []) {
    if (key === fromKey || done.includes(key) || !MAP_KEY.test(key || "")) continue;
    saveSets(storage, key, withSet(loadSets(storage, key), source.name, stateOfSet(source)));
    done.push(key);
  }
  return done;
}

// Which state a map opens with: the link, else the map's default saved filter, else what the browser remembered, else the default view.
// The kinds that will be off when a map other than the open one is opened (#351): its default saved filter, else what was remembered, else the default view.
export const startOff = (storage, mapKey) => new Set(openingState({ link: null, sets: loadSets(storage, mapKey), remembered: loadRemembered(storage, mapKey) }).state.off);

export function openingState({ link, sets, remembered }) {
  if (link) return { state: link, from: "link" };
  const def = sets?.def && sets.list.find((s) => s.name === sets.def);
  if (def) return { state: stateOfSet(def), from: "default" };
  if (remembered) return { state: { off: remembered.off, opts: remembered.opts }, from: "remembered" };
  return { state: defaultState(), from: "default view" };
}

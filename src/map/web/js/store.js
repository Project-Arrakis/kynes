// store.js -- everything the page knows, and how it hears about changes.
// No DOM in here: the renderer and the panels read it and subscribe to it.

import { classifyStatic, classifyLive } from "./names.js";
import { sectorForWorldPoint, storedAxis } from "./place.js";
import { breachLook } from "./breach.js";
import { at } from "./base.js";
import { apiMapKey, defaultPartition, instancesOf, offered } from "./sietch.js";
import { dynamicOfCat, switchedOff } from "./dynamics.js";
import { createLivePoller } from "./live.js";
import { fiefItem, fiefsBelong, placesHere, readFiefs } from "./fiefs.js";

const HISTORY_KINDS = new Set(["worm", "storm", "coriolis", "breach"]);
const FRAME_MS = 5000;
export const LOAD_LIMIT_MS = 6000; // the longest a map is held back as "Loading" (#328): after it, what is in is shown and the rest arrives when it does
export const CACHE_MS = 600_000; // a map's places read no longer ago than this open at once, and are read again behind

// The nodes of a large map are tens of thousands (#346): they are read in slices with a breath between, so the page answers while they come in.
const SLICE = 4_000; // a slice is some tens of milliseconds on a slow phone; fewer, so fewer frames are drawn in between
async function classifyInSlices(rows, still) {
  if (rows.length <= SLICE) return rows.map(classifyStatic);
  const out = [];
  for (let i = 0; i < rows.length; i += SLICE) {
    await new Promise((ok) => setTimeout(ok, 0));
    if (!still()) return null;
    for (const row of rows.slice(i, i + SLICE)) out.push(classifyStatic(row));
  }
  return out;
}
const copyOf = (body) => (Number.isInteger(body.instance) ? body.instance : null); // the copy an answer is of (null: not said)
// What the server says of the nodes it left out: how many of each kind there are, classified like a row, for the filter list.
const readNodes = (about) => (about && Array.isArray(about.kinds) ? { count: about.count, tag: about.tag, kinds: about.kinds.map(({ n, ...row }) => ({ item: classifyStatic({ ...row, id: "0", x: 0, y: 0 }), n })) } : null);
const SAME_FIELD = 500; // map units (5 m): a live field and a field row this close are one field; two fields are never this close (#377)
const ROW_CATS = new Set(["spice", "spice_active", "flour"]);
const noNodes = () => ({ baseItems: [], nodes: null, nodeItems: [], nodesTag: null, nodesLoading: false });

// A storm's position arrives once per poll (about every 7 s), not 2 times a second like a worm's. Between two polls the page carries it along the way it was
// going, at the speed measured from its last two positions, instead of letting it stand still and lurch (#85). Guards: the two positions must be 1 to 60 s
// apart and give a believable speed, and the way it moved must agree with the Console's heading when there is one; a jump too big to be travel is a snap.
export const STORM_MOTION = Object.freeze({
  MIN_GAP_MS: 1_000, MAX_GAP_MS: 60_000, // the two positions this far apart give a speed; outside that it is not measured
  MAX_SPEED_UU_S: 15_000, // three times the usual storm speed (5000 uu/s): a faster move is a jump, not travel
  HEADING_TOLERANCE_DEG: 60, // the move must point within this of the reported heading, when there is one
  SNAP_UU: 150_000, // a new position this far from where the storm is drawn is a jump: it is shown there at once
  BLEND_MS: 2_000, // the drawn position moves onto the carried line over this long, so a late or early poll shows no kink
  REACH: 2.5, MIN_REACH_MS: 5_000, MAX_REACH_MS: 30_000 // carried at most this many gaps (within these bounds) past the last position, then held
});

const FIEFS_MS = 300_000; // how often the members' sub-fiefs are asked for again (#449)
const OWN_FIEF_MS = 900_000; // the longest a member's own change is shown while the list says otherwise (#479)
const CATCH_UP_MS = [2_000, 35_000, 60_000]; // after such a change the list is asked for sooner: a service looks at its file every 30 seconds

// `fiefs`: whether this service has a list of members' sub-fiefs (#449). `readFiefList`: on a page with a register, how it is read (#501): gets the tag of the list
// that is here, and resolves to { list, etag } or { notModified }. Then the page never asks the open address, and it says itself when to read (loadFiefs).
// `liveMs`: null to hold the live stream, or how often (ms) to ask for the shared live picture instead (#384, live.js).
export function createStore({ fetchImpl = (...a) => fetch(...a), EventSourceImpl = globalThis.EventSource, now = () => Date.now(), liveMs = null, fiefs = false, readFiefList = null, isHidden = () => false, timers = undefined, framed = () => Boolean(globalThis.window) && globalThis.window.parent !== globalThis.window } = {}) {
  const handlers = new Map();
  const on = (name, fn) => { (handlers.get(name) || handlers.set(name, new Set()).get(name)).add(fn); return () => handlers.get(name).delete(fn); };
  const emit = (name, arg) => { for (const fn of handlers.get(name) || []) fn(arg); };

  const s = {
    config: null, mapKey: null, mapDef: null,
    // #213: the instance (sietch) asked for (its partition, or null for the map's default), the one the server shows, the map's running
    // instances as the last snapshot listed them, whether objects of no known instance are shown here, and the data's word on resources.
    instance: null, shown: null, instances: null, historyOf: null, untaggedHere: true, resourcesHere: null,
    sources: [], upstreamLive: false, // #517: the Console's own sources of the copy shown (whether each is ready), and whether its stream is connected
    items: [], byUid: new Map(),
    // #377: covered is row uid -> the live field that stands for it; coverSig says which rows, liveAt which live fields it was worked out from
    covered: new Map(), coverSig: "", liveAt: "",
    moves: 0, // #382: how many rows have been moved; what is cached by position (the chart's groups, the sector tally) is keyed on it
    live: new Map(), // id -> { ...classifyLive, x, y, z, px, py, t0 }
    frames: [], seed: null, nextCycleAt: null, stale: false, resources: null, resourcesOmitted: 0,
    status: { connected: false, reason: "connecting", objects: 0 },
    followTrails: new Map(), // id -> [[t,x,y]] for kinds history does not keep
    etag: null, es: null, poll: null, framer: null, gen: 0, loadedStaticOnce: false, noStatic: false,
    ready: false, snapSeen: false, quietOnce: false, // whether the map may be shown (#328); whether the live stream has said anything; no eruptions for what changed while a map was closed
    // #346: the places are read without the ore, scrap and plant nodes; `nodes` is what the server says of them (null: the rows are complete),
    // `nodeItems` the ones read, `nodesLoading` whether some are on their way and none are on the screen
    ...noNodes(),
    fiefs: null, fiefItems: [], fiefsAwaited: fiefs // #449: the list as read, the ones of the map and sietch shown, and whether the first read is still out
  };
  const cache = new Map(); // map or sietch key -> the places last read for it: { at, etag, items, byUid, ... }
  let readyTimer = null;
  let copyGen = 0; // grows when the copy a map-type view shows changes: answers asked for the old one are not used
  let wantsNodes = () => true; // main.js says when nothing on the page needs the nodes (#346)
  const setWantsNodes = (fn) => { wantsNodes = fn; };
  let nodesAsked = null; // the nodes read in flight: one at a time for one map and copy
  let early = null; // the nodes asked for beside the places, when a map is opened: { gen, p }

  // #328: a map is shown when its places and its live objects are both in; a source that failed is not waited for.
  function setReady() {
    if (s.ready) return;
    s.ready = true;
    clearTimeout(readyTimer);
    emit("ready", s);
  }
  const checkReady = () => { if ((s.loadedStaticOnce || s.noStatic) && s.snapSeen) setReady(); };

  async function getJson(url, headers, cache = "no-store") {
    // #471: a request that failed or timed out is marked, so the start can tell it from an answer that cannot be read and from a fault of our own
    const unanswered = (e) => { if (e.name !== "SyntaxError") e.unanswered = true; throw e; };
    const response = await fetchImpl(url, { headers, cache }).catch(unanswered);
    if (response.status === 304) return { notModified: true };
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    return { body: await response.json().catch(unanswered), etag: response.headers.get("etag") };
  }

  // #445: stopped copies are offered only to a page framed for host layers; any other page never sees them.
  const offersStopped = () => s.config?.hostLayers === true && framed();

  let configTag = null; // #460: a config with hazard areas is large and has a tag: an unchanged one is not sent again
  async function loadConfig() {
    // "no-cache": the browser may keep it and asks the server each time, so another load of the page does not download unchanged areas again. The
    // answer holds nothing of one visitor's; without areas the server says "no-store" and nothing is kept.
    const r = await getJson(at("/api/map/config"), configTag && s.config ? { "if-none-match": configTag } : undefined, "no-cache");
    if (r.notModified) return s.config;
    configTag = r.etag || null;
    s.config = r.body;
    if (s.config.instances) s.config.instances = Object.fromEntries(Object.entries(s.config.instances).map(([k, list]) => [k, offered(list, offersStopped())]));
    // #345: the open map takes what was just read, so its picture changes together with the layout the Map list says
    const def = s.mapKey ? s.config.maps?.find((m) => m.key === s.mapKey) : null;
    if (def) s.mapDef = def;
    return s.config;
  }

  // The places a server answer holds, ready to be shown: now, or the next time their map is opened (#328).
  function readPlaces(body, etag) {
    const resources = body.resources === "live" || body.resources === "stale" ? body.resources : null; // where ore, scrap and plants come from: the live feed, or null for the Console's own markers
    return {
      at: now(), etag, resources,
      items: body.rows.map(classifyStatic), nodes: readNodes(body.nodes),
      seed: body.seed || null, nextCycleAt: body.nextCycleAt || null, stale: Boolean(body.stale),
      resourcesOmitted: resources && Number.isInteger(body.resourcesOmitted) && body.resourcesOmitted > 0 ? body.resourcesOmitted : 0, // nodes the feed left out for its size cap (plants first)
      resourcesHere: ["not-per-sietch", "from-one-sietch"].includes(body.resourcesHere) ? body.resourcesHere : null,
      placesOf: copyOf(body) // the copy these places are of
    };
  }

  // #377, for a selection: the row a live field stands for, and what shows the place a uid names now (a covered row's live field; null when it is gone)
  const rowOf = (uid) => { for (const [row, live] of s.covered) if (live.uid === uid) return row; return null; };
  const shownUid = (uid) => s.covered.get(uid)?.uid ?? (s.byUid.has(uid) ? uid : null);

  // #449: the members' sub-fiefs of the map and sietch on the screen. A list, or each of its sub-fiefs, may name a sietch; until the page knows the name of the one shown, none of those is drawn.
  let fiefPlaces = []; // every sub-fief of the list as a place, made once for a list: an open card compares them by identity
  let fiefsShown = { of: null, places: [] }; // the ones of the map and sietch named in `of`; the same array as long as they are the same ones, which fitFiefs() goes by
  // #479: the member's own changes, until the list has them: id -> { fief (null: removed), place, until, at }
  const ownFiefs = new Map();
  const sameFief = (a, b) => ["name", "picture", "x", "y"].every((k) => a[k] === b[k]);
  const listHas = (id, { fief }) => {
    const listed = s.fiefs?.fiefs.find((f) => f.id === id);
    return fief ? Boolean(listed) && (sameFief(listed, fief) || (Boolean(fief.waiting) && sameFief(listed, { ...fief, picture: fief.waiting }))) : !listed; // its picture may have been approved meanwhile (#509)
  };
  function settleOwn() {
    // a removed one stays noted for the whole time: an older list may still be on its way, and an id is never used again
    for (const [id, own] of ownFiefs) if (now() > own.until || (own.fief && listHas(id, own))) ownFiefs.delete(id);
    fiefsShown = { of: null, places: fiefsShown.places };
  }
  // The copy of the map on the screen (its partition, or null where the page does not know it) and how many copies the map has.
  const copiesHere = () => (Array.isArray(s.instances) ? s.instances : instancesOf(s.config, s.mapKey));
  const copyShown = () => ({ partition: s.instance ?? s.shown ?? s.placesOf ?? defaultPartition(s.config, s.mapKey), count: copiesHere().length });
  function fiefsHere() {
    if (!s.fiefs && !ownFiefs.size) return [];
    const { partition } = copyShown();
    const name = copiesHere().find((i) => i.partition === partition)?.name ?? null;
    const of = `${s.mapKey}|${name ?? ""}`;
    if (of !== fiefsShown.of) {
      const listed = s.fiefs ? placesHere(s.fiefs, fiefPlaces, s.mapKey, name) : [];
      const own = [...ownFiefs.values()].filter((o) => o.fief && fiefsBelong(o.fief, s.mapKey, name)).map((o) => o.place);
      const places = ownFiefs.size ? listed.filter((p) => !ownFiefs.has(p.uid.slice(2))).concat(own) : listed;
      const sameOnes = places.length === fiefsShown.places.length && places.every((p, i) => p === fiefsShown.places[i]);
      fiefsShown = { of, places: sameOnes ? fiefsShown.places : places };
    }
    return fiefsShown.places;
  }
  // The list, the sietch shown or its name changed: the places are put together again when that changes what is drawn.
  function fitFiefs() {
    if (!s.mapKey || !(s.loadedStaticOnce || s.noStatic) || fiefsHere() === s.fiefItems || (!fiefsHere().length && !s.fiefItems.length)) return;
    compose();
    emit("static", s);
  }
  let fiefsTag = null;
  let fiefsTries = 3; // a link to a sub-fief waits for this many failed reads, no longer
  let fiefsAsked = 0; // reads are numbered: the answer of one is not used after the answer of a later one (#479 asks more often)
  let fiefsRead = 0;
  async function loadFiefs() {
    let answered = true;
    const turn = ++fiefsAsked;
    try {
      // An error of the page itself is not the service's, so it goes to the console, and what is shown stays (#503). The register's client gives every error of a call a code.
      const own = (e) => { if (readFiefList && !e?.code) console.error(e); throw e; };
      const r = readFiefList ? await readFiefList(fiefsTag).catch(own) : await getJson(at("/api/map/fiefs"), fiefsTag ? { "if-none-match": fiefsTag } : undefined);
      if (turn < fiefsRead) return;
      fiefsRead = turn;
      if (r.notModified) return;
      try {
        const list = r.list ?? readFiefs(r.body, (s.config?.maps || []).map((m) => m.key)).list;
        if (!list) return; // not understood: what is shown stays
        const places = list.fiefs.map(fiefItem); // before anything is changed: when this fails the next read brings the whole list again
        fiefsTag = r.etag;
        s.fiefs = list;
        fiefPlaces = places;
      } catch (e) { console.error(e); answered = false; }
    } catch (e) {
      if (e?.status !== 404) { answered = false; return; } // the network, or a busy service: what is shown stays
      if (turn < fiefsRead) return;
      fiefsRead = turn;
      fiefsTag = null; s.fiefs = null; fiefPlaces = []; // there is no list any more
    } finally {
      if (answered) settleOwn();
      fiefsTries = answered ? 0 : fiefsTries - 1;
      const first = s.fiefsAwaited && fiefsTries <= 0;
      if (first) s.fiefsAwaited = false;
      fitFiefs();
      if (first && s.loadedStaticOnce) emit("static", s); // a link that waited for them is settled now
    }
  }
  // #501: nobody is signed in any more, or somebody else is: all of it goes at once, the member's own changes too, and so does whatever is still on its way.
  function dropFiefs() {
    clearTimeout(catching);
    change++;
    fiefsRead = ++fiefsAsked; // the answer of every read from before is an old one now
    fiefsTag = null; s.fiefs = null; fiefPlaces = [];
    ownFiefs.clear();
    settleOwn();
    const waited = s.fiefsAwaited;
    s.fiefsAwaited = false;
    fitFiefs();
    if (waited && s.loadedStaticOnce) emit("static", s); // a link to one is given up
  }
  function startFiefs() {
    if (!fiefs || readFiefList) return;
    const soon = async (wait) => { await loadFiefs(); if (s.fiefsAwaited) setTimeout(() => void soon(wait * 3), wait)?.unref?.(); };
    void soon(5000);
    setInterval(() => { if (!isHidden()) void loadFiefs(); }, FIEFS_MS)?.unref?.();
  }

  // #479: a member has put a sub-fief on the map, changed it or removed it, and the register said so: it shows at once. `fief` is one of the register's checked
  // answers. Its picture is not asked for before the list names it: the service does not serve it until then, and a refusal might be kept by a cache on the way.
  let catching = null;
  let change = 0;
  function ownChange(id, fief) {
    ownFiefs.set(id, { fief, place: fief && fiefItem({ ...fief, picture: undefined }), until: now() + OWN_FIEF_MS, at: now() });
    settleOwn();
    fitFiefs();
    clearTimeout(catching);
    const mine = ++change; // a later change asks anew, also while a read for this one is still out
    const ask = (i) => {
      if (!fiefs || mine !== change || i >= CATCH_UP_MS.length || [...ownFiefs].every(([k, own]) => listHas(k, own))) return;
      catching = setTimeout(async () => { await loadFiefs(); ask(i + 1); }, CATCH_UP_MS[i]);
      catching?.unref?.();
    };
    ask(0);
  }
  const showFief = (fief) => ownChange(fief.id, fief);
  const hideFief = (id) => ownChange(id, null);
  // What the register says is the member's, asked for at `asked`: it is newer than their own changes before that, which may have been undone on another device.
  // `another`: a different member is signed in now, and this list says nothing about the changes of the one before.
  function settleFiefs(fiefs, asked, another = false) {
    if (another) ownFiefs.clear();
    for (const [id, own] of ownFiefs) {
      if (own.at >= asked) continue;
      const fief = fiefs.find((f) => f.id === id) ?? null;
      if (fief && !own.fief) ownFiefs.delete(id); // it is there after all: the list has it
      else if (own.fief && (!fief || !sameFief(own.fief, fief))) ownFiefs.set(id, { ...own, fief, place: fief && fiefItem({ ...fief, picture: undefined }) });
    }
    settleOwn();
    fitFiefs();
  }

  // the places and, when they are in, the nodes: one list for the chart, the filters and the search
  function compose() {
    s.fiefItems = fiefsHere();
    s.items = s.nodeItems.length || s.fiefItems.length ? s.baseItems.concat(s.nodeItems, s.fiefItems) : s.baseItems;
    s.byUid = new Map(s.items.map((i) => [i.uid, i]));
    cover();
  }

  // #377: a field the live feed shows and a field row at the same place are one field. The row stays in the list (the sector counts and "nearby" count
  // it); what would show the field twice (the filter counts, the chart, the search) skips a covered row and shows the live one, which takes the
  // row's size and sector so the same switches and searches reach it. A settled live field draws nothing and stands for no row.
  const liveFields = () => [...s.live.values()].filter((o) => o.cat === "field" && o.st !== "post");
  const placeKey = (fields) => fields.map((f) => `${f.uid}:${Math.round(f.x)}:${Math.round(f.y)}`).sort().join("|");
  const sameKind = (f, row) => (f.sz === "res-flour") === (row.cat === "flour");
  // #382: a far row is moved to the true place (its sector with it), so the sector counts, "nearby", the chart and the search all have it there.
  // What has been learned is kept for the life of the page, keyed on the place the server lists (a row's uid changes when its field goes idle or active).
  const truePlace = new Map();
  const listedAs = (row) => `${s.mapKey}|${row.cat === "flour" ? "f" : "s"}|${row.raw.x}|${row.raw.y}`;
  const near = (f, x, y) => Math.hypot(f.x - x, f.y - y) <= SAME_FIELD;
  function moveRow(row, [x, y]) {
    if (row.x === x && row.y === y) return;
    const was = row.sector?.toLowerCase();
    const sector = sectorForWorldPoint(x, y);
    Object.assign(row, { x, y, sector });
    s.moves += 1;
    if (was) row.hay = row.hay.split(" ").map((w) => (w === was ? sector?.toLowerCase() ?? "" : w)).join(" ");
  }
  function cover() {
    const fields = liveFields();
    const covered = new Map();
    const rows = s.items.filter((row) => ROW_CATS.has(row.cat));
    for (const row of rows) {
      const key = listedAs(row);
      // a live field at the listed place itself: the row was right after all (a near field and a far one can share a listed place)
      if (truePlace.has(key) && fields.some((f) => sameKind(f, row) && near(f, row.raw.x, row.raw.y))) truePlace.delete(key);
      moveRow(row, truePlace.get(key) ?? [row.raw.x, row.raw.y]);
    }
    const standing = new Map(); // row -> the live field that stands on it
    for (const row of rows) {
      const live = fields.find((f) => sameKind(f, row) && near(f, row.x, row.y));
      if (live) standing.set(row, live);
    }
    // a live field on no row may be listed at the shifted place its id gives (#382): true places are matched first, so a row is never taken for another's
    const placed = new Set(standing.values());
    for (const f of fields) {
      if (placed.has(f)) continue;
      const [x, y] = [storedAxis(f.x), storedAxis(f.y)];
      if (x === f.x && y === f.y) continue;
      const row = rows.find((r) => !standing.has(r) && sameKind(f, r) && Math.hypot(x - r.raw.x, y - r.raw.y) <= SAME_FIELD);
      if (!row) continue;
      truePlace.set(listedAs(row), [f.x, f.y]);
      moveRow(row, [f.x, f.y]);
      standing.set(row, f);
    }
    for (const row of rows) {
      const live = standing.get(row);
      if (!live) continue;
      covered.set(row.uid, live);
      live.liveHay ??= live.hay;
      if (row.sz) live.sz = row.sz;
      if (row.sz && row.sub) Object.assign(live, { sub: row.sub, title: `${row.sub.charAt(0).toUpperCase()}${row.sub.slice(1)} spice field` }); // a row with no size word keeps the feed's
      live.sector = row.sector;
      live.hay = `${live.liveHay} ${row.hay}`; // whatever finds the row finds the live field
    }
    s.liveAt = placeKey(fields);
    s.covered = covered;
    s.coverSig = [...covered.keys()].join("|");
  }

  function showPlaces({ at: _readAt, items, nodeItems, nodesTag, ...meta }) {
    const previousActive = new Set(s.items.filter((i) => i.cat === "spice_active").map((i) => i.uid));
    // places of another copy than before (the default moved and the stream could not say so): the nodes held are not theirs
    if (!nodeItems && meta.placesOf !== s.placesOf) Object.assign(s, { nodeItems: [], nodesTag: null });
    Object.assign(s, meta, { baseItems: items });
    if (nodeItems) Object.assign(s, { nodeItems, nodesTag }); // kept from an earlier read of this map
    if (!s.nodes || !s.nodes.count) Object.assign(s, { nodeItems: [], nodesTag: s.nodes?.tag ?? null, nodesLoading: false });
    compose();
    if (s.loadedStaticOnce && !s.quietOnce) {
      for (const item of s.items) if (item.cat === "spice_active" && !previousActive.has(item.uid)) emit("bloom", item);
    }
    s.quietOnce = false;
    s.loadedStaticOnce = true;
    emit("static", s);
    checkReady();
  }

  const nodesUrl = (key) => at(`/api/map/data?map=${encodeURIComponent(key)}&nodes=only`);

  // A read of the nodes that failed (#351): not tried again before `until`, the wait doubling each time, a minute after "too many requests".
  let nodesFail = null;

  // The nodes of the map shown, when the places left them out and something needs them. One read at a time: what changed while it was on its way is
  // asked for when it is in. One that fails is asked again by the next read of the places (the words "Resources are still loading" stay until then).
  async function ensureNodes() {
    const about = s.nodes;
    if (!about || s.nodesTag === about.tag) return;
    if (!wantsNodes(about)) {
      if (s.nodesLoading && nodesAsked !== `${s.gen}:${copyGen}`) { s.nodesLoading = false; emit("nodes", s); } // after a failed read: nothing is waited for any more
      return;
    }
    const gen = s.gen;
    const cg = copyGen;
    const still = () => gen === s.gen && cg === copyGen;
    const mark = `${gen}:${cg}`;
    const placesOf = s.placesOf;
    if (nodesAsked === mark) return;
    const key = apiMapKey(s.mapKey, s.instance);
    if (nodesFail?.key === key && now() < nodesFail.until) {
      // #365: still wanted and none on the screen: that is said again after a visit to another map, with no request before the wait is over
      if (!s.nodesLoading && !s.nodeItems.length) { s.nodesLoading = true; emit("nodes", s); }
      return;
    }
    nodesAsked = mark;
    s.nodesLoading = !s.nodeItems.length;
    emit("nodes", s);
    try {
      const beside = early?.gen === gen ? early.p : null;
      early = null;
      const r = (beside && await beside) || await getJson(nodesUrl(key));
      const ofCopy = () => { // of the copy of the places on the screen
        if (!still()) return false;
        if (!otherCopy(copyOf(r.body)) && copyOf(r.body) === s.placesOf) return true;
        s.etag = null; // the places' entity tag does not tell copies apart: the next read is in full, so they say whose they are
        return false;
      };
      if (!ofCopy()) return;
      const items = await classifyInSlices(r.body.rows, still);
      if (!items || !ofCopy()) return;
      Object.assign(s, { nodeItems: items, nodesTag: r.body.nodes?.tag ?? about.tag, nodesLoading: false });
      const held = cache.get(key);
      if (held) Object.assign(held, { nodeItems: items, nodesTag: s.nodesTag });
      compose();
      nodesFail = null;
      emit("static", s);
      emit("nodes", s);
    } catch (e) { // a later read of the places asks again, after the wait
      const wait = e?.status === 429 ? 60_000 : nodesFail?.key === key ? Math.min(nodesFail.wait * 2, 120_000) : 10_000;
      nodesFail = { key, wait, until: now() + wait };
    } finally {
      if (nodesAsked === mark) {
        nodesAsked = null;
        // new places came in meanwhile (another tag or copy): their nodes now. The same ones are not asked for again here, so no answer can loop.
        if (still() && s.nodes && (s.nodes.tag !== about.tag || s.placesOf !== placesOf)) void ensureNodes();
      }
    }
  }

  // A map-type view names no copy to the server: an answer about another copy than the stream shows is the default having moved.
  const otherCopy = (partition) => s.instance === null && s.shown !== null && partition !== null && partition !== s.shown;

  async function refreshStatic(gen) {
    const key = apiMapKey(s.mapKey, s.instance);
    const cg = copyGen;
    try {
      const r = await getJson(at(`/api/map/data?map=${encodeURIComponent(key)}&nodes=apart`), s.etag ? { "if-none-match": s.etag } : undefined);
      if (gen !== s.gen || cg !== copyGen) return;
      s.noStatic = false;
      if (r.notModified) { const held = cache.get(key); if (held) held.at = now(); s.quietOnce = false; void ensureNodes(); return; }
      const places = readPlaces(r.body, r.etag);
      if (otherCopy(places.placesOf)) return; // the next read, or the stream, settles it
      showPlaces(places);
      cache.set(key, { ...places, nodeItems: places.nodes ? s.nodeItems : [], nodesTag: places.nodes ? s.nodesTag : null });
      void ensureNodes();
    } catch (e) {
      if (gen !== s.gen || cg !== copyGen) return;
      s.noStatic = true;
      if (!s.loadedStaticOnce) compose(); // the members' sub-fiefs do not wait for the Console (#449)
      emit("static", s);
      checkReady();
      // #217: the server refuses (400) a named copy that is not running; the sietch list this page read may be a few minutes old. Said once per opening.
      if (e?.status === 400 && s.instance !== null && !s.refusedOnce) { s.refusedOnce = true; emit("refused", s); }
    }
  }

  // #346: the other copies of the map on screen. Two at most: the server holds few sietch lists, and each one read ahead is one more it asks the feed for.
  function otherCopies() {
    const copies = instancesOf(s.config, s.mapKey);
    if (copies.length < 2) return [];
    const shown = s.instance ?? defaultPartition(s.config, s.mapKey);
    return copies.filter((c) => c.partition !== shown).slice(0, 2).map((c) => [s.mapKey, apiMapKey(s.mapKey, c.partition)]);
  }

  // #328: read the places of what is not open yet, one after another (first the other copy of the map on screen, then the other maps), so a first switch opens at once. A read that fails is left to the switch itself,
  // and a 429 ends the whole read-ahead: the visitor's own requests come first (#348).
  async function prefetch() {
    // the key the Map list opens a map by: the default copy of a map with two or more (#330), else the map type
    const maps = s.config.maps.filter((m) => m.key !== s.mapKey)
      .map((m) => [m.key, apiMapKey(m.key, instancesOf(s.config, m.key).length >= 2 ? defaultPartition(s.config, m.key) : null)]);
    for (const [mapKey, key] of [...otherCopies(), ...maps]) {
      if (cache.has(key)) continue;
      try {
        const r = await getJson(at(`/api/map/data?map=${encodeURIComponent(key)}&nodes=apart`));
        if (cache.has(key)) continue;
        const entry = { ...readPlaces(r.body, r.etag), nodeItems: [], nodesTag: null };
        cache.set(key, entry); // the places open at once from here; the nodes follow
        if (!entry.nodes?.count || !wantsNodes(entry.nodes, mapKey)) continue;
        const n = await getJson(nodesUrl(key));
        if (copyOf(n.body) !== entry.placesOf) continue; // the default moved between the two reads
        const items = await classifyInSlices(n.body.rows, () => true);
        Object.assign(entry, { nodeItems: items, nodesTag: n.body.nodes?.tag ?? entry.nodes.tag });
      } catch (e) { if (e?.status === 429) return; /* else the switch reads it */ }
    }
  }

  // `replace`: what is held is out of date (the page was not looked at), and the answer stands for all of it. Only the newest read is used.
  let historyAsk = 0;
  let historyUsed = 0; // the newest read that was answered: a newer one that fails takes nothing away from an older one
  async function readHistory(gen, { replace = false } = {}) {
    const cg = copyGen;
    const mine = ++historyAsk;
    const r = await getJson(at(`/api/map/history?map=${encodeURIComponent(apiMapKey(s.mapKey, s.instance))}`));
    if (gen !== s.gen || cg !== copyGen || mine < historyUsed) return;
    historyUsed = mine;
    // #349: trails of another sietch than the one shown by now (the default moved) are not used
    const of = Number.isInteger(r.body.instance) ? r.body.instance : null;
    const showing = s.instance ?? s.shown ?? s.placesOf;
    if (of !== null && showing !== null && of !== showing) return;
    s.historyOf = of;
    s.frames = replace ? r.body.frames || [] : (r.body.frames || []).concat(s.frames);
    emit("history", s);
  }

  // A map-type view shows the server's default copy, which can move while both copies run (#344): the names arrive after a restart, a sietch is
  // renamed, one with an earlier name starts. Nothing read for the old copy is kept: not its places or their tag, its objects, or any path (a worm
  // of each copy may share an id).
  function forgetCopy() {
    copyGen += 1;
    early = null;
    cache.delete(apiMapKey(s.mapKey, null));
    s.followTrails.clear();
    Object.assign(s, noNodes(), { items: [], fiefItems: [], byUid: new Map(), live: new Map(), frames: [], historyOf: null, etag: null, loadedStaticOnce: false, placesOf: null, resources: null, resourcesHere: null, resourcesOmitted: 0, sources: [], upstreamLive: false });
    emit("moved", s);
    emit("static", s);
    emit("history", s);
  }

  // `skew` and `quiet` are the shared picture's (#384): a copy's own serverT may be old, and what changed while nobody looked does not erupt.
  function applySnap(p, { skew, quiet = false } = {}) {
    const t = now();
    const next = new Map();
    if (Number.isFinite(skew)) s.skew = skew; else if (Number.isFinite(p.serverT)) s.skew = p.serverT - t;
    // a shared picture is timed by when it was made, not by when it got here, so a storm's speed does not depend on the proxy
    const shared = Number.isFinite(skew);
    const made = shared && Number.isFinite(p.t) ? p.t : t; // the server's own clock: only differences of it are used
    s.feedLive = Boolean(p.feed);
    s.feedStale = p.feedStale === true && Boolean(p.feed); // #240: the feed is up but its snapshot expired: the live fields and ships are paused
    // #213 (additive: an older server sends none of these): the instance shown, the map's running instances, and the untagged rule
    const shown = Number.isInteger(p.instance) ? p.instance : null;
    const was = s.shown ?? s.placesOf; // the copy that what is held belongs to
    const moved = s.instance === null && shown !== null && was !== null && shown !== was;
    s.shown = shown;
    if (moved) forgetCopy();
    // #349: trails read before the stream said which sietch is shown, and they are another's
    const wrongTrails = !moved && shown !== null && s.historyOf !== null && s.historyOf !== shown;
    if (wrongTrails) { s.frames = []; s.historyOf = null; emit("history", s); }
    const changed = s.untaggedHere !== (p.untaggedHere !== false) || s.multi !== (p.multi === true);
    s.untaggedHere = p.untaggedHere !== false;
    s.multi = p.multi === true;
    s.logQuiet = p.logQuiet === true; // #335: nothing has come from this copy's game log
    s.sources = Array.isArray(p.sources) ? p.sources : [];
    s.upstreamLive = p.live !== false;
    if (changed || moved) void refreshStatic(s.gen); // a copy started or stopped, or another is shown: what the fixed places and resources may show changed with it
    if (moved || wrongTrails) readHistory(s.gen).catch(() => { /* the trails start again from the live objects */ });
    s.feedTagged = p.feedTagged === true; // #335: the feed names the copy shown
    if (Array.isArray(p.instances)) {
      const listed = offered(p.instances, offersStopped());
      const sig = JSON.stringify(listed);
      if (sig !== s.instancesSig) {
        s.instancesSig = sig; s.instances = listed;
        const gen = s.gen;
        emit("instances", s);
        if (gen !== s.gen) return; // #348: the page opened another view from that announcement: the rest of this snapshot belongs to the old one
      }
    }
    fitFiefs(); // the sietch shown, or its name, may only now be known (#449)
    s.stormSpawn = Number.isFinite(p.stormSpawn) ? p.stormSpawn : null; // when the game last asked for a sandstorm here (the server's ms), or null
    const sn = serverNow();
    const hidden = switchedOff(s.config); // #208: a dynamic the deployment has switched off is never kept: nothing can draw, count, list or search it
    for (const o of p.objects || []) {
      if (hidden.has(dynamicOfCat(o.k))) continue;
      // A breach that has already run its course shows nothing (a page opened late, a stale feed).
      if (o.k === "breach" && breachLook(o.st, sn - o.e).phase === "none") continue;
      const old = s.live.get(o.i);
      const base = old || classifyLive(o, s.mapKey);
      const fresh = base;
      fresh.z = o.z;
      if (shared && old) follow(old.id, o.x, o.y, t); // a shared picture carries the moves a stream sends one by one
      if (!(old && old.cat === "storm" && old.x === o.x && old.y === o.y)) settle(fresh, o.x, o.y, t, !old, made); // a storm that has not moved keeps its carried line
      if (typeof o.h === "number") fresh.h = o.h; else delete fresh.h; // a storm's heading in degrees (0 = east), when the Console reports one
      if (o.st) {
        // The feed's own state: fields (pre, bloom, post) and ships (falling, landed, waiting).
        fresh.erupted = old && old.st === "pre" && o.st === "bloom";
        Object.assign(fresh, { st: o.st, e: o.e || 0, f: typeof o.f === "number" ? o.f : -1 });
        // a falling ship's fall progress, a share of the fall (shipLook.js checks it again); absent when the feed sends none (#207)
        if (typeof o.p === "number") fresh.p = o.p; else delete fresh.p;
        if (fresh.erupted && !quiet) pendingBlooms.push(fresh);
      }
      next.set(o.i, fresh);
    }
    // A breach that is no longer reported is gone: its mound fades out on its own clock, unless it had already run its course.
    for (const [id, old] of s.live) {
      if (old.cat !== "breach" || next.has(id) || breachLook(old.st, sn - old.e).phase === "none") continue;
      old.st = "gone";
      next.set(id, old);
    }
    s.live = next;
    if (placeKey(liveFields()) !== s.liveAt) { // a live field came, went or settled: which rows it stands for changes with it (#377)
      const before = s.coverSig;
      cover();
      if (s.coverSig !== before) emit("static", s);
    }
    s.snapSeen = true; // before "live": the loading words change with the first live objects on the screen (#346)
    emit("live", s);
    checkReady();
    for (const item of pendingBlooms.splice(0)) emit("bloom", item);
  }

  // Server time now (the server's clock, as of the last snapshot).
  const serverNow = () => now() + (s.skew || 0);

  const pendingBlooms = [];

  function follow(id, x, y, t) {
    const trail = s.followTrails.get(id);
    if (!trail) return;
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(last[1] - x, last[2] - y) > 150) { trail.push([t, x, y]); if (trail.length > 600) trail.shift(); }
  }

  function applyPos(p) {
    const t = now();
    for (const d of p.d || []) {
      const o = s.live.get(d[0]);
      if (!o) continue;
      o.z = d[3];
      if (!(o.cat === "storm" && o.x === d[1] && o.y === d[2])) settle(o, d[1], d[2], t, false); // a storm that has not moved keeps its carried line
      follow(o.id, o.x, o.y, t);
    }
    emit("live", s);
  }

  // The speed and way a storm is going, from where it was last reported to where it is now. Returns { snap, state }: state is the motion to carry
  // (vx, vy in uu per ms, how long it may be carried, speed in uu per s) or null when it cannot be measured; snap is true when the move is a jump.
  function measureMotion(o, cx, cy, nx, ny, t) {
    const M = STORM_MOTION;
    const snap = Math.hypot(nx - cx, ny - cy) > M.SNAP_UU;
    const gap = t - (o.tm ?? NaN);
    const dx = nx - o.x, dy = ny - o.y;
    if (snap || !(gap >= M.MIN_GAP_MS && gap <= M.MAX_GAP_MS)) return { snap, state: null };
    const speed = Math.hypot(dx, dy) / gap * 1000; // uu per s
    if (!(speed > 0 && speed <= M.MAX_SPEED_UU_S)) return { snap, state: null };
    if (typeof o.h === "number") {
      const diff = Math.abs((((Math.atan2(dy, dx) * 180) / Math.PI - o.h) % 360 + 540) % 360 - 180);
      if (diff > M.HEADING_TOLERANCE_DEG) return { snap, state: null };
    }
    return { snap, state: { vx: dx / gap, vy: dy / gap, vmax: Math.min(M.MAX_REACH_MS, Math.max(M.MIN_REACH_MS, gap * M.REACH)), speed } };
  }

  // Move an object to a newly reported position: it is drawn from where it is now (a storm, from where it is carried) to there. `fresh`: first sight of it.
  function settle(o, nx, ny, t, fresh, made = t) {
    const [cx, cy] = fresh ? [nx, ny] : livePos(o, t);
    const m = o.cat === "storm" && !fresh ? measureMotion(o, cx, cy, nx, ny, made) : null;
    const jump = fresh || (m && m.snap);
    o.px = jump ? nx : cx; o.py = jump ? ny : cy; o.x = nx; o.y = ny; o.t0 = t;
    delete o.vx; delete o.vy; delete o.vmax; delete o.speed;
    if (o.cat === "storm") { o.tm = made; if (m?.state) Object.assign(o, m.state); }
  }

  // Where an object is drawn now. A storm with a measured speed is carried along it from its last position and eased onto that line; anything else is eased
  // from its last position to its newest.
  function livePos(o, t) {
    const el = t - o.t0;
    if (o.vx !== undefined) {
      const reach = Math.min(Math.max(el, 0), o.vmax);
      const k = Math.min(1, Math.max(0, el / STORM_MOTION.BLEND_MS));
      return [o.x + o.vx * reach + (o.px - o.x) * (1 - k), o.y + o.vy * reach + (o.py - o.y) * (1 - k)];
    }
    const span = (s.gapMs ?? 1000 / (s.config?.pushHz || 2)) * 1.15; // the time between two positions: the stream's, or between two shared pictures
    const k = Math.min(1, Math.max(0, el / span));
    return [o.px + (o.x - o.px) * k, o.py + (o.y - o.py) * k];
  }

  let noRoute = false; // the service has no shared picture: the stream for the life of the page
  const sharing = () => liveMs !== null && !noRoute;

  function connect(gen) {
    if (!s.config) return;
    if (sharing()) { connectShared(gen); return; }
    connectStream(gen);
  }

  function connectStream(gen) {
    const es = new EventSourceImpl(at(`/api/map/stream?map=${encodeURIComponent(apiMapKey(s.mapKey, s.instance))}`));
    s.es = es;
    const parse = (fn) => (e) => { try { fn(JSON.parse(e.data)); } catch { /* ignore a bad frame */ } };
    es.addEventListener("snap", parse((p) => { if (gen === s.gen) applySnap(p); }));
    es.addEventListener("pos", parse((p) => { if (gen === s.gen) applyPos(p); }));
    es.addEventListener("status", parse((p) => { if (gen === s.gen) { s.status = p; emit("status", s); } }));
    es.onerror = () => { if (gen === s.gen) { s.status = { ...s.status, connected: false, reason: "reconnecting" }; emit("status", s); s.snapSeen = true; checkReady(); } }; // a stream that failed is not waited for (#328)
  }

  // The shared live picture (#384): the same snapshot, asked for on a timer. s.es carries its close() like a stream.
  function connectShared(gen) {
    let at_ = null; // when the last picture was applied
    let quiet = false;
    const drop = () => { // what was told last is no longer live: nothing frozen is shown as live
      if (gen !== s.gen) return;
      s.live = new Map();
      s.status = { connected: false, reason: "reconnecting", objects: 0 };
      cover();
      quiet = true;
      at_ = null;
      s.snapSeen = true;
      emit("status", s); emit("live", s); emit("static", s); checkReady();
    };
    const poller = createLivePoller({
      url: at(`/api/map/live?map=${encodeURIComponent(apiMapKey(s.mapKey, s.instance))}`), intervalMs: liveMs, fetchImpl, isHidden, now, ...(timers ? { timers } : {}),
      onPicture(body, { skew }) {
        if (gen !== s.gen) return;
        const t = now();
        s.gapMs = at_ === null ? liveMs : Math.min(liveMs * 2, Math.max(liveMs, t - at_));
        at_ = t;
        if (body.status) { s.status = body.status; emit("status", s); }
        applySnap(body.snap, { skew, quiet: quiet || s.quietOnce });
        quiet = false;
      },
      onStale: drop,
      onGone() { if (gen !== s.gen) return; noRoute = true; s.gapMs = undefined; connectStream(gen); } // a service without the route: the stream, as before
    });
    s.es = {
      close: () => poller.close(),
      wake: () => { quiet = true; at_ = null; readHistory(gen, { replace: true }).catch(() => { /* what is held stays */ }); poller.wake(); }
    };
    poller.start();
  }

  // Locally appended history frames, so the trails need no re-download.
  function recordFrame() {
    const o = [];
    const sn = serverNow();
    for (const e of s.live.values()) {
      if (!HISTORY_KINDS.has(e.cat)) continue;
      if (e.cat === "breach") { if (breachLook(e.st, sn - e.e).phase !== "none") o.push([e.id, e.cat, Math.round(e.x), Math.round(e.y), e.st]); }
      else if (e.cat === "storm") { const [x, y] = livePos(e, now()); o.push([e.id, e.cat, Math.round(x), Math.round(y)]); } // the carried position, so a trail moves smoothly
      else o.push([e.id, e.cat, Math.round(e.x), Math.round(e.y)]);
    }
    if (!s.status.connected || (sharing() && isHidden())) return; // a hidden page that does not ask holds old positions
    s.frames.push({ t: now(), o });
    const cap = (s.config?.historyMinutes || 60) * 60000 / FRAME_MS;
    if (s.frames.length > cap) s.frames.splice(0, s.frames.length - cap);
    emit("history", s);
  }

  // `partition`: the instance (sietch) of the map to show (#213), or null for the map's default one (the server picks it).
  async function openMap(key, partition = null) {
    const def = s.config.maps.find((m) => m.key === key) || s.config.maps[0];
    s.gen += 1;
    const gen = s.gen;
    s.es?.close();
    s.es = null;
    s.gapMs = undefined;
    clearInterval(s.poll); clearInterval(s.framer);
    Object.assign(s, { refusedOnce: false, mapKey: def.key, instance: Number.isInteger(partition) ? partition : null, shown: null, instances: null, instancesSig: null, resourcesHere: null, untaggedHere: true, multi: false, feedTagged: false, logQuiet: false, mapDef: def, items: [], fiefItems: [], byUid: new Map(), live: new Map(), frames: [], historyOf: null, etag: null, loadedStaticOnce: false, seed: null, nextCycleAt: null, followTrails: new Map(), skew: 0, feedLive: false, feedStale: false, stormSpawn: null, noStatic: false, resources: null, resourcesOmitted: 0, ready: false, snapSeen: false, quietOnce: false, placesOf: null, sources: [], upstreamLive: false }, noNodes());
    clearTimeout(readyTimer);
    const chart = Boolean(def.chart); // #326: fixed places only: no stream, history, trails or nodes
    if (chart) { s.status = { connected: false, reason: "chart", objects: 0 }; s.snapSeen = true; }
    else if (s.status.reason === "chart") s.status = { connected: false, reason: "connecting", objects: 0 };
    emit("map", s);
    emit("status", s);
    // #328: places read a short while ago are shown at once; a map not read yet says it is loading, for a limited time.
    const held = cache.get(apiMapKey(def.key, s.instance));
    const wanted = s.instance ?? defaultPartition(s.config, def.key);
    if (held && now() - held.at < CACHE_MS && (held.placesOf === null || wanted === null || held.placesOf === wanted)) { // not a copy that is no longer the default
      showPlaces(held);
      s.quietOnce = true; // what became active while this map was closed does not erupt now
      setReady();
      void ensureNodes();
    } else {
      readyTimer = setTimeout(() => { if (gen === s.gen) setReady(); }, LOAD_LIMIT_MS);
      readyTimer?.unref?.();
      // #346: asked beside the places where the service splits them and something here will need them; one that fails is asked again after the places
      early = !chart && s.config.nodesApart && wantsNodes(null) ? { gen, p: getJson(nodesUrl(apiMapKey(def.key, s.instance))).catch(() => null) } : null;
    }
    if (!chart) connect(gen);
    await Promise.allSettled(chart ? [refreshStatic(gen)] : [refreshStatic(gen), readHistory(gen)]);
    if (gen !== s.gen) return; // another map was opened meanwhile: its own call starts the timers (#328)
    s.poll = setInterval(() => refreshStatic(gen), chart ? 300_000 : 15000);
    if (!chart) s.framer = setInterval(recordFrame, FRAME_MS);
    s.poll?.unref?.(); s.framer?.unref?.(); // (a timer in the tests must not keep the process running)
  }

  // Objects to draw: [{ item, x, y }]: everything held, except a breach that has run its course.
  function drawable(t) {
    const out = [];
    const sn = serverNow();
    for (const e of s.live.values()) {
      if (e.cat === "breach" && breachLook(e.st, sn - e.e).phase === "none") continue;
      const [x, y] = livePos(e, t);
      out.push({ item: e, x, y });
    }
    return out;
  }

  // The path an object has taken, oldest first, up to `until` (or now).
  function trail(id, until = null) {
    const f = s.followTrails.get(id);
    if (f) return f.map((p) => [p[1], p[2]]);
    const pts = [];
    for (const fr of s.frames) {
      if (until !== null && fr.t > until) break;
      const r = fr.o.find((q) => q[0] === id);
      if (r) pts.push([r[2], r[3]]);
    }
    return pts;
  }
  // The same path with the time of each point, [[t, x, y]], oldest first; at most `limit` of the newest points.
  function trailTimed(id, until = null, limit = Infinity) {
    const f = s.followTrails.get(id);
    if (f) return limit < f.length ? f.slice(f.length - limit) : f.slice();
    const pts = [];
    for (let i = s.frames.length - 1; i >= 0 && pts.length < limit; i -= 1) {
      const fr = s.frames[i];
      if (until !== null && fr.t > until) continue;
      const r = fr.o.find((q) => q[0] === id);
      if (r) pts.push([fr.t, r[2], r[3]]);
    }
    return pts.reverse();
  }
  function followTrail(id, on) {
    if (on && !s.followTrails.has(id)) { const e = s.live.get(id); s.followTrails.set(id, e ? [[now(), e.x, e.y]] : []); }
    if (!on) s.followTrails.delete(id);
  }

  // How long ago a breach's current state began, on the server's clock.
  const breachAge = (item) => serverNow() - item.e;

  const wake = () => s.es?.wake?.(); // the page is looked at again

  return { wake, s, on, serverNow, breachAge, startFiefs, loadFiefs, dropFiefs, showFief, hideFief, settleFiefs, loadConfig, openMap, prefetch, drawable, livePos, trail, trailTimed, followTrail, refreshStatic: () => refreshStatic(s.gen), ensureNodes, setWantsNodes, rowOf, shownUid, copyShown };
}

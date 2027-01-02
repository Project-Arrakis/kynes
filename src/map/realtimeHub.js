// realtimeHub.js -- ONE upstream stream from the Console, many browsers.
//
// Privacy by construction: an object whose kind is not on the allow-list is
// dropped the moment it arrives, so it is never held in memory and no later
// bug in a route or a filter can hand it to a visitor. (With the recommended
// key, which lacks Players: read, the Console never sends players at all.)
//
// Browsers get batched deltas at pushHz, not the agent's 10 Hz firehose.

import { createSseParser } from "./sse.js";
import { MAPS, MAX_INSTANCES, mapKeyForRealtime, mapKeyForFeed, instanceKey, partitionOf, shortLabel, validPartition } from "./catalog.js";
import { FEED_KINDS, FEED_STATES } from "./config.js";
import { createHistory } from "./history.js";
import { validateBreach, BREACH_STATES } from "./web/js/breach.js";
import { validateStormSpawn, STORM_SKEW_MS } from "./web/js/stormSpawn.js";
import { validateRoam, ROAM_MAX_AGE_MS } from "./web/js/roam.js";

const STALE_AFTER_MS = 30_000;
const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
// A breach lives about 90 s on the page (see web/js/breach.js); the feed's word is not trusted past 3 minutes.
const BREACH_MAX_AGE_MS = 180_000;
const BREACH_MAX_SKEW_MS = 60_000;
const MAX_BREACHES = 200;
const LIVE_WITHIN_MS = 15_000; // an event older than this when it arrives is a replay: held, not told
const BREACH_MAP = "DeepDesert"; // the feed reports one map
const MAX_ROAMING = 100; // roaming worms held at once (the game has about nine a map)
// The third source: the Console's snapshot route, polled for the kinds the live stream does not carry (the agent's stream holds no storm, its objects route does).
const POLLED_KINDS = new Set(["storm", "coriolis"]);
const MAX_POLLED = 200;
const HEADING_STEP_DEG = 2; // a heading that moves less than this is not worth a new snapshot
const POLLED_MISSES = 3; // a source that answers 'not ready' keeps its last storms for this many polls, then they go
// The Console's yaw is Unreal's: degrees, 0 along +x, turning towards +y (the page's x is east and its y south, so the drawing takes it as it is). Checked
// against a recorded storm: its yaw equals atan2(dy, dx) of its own movement between polls (see the test), so the heading is the way the storm travels.
// Should a later sample ever disagree, this is the one number to change.
export const STORM_YAW_OFFSET_DEG = 0;

const round = (n) => Math.round(n);
// The feed's fall progress of a falling ship (contract field `p`): a JSON number strictly between 0 and 1, kept to two decimals; a value so
// near an end that it would round to 0 or 1 is kept at 0.01 or 0.99, so it stays strictly inside. Anything else (absent, a string,
// exactly 0 or 1, out of range, not finite) is no progress, and the ship is still shown (#207).
export function fallShare(p) {
  if (typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 1) return null;
  return Math.min(0.99, Math.max(0.01, Math.round(p * 100) / 100));
}

// What went wrong, in a word the page can explain. Never carries a URL or key.
// A feed event with its optional instance tag `pt` (#213) taken off: the event's own validator stays exact about every other key, and a tag that is
// not a partition makes the event untagged (shownOn), never refused. Returns [the event without pt, the raw tag].
// A tag that is present but not a partition id ("37x", -1, 1.5) is malformed: such an object or event is dropped, never shown as untagged on the
// default copy, because it may be another copy's (delta review N9). An absent or null tag is untagged.
export const badPt = (raw) => raw !== undefined && raw !== null && partitionOf(raw) === null;
function splitPt(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !Object.hasOwn(payload, "pt")) return [payload, undefined];
  const { pt, ...rest } = payload;
  return [rest, pt];
}

export function reasonFor(error) {
  const status = error?.status;
  if (status === 503) return "agent-down";
  if (status === 401 || status === 403) return "key-rejected";
  if (status === 429) return "too-many-streams";
  if (status === 404) return "no-realtime-route";
  return "network";
}

// What a map with two or more copies does with an object that names no copy (the feed's, until it sends `pt`), in one place (#213 review M1):
// "none" (the operator's decision, 2026-12-28: each map lists only its own) shows it on no copy, and the page says the layer is not
// available per sietch; "default" (their rule of 2026-12-24 until then) shows it on the default copy, noted "from one sietch, not named yet". Changing this constant (or the hub option) is all it takes: the page reads `untaggedHere` and
// `multi` from each snapshot.
export const UNTAGGED_ON_MULTI = "none";
// How long a map-type view keeps its default copy while that copy is down, rather than switching to another world (review M3).
export const DEFAULT_GRACE_MS = 10 * 60_000;
// The feed sends a full snapshot at least every 10 s (a live-mode server repeats an unchanged one every 10 s, a memory-mode one every 2 s). A feed that stays connected but sends none that the service accepts for this long (only refused ones, #210) has its fields and ships
// withdrawn: the bytes still arrive, so the link's own watchdog is satisfied and would keep old marks for ever (#226). A breach or a roaming worm is its own event and is not affected.
export const FEED_SNAPSHOT_MAX_AGE_MS = 60_000;

// The name of a thrown value for a log line, and nothing else of it (its message may carry the object's text). Total: a thrown null or undefined, a value with no name, and an error whose
// `name` is itself a getter that throws all give "unknown" (a catch that threw would end the frame the catch exists to protect).
function errorName(err) {
  try { return typeof err?.name === "string" && err.name ? err.name.slice(0, 40) : "unknown"; } catch { return "unknown"; }
}

export function createRealtimeHub({
  client,
  allowedKinds,
  feedKinds = [],
  pushHz = 2,
  maxObjects = 5000, // the limit of each sietch (instance) of a map, the same for every one, not one limit added over all of them (#233); objects that carry no sietch count as one
  historyMinutes = 60,
  now = Date.now,
  monotonic = null, // a clock that never steps, in ms (default: performance.now() when `now` is the default wall clock, else `now` itself): the age of the feed's last snapshot only (#241)
  log = () => {},
  timers = { setInterval, clearInterval, setTimeout, clearTimeout },
  loopDelay = null, // { start, stop, takeMaxMs }: the event loop's longest delay, for the feed expiry's log line (#306); none: the line says null
  // Running instances (sietches, #213): the operator's default per map type ({ HaggaBasin: 37 }) and the Console's partition list
  // (instances.js: { rows(type) -> [{ partition, name, alive }] }), for the names and for instances the stream does not see yet.
  defaultInstances = {},
  listStopped = false, // #445: offer the listed copies that are stopped too (host layers); the page shows them only when it is framed
  names = null,
  untaggedOnMulti = UNTAGGED_ON_MULTI,
  defaultGraceMs = DEFAULT_GRACE_MS
}) {
  const allowed = new Set(allowedKinds);
  const feedAllowed = new Set(feedKinds.filter((k) => FEED_KINDS.includes(k)));
  const FIELD_SIZES = new Set(["small", "medium", "large", "flour"]);
  const SLUG = /^[a-z0-9_-]{1,40}$/;
  let feedConnected = false;
  let feedReason = feedAllowed.size ? "starting" : "off";
  let feedAt = 0;
  const ageClock = monotonic ?? (now === Date.now ? () => performance.now() : now);
  // The copies the feed's own reading has named (`pt` on an object of a snapshot or on a roaming worm) since it connected, map type -> Set of partitions
  // (#335). A tag on a breach or a storm request comes from a game log and names no read copy, so it does not count.
  const named = new Map();
  const nameCopy = (type, pt) => { let set = named.get(type); if (!set) named.set(type, (set = new Set())); if (set.size < 64) set.add(pt); };
  // The copies a tagged breach or storm request has come from since the feed connected ("map|partition"). The feed reads one game log per configured
  // copy, so a copy with none may not be read at all: its page says so (`logQuiet`, the Deep Desert only, the one map whose log the feed reads).
  const logged = new Set();
  const nameLog = (type, pt) => { const k = `${type}|${pt}`; if (logged.size < 256 && !logged.has(k)) { logged.add(k); membership.add(type); } };
  let feedSnapAt = null; // the monotonic time of the feed's last accepted snapshot (null: none held), for FEED_SNAPSHOT_MAX_AGE_MS
  let snapshotExpiredLogged = false;
  let feedDiag = null; // the feed source's reader of what the expiry line says about it (#306): () => ({ bytesAgeMs, framesThrew })
  const tickMs = Math.round(1000 / pushHz);
  let ticking = false; // true only between start() and stop(): a tick driven by hand (the tests) is never judged late
  let lastTickMono = null;
  let lastLateTickLog = -Infinity;
  let lateSkipped = false; // the skip is used once: a service whose every tick is late still expires the feed's objects, one tick later
  let feedStale = false; // #240: the feed is connected but its snapshot expired (#226); the snapshot to the page says so (`feedStale`), so the page can tell it from an empty map
  let lastRejectLog = -Infinity;
  let lastSnapshotRefusedLog = -Infinity;
  let lastObjectSkippedLog = -Infinity;
  let lastStreamSkippedLog = -Infinity;
  let lastPolledSkippedLog = -Infinity;
  const stormSpawns = new Map(); // map key -> ms of the newest sandstorm spawn request the feed reported (an estimate of the next one is the page's, see web/js/stormSpawn.js)
  const history = createHistory({ minutes: historyMinutes });
  const index = new Map(); // id -> object (a Console stream object's id is "s:<partition>:<agent id>", see ingestSnap)
  const byAgent = new Map(); // agent id -> index id of a Console stream object, or null when two partitions use the same id (a position event names no partition)
  const viewers = new Set(); // { map, pt, send }: pt is the instance asked for, null for "the map's default instance"
  let polledSources = new Map(); // map type -> partitions the objects route reported (it can answer while the stream is down)
  let instanceSig = new Map(); // map type -> the list of instances as last told to the viewers
  const dirty = new Set(); // ids whose position changed since the last tick
  const membership = new Set(); // map keys whose set of objects changed
  let sourcesByMap = new Map();
  const notReadySince = new Map(); // `map|partition` -> when a source was first seen not ready, kept until it is ready (#533)
  let polledConnected = false;
  let connected = false;
  let reason = "starting";
  let lastEventAt = 0;
  let lastHistoryAt = 0;
  let stopped = true;
  let abort = null;
  let tickTimer = null;
  let wake = null;
  let version = 0; // grows when what a viewer would be told changes: the shared live picture (#384) is built again then

  // ---- instances (#213) ----------------------------------------------------------------------------
  // The running instances of a map type: the partitions the Console's stream or objects route reports now, and those its partition list
  // calls alive; in partition order, at most MAX_INSTANCES. Each is one world: an object tagged with a partition is shown on that
  // instance only. An object WITHOUT a tag (the feed's fields, ships, roaming worms and breaches until the feed sends `pt`) comes from
  // one instance nobody has named yet: see `untaggedOn`.
  const seen = new Map(); // map type -> partitions seen running since the service started
  // map type -> partitions seen running AT THE SAME TIME as another copy (the latch of review M1). Not the union over time: a one-copy map whose
  // partition id changes (a wipe or a re-creation: 8, then 84) never ran two copies, and stays single (delta review N1).
  const together = new Map();
  const notListed = new Set(); // "type|partition" logged once: a stream partition the Console's list does not have (review M4)
  const unknownPt = new Set(); // "type|partition" logged once: a feed tag that names no running copy (review L8)
  const defaultHold = new Map(); // map type -> { pt, at }: the default copy last told, and when it last ran (review M3)
  const listRows = (type) => names?.rows(type) || [];
  // The Console's list is in use when its last good answer had rows (an older Console answers 404: then the stream is believed).
  const listInUse = () => (typeof names?.listed === "function" ? names.listed() : Boolean(names));
  function running(type) {
    const listed = listInUse() ? new Set(listRows(type).map((r) => r.partition)) : null;
    const set = new Set();
    const fromStream = (pt) => {
      if (!validPartition(pt)) return;
      // With the list in use, a partition the list does not have is not a copy (the two id spaces are believed to agree; this guards it).
      if (listed && !listed.has(pt)) {
        const k = `${type}|${pt}`;
        if (notListed.size < 256 && !notListed.has(k)) { notListed.add(k); log("map.instance.not_listed", { map: type, partition: pt, note: "a stream partition the Console's partition list does not have; not counted as a copy" }); }
        return;
      }
      set.add(pt);
    };
    for (const s of sourcesByMap.get(type) || []) fromStream(s.partition);
    for (const pt of polledSources.get(type) || []) fromStream(pt);
    for (const r of listRows(type)) if (r.alive && validPartition(r.partition)) set.add(r.partition);
    const list = [...set].sort((a, b) => a - b).slice(0, MAX_INSTANCES);
    if (list.length) remember(seen, type, list);
    if (list.length >= 2) remember(together, type, list);
    return list;
  }
  function remember(m, type, list) {
    const had = m.get(type) || new Set();
    for (const pt of list) { had.delete(pt); had.add(pt); }
    while (had.size > MAX_INSTANCES * 4) had.delete(had.values().next().value);
    m.set(type, had);
  }
  // Does the map have two or more copies? Not the count of this instant (review M1): two or more running now, or, latched, two that have run at
  // the same time. With the Console's list, the listed copies that are alive or ran beside another (a restarting copy is still a copy); a list of
  // one copy makes the map single again. Without the list, latched until a restart (a copy removed for good is not seen to go).
  function multi(type, list = running(type)) {
    if (list.length >= 2) return true;
    // With no copy running that we know of (a restart before the Console's first answer, the Console unreachable, every copy down), the feed's own
    // tags are the proof of two (review of #336). Only then: a one-copy map whose partition id changed has two tags too, and stays single.
    // Tags of the game log (a breach, a storm request) count here too (#340).
    if (!list.length && new Set([...(named.get(type) || []), ...[...logged].filter((k) => k.startsWith(`${type}|`)).map((k) => Number(k.slice(type.length + 1)))]).size >= 2) return true;
    const both = together.get(type) || new Set();
    if (listInUse()) return listRows(type).filter((r) => r.alive || both.has(r.partition)).length >= 2;
    return both.size >= 2;
  }
  function defaultPartition(type) {
    const list = running(type);
    const wanted = defaultInstances?.[type];
    // the Hagga Basin opens on the first sietch by name (operator, 2026-12-28); the other maps on their lowest running partition, as before
    const pick = list.includes(wanted) ? wanted : (type === "HaggaBasin" ? byName(type, list) : list)[0] ?? null;
    const t = now();
    const hold = defaultHold.get(type);
    if (hold && list.includes(hold.pt)) { hold.at = t; hold.multi = multi(type, list); }
    // the previous default of a map with two or more copies is briefly down: keep it (its view shows nothing live) rather than show another
    // copy's world under the same link (review M3). A one-copy map is never held (delta review N1, N2): a new partition id is the same world
    // renumbered, and a stream that is down knows no copy at all (the view then is the whole map, as before).
    if (hold && hold.multi && hold.pt !== pick && !list.includes(hold.pt) && t - hold.at < defaultGraceMs) return hold.pt;
    if (pick !== null && (!hold || hold.pt !== pick)) defaultHold.set(type, { pt: pick, at: t, multi: multi(type, list) });
    return pick;
  }
  // A copy's name as the pages show it, before repeats are told apart (instances()): the Console's, else the map and the copy's place in its list.
  function plainName(type, pt, rows, list) {
    const name = rows.find((r) => r.partition === pt)?.name;
    if (name) return name;
    const n = (rows.length ? rows.map((r) => r.partition) : [...list]).sort((a, b) => a - b).indexOf(pt);
    return `${shortLabel(type)} ${(n >= 0 ? n : list.indexOf(pt)) + 1}`;
  }
  // The copies A to Z by that name, case ignored, numbers as numbers.
  function byName(type, list) {
    const rows = listRows(type);
    const name = new Map(list.map((pt) => [pt, plainName(type, pt, rows, list)]));
    return [...list].sort((a, b) => name.get(a).localeCompare(name.get(b), "en", { numeric: true, sensitivity: "base" }) || a - b);
  }
  // The default copy held while it is down (above), or null.
  function heldDefault(type) {
    const pt = defaultPartition(type);
    return pt !== null && !running(type).includes(pt) ? pt : null;
  }
  // A partition a visitor may ask for: running now, or one the Console still lists (a stopped instance: its link keeps working and shows nothing live).
  function knows(type, pt) {
    if (!Object.hasOwn(MAPS, type) || !validPartition(pt)) return false;
    return running(type).includes(pt) || listRows(type).some((r) => r.partition === pt) || heldDefault(type) === pt;
  }
  function instances(type) {
    const list = running(type);
    const rows = listRows(type);
    const named = new Map(rows.map((r) => [r.partition, r.name]));
    const def = defaultPartition(type);
    // the held default (down, for up to the grace time) stays on the list, marked `running: false`, so the copies that do run stay reachable from
    // the picker and from their links while the type key shows the held one (delta review N3)
    const shown = def !== null && !list.includes(def) ? [...list, def].sort((a, b) => a - b) : list;
    // #445: the listed copies that are stopped go after the running ones are counted, so the cap never drops a running one
    const stopped = listStopped ? rows.filter((r) => r.alive === false && validPartition(r.partition) && !shown.includes(r.partition)).map((r) => r.partition).slice(0, Math.max(0, MAX_INSTANCES - shown.length)) : [];
    const all = stopped.length ? [...shown, ...stopped].sort((a, b) => a - b) : shown;
    const out = all.map((pt) => {
      // a copy without a name is numbered by its place in the Console's list (partition order), so a number does not shift when another
      // copy stops; without the list, by its place among the running ones
      const e = { key: instanceKey(type, pt), partition: pt, name: plainName(type, pt, rows, list.includes(pt) ? list : all), named: Boolean(named.get(pt)), default: pt === def };
      if (!list.includes(pt)) e.running = false;
      if (stopped.includes(pt)) e.stopped = true;
      return e;
    });
    // names are unique on the picker: a repeat (two copies with one label, or a label equal to another copy's number) gets its place added
    const used = new Map();
    for (const e of out) used.set(e.name, (used.get(e.name) || 0) + 1);
    const taken = new Set();
    out.forEach((e, n) => {
      if (used.get(e.name) > 1 || taken.has(e.name)) { let k = n + 1; while (taken.has(`${e.name} (${k})`) || used.has(`${e.name} (${k})`)) k += 1; e.name = `${e.name} (${k})`; }
      taken.add(e.name);
    });
    return out;
  }
  // The instance a viewer sees: the one it asked for, else the map's default (null while no instance is known: then it sees the whole map, as before).
  const viewPt = (v) => v.pt ?? defaultPartition(v.map);
  // Are the objects that name no copy shown on copy `pt` of `type`? Never on a copy that is not running (review M2). On a map with one copy,
  // yes; on a map with two or more, the one switch UNTAGGED_ON_MULTI decides.
  function untaggedOn(type, pt) {
    const list = running(type);
    if (pt !== null && list.length && !list.includes(pt)) return false;
    if (pt !== null && !list.length && (seen.get(type)?.size || 0) > 0 && !(seen.get(type).has(pt))) return false;
    if (!multi(type)) return true;
    return untaggedOnMulti === "default" && pt !== null && pt === defaultPartition(type);
  }
  // Is object `o` of the same copy of `map` as tag `pt`? A side that names no copy stands for every copy of the map.
  const sameCopy = (o, map, pt) => o.m === map && (o.pt === undefined || pt === undefined || o.pt === pt);
  // Is an object shown on instance `pt` of its map? `untagged`: what untaggedOn says for this view. A view with no copy (`pt` null) is one of a map
  // with one, or of none in particular: there a tagged object is shown only where untagged ones are, so never on a map with two.
  const shownOn = (o, pt, untagged) => (o.pt === undefined || pt === null ? untagged : o.pt === pt);
  // A feed tag that names no running copy of its map: logged once (the object is then shown on no copy that runs). `frame`: the running copies
  // worked out once for one feed message (delta review N8).
  function checkPt(type, pt, frame) {
    if (pt === null) return;
    let list = frame?.get(type);
    if (!list) { list = running(type); frame?.set(type, list); }
    if (!list.length || list.includes(pt)) return;
    const k = `${type}|${pt}`;
    if (unknownPt.size < 256 && !unknownPt.has(k)) { unknownPt.add(k); log("map.feed.pt_unknown", { map: type, partition: pt }); }
  }
  let warnedMalformed = false;
  function malformedPt() {
    if (!warnedMalformed) { warnedMalformed = true; log("map.feed.pt_malformed", { note: "a feed object or event whose sietch tag is not a partition id was dropped" }); }
  }
  function objectsOf(mapKey, pt = null) {
    const untagged = untaggedOn(mapKey, pt);
    const out = [];
    // A view that knows no instance is shown the objects of every sietch of the map: it is bounded to maxObjects of the feed's and maxObjects of the stream's (the two sources each had that limit before
    // sietches had their own), in the order the hub holds them (the order they arrived). Breaches and roaming worms are their own events and are not counted.
    const room = pt === null ? { feed: maxObjects, other: maxObjects } : null;
    for (const o of index.values()) {
      if (o.m !== mapKey || !shownOn(o, pt, untagged)) continue;
      if (room && o.k !== "breach" && !o.r) {
        const side = o.st ? "feed" : "other";
        if (room[side] <= 0) continue;
        room[side] -= 1;
      }
      out.push(o);
    }
    return out;
  }

  // A falling ship's fall progress travels as `p` on the wire (the feed contract's name); inside the index it is `fp`, because `p` there
  // flags the polled source's objects. An object without one carries no `p` key at all, so the wire is what it was before (#207).
  const compact = (o) => (o.st
    ? (o.fp !== undefined ? { i: o.i, k: o.k, c: o.c, x: o.x, y: o.y, z: o.z, st: o.st, e: o.e, f: o.f, p: o.fp } : { i: o.i, k: o.k, c: o.c, x: o.x, y: o.y, z: o.z, st: o.st, e: o.e, f: o.f })
    : typeof o.h === "number" ? { i: o.i, k: o.k, c: o.c, x: o.x, y: o.y, z: o.z, h: o.h } : { i: o.i, k: o.k, c: o.c, x: o.x, y: o.y, z: o.z });

  // The three sources own different objects: a Console stream snapshot replaces only its
  // own objects, a feed snapshot only the feed's, and the polled snapshot only the polled ones (flag `p`).
  // Breaches and roaming worms arrive as their own events, not in snapshots, so a snapshot leaves them alone.
  function dropOwned(feed, withBreaches = false) {
    for (const [id, o] of index) {
      if (o.p || Boolean(o.st) !== feed || ((o.k === "breach" || o.r) && !withBreaches)) continue;
      index.delete(id);
      dirty.delete(id);
      membership.add(o.m);
    }
  }

  function status() {
    return {
      connected,
      reason: connected ? "ok" : reason,
      lastEventAt,
      objects: index.size,
      feed: { enabled: feedAllowed.size > 0, connected: feedConnected, reason: feedConnected ? "ok" : feedReason, lastEventAt: feedAt, kinds: [...feedAllowed] },
      viewers: viewers.size,
      kinds: [...allowed]
    };
  }

  function sendAll(event, payload, mapKey) {
    for (const v of viewers) if (!mapKey || v.map === mapKey) v.send(event, payload);
  }

  // What a viewer of `map` (and sietch `pt`, null for the default) is told: the "snap" event of a stream, and the shared live picture (#384).
  function snapshotOf(viewer) {
    const pt = viewPt(viewer);
    const untagged = untaggedOn(viewer.map, pt);
    const sources = sourcesByMap.get(viewer.map) || [];
    return {
      t: now(),
      objects: objectsOf(viewer.map, pt).map(compact),
      // this instance's own stream sources (all of the map's while no instance is known)
      sources: pt === null ? sources : sources.filter((s) => s.partition === pt),
      live: connected,
      feed: feedConnected,
      // #240, additive: present (true) only while the feed is connected but no snapshot has been accepted for FEED_SNAPSHOT_MAX_AGE_MS, so its fields and ships are withdrawn.
      ...(feedConnected && feedStale ? { feedStale: true } : {}),
      // The server's own clock, so a countdown is right on a browser whose clock is off.
      serverT: now(),
      // When the game last asked for a sandstorm on this instance (ms), or null: the page counts its window from it. A request that names no
      // instance is told only while the map has one running (see shownOn).
      stormSpawn: (pt !== null ? stormSpawns.get(instanceKey(viewer.map, pt)) : undefined) ?? (untagged ? stormSpawns.get(viewer.map) : undefined) ?? null,
      // #335, additive: present (true) when the feed names the copy shown, so its live layers are this copy's own and neither note is said.
      ...(pt !== null && named.get(viewer.map)?.has(pt) ? { feedTagged: true } : {}),
      // #335, additive: present (true) on a Deep Desert copy of two or more whose log has sent nothing, so silence is not read as "no worms, no storms".
      ...(feedConnected && pt !== null && viewer.map === BREACH_MAP && (feedAllowed.has("worm") || feedAllowed.has("storm-spawn")) && multi(viewer.map) && !logged.has(`${viewer.map}|${pt}`) ? { logQuiet: true } : {}),
      // #213, additive: the instance shown (its partition, or null), the map's running instances with their names, and whether the
      // objects that carry no instance (the feed's, until it tags them) are shown here; when not, the page says those layers are not
      // available per sietch yet.
      instance: pt,
      instances: instances(viewer.map),
      untaggedHere: untagged,
      // the map has two or more copies (latched, see multi): with untaggedHere the page notes that those objects may be from a different sietch
      multi: multi(viewer.map)
    };
  }
  const sendSnap = (viewer) => viewer.send("snap", snapshotOf(viewer));

  function setConnected(next, why) {
    if (connected === next && (next || reason === why)) return;
    connected = next;
    reason = next ? "ok" : why || "network";
    version += 1;
    if (!next) {
      // Never show frozen positions as live.
      dropOwned(false);
      byAgent.clear();
      sourcesByMap = new Map();
      for (const key of Object.keys(MAPS)) membership.add(key);
    }
    sendAll("status", status());
  }

  // The limit is each sietch's own (#233): one crowded sietch is cut at maxObjects and never takes the room of another. The counts are of one message, and a copy of an id already kept in
  // the message replaces it and is not counted again (unique ids, as before). A partition id is a number of 1 to 999999, so one message can name far more sietches than a map runs: at most
  // MAX_INSTANCES distinct sietches of one map are held from one message, and they are the LOWEST ids named (what running() offers too), whatever order the message names them in; the objects of
  // a ninth and later are left out. The objects that carry no sietch are one more group and are not one of the 8. So a message holds at most maxObjects x (MAX_INSTANCES + 1) x maps objects,
  // which is why no further fence over the whole message is needed.
  // keptSietches(pairs) is the set of sietches to hold from [mapKey, partition] pairs (partition null: no sietch).
  function keptSietches(pairs) {
    const named = new Map(); // map -> Set of partitions named
    for (const [mapKey, pt] of pairs) {
      if (pt === null) continue;
      if (!named.has(mapKey)) named.set(mapKey, new Set());
      named.get(mapKey).add(pt);
    }
    const keep = new Map();
    for (const [mapKey, set] of named) keep.set(mapKey, new Set([...set].sort((a, b) => a - b).slice(0, MAX_INSTANCES)));
    return keep;
  }
  // Returns true when the object is left out (a sietch that is not kept, or one over its limit); otherwise it is counted.
  function withinLimit(counts, keep, mapKey, pt, held, id) {
    if (pt !== null && !keep.get(mapKey)?.has(pt)) return true;
    if (held.has(id)) return false; // a copy of an id that is already kept replaces it: one object
    const key = `${mapKey}|${pt ?? 0}`;
    const n = counts.get(key) ?? 0;
    if (n + 1 > maxObjects) return true;
    counts.set(key, n + 1);
    return false;
  }

  // What one entry of the stream names, or null when it is not an object this hub keeps. The pre-pass that picks the sietches and the loop that keeps the objects both ask this one
  // function, so an object that is left out never takes one of the 8 places of a sietch (#247). A value that throws on conversion throws here: the callers guard it.
  function streamNamed(o, sources) {
    // The poll is the one source of storms and the Coriolis storm: should the stream ever carry them, they are not taken twice (not drawn twice).
    if (!o || !allowed.has(o.k) || POLLED_KINDS.has(o.k)) return null;
    const mapKey = mapKeyForRealtime(sources[o.s]?.map);
    if (!mapKey) return null;
    const x = Number(o.x);
    const y = Number(o.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || o.i === undefined || o.i === null || typeof o.i === "object") return null;
    // Every field the entry is kept with is read HERE, so an entry that throws when read (JSON can carry {"toString":1}) throws before it can name a sietch (#247).
    const c = String(o.c || "").slice(0, 96);
    const z = Number(o.z) || 0;
    // The object keeps the partition of its source (#213): it belongs to that instance only.
    return { mapKey, x, y, z, c, pt: partitionOf(sources[o.s]?.partition) };
  }

  function ingestSnap(payload) {
    const sources = Array.isArray(payload?.sources) ? payload.sources : [];
    const next = new Map();
    const perSietch = new Map(); // `${map}|${partition}` -> how many of its objects are kept: each sietch has the limit to itself (#233)
    const list = Array.isArray(payload?.objects) ? payload.objects : [];
    // Only the sietches an object that will be kept names; an entry whose reading throws names none (the same guard as the feed's, #247).
    const keep = keptSietches(list.map((o) => {
      try { const n = streamNamed(o, sources); return n ? [n.mapKey, n.pt] : [null, null]; } catch { return [null, null]; }
    }).filter(([m]) => m));
    let skipped = 0; // entries whose reading threw: skipped alone, the rest of the snapshot is used
    let lastError = "";
    for (const o of list) {
      try {
        const n = streamNamed(o, sources);
        if (!n) continue;
        const { mapKey, x, y, z, c, pt } = n;
        // Its id in the index carries the partition too, so two partitions that number alike cannot overwrite each other (K4); the wire keeps the agent's id.
        if (withinLimit(perSietch, keep, mapKey, pt, next, `s:${pt ?? 0}:${o.i}`)) continue;
        const entry = { i: o.i, k: o.k, c, m: mapKey, x: round(x), y: round(y), z: round(z) };
        if (pt !== null) entry.pt = pt;
        next.set(`s:${pt ?? 0}:${o.i}`, entry);
      } catch (err) { skipped += 1; lastError = errorName(err); } // the error's name only: its message may carry the entry's text
    }
    // Which maps' membership changed (an object came, went, or changed map)?
    for (const [id, o] of next) if (index.get(id)?.m !== o.m || !index.has(id)) membership.add(o.m);
    for (const [id, o] of index) if (!o.st && !o.p && next.get(id)?.m !== o.m) membership.add(o.m);
    dropOwned(false);
    byAgent.clear();
    for (const [id, o] of next) {
      index.set(id, o);
      byAgent.set(o.i, byAgent.has(o.i) ? null : id);
    }
    // One source per kind, copy by copy: a copy whose Console stream carries worms does not also show the feed's roaming ones (#335). A side that names no copy stands for all of the map's.
    const consoleWorms = [...next.values()].filter((o) => o.k === "worm");
    for (const [id, o] of index) if (o.r && consoleWorms.some((w) => sameCopy(w, o.m, o.pt))) { index.delete(id); dirty.delete(id); membership.add(o.m); }
    const byMap = new Map();
    const down = new Set(); // the sources of this snapshot that are not ready
    sources.forEach((s) => {
      try { // a source whose reading throws is skipped alone, like an object (#247)
        const key = mapKeyForRealtime(s?.map);
        if (!key) return;
        const list = byMap.get(key) || [];
        const partition = partitionOf(s?.partition) ?? 0;
        const ready = Boolean(s.ready);
        const who = `${key}|${partition}`;
        if (!ready) { down.add(who); if (!notReadySince.has(who)) notReadySince.set(who, now()); }
        list.push({ partition, ready, n: Number(s.n) || 0, ...(ready ? {} : { since: notReadySince.get(who) }) });
        byMap.set(key, list);
      } catch (err) { skipped += 1; lastError = errorName(err); }
    });
    if (skipped > 0) { const t1 = now(); if (t1 - lastStreamSkippedLog >= 60_000) { lastStreamSkippedLog = t1; log("map.stream.object_unreadable", { skipped, error: lastError, note: "a stream entry whose reading threw was skipped; the rest of the snapshot was used" }); } }
    for (const who of notReadySince.keys()) if (!down.has(who)) notReadySince.delete(who); // ready again, or no longer there
    sourcesByMap = byMap;
    for (const type of Object.keys(MAPS)) defaultPartition(type); // the copies seen running, and the default copy, are remembered as they arrive (review M1, M3)
    for (const key of byMap.keys()) membership.add(key);
  }

  function ingestPos(payload) {
    // A position event names the agent's id only, never a partition: an id two partitions share is not moved (the next snapshot places it).
    const key = (id) => (typeof id === "object" ? undefined : byAgent.get(id));
    for (const d of Array.isArray(payload?.d) ? payload.d : []) {
      if (!Array.isArray(d)) continue;
      const id = key(d[0]);
      const o = id ? index.get(id) : undefined;
      if (!o) continue;
      const x = Number(d[1]);
      const y = Number(d[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      o.x = round(x);
      o.y = round(y);
      o.z = round(Number(d[3]) || 0);
      dirty.add(id);
    }
    for (const agentId of Array.isArray(payload?.r) ? payload.r : []) {
      const id = key(agentId);
      const o = id ? index.get(id) : undefined;
      if (!o) continue;
      index.delete(id);
      dirty.delete(id);
      byAgent.delete(agentId);
      membership.add(o.m);
    }
  }

  // The second source: a full state snapshot of its kinds, every few seconds.
  // Everything is re-validated here; the feed is trusted to be ours, not to be tidy.
  // Returns false when the message is not a snapshot at all (no `objects` list): it is refused, logged and counted, and the feed's objects stay as they were
  // until a real snapshot replaces them (#210). An explicit empty list is a snapshot: it is what the feed sends when its data is stale, and it withdraws
  // every field and ship. One odd object costs only itself: a kind that has no state list in a snapshot (the feed's other kinds come as their own events)
  // is skipped like any other object that does not fit the contract.
  let feedRefused = 0;
  // A number as the feed means it: a number, or a string of one. Anything else (an object, a list, null, true) is not a number, and is never coerced: String() and
  // Number() throw on an object whose toString is not a function.
  const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  // What one object of the feed names (its map, place and class), or null when it is not an object this hub keeps (everything checked before its sietch tag). The pre-pass that picks the
  // sietches and the loop that keeps the objects both ask this one function (#247). A value that throws on conversion throws here: the callers guard it.
  function feedNamed(o) {
    if (!o || typeof o !== "object" || !feedAllowed.has(o.k) || !Object.hasOwn(FEED_STATES, o.k) || !FEED_STATES[o.k].includes(o.st)) return null;
    const m = mapKeyForFeed(o.map);
    const x = num(o.x);
    const y = num(o.y);
    if (!m || !Number.isFinite(x) || !Number.isFinite(y) || typeof o.i !== "string" || o.i.length < 1 || o.i.length > 64) return null;
    const c = typeof o.c === "string" ? o.c.toLowerCase() : "";
    if (o.k === "field" ? !FIELD_SIZES.has(c) : !SLUG.test(c)) return null;
    return { m, x, y, c };
  }
  function ingestFeed(payload) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.objects)) {
      feedRefused += 1;
      const t0 = now();
      if (t0 - lastSnapshotRefusedLog >= 60_000) { lastSnapshotRefusedLog = t0; log("map.feed.snapshot_refused", { refused: feedRefused, note: "a snapshot message without an objects list was not applied; the feed's objects stay until a real snapshot arrives" }); }
      return false;
    }
    const next = new Map();
    const perSietch = new Map(); // the feed's objects kept for each sietch of each map: each has the limit to itself (#233)
    const keep = keptSietches(payload.objects.map((o) => {
      try { const n = feedNamed(o); return n && !badPt(o.pt) ? [n.m, partitionOf(o.pt)] : [null, null]; } catch { return [null, null]; } // only the sietches an object that will be kept names (#247); an object that cannot be read names none
    }).filter(([m]) => m));
    const frame = new Map(); // the running copies per map, worked out once for this message (delta review N8)
    let skipped = 0; // objects whose reading threw: skipped alone
    let lastError = ""; // the name of the last error that skipped one (#227)
    for (const o of payload.objects) {
      try { // one object can never end the frame: whatever a value turns out to be, the object alone is skipped (#210)
        const n = feedNamed(o);
        if (!n) continue;
        const { m, x, y, c } = n;
        if (badPt(o.pt)) { malformedPt(); continue; }
        const pt = partitionOf(o.pt);
        if (withinLimit(perSietch, keep, m, pt, next, pt === null ? `f:${o.i}` : `f:${pt}:${o.i}`)) continue;
        const e = num(o.e);
        const f = num(o.f);
        const obj = {
          i: `f:${o.i}`, k: o.k, c, m, x: round(x), y: round(y), z: round(num(o.z) || 0), st: o.st,
          // A bubbling field has a time (the feed's measured eruption); a bloom has one only when the feed sends its end (#180: it sends none today, kynes-feed#85 waits for a check on a server) and it is
          // not flour; a settled field and a ship carry none: a time would be a guess, and for a ship one derived from who is near.
          e: (o.st === "pre" || (o.st === "bloom" && c !== "flour")) && Number.isFinite(e) && e > 0 ? round(e) : 0,
          f: Number.isFinite(f) ? Math.round(Math.min(1, Math.max(0, f)) * 1000) / 1000 : -1
        };
        // A falling ship's fall progress `p` (#207): a number strictly between 0 and 1, kept to two decimals; on any other object, or out of range, there is none.
        const fp = o.k === "ship" && o.st === "falling" ? fallShare(o.p) : null;
        if (fp !== null) obj.fp = fp;
        // The feed's instance tag `pt` (optional, additive): an object that carries one is shown on that instance only. Its id carries it too,
        // because a field's id is its place and the same field exists in every copy of the map (the wire keeps the feed's id: a view shows one instance).
        if (pt !== null) { obj.pt = pt; checkPt(m, pt, frame); }
        next.set(pt === null ? obj.i : `f:${pt}:${o.i}`, obj);
      } catch (err) { skipped += 1; lastError = errorName(err); } // the error's name only (#227): its message may carry the object's text
    }
    if (skipped > 0) { const t1 = now(); if (t1 - lastObjectSkippedLog >= 60_000) { lastObjectSkippedLog = t1; log("map.feed.object_unreadable", { skipped, error: lastError, note: "a feed object whose reading threw was skipped; the rest of the snapshot was used" }); } }
    // A map whose objects in this snapshot carry no tag at all is read unsplit again (the feed's switch is off): its copies are no longer named.
    const tags = new Map(); // map -> the tags of its objects in this snapshot
    for (const o of next.values()) { let set = tags.get(o.m); if (!set) tags.set(o.m, (set = new Set())); set.add(o.pt ?? null); }
    for (const [m, set] of tags) {
      if (set.size === 1 && set.has(null)) { if (named.delete(m)) membership.add(m); continue; }
      for (const pt of set) if (pt !== null && !named.get(m)?.has(pt)) { nameCopy(m, pt); membership.add(m); }
    }
    for (const [id, o] of next) {
      const old = index.get(id);
      if (!old || old.m !== o.m || old.pt !== o.pt || old.st !== o.st || old.e !== o.e || old.f !== o.f || old.fp !== o.fp || old.x !== o.x || old.y !== o.y) membership.add(o.m);
    }
    for (const [id, o] of index) if (o.st && o.k !== "breach" && !o.r && !next.has(id)) membership.add(o.m);
    const t = now();
    dropOwned(true);
    for (const [id, o] of next) index.set(id, o);
    feedAt = t;
    feedSnapAt = ageClock();
    snapshotExpiredLogged = false;
    if (feedStale) { feedStale = false; for (const key of Object.keys(MAPS)) membership.add(key); } // an empty accepted snapshot changes no object, so say it by a fresh snapshot
    setFeedConnected(true);
    return true;
  }

  // The third source: the Console's snapshot of the kinds the live stream does not carry (storms and the Coriolis storm), polled every few seconds.
  // It replaces only its own objects (flag `p`, ids `p:<id>`) and never touches the stream's. A storm's heading comes from its yaw (degrees, 0 = east);
  // without one the page draws a circle.
  function headingOf(o) {
    const raw = o?.yaw;
    // Only a number, or a non-blank string of one, is a yaw: '' , ' ', [], true and null are 'no heading' (Number() would call them 0 or 1).
    if (!(typeof raw === "number" || (typeof raw === "string" && raw.trim() !== ""))) return undefined;
    const yaw = Number(raw) + STORM_YAW_OFFSET_DEG;
    if (!Number.isFinite(yaw)) return undefined;
    return Math.round((((yaw % 360) + 360) % 360) * 10) / 10;
  }
  // Returns false when the answer is not a snapshot at all (no objects list, no sources list): the caller counts that as a miss, never as 'no storms'.
  // An object's id carries its source (map and partition), so two partitions that number their objects alike never overwrite each other. A source that
  // says it is not ready keeps its last storms for POLLED_MISSES polls: its silence is not a storm blowing out.
  function ingestObjects(payload) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.objects) || !Array.isArray(payload.sources)) return false;
    const sources = payload.sources;
    // The same guard as the stream's snapshot and the feed's (#247, #210, #275): a source or an entry whose reading throws (a value that cannot be converted) is skipped alone, counted,
    // and logged once a minute with the error's name only; the rest of the answer is used, so one bad value is not a failed poll that drops every storm after the allowed misses.
    let skipped = 0;
    let lastError = "";
    // Each source is read once, and only here: its key, its map, its partition and whether it is ready. A source that cannot be read is null, and its objects go with it.
    const info = sources.map((src, s) => {
      try {
        if (!src || typeof src !== "object") return null;
        return { key: `${src.map}.${src.partition ?? s}`, map: mapKeyForRealtime(src.map), pt: partitionOf(src.partition), ready: src.ready !== false };
      } catch (err) { skipped += 1; lastError = errorName(err); return null; }
    });
    const notReady = new Set(info.filter((si) => si && !si.ready).map((si) => si.key));
    const next = new Map();
    for (const o of payload.objects) {
      try {
        if (!o || !POLLED_KINDS.has(o.k) || !allowed.has(o.k)) continue;
        // The source index is a whole number inside the list and nothing else: `info["__proto__"]` would reach Array.prototype and half-build an entry (review of #275).
        const si = Number.isInteger(o.s) && o.s >= 0 && o.s < info.length ? info[o.s] : null;
        if (!si || notReady.has(si.key)) continue;
        const m = si.map;
        const x = Number(o.x);
        const y = Number(o.y);
        if (!m || !Number.isFinite(x) || !Number.isFinite(y) || o.i === undefined || o.i === null || String(o.i).length > 64) continue;
        if (next.size >= MAX_POLLED) break;
        const h = headingOf(o);
        const entry = { i: `p:${si.key}:${o.i}`, src: si.key, k: o.k, c: String(o.c || "").slice(0, 96), m, x: round(x), y: round(y), z: round(Number(o.z) || 0), p: true };
        if (h !== undefined) entry.h = h;
        if (si.pt !== null) entry.pt = si.pt;
        next.set(entry.i, entry); // set only when every field was read: an entry is taken whole or not at all
      } catch (err) { skipped += 1; lastError = errorName(err); } // the error's name only: its message may carry the entry's text
    }
    if (skipped > 0) { const t1 = now(); if (t1 - lastPolledSkippedLog >= 60_000) { lastPolledSkippedLog = t1; log("map.polled.object_unreadable", { skipped, error: lastError, note: "a polled source or object whose reading threw was skipped; the rest of the answer was used" }); } }
    for (const [id, o] of next) {
      const old = index.get(id);
      // `sh` is the heading the viewers were last TOLD (a snapshot); a slow drift is compared with that, so it can never pile up unseen.
      const turned = old && o.h !== undefined && old.sh !== undefined && Math.min(Math.abs(old.sh - o.h), 360 - Math.abs(old.sh - o.h)) > HEADING_STEP_DEG;
      if (!old || old.m !== o.m || (old.sh === undefined) !== (o.h === undefined) || turned) { membership.add(o.m); if (o.h !== undefined) o.sh = o.h; }
      else { if (old.sh !== undefined) o.sh = old.sh; if (old.x !== o.x || old.y !== o.y) dirty.add(id); }
    }
    for (const [id, o] of [...index]) {
      if (!o.p || next.has(id)) continue;
      // A held storm that is missing keeps its place for the allowed misses when its source says not ready, and also when a source or an entry of this answer could not be read (it may be that one): the same grace a failed poll had.
      if ((notReady.has(o.src) || skipped > 0) && (o.pm || 0) + 1 < POLLED_MISSES) { o.pm = (o.pm || 0) + 1; continue; }
      membership.add(o.m); index.delete(id); dirty.delete(id);
    }
    for (const [id, o] of next) index.set(id, o);
    const polled = new Map();
    for (const si of info) {
      if (!si || !si.map || si.pt === null || !si.ready) continue;
      polled.set(si.map, [...(polled.get(si.map) || []), si.pt]);
    }
    polledSources = polled;
    for (const type of Object.keys(MAPS)) defaultPartition(type);
    polledConnected = true;
    return true;
  }
  // The polled objects go (the poll failed for a while, or the service stops): never show a frozen storm as live.
  function dropPolled() {
    for (const [id, o] of index) {
      if (!o.p) continue;
      index.delete(id);
      dirty.delete(id);
      membership.add(o.m);
    }
    polledSources = new Map();
    polledConnected = false;
  }

  function setFeedConnected(next, why) {
    if (feedConnected === next && (next || feedReason === why)) return;
    feedConnected = next;
    feedReason = next ? "ok" : why || "network";
    version += 1;
    if (!next) {
      dropOwned(true, true); feedSnapAt = null; named.clear(); logged.clear();
      if (feedStale) { feedStale = false; for (const key of Object.keys(MAPS)) membership.add(key); } // a different state now (the link is down): the page drops the "paused" line
    }
    sendAll("status", status());
  }

  // A feed `worm` event: one breach changing state. The payload is {id, state, x, y, at} and nothing
  // else (see web/js/breach.js); the feed reports one map, the Deep Desert. A breach only moves
  // forward (breaching, breached, gone), and an event that is old when it arrives (the feed replays
  // the open ones to a new stream) is held but not drawn as new.
  function ingestBreach(payload) {
    if (!feedAllowed.has("worm")) return;
    const [body, rawPt] = splitPt(payload);
    const b = validateBreach(body);
    const t = now();
    if (!b) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    const ageMs = t - b.at * 1000;
    if (ageMs > BREACH_MAX_AGE_MS || ageMs < -BREACH_MAX_SKEW_MS) return;
    if (badPt(rawPt)) return malformedPt();
    const pt = partitionOf(rawPt); // the feed's instance tag, when it sends one (#213)
    checkPt(BREACH_MAP, pt);
    const key = pt === null ? `w:${b.id}` : `w:${pt}:${b.id}`;
    const old = index.get(key);
    const rank = (st) => BREACH_STATES.indexOf(st);
    if (old && rank(b.state) < rank(old.st)) return;
    if (!old && [...index.values()].filter((o) => o.k === "breach").length >= MAX_BREACHES) return;
    // `e` is when the breach reached its look: for "gone" it keeps the time of the state before, so the mound it left
    // behind is drawn for its full 45 s (the page names it Gone at once).
    const e = b.state === "gone" && old ? old.e : b.at * 1000;
    const o = { i: key, k: "breach", c: "", m: BREACH_MAP, x: b.x, y: b.y, z: 0, st: b.state, e, f: -1 };
    if (pt !== null) { o.pt = pt; nameLog(BREACH_MAP, pt); }
    index.set(key, o);
    membership.add(BREACH_MAP);
    feedAt = t;
  }

  // A feed `storm-spawn` event: {map, at} and nothing else (see web/js/stormSpawn.js). Only the newest request of a map is kept; the page makes the window from it.
  function ingestStormSpawn(payload) {
    if (!feedAllowed.has("storm-spawn")) return;
    const [body, rawPt] = splitPt(payload);
    const s = validateStormSpawn(body, Object.keys(MAPS));
    const t = now();
    if (!s || s.at * 1000 - t > STORM_SKEW_MS) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    const ms = s.at * 1000;
    if (badPt(rawPt)) return malformedPt();
    const pt = partitionOf(rawPt); // the feed's instance tag, when it sends one (#213): kept per instance
    checkPt(s.map, pt);
    if (pt !== null) nameLog(s.map, pt);
    const slot = pt === null ? s.map : instanceKey(s.map, pt);
    if (ms <= (stormSpawns.get(slot) ?? 0)) return;
    stormSpawns.set(slot, ms);
    // at most a few slots per map (review L8): the oldest request of the map goes first
    const mine = [...stormSpawns].filter(([k]) => k === s.map || k.startsWith(`${s.map}-`));
    if (mine.length > MAX_INSTANCES + 1) stormSpawns.delete(mine.sort((x, y) => x[1] - y[1])[0][0]);
    membership.add(s.map);
    feedAt = t;
  }

  // A feed `roam` event: one roaming worm at one reading. The payload is {id, map, x, y, at, moving} and nothing else (see web/js/roam.js). The worm is
  // drawn at the exact reported point, with no delay; the newest reading of each id wins; one not heard of for ROAM_MAX_AGE_MS is dropped (tick).
  function ingestRoam(payload) {
    if (!feedAllowed.has("roam")) return;
    const [body, rawPt] = splitPt(payload);
    const r = validateRoam(body, Object.keys(MAPS));
    const t = now();
    const ageMs = r ? t - r.at * 1000 : 0;
    if (!r || ageMs > ROAM_MAX_AGE_MS || ageMs < -BREACH_MAX_SKEW_MS) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    if (badPt(rawPt)) return malformedPt();
    const pt = partitionOf(rawPt); // the feed's instance tag, when it sends one (#213)
    if (pt !== null && !named.get(r.map)?.has(pt)) { nameCopy(r.map, pt); membership.add(r.map); }
    // One source per kind: where the Console's own stream carries this copy's worms, the feed's are not drawn twice.
    for (const o of index.values()) if (o.k === "worm" && !o.r && !o.p && sameCopy(o, r.map, pt ?? undefined)) return;
    checkPt(r.map, pt);
    const key = pt === null ? `r:${r.id}` : `r:${pt}:${r.id}`;
    const old = index.get(key);
    const st = r.moving ? "moving" : "still";
    const e = r.at * 1000;
    if (old && e < old.e) return;
    if (!old && [...index.values()].filter((o) => o.r).length >= MAX_ROAMING) return;
    if (!old || old.m !== r.map || old.st !== st) membership.add(r.map);
    if (old && (old.x !== r.x || old.y !== r.y)) dirty.add(key);
    const entry = { i: key, k: "worm", c: "", m: r.map, x: r.x, y: r.y, z: 0, st, e, f: -1, r: true, u: t };
    if (pt !== null) entry.pt = pt;
    index.set(key, entry);
    feedAt = t;
  }

  function pruneRoaming(t) {
    for (const [id, o] of index) {
      if (o.r && t - o.u > ROAM_MAX_AGE_MS) { index.delete(id); dirty.delete(id); membership.add(o.m); }
    }
  }

  function pruneBreaches(t) {
    for (const [id, o] of index) {
      if (o.k === "breach" && t - o.e > BREACH_MAX_AGE_MS) { index.delete(id); membership.add(o.m); }
    }
  }

  function historyKey(mapKey) {
    if (!Object.hasOwn(MAPS, mapKey)) return mapKey;
    const pt = defaultPartition(mapKey);
    return pt === null ? mapKey : instanceKey(mapKey, pt);
  }

  function onEvent({ event, data }) {
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      return;
    }
    if (event === "snap") {
      ingestSnap(payload);
      lastEventAt = now();
      setConnected(true);
    } else if (event === "pos") {
      ingestPos(payload);
      lastEventAt = now();
    }
  }

  function tick() {
    const t = now();
    const mono = ageClock();
    const gapMs = lastTickMono === null ? 0 : mono - lastTickMono;
    lastTickMono = mono;
    // #306: a tick that comes more than two intervals after the one before it (the loop was away: the data the socket holds has not been read yet) judges nothing
    // about the feed. It says so, and the next on-time tick decides.
    const late = ticking && gapMs > 2 * tickMs;
    pruneBreaches(t);
    pruneRoaming(t);
    // #226: no snapshot accepted for too long while the link stays up: the fields and ships are withdrawn (once; a new accepted snapshot brings them back)
    const expired = feedSnapAt !== null && mono - feedSnapAt > FEED_SNAPSHOT_MAX_AGE_MS;
    const skip = expired && late && !lateSkipped;
    lateSkipped = skip;
    if (late && mono - lastLateTickLog >= 60_000) {
      lastLateTickLog = mono;
      log("map.feed.late_tick", { gapMs: Math.round(gapMs), tickMs, snapshotAgeMs: feedSnapAt === null ? null : Math.round(mono - feedSnapAt), skippedExpiry: skip, note: "the previous tick was over two intervals ago, so the event loop was away; a late tick does not expire the feed's objects" });
    }
    if (expired && !skip) {
      const snapshotAgeMs = Math.round(mono - feedSnapAt);
      feedSnapAt = null;
      feedStale = true;
      for (const key of Object.keys(MAPS)) membership.add(key); // viewers already connected get a fresh snapshot carrying `feedStale`
      dropOwned(true);
      if (!snapshotExpiredLogged) {
        snapshotExpiredLogged = true;
        let diag = null; try { diag = feedDiag ? feedDiag() : null; } catch { /* the reader is only for the line */ }
        let loopDelayMaxMs = null; try { loopDelayMaxMs = loopDelay ? loopDelay.takeMaxMs() : null; } catch { /* likewise */ }
        log("map.feed.snapshot_expired", { maxAgeMs: FEED_SNAPSHOT_MAX_AGE_MS, snapshotAgeMs, bytesAgeMs: diag?.bytesAgeMs ?? null, framesThrew: diag?.framesThrew ?? null, snapsRefused: feedRefused, loopDelayMaxMs, note: "no snapshot was accepted for this long while the feed stayed connected; its fields and ships were withdrawn until one is" });
      }
    }
    // A map whose list of instances (or their names) changed gets a fresh snapshot: the page's picker follows.
    for (const key of Object.keys(MAPS)) {
      const sig = JSON.stringify(instances(key));
      if (instanceSig.get(key) !== sig) { instanceSig.set(key, sig); membership.add(key); }
    }
    const deltas = new Map(); // map type -> dirty objects
    for (const id of dirty) {
      const o = index.get(id);
      if (!o || membership.has(o.m)) continue;
      const list = deltas.get(o.m) || [];
      list.push(o);
      deltas.set(o.m, list);
    }
    for (const v of viewers) {
      if (membership.has(v.map)) { sendSnap(v); continue; }
      const pt = viewPt(v);
      const untagged = untaggedOn(v.map, pt);
      const d = (deltas.get(v.map) || []).filter((o) => shownOn(o, pt, untagged)).map((o) => [o.i, o.x, o.y, o.z]);
      if (d.length) v.send("pos", { t, d });
    }
    if (membership.size || dirty.size) version += 1;
    dirty.clear();
    membership.clear();

    if ((connected || polledConnected) && t - lastHistoryAt >= history.intervalMs) {
      lastHistoryAt = t;
      // Each source is recorded and told only while it is up: a stream that is down must not read as every worm gone, nor a failed poll as every storm gone.
      // One record per running instance (#213); a map with no instance known keeps one record under its type key, as before.
      for (const key of Object.keys(MAPS)) {
        const list = running(key);
        for (const pt of list.length ? list : [null]) {
          const objects = objectsOf(key, pt).filter((o) => (o.p ? polledConnected : connected));
          history.record(pt === null ? key : instanceKey(key, pt), objects, t);
        }
      }
    }
  }

  async function runUpstream() {
    let backoff = BACKOFF_MIN_MS;
    while (!stopped) {
      abort = new AbortController();
      let watchdog = null;
      try {
        const response = await client.openStream("/api/realtime/stream", { signal: abort.signal });
        const decoder = new TextDecoder();
        let lastBytes = now();
        const parser = createSseParser((e) => {
          backoff = BACKOFF_MIN_MS;
          onEvent(e);
        }, () => { lastBytes = now(); });
        watchdog = timers.setInterval(() => {
          if (now() - lastBytes > STALE_AFTER_MS) abort?.abort();
        }, 5_000);
        for await (const chunk of response.body) parser.push(decoder.decode(chunk, { stream: true }));
        setConnected(false, "network");
      } catch (error) {
        if (!stopped) {
          const why = error?.name === "AbortError" ? "network" : reasonFor(error);
          log("map.realtime.disconnected", { reason: why, status: error?.status || 0 });
          setConnected(false, why);
        }
      } finally {
        if (watchdog) timers.clearInterval(watchdog);
      }
      if (stopped) break;
      await new Promise((resolve) => {
        wake = resolve;
        timers.setTimeout(resolve, backoff);
      });
      backoff = Math.min(BACKOFF_MAX_MS, backoff * 2);
    }
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      ticking = true;
      lastTickMono = null;
      try { loopDelay?.start(); } catch { /* the meter is only for the log */ }
      tickTimer = timers.setInterval(tick, tickMs);
      void runUpstream();
    },
    stop() {
      stopped = true;
      ticking = false;
      try { loopDelay?.stop(); } catch { /* likewise */ }
      abort?.abort();
      wake?.();
      if (tickTimer) timers.clearInterval(tickTimer);
    },
    tick,
    ingest: onEvent,
    ingestFeed,
    setFeedDiagnostics(fn) { feedDiag = typeof fn === "function" ? fn : null; },
    ingestObjects,
    dropPolled,
    ingestBreach,
    ingestStormSpawn,
    ingestRoam,
    setFeedConnected,
    setConnected,
    subscribe(viewer) {
      const entry = { map: viewer.map, pt: validPartition(viewer.pt) ? viewer.pt : null, send: viewer.send };
      viewers.add(entry);
      entry.send("status", status());
      sendSnap(entry);
      return () => viewers.delete(entry);
    },
    viewerCount: () => viewers.size,
    status,
    liveSnapshot: (map, pt = null) => snapshotOf({ map, pt: validPartition(pt) ? pt : null }),
    liveVersion: () => version,
    // A type key ("HaggaBasin") is the map's default instance; an instance key ("HaggaBasin-37") is that instance.
    history: (mapKey, sinceT) => history.since(historyKey(mapKey), sinceT),
    historySpan: (mapKey) => history.span(historyKey(mapKey)),
    instances,
    defaultPartition,
    knows,
    singleInstance: (type) => !multi(type),
    untaggedOn
  };
}

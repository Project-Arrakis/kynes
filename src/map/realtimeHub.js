// realtimeHub.js -- ONE upstream stream from the Console, many browsers.
//
// Privacy by construction: an object whose kind is not on the allow-list is
// dropped the moment it arrives, so it is never held in memory and no later
// bug in a route or a filter can hand it to a visitor. (With the recommended
// key, which lacks Players: read, the Console never sends players at all.)
//
// Browsers get batched deltas at pushHz, not the agent's 10 Hz firehose.

import { createSseParser } from "./sse.js";
import { MAPS, mapKeyForRealtime, mapKeyForFeed } from "./catalog.js";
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
export function reasonFor(error) {
  const status = error?.status;
  if (status === 503) return "agent-down";
  if (status === 401 || status === 403) return "key-rejected";
  if (status === 429) return "too-many-streams";
  if (status === 404) return "no-realtime-route";
  return "network";
}

export function createRealtimeHub({
  client,
  allowedKinds,
  feedKinds = [],
  pushHz = 2,
  maxObjects = 5000,
  historyMinutes = 60,
  now = Date.now,
  log = () => {},
  timers = { setInterval, clearInterval, setTimeout, clearTimeout }
}) {
  const allowed = new Set(allowedKinds);
  const feedAllowed = new Set(feedKinds.filter((k) => FEED_KINDS.includes(k)));
  const FIELD_SIZES = new Set(["small", "medium", "large", "flour"]);
  const SLUG = /^[a-z0-9_-]{1,40}$/;
  let feedConnected = false;
  let feedReason = feedAllowed.size ? "starting" : "off";
  let feedAt = 0;
  let lastRejectLog = -Infinity;
  const stormSpawns = new Map(); // map key -> ms of the newest sandstorm spawn request the feed reported (an estimate of the next one is the page's, see web/js/stormSpawn.js)
  const history = createHistory({ minutes: historyMinutes });
  const index = new Map(); // id -> object
  const viewers = new Set(); // { map, send }
  const dirty = new Set(); // ids whose position changed since the last tick
  const membership = new Set(); // map keys whose set of objects changed
  let sourcesByMap = new Map();
  let polledConnected = false;
  let connected = false;
  let reason = "starting";
  let lastEventAt = 0;
  let lastHistoryAt = 0;
  let stopped = true;
  let abort = null;
  let tickTimer = null;
  let wake = null;

  function objectsOf(mapKey) {
    const out = [];
    for (const o of index.values()) if (o.m === mapKey) out.push(o);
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

  function sendSnap(viewer) {
    viewer.send("snap", {
      t: now(),
      objects: objectsOf(viewer.map).map(compact),
      sources: sourcesByMap.get(viewer.map) || [],
      live: connected,
      feed: feedConnected,
      // The server's own clock, so a countdown is right on a browser whose clock is off.
      serverT: now(),
      // When the game last asked for a sandstorm on this map (ms), or null: the page counts its window from it.
      stormSpawn: stormSpawns.get(viewer.map) ?? null
    });
  }

  function setConnected(next, why) {
    if (connected === next && (next || reason === why)) return;
    connected = next;
    reason = next ? "ok" : why || "network";
    if (!next) {
      // Never show frozen positions as live.
      dropOwned(false);
      sourcesByMap = new Map();
      for (const key of Object.keys(MAPS)) membership.add(key);
    }
    sendAll("status", status());
  }

  function ingestSnap(payload) {
    const sources = Array.isArray(payload?.sources) ? payload.sources : [];
    const next = new Map();
    let total = 0;
    for (const o of Array.isArray(payload?.objects) ? payload.objects : []) {
      // The poll is the one source of storms and the Coriolis storm: should the stream ever carry them, they are not taken twice (not drawn twice).
      if (!o || !allowed.has(o.k) || POLLED_KINDS.has(o.k)) continue;
      const mapKey = mapKeyForRealtime(sources[o.s]?.map);
      if (!mapKey) continue;
      const x = Number(o.x);
      const y = Number(o.y);
      if (!Number.isFinite(x) || !Number.isFinite(y) || o.i === undefined || o.i === null) continue;
      if (++total > maxObjects) break;
      next.set(o.i, { i: o.i, k: o.k, c: String(o.c || "").slice(0, 96), m: mapKey, x: round(x), y: round(y), z: round(Number(o.z) || 0) });
    }
    // Which maps' membership changed (an object came, went, or changed map)?
    for (const [id, o] of next) if (index.get(id)?.m !== o.m || !index.has(id)) membership.add(o.m);
    for (const [id, o] of index) if (!o.st && !o.p && next.get(id)?.m !== o.m) membership.add(o.m);
    dropOwned(false);
    for (const [id, o] of next) index.set(id, o);
    // One source per kind: a map whose Console stream carries worms does not also show the feed's roaming ones.
    const consoleWormMaps = new Set([...next.values()].filter((o) => o.k === "worm").map((o) => o.m));
    for (const [id, o] of index) if (o.r && consoleWormMaps.has(o.m)) { index.delete(id); dirty.delete(id); membership.add(o.m); }
    const byMap = new Map();
    sources.forEach((s) => {
      const key = mapKeyForRealtime(s?.map);
      if (!key) return;
      const list = byMap.get(key) || [];
      list.push({ partition: Number(s.partition) || 0, ready: Boolean(s.ready), n: Number(s.n) || 0 });
      byMap.set(key, list);
    });
    sourcesByMap = byMap;
    for (const key of byMap.keys()) membership.add(key);
  }

  function ingestPos(payload) {
    for (const d of Array.isArray(payload?.d) ? payload.d : []) {
      const o = index.get(d?.[0]);
      if (!o) continue;
      const x = Number(d[1]);
      const y = Number(d[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      o.x = round(x);
      o.y = round(y);
      o.z = round(Number(d[3]) || 0);
      dirty.add(o.i);
    }
    for (const id of Array.isArray(payload?.r) ? payload.r : []) {
      const o = index.get(id);
      if (!o) continue;
      index.delete(id);
      dirty.delete(id);
      membership.add(o.m);
    }
  }

  // The second source: a full state snapshot of its kinds, every few seconds.
  // Everything is re-validated here; the feed is trusted to be ours, not to be tidy.
  function ingestFeed(payload) {
    const next = new Map();
    for (const o of Array.isArray(payload?.objects) ? payload.objects : []) {
      if (!o || !feedAllowed.has(o.k) || !FEED_STATES[o.k].includes(o.st)) continue;
      const m = mapKeyForFeed(o.map);
      const x = Number(o.x);
      const y = Number(o.y);
      if (!m || !Number.isFinite(x) || !Number.isFinite(y) || typeof o.i !== "string" || o.i.length < 1 || o.i.length > 64) continue;
      const c = String(o.c || "").toLowerCase();
      if (o.k === "field" ? !FIELD_SIZES.has(c) : !SLUG.test(c)) continue;
      if (next.size >= maxObjects) break;
      const e = Number(o.e);
      const f = Number(o.f);
      const obj = {
        i: `f:${o.i}`, k: o.k, c, m, x: round(x), y: round(y), z: round(Number(o.z) || 0), st: o.st,
        // Only a bubbling field has a time (the feed's measured eruption); an erupted field and a ship carry none: an end or a landing time would be a guess, and for a ship one derived from who is near.
        e: o.st === "pre" && Number.isFinite(e) && e > 0 ? round(e) : 0,
        f: Number.isFinite(f) ? Math.round(Math.min(1, Math.max(0, f)) * 1000) / 1000 : -1
      };
      // A falling ship's fall progress `p` (#207): a number strictly between 0 and 1, kept to two decimals; on any other object, or out of range, there is none.
      const fp = o.k === "ship" && o.st === "falling" ? fallShare(o.p) : null;
      if (fp !== null) obj.fp = fp;
      next.set(obj.i, obj);
    }
    for (const [id, o] of next) {
      const old = index.get(id);
      if (!old || old.m !== o.m || old.st !== o.st || old.e !== o.e || old.f !== o.f || old.fp !== o.fp || old.x !== o.x || old.y !== o.y) membership.add(o.m);
    }
    for (const [id, o] of index) if (o.st && o.k !== "breach" && !o.r && !next.has(id)) membership.add(o.m);
    const t = now();
    dropOwned(true);
    for (const [id, o] of next) index.set(id, o);
    feedAt = t;
    setFeedConnected(true);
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
    const sourceKey = (s) => { const src = sources[s]; return src && typeof src === "object" ? `${src.map}.${src.partition ?? s}` : null; };
    const notReady = new Set(sources.map((src, s) => (src && src.ready === false ? sourceKey(s) : null)).filter(Boolean));
    const next = new Map();
    for (const o of payload.objects) {
      if (!o || !POLLED_KINDS.has(o.k) || !allowed.has(o.k)) continue;
      const sk = sourceKey(o.s);
      if (sk === null || notReady.has(sk)) continue;
      const m = mapKeyForRealtime(sources[o.s]?.map);
      const x = Number(o.x);
      const y = Number(o.y);
      if (!m || !Number.isFinite(x) || !Number.isFinite(y) || o.i === undefined || o.i === null || String(o.i).length > 64) continue;
      if (next.size >= MAX_POLLED) break;
      const h = headingOf(o);
      const entry = { i: `p:${sk}:${o.i}`, src: sk, k: o.k, c: String(o.c || "").slice(0, 96), m, x: round(x), y: round(y), z: round(Number(o.z) || 0), p: true };
      if (h !== undefined) entry.h = h;
      next.set(entry.i, entry);
    }
    for (const [id, o] of next) {
      const old = index.get(id);
      // `sh` is the heading the viewers were last TOLD (a snapshot); a slow drift is compared with that, so it can never pile up unseen.
      const turned = old && o.h !== undefined && old.sh !== undefined && Math.min(Math.abs(old.sh - o.h), 360 - Math.abs(old.sh - o.h)) > HEADING_STEP_DEG;
      if (!old || old.m !== o.m || (old.sh === undefined) !== (o.h === undefined) || turned) { membership.add(o.m); if (o.h !== undefined) o.sh = o.h; }
      else { if (old.sh !== undefined) o.sh = old.sh; if (old.x !== o.x || old.y !== o.y) dirty.add(id); }
    }
    for (const [id, o] of [...index]) {
      if (!o.p || next.has(id)) continue;
      if (notReady.has(o.src) && (o.pm || 0) + 1 < POLLED_MISSES) { o.pm = (o.pm || 0) + 1; continue; }
      membership.add(o.m); index.delete(id); dirty.delete(id);
    }
    for (const [id, o] of next) index.set(id, o);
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
    polledConnected = false;
  }

  function setFeedConnected(next, why) {
    if (feedConnected === next && (next || feedReason === why)) return;
    feedConnected = next;
    feedReason = next ? "ok" : why || "network";
    if (!next) dropOwned(true, true);
    sendAll("status", status());
  }

  // A feed `worm` event: one breach changing state. The payload is {id, state, x, y, at} and nothing
  // else (see web/js/breach.js); the feed reports one map, the Deep Desert. A breach only moves
  // forward (breaching, breached, gone), and an event that is old when it arrives (the feed replays
  // the open ones to a new stream) is held but not drawn as new.
  function ingestBreach(payload) {
    if (!feedAllowed.has("worm")) return;
    const b = validateBreach(payload);
    const t = now();
    if (!b) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    const ageMs = t - b.at * 1000;
    if (ageMs > BREACH_MAX_AGE_MS || ageMs < -BREACH_MAX_SKEW_MS) return;
    const key = `w:${b.id}`;
    const old = index.get(key);
    const rank = (st) => BREACH_STATES.indexOf(st);
    if (old && rank(b.state) < rank(old.st)) return;
    if (!old && [...index.values()].filter((o) => o.k === "breach").length >= MAX_BREACHES) return;
    // `e` is when the breach reached its look: for "gone" it keeps the time of the state before, so the mound it left
    // behind is drawn for its full 45 s (the page names it Gone at once).
    const e = b.state === "gone" && old ? old.e : b.at * 1000;
    const o = { i: key, k: "breach", c: "", m: BREACH_MAP, x: b.x, y: b.y, z: 0, st: b.state, e, f: -1 };
    index.set(key, o);
    membership.add(BREACH_MAP);
    feedAt = t;
  }

  // A feed `storm-spawn` event: {map, at} and nothing else (see web/js/stormSpawn.js). Only the newest request of a map is kept; the page makes the window from it.
  function ingestStormSpawn(payload) {
    if (!feedAllowed.has("storm-spawn")) return;
    const s = validateStormSpawn(payload, Object.keys(MAPS));
    const t = now();
    if (!s || s.at * 1000 - t > STORM_SKEW_MS) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    const ms = s.at * 1000;
    if (ms <= (stormSpawns.get(s.map) ?? 0)) return;
    stormSpawns.set(s.map, ms);
    membership.add(s.map);
    feedAt = t;
  }

  // A feed `roam` event: one roaming worm at one reading. The payload is {id, map, x, y, at, moving} and nothing else (see web/js/roam.js). The worm is
  // drawn at the exact reported point, with no delay; the newest reading of each id wins; one not heard of for ROAM_MAX_AGE_MS is dropped (tick).
  function ingestRoam(payload) {
    if (!feedAllowed.has("roam")) return;
    const r = validateRoam(payload, Object.keys(MAPS));
    const t = now();
    const ageMs = r ? t - r.at * 1000 : 0;
    if (!r || ageMs > ROAM_MAX_AGE_MS || ageMs < -BREACH_MAX_SKEW_MS) {
      if (t - lastRejectLog >= 60_000) { lastRejectLog = t; log("map.feed.rejected", { events: 1 }); }
      return;
    }
    // One source per kind: where the Console's own stream carries worms, the feed's are not drawn twice.
    for (const o of index.values()) if (o.k === "worm" && !o.r && !o.p && o.m === r.map) return;
    const key = `r:${r.id}`;
    const old = index.get(key);
    const st = r.moving ? "moving" : "still";
    const e = r.at * 1000;
    if (old && e < old.e) return;
    if (!old && [...index.values()].filter((o) => o.r).length >= MAX_ROAMING) return;
    if (!old || old.m !== r.map || old.st !== st) membership.add(r.map);
    if (old && (old.x !== r.x || old.y !== r.y)) dirty.add(key);
    index.set(key, { i: key, k: "worm", c: "", m: r.map, x: r.x, y: r.y, z: 0, st, e, f: -1, r: true, u: t });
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
    pruneBreaches(t);
    pruneRoaming(t);
    const deltas = new Map();
    for (const id of dirty) {
      const o = index.get(id);
      if (!o || membership.has(o.m)) continue;
      const list = deltas.get(o.m) || [];
      list.push([o.i, o.x, o.y, o.z]);
      deltas.set(o.m, list);
    }
    for (const v of viewers) {
      if (membership.has(v.map)) sendSnap(v);
      else if (deltas.has(v.map)) v.send("pos", { t, d: deltas.get(v.map) });
    }
    dirty.clear();
    membership.clear();

    if ((connected || polledConnected) && t - lastHistoryAt >= history.intervalMs) {
      lastHistoryAt = t;
      // Each source is recorded and told only while it is up: a stream that is down must not read as every worm gone, nor a failed poll as every storm gone.
      for (const key of Object.keys(MAPS)) {
        const objects = objectsOf(key).filter((o) => (o.p ? polledConnected : connected));
        history.record(key, objects, t);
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
      tickTimer = timers.setInterval(tick, Math.round(1000 / pushHz));
      void runUpstream();
    },
    stop() {
      stopped = true;
      abort?.abort();
      wake?.();
      if (tickTimer) timers.clearInterval(tickTimer);
    },
    tick,
    ingest: onEvent,
    ingestFeed,
    ingestObjects,
    dropPolled,
    ingestBreach,
    ingestStormSpawn,
    ingestRoam,
    setFeedConnected,
    setConnected,
    subscribe(viewer) {
      const entry = { map: viewer.map, send: viewer.send };
      viewers.add(entry);
      entry.send("status", status());
      sendSnap(entry);
      return () => viewers.delete(entry);
    },
    viewerCount: () => viewers.size,
    status,
    history: (mapKey, sinceT) => history.since(mapKey, sinceT),
    historySpan: (mapKey) => history.span(mapKey)
  };
}

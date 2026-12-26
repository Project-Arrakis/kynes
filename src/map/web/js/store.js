// store.js -- everything the page knows, and how it hears about changes.
// No DOM in here: the renderer and the panels read it and subscribe to it.

import { classifyStatic, classifyLive } from "./names.js";
import { breachLook } from "./breach.js";
import { at } from "./base.js";
import { apiMapKey } from "./sietch.js";

const HISTORY_KINDS = new Set(["worm", "storm", "coriolis", "breach"]);
const FRAME_MS = 5000;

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

export function createStore({ fetchImpl = (...a) => fetch(...a), EventSourceImpl = globalThis.EventSource, now = () => Date.now() } = {}) {
  const handlers = new Map();
  const on = (name, fn) => { (handlers.get(name) || handlers.set(name, new Set()).get(name)).add(fn); return () => handlers.get(name).delete(fn); };
  const emit = (name, arg) => { for (const fn of handlers.get(name) || []) fn(arg); };

  const s = {
    config: null, mapKey: null, mapDef: null,
    // #213: the instance (sietch) asked for (its partition, or null for the map's default), the one the server shows, the map's running
    // instances as the last snapshot listed them, whether objects of no known instance are shown here, and the data's word on resources.
    instance: null, shown: null, instances: null, untaggedHere: true, resourcesHere: null,
    items: [], byUid: new Map(),
    live: new Map(), // id -> { ...classifyLive, x, y, z, px, py, t0 }
    frames: [], seed: null, nextCycleAt: null, stale: false, resources: null, resourcesOmitted: 0,
    status: { connected: false, reason: "connecting", objects: 0 },
    scrub: null, // null = live; otherwise epoch ms being replayed
    followTrails: new Map(), // id -> [[t,x,y]] for kinds history does not keep
    etag: null, es: null, poll: null, framer: null, gen: 0, loadedStaticOnce: false, noStatic: false
  };

  async function getJson(url, headers) {
    const response = await fetchImpl(url, { headers, cache: "no-store" });
    if (response.status === 304) return { notModified: true };
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    return { body: await response.json(), etag: response.headers.get("etag") };
  }

  async function loadConfig() {
    s.config = (await getJson(at("/api/map/config"))).body;
    return s.config;
  }

  function setStatic(rows, meta) {
    const previousActive = new Set(s.items.filter((i) => i.cat === "spice_active").map((i) => i.uid));
    s.items = rows.map(classifyStatic);
    s.byUid = new Map(s.items.map((i) => [i.uid, i]));
    s.seed = meta.seed || null;
    s.nextCycleAt = meta.nextCycleAt || null;
    s.stale = Boolean(meta.stale);
    s.resources = meta.resources === "live" || meta.resources === "stale" ? meta.resources : null; // where ore, scrap and plants come from: the live feed, or null for the Console's own markers
    s.resourcesOmitted = s.resources && Number.isInteger(meta.resourcesOmitted) && meta.resourcesOmitted > 0 ? meta.resourcesOmitted : 0; // nodes the feed left out for its size cap (plants first)
    if (s.loadedStaticOnce) {
      for (const item of s.items) if (item.cat === "spice_active" && !previousActive.has(item.uid)) emit("bloom", item);
    }
    s.loadedStaticOnce = true;
    emit("static", s);
  }

  async function refreshStatic(gen) {
    try {
      const r = await getJson(at(`/api/map/data?map=${encodeURIComponent(apiMapKey(s.mapKey, s.instance))}`), s.etag ? { "if-none-match": s.etag } : undefined);
      if (gen !== s.gen) return;
      s.noStatic = false;
      if (r.notModified) return;
      s.etag = r.etag;
      s.resourcesHere = ["not-per-sietch", "from-one-sietch"].includes(r.body.resourcesHere) ? r.body.resourcesHere : null;
      setStatic(r.body.rows, r.body);
    } catch (e) {
      if (gen !== s.gen) return;
      s.noStatic = true;
      emit("static", s);
      // #217: the server refuses (400) a named copy that is not running; the sietch list this page read may be a few minutes old. Said once per opening.
      if (e?.status === 400 && s.instance !== null && !s.refusedOnce) { s.refusedOnce = true; emit("refused", s); }
    }
  }

  function applySnap(p) {
    const t = now();
    const next = new Map();
    if (Number.isFinite(p.serverT)) s.skew = p.serverT - t;
    s.feedLive = Boolean(p.feed);
    // #213 (additive: an older server sends none of these): the instance shown, the map's running instances, and the untagged rule
    s.shown = Number.isInteger(p.instance) ? p.instance : null;
    s.untaggedHere = p.untaggedHere !== false;
    s.multi = p.multi === true;
    if (Array.isArray(p.instances)) {
      const sig = JSON.stringify(p.instances);
      if (sig !== s.instancesSig) { s.instancesSig = sig; s.instances = p.instances; emit("instances", s); }
    }
    s.stormSpawn = Number.isFinite(p.stormSpawn) ? p.stormSpawn : null; // when the game last asked for a sandstorm here (the server's ms), or null
    const sn = serverNow();
    for (const o of p.objects || []) {
      // A breach that has already run its course shows nothing (a page opened late, a stale feed).
      if (o.k === "breach" && breachLook(o.st, sn - o.e).phase === "none") continue;
      const old = s.live.get(o.i);
      const base = old || classifyLive(o, s.mapKey);
      const fresh = base;
      fresh.z = o.z;
      if (!(old && old.cat === "storm" && old.x === o.x && old.y === o.y)) settle(fresh, o.x, o.y, t, !old); // a storm that has not moved keeps its carried line
      if (typeof o.h === "number") fresh.h = o.h; else delete fresh.h; // a storm's heading in degrees (0 = east), when the Console reports one
      if (o.st) {
        // The feed's own state: fields (pre, bloom, post) and ships (falling, landed, waiting).
        fresh.erupted = old && old.st === "pre" && o.st === "bloom";
        Object.assign(fresh, { st: o.st, e: o.e || 0, f: typeof o.f === "number" ? o.f : -1 });
        // a falling ship's fall progress, a share of the fall (shipLook.js checks it again); absent when the feed sends none (#207)
        if (typeof o.p === "number") fresh.p = o.p; else delete fresh.p;
        if (fresh.erupted) pendingBlooms.push(fresh);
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
    emit("live", s);
    for (const item of pendingBlooms.splice(0)) emit("bloom", item);
  }

  // Server time now (the server's clock, as of the last snapshot).
  const serverNow = () => now() + (s.skew || 0);

  const pendingBlooms = [];

  function applyPos(p) {
    const t = now();
    for (const d of p.d || []) {
      const o = s.live.get(d[0]);
      if (!o) continue;
      o.z = d[3];
      if (!(o.cat === "storm" && o.x === d[1] && o.y === d[2])) settle(o, d[1], d[2], t, false); // a storm that has not moved keeps its carried line
      const trail = s.followTrails.get(o.id);
      if (trail) {
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(last[1] - o.x, last[2] - o.y) > 150) { trail.push([t, o.x, o.y]); if (trail.length > 600) trail.shift(); }
      }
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
  function settle(o, nx, ny, t, fresh) {
    const [cx, cy] = fresh ? [nx, ny] : livePos(o, t);
    const m = o.cat === "storm" && !fresh ? measureMotion(o, cx, cy, nx, ny, t) : null;
    const jump = fresh || (m && m.snap);
    o.px = jump ? nx : cx; o.py = jump ? ny : cy; o.x = nx; o.y = ny; o.t0 = t;
    delete o.vx; delete o.vy; delete o.vmax; delete o.speed;
    if (o.cat === "storm") { o.tm = t; if (m?.state) Object.assign(o, m.state); }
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
    const span = 1000 / (s.config?.pushHz || 2) * 1.15;
    const k = Math.min(1, Math.max(0, el / span));
    return [o.px + (o.x - o.px) * k, o.py + (o.y - o.py) * k];
  }

  function connect(gen) {
    if (!s.config) return;
    const es = new EventSourceImpl(at(`/api/map/stream?map=${encodeURIComponent(apiMapKey(s.mapKey, s.instance))}`));
    s.es = es;
    const parse = (fn) => (e) => { try { fn(JSON.parse(e.data)); } catch { /* ignore a bad frame */ } };
    es.addEventListener("snap", parse((p) => { if (gen === s.gen) applySnap(p); }));
    es.addEventListener("pos", parse((p) => { if (gen === s.gen) applyPos(p); }));
    es.addEventListener("status", parse((p) => { if (gen === s.gen) { s.status = p; emit("status", s); } }));
    es.onerror = () => { if (gen === s.gen) { s.status = { ...s.status, connected: false, reason: "reconnecting" }; emit("status", s); } };
  }

  // Locally appended history frames, so the scrubber needs no re-download.
  function recordFrame() {
    const o = [];
    const sn = serverNow();
    for (const e of s.live.values()) {
      if (!HISTORY_KINDS.has(e.cat)) continue;
      if (e.cat === "breach") { if (breachLook(e.st, sn - e.e).phase !== "none") o.push([e.id, e.cat, Math.round(e.x), Math.round(e.y), e.st]); }
      else if (e.cat === "storm") { const [x, y] = livePos(e, now()); o.push([e.id, e.cat, Math.round(x), Math.round(y)]); } // the carried position, so a replay moves smoothly
      else o.push([e.id, e.cat, Math.round(e.x), Math.round(e.y)]);
    }
    if (!s.status.connected) return;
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
    clearInterval(s.poll); clearInterval(s.framer);
    Object.assign(s, { refusedOnce: false, mapKey: def.key, instance: Number.isInteger(partition) ? partition : null, shown: null, instances: null, instancesSig: null, resourcesHere: null, untaggedHere: true, multi: false, mapDef: def, items: [], byUid: new Map(), live: new Map(), frames: [], etag: null, scrub: null, loadedStaticOnce: false, seed: null, nextCycleAt: null, followTrails: new Map(), skew: 0, feedLive: false, stormSpawn: null });
    emit("map", s);
    connect(gen);
    await Promise.allSettled([
      refreshStatic(gen),
      getJson(at(`/api/map/history?map=${encodeURIComponent(apiMapKey(def.key, s.instance))}`)).then((r) => { if (gen === s.gen) { s.frames = (r.body.frames || []).concat(s.frames); emit("history", s); } })
    ]);
    s.poll = setInterval(() => refreshStatic(gen), 15000);
    s.framer = setInterval(recordFrame, FRAME_MS);
  }

  // ---- Replay: what the world looked like at time t -------------------------
  const ghosts = new Map();
  function ghost(id, cat) {
    let g = ghosts.get(id);
    if (!g) ghosts.set(id, (g = classifyLive({ i: id, k: cat, c: "" }, s.mapKey)));
    return g;
  }

  function framesAround(t) {
    const f = s.frames;
    if (!f.length) return null;
    if (t <= f[0].t) return [f[0], f[0], 0];
    if (t >= f[f.length - 1].t) return [f[f.length - 1], f[f.length - 1], 0];
    let lo = 0, hi = f.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid].t <= t) lo = mid; else hi = mid; }
    return [f[lo], f[hi], (t - f[lo].t) / (f[hi].t - f[lo].t)];
  }

  // Where breaches show in the recording: when each id (and each of its states) first appears. Rebuilt only when the frames change.
  let breachCache = { n: -1, last: -1, began: new Map(), marks: [] };
  function breachIndex() {
    const last = s.frames.length ? s.frames[s.frames.length - 1].t : 0;
    if (breachCache.n === s.frames.length && breachCache.last === last) return breachCache;
    const began = new Map();
    const marks = [];
    const seen = new Set();
    for (const fr of s.frames) {
      for (const r of fr.o) {
        if (r[1] !== "breach") continue;
        const key = `${r[0]}|${r[4] || "breaching"}`;
        if (!began.has(key)) began.set(key, fr.t);
        if (!seen.has(r[0])) { seen.add(r[0]); marks.push({ t: fr.t, x: r[2], y: r[3] }); }
      }
    }
    breachCache = { n: s.frames.length, last, began, marks };
    return breachCache;
  }

  // Objects to draw: [{ item, x, y }]. Live: everything held. Scrubbing: history kinds only.
  function drawable(t) {
    if (s.scrub === null) {
      const out = [];
      const sn = serverNow();
      for (const e of s.live.values()) {
        if (e.cat === "breach" && breachLook(e.st, sn - e.e).phase === "none") continue;
        const [x, y] = livePos(e, t);
        out.push({ item: e, x, y });
      }
      return out;
    }
    const b = framesAround(s.scrub);
    if (!b) return [];
    const [a, c, k] = b;
    const next = new Map(c.o.map((r) => [r[0], r]));
    const marks = breachIndex();
    return a.o.map((r) => {
      const n = next.get(r[0]) || r;
      const item = ghost(r[0], r[1]);
      // A breach replays from the moment the recording first saw it in its state.
      // A gone breach keeps the mound clock of the state before it, as it does live.
      if (r[1] === "breach") {
        item.st = r[4] || "breaching";
        const keys = item.st === "gone" ? ["breached", "breaching", "gone"] : [item.st];
        item.e = keys.map((k) => marks.began.get(`${r[0]}|${k}`)).find((v) => v !== undefined) ?? s.scrub;
      }
      return { item, x: r[2] + (n[2] - r[2]) * k, y: r[3] + (n[3] - r[3]) * k };
    });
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

  function setScrub(t) { s.scrub = t; emit("scrub", s); }
  const span = () => (s.frames.length ? { from: s.frames[0].t, to: s.frames[s.frames.length - 1].t } : null);

  const breachMarks = () => breachIndex().marks;
  // How long ago a breach's current state began, on the clock being shown (the live one, or the replay's).
  const breachAge = (item, wall) => (s.scrub === null ? serverNow() : wall) - item.e;

  return { s, on, serverNow, breachMarks, breachAge, loadConfig, openMap, drawable, livePos, trail, trailTimed, followTrail, setScrub, span, refreshStatic: () => refreshStatic(s.gen) };
}

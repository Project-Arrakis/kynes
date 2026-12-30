// The page's side of the shared live picture (#384): asked for on a timer, never a frozen one shown as live, nothing asked
// while hidden, and the stream when there is no such route.
import test from "node:test";
import assert from "node:assert/strict";

import { createLivePoller, liveInterval, LIVE } from "../src/map/web/js/live.js";
import { createStore } from "../src/map/web/js/store.js";

// A clock and timers the test drives.
function world(start = 1_000_000) {
  let t = start;
  let id = 0;
  const due = new Map();
  const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok)); };
  return {
    now: () => t,
    timers: { setTimeout: (fn, ms) => { id += 1; due.set(id, { at: t + ms, fn }); return id; }, clearTimeout: (n) => due.delete(n) },
    async run(ms) {
      const end = t + ms;
      await settle();
      for (;;) {
        const next = [...due].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await settle();
      }
      t = end;
    }
  };
}
const answer = (status, body, headers = {}) => new Response(status === 304 ? null : JSON.stringify(body ?? {}), { status, headers: { "content-type": "application/json", ...headers } });
const picture = (t, objects = []) => ({ v: 1, status: { connected: true, reason: "ok", objects: objects.length }, snap: { t, serverT: t, objects, live: true, feed: true } });

function poller(w, serve, extra = {}) {
  const seen = { asks: [], pictures: [], stale: 0, gone: 0 };
  const p = createLivePoller({
    url: "/api/map/live?map=HaggaBasin", intervalMs: 1000, now: w.now, timers: w.timers, random: () => 0.5,
    fetchImpl: async (url, opts) => { seen.asks.push({ url, at: w.now(), etag: opts.headers["if-none-match"] ?? null, signal: opts.signal }); return serve(seen.asks.length, opts); },
    onPicture: (body, meta) => seen.pictures.push({ t: body.snap.t, skew: meta.skew }), onStale: () => { seen.stale += 1; }, onGone: () => { seen.gone += 1; }, ...extra
  });
  return { p, seen };
}

test("live page: the mark says whether and how often to ask", () => {
  assert.equal(liveInterval(undefined), null);
  assert.equal(liveInterval("stream"), null);
  assert.equal(liveInterval("poll"), 1000);
  assert.equal(liveInterval("poll:2000"), 2000);
  assert.equal(liveInterval("poll:5"), LIVE.MIN_MS);
  assert.equal(liveInterval("poll:99999"), LIVE.MAX_MS);
});

test("live page: asked again after the interval with the tag, an unchanged answer draws nothing, the clock comes from the Date header", async () => {
  const w = world(Date.UTC(2026, 11, 29, 12, 0, 0));
  const { p, seen } = poller(w, (n) => (n === 1 ? answer(200, picture(w.now() + 5000), { etag: '"a"', date: new Date(w.now() + 5000).toUTCString() }) : answer(304, null, { etag: '"a"' })));
  p.start();
  await w.run(3000);
  p.close();
  assert.deepEqual(seen.asks.map((a) => a.etag), [null, '"a"', '"a"', '"a"']);
  assert.equal(seen.asks[1].at - seen.asks[0].at, 1000);
  assert.equal(seen.pictures.length, 1);
  assert.equal(seen.pictures[0].skew, 5500); // the header is cut to whole seconds: half a second is added
  assert.equal(seen.stale, 0);
});

test("live page: no newer picture for 15 s is said once (a copy kept by a proxy while the service hangs), and a newer one ends it", async () => {
  const w = world();
  let t = w.now();
  let fresh = true;
  const { p, seen } = poller(w, () => { if (fresh) t = w.now(); return answer(200, picture(t)); });
  p.start();
  await w.run(2000);
  fresh = false; // the same picture again and again
  await w.run(14_000);
  assert.equal(seen.stale, 0);
  await w.run(6000);
  assert.equal(seen.stale, 1);
  assert.equal(seen.pictures.length, 3);
  fresh = true;
  await w.run(2000);
  p.close();
  assert.ok(seen.pictures.length > 3);
  assert.equal(seen.stale, 1);
});

test("live page: an old picture on first sight is not drawn", async () => {
  const w = world();
  const { p, seen } = poller(w, () => answer(200, picture(w.now() - LIVE.OLD_MS - 1000)));
  p.start();
  await w.run(100);
  p.close();
  assert.equal(seen.pictures.length, 0);
  assert.equal(seen.stale, 1);
});

test("live page: failures wait longer each time, and a retry-after is kept", async () => {
  const w = world();
  const { p, seen } = poller(w, (n) => { if (n === 7) return answer(429, {}, { "retry-after": "45" }); throw new Error("refused"); });
  p.start();
  await w.run(200_000);
  p.close();
  const gaps = seen.asks.slice(1, 9).map((a, i) => a.at - seen.asks[i].at);
  assert.deepEqual(gaps, [2000, 4000, 8000, 16_000, 30_000, 30_000, 45_000, 30_000]);
  assert.equal(seen.stale, 1);
});

test("live page: an ask that hangs is dropped", async () => {
  const w = world();
  const { p, seen } = poller(w, (n, opts) => new Promise((_ok, no) => opts.signal.addEventListener("abort", () => no(new Error("aborted")))));
  p.start();
  await w.run(LIVE.GIVE_UP_MS + 2100);
  p.close();
  assert.ok(seen.asks[0].signal.aborted);
  assert.equal(seen.asks.length, 2);
});

test("live page: no such route, three times over: the caller is told and nothing more is asked", async () => {
  const w = world();
  const { p, seen } = poller(w, () => answer(404));
  p.start();
  await w.run(120_000);
  p.close();
  assert.equal(seen.gone, 1);
  assert.equal(seen.asks.length, LIVE.MISSING);
});

test("live page: nothing is asked while the page is hidden; looking again asks at once, in full", async () => {
  const w = world();
  let hidden = false;
  const { p, seen } = poller(w, () => answer(200, picture(w.now()), { etag: '"a"' }), { isHidden: () => hidden });
  p.start();
  await w.run(100);
  hidden = true;
  await w.run(60_000);
  assert.equal(seen.asks.length, 1);
  hidden = false;
  p.wake();
  await w.run(10);
  p.close();
  assert.equal(seen.asks.length, 2);
  assert.equal(seen.asks[1].etag, null);
  assert.equal(seen.stale, 0);
});

// ---- the store in this mode --------------------------------------------------------------------------------------------
const CFG = { pushHz: 2, maps: [{ key: "HaggaBasin", label: "Hagga Basin", bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 } }], kinds: [], instances: { HaggaBasin: [] } };
const worm = { i: 1, k: "worm", c: "BP_Crea_SandwormArrakis_C", x: 10, y: 20, z: 0 };

async function storeInPollMode(t, live, frames = [], history = null) {
  const w = world();
  const asked = [];
  const streams = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).includes("/api/map/config")) return answer(200, CFG);
    if (String(url).includes("/api/map/live")) return live(w, asked.filter((u) => u.includes("/live")).length);
    if (history && String(url).includes("/api/map/history")) return history();
    return answer(200, { rows: [], frames: String(url).includes("/api/map/history") ? frames : [] }, { etag: '"d"' });
  };
  class FakeSource { constructor(url) { streams.push(url); } addEventListener() {} close() {} }
  const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: w.now, timers: w.timers, liveMs: 1000 });
  t.after(() => { store.s.es?.close(); clearInterval(store.s.poll); clearInterval(store.s.framer); });
  await store.loadConfig();
  const opened = store.openMap("HaggaBasin"); // it waits for the history: a test that holds that back does not wait for it
  if (!history) await opened;
  await w.run(100);
  return { w, store, asked, streams };
}

test("live store: the page asks the live route instead of holding a stream, and shows its objects and status", async (t) => {
  const { store, asked, streams } = await storeInPollMode(t, (w) => answer(200, picture(w.now(), [worm])));
  assert.ok(asked.includes("/api/map/live?map=HaggaBasin"), asked.join(", "));
  assert.equal(streams.length, 0);
  assert.equal(store.s.live.size, 1);
  assert.equal(store.s.status.connected, true);
});

test("live store: a picture that stops moving is not left on the map as live", async (t) => {
  let frozen = null;
  const { w, store } = await storeInPollMode(t, (clock, n) => { frozen ??= clock.now(); return answer(200, picture(frozen, [worm])); });
  assert.equal(store.s.live.size, 1);
  await w.run(20_000);
  assert.equal(store.s.live.size, 0);
  assert.equal(store.s.status.connected, false);
  assert.equal(store.s.status.reason, "reconnecting");
});

test("live store: a service without the route gets the stream, as before", async (t) => {
  const { w, store, streams } = await storeInPollMode(t, () => answer(404));
  await w.run(30_000);
  assert.deepEqual(streams, ["/api/map/stream?map=HaggaBasin"]);
  assert.equal(typeof store.s.es.close, "function");
});

// ---- independent review of #384 -----------------------------------------------------------------------------------------
test("live page: after a picture, asks that fail or are told to wait do not leave it live past 15 s, and a long wait is cut", async () => {
  const w = world();
  const { p, seen } = poller(w, (n) => (n === 1 ? answer(200, picture(w.now())) : answer(429, {}, { "retry-after": "3600" })));
  p.start();
  await w.run(LIVE.HELD_MS + 100);
  assert.equal(seen.stale, 1);
  await w.run(LIVE.RETRY_MAX_MS);
  assert.ok(seen.asks.length >= 3, `asked ${seen.asks.length} times`);
  p.close();
});

test("live page: looked at again after a long while, what is held is not live until a newer picture says so", async () => {
  const w = world();
  let hidden = false;
  let hung = false;
  const { p, seen } = poller(w, (n, opts) => (hung ? new Promise((_ok, no) => opts.signal.addEventListener("abort", () => no(new Error("aborted")))) : answer(200, picture(w.now()))), { isHidden: () => hidden });
  p.start();
  await w.run(100);
  hidden = true;
  await w.run(600_000);
  assert.equal(seen.stale, 0); // nobody is looking: nothing to say yet
  hidden = false;
  hung = true;
  p.wake();
  await w.run(LIVE.WAKE_GRACE_MS + 10);
  assert.equal(seen.stale, 1); // within the grace, not 15 s later
  p.close();
});

test("live page: an old copy is not taken for live on first sight, and an accepted one lasts only as long as it is young", async () => {
  const w = world();
  const old = w.now() - 25_000;
  const a = poller(w, () => answer(200, picture(old)));
  a.p.start();
  await w.run(100);
  a.p.close();
  assert.equal(a.seen.pictures.length, 0);
  const nearly = w.now() - 17_000; // past what may stay up: drawn, it would be taken off again at once
  const c = poller(w, () => answer(200, picture(nearly)));
  c.p.start();
  await w.run(100);
  c.p.close();
  assert.equal(c.seen.pictures.length, 0);
  const kept = w.now() - 12_000;
  const b = poller(w, () => answer(200, picture(kept)));
  b.p.start();
  await w.run(5000);
  b.p.close();
  assert.equal(b.seen.pictures.length, 1);
  assert.equal(b.seen.stale, 1); // 3 s of life left, not 15
});

test("live page: the server's clock stepped back does not leave the page reconnecting until it catches up", async () => {
  const w = world();
  let back = 0;
  let frozen = null;
  const { p, seen } = poller(w, () => { const t = frozen ?? w.now() - back; return answer(200, picture(t), { date: new Date(w.now() - back).toUTCString() }); });
  p.start();
  await w.run(2000);
  frozen = w.now();
  await w.run(20_000);
  assert.equal(seen.stale, 1);
  frozen = null;
  back = 300_000; // corrected by five minutes
  const before = seen.pictures.length;
  await w.run(5000);
  p.close();
  assert.ok(seen.pictures.length > before);
});

test("live page: the server's clock does not wander with the whole seconds of the Date header", async () => {
  const w = world(Date.UTC(2026, 11, 29, 12, 0, 0, 0));
  const { p, seen } = poller(w, () => answer(200, picture(w.now()), { date: new Date(w.now()).toUTCString() }), { random: () => 0.9 });
  p.start();
  await w.run(10_000);
  p.close();
  assert.ok(seen.pictures.length > 5);
  assert.equal(new Set(seen.pictures.map((x) => x.skew)).size, 1, seen.pictures.map((x) => x.skew).join(","));
});

test("live store: a followed worm keeps a growing path", async (t) => {
  let x = 0;
  const { w, store } = await storeInPollMode(t, (clock) => { x += 500; return answer(200, picture(clock.now(), [{ ...worm, x }])); });
  const id = [...store.s.live.keys()][0];
  store.followTrail(id, true);
  await w.run(5000);
  assert.ok(store.trail(id).length >= 3, JSON.stringify(store.trail(id)));
});

test("live store: looked at again, the history is replaced once and not doubled", async (t) => {
  const { w, store, asked } = await storeInPollMode(t, (clock) => answer(200, picture(clock.now(), [worm])), [{ t: 1, o: [] }, { t: 2, o: [] }]);
  assert.equal(store.s.frames.length, 2);
  store.wake();
  store.wake();
  await w.run(50);
  assert.equal(store.s.frames.length, 2);
  assert.ok(asked.filter((u) => u.includes("/history")).length >= 2);
});

test("live store: a field that erupted while nobody looked does not erupt on return", async (t) => {
  let st = "pre";
  const field = () => ({ i: "f:1", k: "field", c: "small", x: 1, y: 1, z: 0, st, e: 0, f: 0.5 });
  const { w, store } = await storeInPollMode(t, (clock) => answer(200, picture(clock.now(), [field()])));
  let blooms = 0;
  store.on("bloom", () => { blooms += 1; });
  st = "bloom";
  store.wake();
  await w.run(50);
  assert.equal(blooms, 0);
});

test("live store: once on the stream for want of the route, another map opens on the stream without asking the route again", async (t) => {
  const { w, store, asked, streams } = await storeInPollMode(t, () => answer(404));
  await w.run(30_000);
  const before = asked.filter((u) => u.includes("/live")).length;
  await store.openMap("HaggaBasin", 37);
  await w.run(100);
  assert.equal(asked.filter((u) => u.includes("/live")).length, before);
  assert.equal(streams.length, 2);
});

test("live page: the computer's clock set back does not lose the moment a picture stops being live", async () => {
  const w = world();
  let back = 0;
  let hung = false;
  const { p, seen } = poller(w, (n, opts) => (hung ? new Promise((_ok, no) => opts.signal.addEventListener("abort", () => no(new Error("aborted")))) : answer(200, picture(w.now()))), { now: () => w.now() - back });
  p.start();
  await w.run(100);
  hung = true;
  back = 3_600_000;
  await w.run(LIVE.HELD_MS + 2000);
  p.close();
  assert.equal(seen.stale, 1);
});

test("live page: a picture that ran out while the page was hidden goes on return, whatever the clock says by then", async () => {
  const w = world();
  let back = 0;
  let hidden = false;
  let hung = false;
  const { p, seen } = poller(w, (n, opts) => (hung ? new Promise((_ok, no) => opts.signal.addEventListener("abort", () => no(new Error("aborted")))) : answer(200, picture(w.now()))), { now: () => w.now() - back, isHidden: () => hidden });
  p.start();
  await w.run(100);
  hidden = true;
  await w.run(60_000);
  back = 3_600_000;
  hidden = false;
  hung = true;
  p.wake();
  await w.run(LIVE.WAKE_GRACE_MS + 10);
  p.close();
  assert.equal(seen.stale, 1);
});

test("live page: after a sleep that held the timers back, the next ask says the old picture is not live", async () => {
  const w = world();
  let ahead = 0;
  let down = false;
  const { p, seen } = poller(w, () => { if (down) throw new Error("no network yet"); return answer(200, picture(w.now())); }, { now: () => w.now() + ahead });
  p.start();
  await w.run(100);
  down = true;
  ahead = 3_600_000;
  await w.run(1200);
  p.close();
  assert.equal(seen.stale, 1);
});

test("live page: a second of delay in an answer does not move the server's clock", async () => {
  const w = world(Date.UTC(2026, 11, 29, 12, 0, 0, 900));
  const { p, seen } = poller(w, (n) => answer(200, picture(w.now()), { date: new Date(w.now() - (n % 2 ? 0 : 400)).toUTCString() }));
  p.start();
  await w.run(10_000);
  p.close();
  assert.equal(new Set(seen.pictures.map((x) => x.skew)).size, 1, seen.pictures.map((x) => x.skew).join(","));
});

test("live store: looked at again while the first history read is out, a refused second read does not leave the trails empty", async (t) => {
  let n = 0;
  let release;
  const first = new Promise((ok) => { release = ok; });
  const { w, store } = await storeInPollMode(t, (clock) => answer(200, picture(clock.now(), [worm])), [], () => {
    n += 1;
    return n === 1 ? first.then(() => answer(200, { rows: [], frames: [{ t: 1, o: [] }] })) : answer(429, {});
  });
  store.wake();
  await w.run(50);
  release();
  await w.run(50);
  assert.ok(store.s.frames.some((f) => f.t === 1), JSON.stringify(store.s.frames));
});

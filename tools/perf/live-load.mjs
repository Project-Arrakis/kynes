// live-load.mjs -- what the live picture costs the service, by number of viewers. Made-up data only: it starts its own
// service in a child process on loopback and never connects to a Console, a feed or a running map.
//
//   node tools/perf/live-load.mjs [--mode stream|poll] [--every 1000] [--viewers 1,20,100,500] [--objects 32] [--seconds 30]
//
// One line of JSON per viewer count: server CPU (share of one core), resident memory, event loop delay, bytes and
// requests per viewer, how old a picture is when it arrives, and errors.

import { fork } from "node:child_process";
import http from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { createMapApp } from "../../src/map/server.js";
import { createRealtimeHub } from "../../src/map/realtimeHub.js";

const COPIES = [["HaggaBasin", "survival_1", 1], ["HaggaBasin", "survival_1", 37], ["DeepDesert", "deepdesert_1", 8], ["DeepDesert", "deepdesert_1", 87], ["PolarCap", "polarcap_1", 83], ["PolarCap", "polarcap_1", 85]];
const KEYS = COPIES.map(([type, , pt]) => `${type}-${pt}`);
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const POLL_MS = Number(arg("every", "1000"));

// ---- the service under test (child) --------------------------------------------------------------------------------
async function serve(perMap) {
  const hub = createRealtimeHub({ client: { openStream: () => new Promise(() => {}) }, allowedKinds: ["worm", "storm", "coriolis"], feedKinds: ["field"] });
  const config = { maxViewers: 5000, maxViewersPerIp: 100, clientIpHeader: "x-load-viewer", publicKinds: ["worm"], publicTypes: [], pushHz: 2, stormRadiusUu: 424000, wormRingUu: 20000, dynamics: {}, staticRate: 1_000_000 };
  const app = createMapApp({ config, hub, store: {} });
  const spot = (i, n) => ({ x: ((i * 7919 + n * 13) % 300000) - 150000, y: ((i * 104729 + n * 17) % 300000) - 150000 });
  const sources = COPIES.map(([, map, partition]) => ({ map, partition, ready: true, n: perMap }));
  let step = 0;
  const snap = () => hub.ingest({ event: "snap", data: JSON.stringify({ sources, objects: sources.flatMap((_, s) => Array.from({ length: perMap }, (_u, i) => ({ i: s * 100000 + i, k: "worm", c: "BP_Sandworm_C", s, z: 0, ...spot(i, step) }))) }) });
  const move = () => { step += 1; hub.ingest({ event: "pos", data: JSON.stringify({ d: sources.flatMap((_, s) => Array.from({ length: Math.min(perMap, 10) }, (_u, i) => { const p = spot(i, step); return [s * 100000 + i, p.x, p.y, 0]; })) }) }); };
  const feed = () => hub.ingestFeed({ objects: COPIES.flatMap(([type, , pt]) => Array.from({ length: 12 }, (_u, i) => ({ i: `f${i}`, k: "field", st: "bloom", c: "small", map: type, pt, f: ((step + i) % 100) / 100, ...spot(i + 500, 0) }))) });
  hub.start();
  snap();
  feed();
  const timers = [setInterval(move, 500), setInterval(snap, 5000), setInterval(feed, 2000)];
  const loop = monitorEventLoopDelay({ resolution: 10 });
  let cpu = null;
  let at = 0;
  const server = app.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));
  process.on("message", (m) => {
    if (m === "start") { cpu = process.cpuUsage(); at = performance.now(); loop.enable(); loop.reset(); return; }
    if (m === "stop") {
      const used = process.cpuUsage(cpu);
      loop.disable();
      process.send({ cpuPct: +(((used.user + used.system) / 1000 / (performance.now() - at)) * 100).toFixed(2), rssMB: +(process.memoryUsage().rss / 1048576).toFixed(1), loopP99Ms: +(loop.percentile(99) / 1e6).toFixed(1) });
      return;
    }
    timers.forEach(clearInterval);
    hub.stop();
    process.exit(0);
  });
}

// ---- the viewers ----------------------------------------------------------------------------------------------------
const pct = (list, p) => (list.length ? list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor((list.length * p) / 100))] : null);
const addressOf = (i) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;

// One viewer on the stream: every byte is counted; a few viewers also time the frames.
function watch(port, i, tally, timed) {
  const req = http.get({ host: "127.0.0.1", port, path: `/api/map/stream?map=${KEYS[i % KEYS.length]}`, headers: { "x-load-viewer": addressOf(i) }, agent: false }, (res) => {
    if (res.statusCode !== 200) { tally.errors += 1; res.resume(); return; }
    let held = "";
    res.on("data", (chunk) => {
      if (tally.on) tally.bytes += chunk.length;
      if (!timed) return;
      held += chunk;
      let end;
      while ((end = held.indexOf("\n\n")) >= 0) {
        const block = held.slice(0, end);
        held = held.slice(end + 2);
        const t = /^data: \{"t":(\d+)/m.exec(block);
        if (t && tally.on) { tally.answers += 1; tally.ages.push(Date.now() - Number(t[1])); }
      }
    });
    res.on("error", () => {});
  });
  req.on("error", () => { if (tally.on) tally.errors += 1; });
  return () => req.destroy();
}

// One viewer asking for the picture every POLL_MS, the way the page does: the next ask is planned when the answer is in.
function poll(port, i, tally, timed) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  let etag = null;
  let timer = null;
  let stopped = false;
  const ask = () => {
    const began = performance.now();
    const headers = { "x-load-viewer": addressOf(i), "accept-encoding": "gzip", ...(etag ? { "if-none-match": etag } : {}) };
    const req = http.get({ host: "127.0.0.1", port, path: `/api/map/live?map=${KEYS[i % KEYS.length]}`, headers, agent }, (res) => {
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => {
        if (tally.on) {
          tally.requests += 1;
          tally.bytes += parts.reduce((n, c) => n + c.length, 0) + res.rawHeaders.join("  ").length;
          tally.waits.push(performance.now() - began);
          if (res.statusCode === 200) {
            tally.answers += 1;
            if (timed) { const body = Buffer.concat(parts); tally.ages.push(Date.now() - JSON.parse(res.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).snap.t); }
          } else if (res.statusCode !== 304) tally.errors += 1;
        }
        etag = res.headers.etag || etag;
        if (!stopped) timer = setTimeout(ask, POLL_MS * (0.9 + Math.random() * 0.2));
      });
    });
    req.on("error", () => { if (stopped) return; if (tally.on) tally.errors += 1; timer = setTimeout(ask, POLL_MS); });
  };
  timer = setTimeout(ask, Math.random() * POLL_MS);
  return () => { stopped = true; clearTimeout(timer); agent.destroy(); };
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function run() {
  const mode = arg("mode", "stream");
  const counts = arg("viewers", "1,20,100,500").split(",").map(Number);
  const objects = Number(arg("objects", "32"));
  const seconds = Number(arg("seconds", "30"));
  for (const viewers of counts) {
    const child = fork(fileURLToPath(import.meta.url), ["--serve", String(objects)], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const next = () => new Promise((ok) => child.once("message", ok));
    const { port } = await next();
    const tally = { on: false, bytes: 0, answers: 0, requests: 0, errors: 0, ages: [], waits: [] };
    const stops = Array.from({ length: viewers }, (_u, i) => (mode === "poll" ? poll(port, i, tally, i < 5) : watch(port, i, tally, i < 5)));
    await wait(5000);
    tally.on = true;
    child.send("start");
    await wait(seconds * 1000);
    tally.on = false;
    child.send("stop");
    const stats = await next();
    stops.forEach((stop) => stop());
    child.send("exit");
    console.log(JSON.stringify({ mode, ...(mode === "poll" ? { everyMs: POLL_MS } : {}), viewers, objects, seconds, ...stats, bytesPerViewerPerSec: Math.round(tally.bytes / viewers / seconds), requestsPerSec: +(tally.requests / seconds).toFixed(1), ageP50Ms: pct(tally.ages, 50), ageP99Ms: pct(tally.ages, 99), waitP99Ms: tally.waits.length ? +pct(tally.waits, 99).toFixed(1) : null, errors: tally.errors }));
  }
}

if (process.argv[2] === "--serve") await serve(Number(process.argv[3]));
else await run();

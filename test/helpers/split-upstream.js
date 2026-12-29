// A stand-in Console and feed for the split proof (#320): two copies of each of the three maps, every copy's data marked by where it is (x = copy number * 10000), so
// anything that crosses from one copy to another is seen. Contract shapes as docs/map.md and kynes-feed's docs/contract.md. Everything is invented.
import http from "node:http";
import { createHash } from "node:crypto";

export const TOKEN = "dak_00000000_fake";
// [copy number, page key, partition, feed map name, stream name, Console map name]
export const COPIES = [
  { n: 1, key: "HaggaBasin", pt: 1, feed: "HaggaBasin", rt: "Survival_1", actor: "HaggaBasin", name: "Sietch Kadir" },
  { n: 2, key: "HaggaBasin", pt: 37, feed: "HaggaBasin", rt: "Survival_1", actor: "HaggaBasin", name: "Sietch Zahir" },
  { n: 3, key: "DeepDesert", pt: 8, feed: "DeepDesert", rt: "DeepDesert_1", actor: "DeepDesert", name: "Deep Desert 1" },
  { n: 4, key: "DeepDesert", pt: 12, feed: "DeepDesert", rt: "DeepDesert_1", actor: "DeepDesert", name: "Deep Desert 2" },
  { n: 5, key: "PolarCap", pt: 83, feed: "PolarCap", rt: "PolarCap_1", actor: "PolarCap_1", name: "Polar Sink 1" },
  { n: 6, key: "PolarCap", pt: 84, feed: "PolarCap", rt: "PolarCap_1", actor: "PolarCap_1", name: "Polar Sink 2" }
];
export const copyOf = (x) => COPIES.find((c) => c.n === Math.floor(x / 10_000));
const at = (c, k) => c.n * 10_000 + k;

// options (all may be changed while it runs): tagged (the feed's partition switches are on), notReady (Set of "Map:pt" lists that answer 503),
// consoleWorms (Set of partitions the Console's stream carries a worm for), untaggedEvents (also send a breach and a storm request with no pt),
// logPts (Set of Deep Desert partitions whose game log the feed reads; null: all of them),
// noCopies (the Console says nothing about copies: its partition list and its stream answer 503)
export function startUpstream({ port = 0, tagged = true, notReady = new Set(), consoleWorms = new Set(), untaggedEvents = false, logPts = null, noCopies = false, tickMs = 300 } = {}) {
  const opts = { tagged, notReady, consoleWorms, untaggedEvents, logPts, noCopies };
  const asks = [];
  const born = Math.floor(Date.now() / 1000);
  const streamSnap = () => ({
    gen: 1, t: Date.now(), sources: COPIES.map((c) => ({ map: c.rt, partition: c.pt, ready: true, n: 0 })),
    objects: COPIES.flatMap((c, s) => (opts.consoleWorms.has(c.pt) ? [{ i: 100 + c.n, k: "worm", c: "BP_Crea_SandwormArrakis_C", s, x: at(c, 700), y: 7000, z: 0 }] : []))
  });
  const feedObjects = () => COPIES.flatMap((c) => [
    ...(c.key === "PolarCap" ? [] : [{ i: `field:${at(c, 1)},1000`, k: "field", map: c.feed, c: "large", x: at(c, 1), y: 1000, z: 0, st: "bloom", pt: c.pt }]),
    { i: `ship:l_${at(c, 2)}_2000`, k: "ship", map: c.feed, c: "smallshipwreck", x: at(c, 2), y: 2000, z: 0, st: "landed", pt: c.pt }
  ]);
  const plain = ({ pt, ...rest }) => rest;
  const event = (res, name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  const sendFeed = (res, split, first) => {
    const asked = split && opts.tagged;
    const tag = (o) => (asked ? o : plain(o));
    event(res, "snap", { t: Date.now(), objects: feedObjects().map(tag) });
    if (!first) return;
    const dd = COPIES.filter((c) => c.key === "DeepDesert" && (!opts.logPts || opts.logPts.has(c.pt)));
    for (const c of dd) event(res, "worm", tag({ id: String(born * 10 + c.n), state: "breached", x: at(c, 3), y: 3000, at: born, pt: c.pt }));
    // one storm request for each Deep Desert copy, at different times
    for (const c of dd) event(res, "storm-spawn", tag({ map: "DeepDesert", at: born - 100 * c.n, pt: c.pt }));
    if (opts.untaggedEvents) {
      event(res, "worm", { id: String(born * 10 + 9), state: "breached", x: 90_003, y: 3000, at: born });
      event(res, "storm-spawn", { map: "DeepDesert", at: born });
    }
    for (const c of COPIES) event(res, "roam", tag({ id: String(born * 10 + c.n), map: c.feed, x: at(c, 4), y: 4000, at: born, moving: false, pt: c.pt }));
  };
  const resourceAnswer = (c, withPt) => ({
    map: c.key, ...(withPt ? { pt: c.pt } : {}), seed: null, readAt: Date.now(), complete: true, layout: "0123456789abcdef", omitted: 0,
    rows: [{ i: `ore${c.n}`, t: "ore", s: "BasaltOre", x: at(c, 5), y: 5000, z: 0, sp: 1 }]
  });
  const json = (res, status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); return res.end(); }
    const q = url.searchParams;
    if (opts.noCopies && (url.pathname === "/api/map/partitions" || url.pathname === "/api/realtime/stream")) return json(res, 503, { error: "not ready" });
    if (url.pathname === "/api/map/partitions") return json(res, 200, { rows: COPIES.map((c) => ({ map: c.actor, partition_id: c.pt, name: c.name, alive: true, ready: true, marker_count: 1 })) });
    if (url.pathname === "/api/map/poi") return json(res, 200, { rows: [{ id: "place", type: "poi", name: "Cave", subtype: "Cave", map: q.get("map"), x: 1000, y: 1000, z: 0 }] });
    if (url.pathname === "/api/map/spice") {
      const mine = COPIES.filter((c) => c.actor === q.get("map") && c.key !== "PolarCap");
      return json(res, 200, { rows: mine.flatMap((c) => [
        { id: `active${c.n}`, type: "spice_active", name: "Active Large Spice", subtype: "Large", map: c.actor, x: at(c, 6), y: 6000, partition_id: c.pt },
        { id: `flour${c.n}`, type: "flour_sand", name: "Flour Sand", map: c.actor, x: at(c, 7), y: 6000, partition_id: c.pt }
      ]) });
    }
    if (url.pathname === "/api/realtime/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      event(res, "snap", streamSnap());
      const iv = setInterval(() => event(res, "snap", streamSnap()), tickMs * 4);
      return req.on("close", () => clearInterval(iv));
    }
    if (url.pathname === "/feed/v1/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      const split = q.get("split") === "partition";
      sendFeed(res, split, true);
      const iv = setInterval(() => sendFeed(res, split, false), tickMs);
      return req.on("close", () => clearInterval(iv));
    }
    if (url.pathname === "/feed/v1/resources") {
      const map = q.get("map");
      const of = COPIES.filter((c) => c.key === map);
      if (!of.length) return json(res, 400, { error: "unknown map" });
      asks.push({ map, pt: q.get("pt") });
      let c;
      if (q.has("pt")) {
        c = opts.tagged ? of.find((x) => String(x.pt) === q.get("pt") && !opts.notReady.has(`${map}:${x.pt}`)) : undefined; // not reading the copies apart: "not ready"
      } else {
        c = of.find((x) => !opts.notReady.has(`${map}:${x.pt}`)); // without pt: the lowest copy whose answer is fresh, without pt (docs/reader.md)
      }
      if (!c) return json(res, 503, { error: "not ready" });
      const body = resourceAnswer(c, q.has("pt"));
      return json(res, 200, body, { etag: `W/"${createHash("sha1").update(JSON.stringify(body.rows)).digest("hex").slice(0, 20)}"` });
    }
    return json(res, 404, {});
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({
    url: `http://127.0.0.1:${server.address().port}`, opts, asks,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); })
  })));
}

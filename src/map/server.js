// server.js -- the public Express app. Read-only: GET and HEAD, nothing else.

import express from "express";
import { ownedOnly } from "./ownedSource.js";
import { readdirSync, lstatSync, realpathSync, statSync, readFileSync } from "node:fs";
import { isIP } from "node:net";
import { gzip } from "node:zlib";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { join, dirname, sep, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { MAPS, MAP_KEYS, CHARTS, chartKey, chartEntry, chartPicture, mapEntry, choosePicture, layoutPicture, parseMapParam, instanceKey } from "./catalog.js";
import { PLANTS_MAX_Z } from "./plantIndex.js";
import { sseFrame } from "./sse.js";
import { createRateLimiter } from "./rateLimit.js";
import { DEFAULT_STATIC_RATE } from "./config.js";
import { logWarn } from "../logger.js";
import { REFUSAL_REASONS } from "./auth.js";
import { VERSION } from "./version.js";
import { NOTES_DIR, releaseNotes } from "./notes.js";

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "web");
const ASSET_NAME = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,80}\.(png|webp|jpg|jpeg|svg)$/;
const MAP_PICTURE = /^(hagga-basin|deep-desert|polar-sink|overmap)/; // the map pictures and overlays; every other asset is an icon
const MAX_SSE_BUFFER = 1_000_000;
// The shared live picture (#384). A request costs a map lookup and a write of bytes already made, so its limit is far above the other routes': a relaying proxy
// asks for at most 27 of them (3 maps x a type key and 8 sietches). A picture is made again after LIVE_REFRESH_MS even when nothing changed, so its `t` advances.
const LIVE_PER_MINUTE = 3000;
const LIVE_REFRESH_MS = 5000;
const LIVE_SLOTS = 64;
const gzipAsync = promisify(gzip);

// True when the visitor's Accept-Encoding allows gzip (and does not set its quality to 0).
export function acceptsGzip(header) {
  for (const part of String(header || "").toLowerCase().split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (name.trim() !== "gzip" && name.trim() !== "*") continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    if (!q || Number(q.slice(2)) > 0) return true;
  }
  return false;
}

// Does an If-None-Match header name this entity tag? A list, a weak prefix and `*` are understood.
export function etagMatches(header, etag) {
  const want = String(etag).replace(/^W\//, "");
  return String(header || "").split(",").some((t) => { const v = t.trim(); return v === "*" || v.replace(/^W\//, "") === want; });
}

// The page's own files (the page, its style sheet, its scripts) are asked again on every load (`no-cache`) and carry an entity tag made from their bytes, so an
// unchanged file costs one 304 and a changed one is never kept: after an update a browser or a proxy cannot run an old page with new scripts, or the
// reverse (#153). The tag is of the bytes, not the size and time, because a copy that keeps the times (an image build, an unpacked archive) can leave a new
// file with the old size and time. Pictures keep their cache.
const PAGE_FILE = /\.(?:html|js|mjs|css)$/i;
const PAGE_CACHE = "no-cache";
const contentTag = (bytes) => `"${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}"`;
const pageTags = new Map(); // path -> { key, tag }: hashed again only when the file's size, times or inode change (a write changes ctime, on an older kernel only once its coarse clock has ticked)
export function pageTag(path, stat) {
  const key = `${stat.size}|${stat.mtimeMs}|${stat.ctimeMs}|${stat.ino}`;
  const hit = pageTags.get(path);
  if (hit && hit.key === key) return hit.tag;
  try {
    const tag = contentTag(readFileSync(path));
    pageTags.set(path, { key, tag });
    return tag;
  } catch {
    pageTags.delete(path);
    return null;
  }
}

// The first `count` groups of an IPv6 address, as a key ("a:b:c:d::/64"); an IPv4 address (or a mapped one) is its own key.
function v6Prefix(ip, count, bits) {
  const v = String(ip || "");
  if (!v.includes(":") || /^(::ffff:)?\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i.test(v)) return v;
  const [head] = v.split("%");
  const parts = head.split(":");
  const gap = parts.indexOf("");
  const left = gap === -1 ? parts : parts.slice(0, gap);
  const groups = [...left, "0", "0", "0", "0"].slice(0, count);
  return groups.map((g) => (g === "" ? "0" : g.toLowerCase().replace(/^0+(?=.)/, ""))).join(":") + `::/${bits}`;
}

// An IPv6 visitor holds a whole /64, so the rate-limit key is the /64: rotating inside it must not give a fresh bucket.
export const ipKey = (ip) => v6Prefix(ip, 4, 64);
// The wider key of the same visitor, the /48 (a site is often routed a /48 or a /56): used for the share of the Steam budget only (#190), so
// that one host with many /64s of its own cannot use the whole budget either. An IPv4 address is its own wide key.
export const ipKeyWide = (ip) => v6Prefix(ip, 3, 48);

// The visitor's address. `header` is set only when the operator named it AND said the proxy in front overwrites it
// (config.js refuses to start otherwise). Even then: only a real IP address is accepted, and when the header holds
// several values (a proxy that appends to a list) the LAST one is used, because that is the one the trusted proxy
// added; the first ones came from the visitor. Anything else falls back to the address of the socket.
export function clientAddress(req, header) {
  return headerAddress(req, header) || req.socket?.remoteAddress || "unknown";
}
// The trusted header's value as an IP address, or null when no header is named, the request carries none, or the value is not an address (the same test clientAddress makes).
export function headerAddress(req, header) {
  if (!header) return null;
  const value = req.headers[header];
  const raw = Array.isArray(value) ? value.join(",") : String(value || "");
  const last = raw.split(",").pop().trim().replace(/^\[(.*)\]$/, "$1");
  return last.length <= 45 && isIP(last) ? last : null;
}
export const clientIp = (req, header) => ipKey(clientAddress(req, header));

// An address as the socket reports it, without a zone and with an IPv4-mapped IPv6 address shown as plain IPv4.
function plainAddress(address) {
  const v = String(address || "").toLowerCase().split("%")[0];
  return v.startsWith("::ffff:") && isIP(v.slice(7)) === 4 ? v.slice(7) : v;
}

// True when a connection comes from the machine itself: its remote address is loopback (127.0.0.0/8, ::1, or an
// IPv4-mapped 127.x), or equals the address it connected to (a local program using the machine's own address).
// This is decided from the two socket addresses ONLY, never from a request header, so a visitor cannot earn the
// exemption by sending a header. The static-file budget skips such connections so the cut-over check and the daily
// restart check, which poll /healthz and pictures from the same machine, never trip it. The budget applies this test AND the absence of a
// trusted client-address header value (#8), so a proxy or tunnel program on the same machine, which names the visitor in that header, is limited per visitor.
export function isLocalSocket(remote, local) {
  const r = plainAddress(remote);
  const family = isIP(r);
  if (!family) return false;
  if (r === "::1" || (family === 4 && r.startsWith("127."))) return true;
  const l = plainAddress(local);
  return isIP(l) !== 0 && r === l;
}

const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "geolocation=(), camera=(), microphone=(), payment=()"
};

// The headers every answer carries. With frameSelf (KYNES_FRAME_SELF=1) the one directive frame-ancestors is 'self' instead of 'none' and X-Frame-Options says
// SAMEORIGIN, for browsers that read only that one; nothing else changes. Never a wildcard, never another origin. Off (the default): exactly the headers above.
const FRAME_SELF_POLICY = SECURITY_HEADERS["content-security-policy"].replace("frame-ancestors 'none'", "frame-ancestors 'self'");
// If the policy text ever changes so that the directive is not found, the swap would do nothing while X-Frame-Options still said SAMEORIGIN: stop at load instead.
if (FRAME_SELF_POLICY === SECURITY_HEADERS["content-security-policy"]) throw new Error("the content security policy has no frame-ancestors 'none' to replace");
function securityHeaders(frameSelf) {
  if (!frameSelf) return SECURITY_HEADERS;
  return { ...SECURITY_HEADERS, "content-security-policy": FRAME_SELF_POLICY, "x-frame-options": "SAMEORIGIN" };
}

// A picture is served only when it is a regular file inside the assets folder. A link is followed only when its
// target is such a file inside the same folder; a link that leaves the folder is never listed, so never served.
function isServable(path, root) {
  try {
    if (lstatSync(path).isSymbolicLink()) {
      const target = realpathSync(path);
      return target.startsWith(root + sep) && statSync(target).isFile();
    }
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function createMapApp({ config, hub, store, fiefs = null, auth = null, owned = null, layout = () => config.ddLayout ?? null, picture = () => null, now = Date.now, log = (event, fields) => logWarn(event, fields), dataCacheSlots, compress = (bytes) => gzipAsync(bytes, { level: 6 }), notesDir = NOTES_DIR }) {
  const secHeaders = securityHeaders(Boolean(config.frameSelf)); // the policy for this service: frame-ancestors 'self' only with KYNES_FRAME_SELF=1 (#119)
  // Everything is registered on `app`, a router. Without a path prefix (KYNES_BASE_PATH) it is mounted at the root, exactly as before. With one it is
  // mounted at the prefix and only there: the router sees paths without the prefix, so no route, limit or check below knows the prefix exists, and a
  // request outside it never reaches any of them (#118).
  const base = config.basePath || "";
  const outer = express();
  outer.disable("x-powered-by");
  outer.set("etag", false);
  outer.set("case sensitive routing", true); // the prefix is exact: /KYNES/ is not /kynes/ (the router below keeps its own, unchanged, matching)
  const app = express.Router();

  const apiLimit = createRateLimiter({ windowMs: 60_000, max: 240, now });
  const streamsByIp = new Map();
  let streamsTotal = 0;

  // Which pictures the install actually has (cached; the directory rarely changes).
  let assetCache = { at: 0, files: new Set() };
  function assetFiles() {
    if (!config.assetsDir) return new Set();
    if (now() - assetCache.at > 30_000) {
      let files = new Set();
      try {
        const root = realpathSync(config.assetsDir);
        files = new Set(readdirSync(config.assetsDir).filter((f) => ASSET_NAME.test(f) && isServable(join(config.assetsDir, f), root)));
      } catch {
        files = new Set();
      }
      assetCache = { at: now(), files };
    }
    return assetCache.files;
  }

  // #453: the rectangle of the picture drawn of a map, which its resource nodes are judged by.
  outer.locals.drawnFrame = (key) => (Object.hasOwn(MAPS, key) ? choosePicture(MAPS[key], assetFiles(), picture(key)).bounds : null);

  app.use((req, res, next) => {
    for (const [k, v] of Object.entries(secHeaders)) res.setHeader(k, v);
    // Read-only, with one exception: signing out (a POST that must carry the CSRF token).
    const signOut = req.method === "POST" && req.path === "/auth/logout" && Boolean(auth);
    if (req.method !== "GET" && req.method !== "HEAD" && !signOut) {
      res.setHeader("allow", "GET, HEAD");
      return res.status(405).json({ error: "read-only" });
    }
    return next();
  });

  // One budget per visitor address for everything that is not the API or sign-in (the page, scripts, pictures,
  // /healthz). The API and the two Steam routes keep their own budgets, so they are skipped here and never counted
  // twice; sign-out has no budget of its own and is skipped too. Anything else under /auth/ is not a route: it falls
  // through to the static files, so it is counted here like any other request.
  // Connections from the machine itself are exempt (see isLocalSocket); requests through a tunnel are not.
  const staticLimit = createRateLimiter({ windowMs: 60_000, max: config.staticRate ?? DEFAULT_STATIC_RATE, now });
  app.use((req, res, next) => {
    const raw = req.path || "";
    // A '..' segment (also written %2e%2e or %2f) is refused outright, before any exemption or file lookup, so a
    // path that merely STARTS with /api/map/ or /auth/ cannot reach a file outside the budget.
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* not decodable: the raw text is checked below */ }
    const DOT_DOT = /(^|[\\/])\.\.([\\/]|$)/;
    if (DOT_DOT.test(decoded) || DOT_DOT.test(raw)) {
      res.setHeader("cache-control", "no-store");
      return res.status(400).type("text/plain").send("Bad request");
    }
    const path = raw.toLowerCase(); // routing ignores case, so the exemption must too
    // The same match the router makes: /api/map itself or anything below it.
    if (path === "/api/map" || path.startsWith("/api/map/")) return next();
    if (auth) {
      const route = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path; // routing ignores one trailing slash
      const read = req.method === "GET" || req.method === "HEAD";
      if ((read && (route === "/auth/steam/login" || route === "/auth/steam/return")) || (req.method === "POST" && route === "/auth/logout")) return next();
    }
    // A connection from the machine itself is exempt unless it carries the trusted client-address header (#8): a proxy on the same machine names its visitor there, and the visitor is limited.
    // The header can only take the exemption away from a local caller; it never makes a non-local socket exempt.
    if (isLocalSocket(req.socket?.remoteAddress, req.socket?.localAddress) && !headerAddress(req, config.clientIpHeader)) return next();
    if (staticLimit(clientIp(req, config.clientIpHeader))) return next();
    res.setHeader("cache-control", "no-store");
    res.setHeader("retry-after", "30");
    return res.status(429).type("text/plain").send("Slow down.");
  });

  // ---- Sign in with Steam (optional: only when the service is configured for it) -----------
  const loginLimit = createRateLimiter({ windowMs: 60_000, max: 20, now });
  const ownedLimit = createRateLimiter({ windowMs: 60_000, max: 12, now });
  const noStore = (res) => { res.setHeader("cache-control", "private, no-store"); res.setHeader("vary", "Cookie"); };
  if (auth) {
    app.get("/auth/steam/login", (req, res) => {
      noStore(res);
      if (!loginLimit(clientIp(req, config.clientIpHeader))) return res.status(429).type("text/plain").send("Slow down.");
      const { location, setCookie } = auth.beginLogin();
      res.setHeader("set-cookie", setCookie);
      return res.redirect(302, location);
    });
    app.get("/auth/steam/return", async (req, res) => {
      noStore(res);
      if (!loginLimit(clientIp(req, config.clientIpHeader))) return res.status(429).type("text/plain").send("Slow down.");
      try {
        const address = clientAddress(req, config.clientIpHeader);
        const { setCookie } = await auth.finishLogin(req, ipKey(address), ipKeyWide(address));
        res.setHeader("set-cookie", setCookie);
        return res.redirect(302, `${base}/?signin=ok`);
      } catch (error) {
        // One line for the operator with a fixed reason code and nothing else: never the id, the hash, a cookie, the claimed
        // identity or the address. Anything that is not a known refusal is logged as "error", without its message.
        log("map.signin_refused", { reason: REFUSAL_REASONS.includes(error?.reason) ? error.reason : "error" });
        // No detail to the visitor: which check failed is not theirs to probe.
        // Only the login-state cookie: a failed return must not be able to sign a visitor out of a live session.
        res.setHeader("set-cookie", auth.clearState());
        return res.redirect(302, `${base}/?signin=failed`);
      }
    });
    app.post("/auth/logout", (req, res) => {
      noStore(res);
      const current = auth.session(req);
      if (!auth.allowsLogout(req, current)) return res.status(403).json({ error: "refused" });
      auth.revoke(current);
      res.setHeader("set-cookie", auth.clearCookies());
      return res.json({ ok: true });
    });
  }

  app.get("/healthz", (_req, res) => {
    res.setHeader("cache-control", "no-store");
    res.json({ ok: true });
  });

  const api = express.Router();

  // Ahead of the rules below on purpose: it has its own cache headers and its own limit.
  const liveLimit = createRateLimiter({ windowMs: 60_000, max: LIVE_PER_MINUTE, now });
  const liveCache = new Map(); // "map|sietch asked" -> { version, at, json, etag }
  const liveBoot = now().toString(36); // so a tag from before a restart never matches one made after it
  let liveBuilds = 0;
  function livePicture(want) {
    const slot = `${want.type}|${want.requested ?? ""}`;
    const version = hub.liveVersion();
    const t = now();
    let c = liveCache.get(slot);
    if (c && c.version === version && t >= c.at && t - c.at < LIVE_REFRESH_MS) return c;
    const { connected, reason, objects } = hub.status();
    const json = Buffer.from(JSON.stringify({ v: 1, status: { connected, reason, objects }, snap: hub.liveSnapshot(want.type, want.requested) }));
    liveBuilds += 1;
    c = { version, at: t, json, etag: `"l-${liveBoot}-${liveBuilds}"` };
    liveCache.delete(slot);
    liveCache.set(slot, c);
    while (liveCache.size > LIVE_SLOTS) liveCache.delete(liveCache.keys().next().value);
    return c;
  }
  api.get("/live", (req, res) => {
    res.setHeader("cache-control", "no-store");
    if (!liveLimit(clientIp(req, config.clientIpHeader))) {
      res.setHeader("retry-after", "30");
      return res.status(429).json({ error: "slow down" });
    }
    const want = resolveMap(req.query.map);
    if (!want) return res.status(400).json({ error: "unknown map" });
    const c = livePicture(want);
    res.setHeader("cache-control", "no-cache");
    res.setHeader("etag", c.etag);
    if (etagMatches(req.headers["if-none-match"], c.etag)) return res.status(304).end();
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("content-length", c.json.length);
    return res.end(c.json);
  });

  api.use((req, res, next) => {
    res.setHeader("cache-control", "no-store");
    if (!apiLimit(clientIp(req, config.clientIpHeader))) {
      res.setHeader("retry-after", "30");
      return res.status(429).json({ error: "slow down" });
    }
    return next();
  });

  // The map a visitor asks for (#213): a type key ("HaggaBasin": the map's default running instance, as every older link and the pinned portal
  // page send) or an instance key ("HaggaBasin-37": a running instance, or one the Console still lists). Anything else is null, a 400 that never
  // echoes the value. `partition` is the instance shown (null while the map has none known: the whole map, as before), `requested` the one
  // named, `untagged` whether data without an instance is shown (the map has at most one running).
  function resolveMap(raw) {
    const k = parseMapParam(raw);
    if (!k) return null;
    if (k.partition !== null && !hub.knows?.(k.type, k.partition)) return null;
    const partition = k.partition ?? hub.defaultPartition?.(k.type) ?? null;
    // the hub's one rule for data that names no copy (review M1, M2): the same answer as the stream's `untaggedHere`
    const untagged = hub.untaggedOn ? hub.untaggedOn(k.type, partition) : hub.singleInstance ? hub.singleInstance(k.type) : true;
    return { type: k.type, partition, requested: k.partition, untagged, multi: hub.singleInstance ? !hub.singleInstance(k.type) : false };
  }

  // A chart (#326) is offered only when this install has something of it: its picture, or places of it. An install with neither is as before.
  const chartOffered = (chart, files) => Boolean(chartPicture(chart, files)) || Boolean(store.chart?.(chart.key)?.rows.length);

  // #447: a picture or a Console rectangle that differs from what is drawn is said in the log, once each time the case changes, for each map.
  const PICTURE_NOTES = {
    picture_differs: "the assets folder does not have the picture the Console ships; the one it has is drawn on its own rectangle. To get the Console's, run scripts/sync-map-assets.sh again",
    rectangle_differs: "the Console gives this picture another rectangle than the one it is drawn on; the map keeps its own. If the marks do not sit on the picture after a Console update, a newer version of the map is needed",
    no_rectangle: "the assets folder has a picture of this map whose rectangle is not known, so it is not drawn. Use the .webp or .png your Console ships"
  };
  const pictureSaid = new Map(); // map key -> the case last looked at
  function reportPicture(key, files, fromConsole, layoutNow) {
    const chosen = choosePicture(MAPS[key], files, fromConsole);
    const { file } = chosen;
    const note = layoutPicture(MAPS[key], files, layoutNow) ? null : chosen.note; // a layout's picture is drawn: the flat one does not matter
    const said = note ? `${note}|${file}|${fromConsole?.file}` : "";
    if (said === (pictureSaid.get(key) ?? "")) return;
    pictureSaid.set(key, said);
    if (note) log("map.picture_mismatch", { map: key, note: PICTURE_NOTES[note], drawn: file, console: fromConsole?.file ?? null });
  }

  // #460: the hazard areas travel in this answer, so a proxy that lets the page's routes through needs nothing new. They are large and change only
  // with the places file: an answer that carries them has a tag (an unchanged one is not sent again) and is compressed. Without them it is as before.
  let packedConfig = null; // { tag, gz }: compressed once for each version
  const writtenAreas = new WeakMap(); // the areas -> { json, hash }: written out once for each version of the places file, not at every ask
  async function sendWithAreas(req, res, answer, areas) {
    let written = writtenAreas.get(areas);
    if (!written) {
      const text = JSON.stringify(areas);
      writtenAreas.set(areas, (written = { json: text, hash: createHash("sha1").update(text).digest("hex") }));
    }
    const head = JSON.stringify(answer);
    const tag = createHash("sha1").update(head).update(written.hash).digest("hex").slice(0, 16);
    const wantGzip = acceptsGzip(req.headers["accept-encoding"]);
    const tagged = (gz) => `"c-${tag}${gz ? "-gz" : ""}"`;
    res.setHeader("cache-control", "no-cache");
    res.setHeader("vary", "Accept-Encoding");
    res.setHeader("etag", tagged(wantGzip));
    if (etagMatches(req.headers["if-none-match"], tagged(wantGzip))) return res.status(304).end();
    const json = Buffer.from(`${head.slice(0, -1)},"hazardAreas":${written.json}}`); // the answer, with the areas as its last field
    let body = json;
    if (wantGzip) {
      if (packedConfig?.tag !== tag) packedConfig = { tag, gz: compress(json).catch((error) => { if (packedConfig?.tag === tag) packedConfig = null; throw error; }) }; // a failure is not kept
      try {
        body = await packedConfig.gz;
        res.setHeader("content-encoding", "gzip");
      } catch (error) {
        // The page cannot open without this answer: it goes as it is, under the plain tag.
        log("map.config.compress_failed", { why: String(error?.code || error?.message || "unknown").slice(0, 80) });
        res.setHeader("etag", tagged(false));
      }
    }
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("content-length", body.length);
    return res.end(body);
  }

  api.get("/config", (req, res) => {
    const files = assetFiles();
    const maps = MAP_KEYS.map((key) => {
      const fromConsole = picture(key);
      const layoutNow = layout() ?? null;
      reportPicture(key, files, fromConsole, layoutNow);
      return mapEntry(MAPS[key], files, layoutNow, fromConsole);
    });
    // icon key (lower-case name without extension) -> file name
    const icons = Object.fromEntries([...files].filter((f) => !MAP_PICTURE.test(f)).map((f) => [f.replace(/\.[^.]+$/, "").toLowerCase(), f]));
    const answer = {
      version: VERSION, // the build's own (#106): the page's version chip shows it
      maps: [...maps, ...Object.values(CHARTS).filter((c) => chartOffered(c, files)).map((c) => chartEntry(c, files))],
      icons,
      kinds: [...config.publicKinds, ...(config.feed?.kinds || [])],
      types: config.publicTypes,
      pushHz: config.pushHz,
      stormRadiusUu: config.stormRadiusUu,
      wormRingUu: config.wormRingUu,
      // #208, additive: which live dynamics this deployment shows. A page of an older build ignores it; a config without it is everything on.
      dynamics: { worms: true, storms: true, ships: true, fields: true, ...(config.dynamics || {}) },
      historyMinutes: 60,
      ...(config.hostLayers ? { hostLayers: true } : {}), // #445: only then does a framed page listen to the page around it
      nodesApart: true, // #346, additive: /data takes nodes=apart and nodes=only, so a page may ask for both at once
      signIn: Boolean(auth && owned), // #511, additive: what /api/map/me decides by; false, and the page does not ask it
      homeUrl: config.homeUrl || "",
      // #213, additive: each map's running instances (sietches) in partition order: { key, partition, name, named, default }. The name is the
      // operator's label from the Console, or "<map> <n>" when it has none. Never a marker count. The list changes as instances come and go.
      instances: Object.fromEntries(MAP_KEYS.map((key) => [key, hub.instances ? hub.instances(key) : []]))
    };
    const hazardAreas = typeof store.hazardAreas === "function" ? store.hazardAreas() : null;
    return hazardAreas ? sendWithAreas(req, res, answer, hazardAreas) : res.json(answer);
  });

  // The answer for a map can be a few megabytes (the live resource list), so it is written out once per change, not once
  // per request: the JSON text and its gzip form are kept per map, keyed by the entity tag and the stale flag.
  // three maps x (8 copies + the type key) x (full, area, apart, only) = 108 legitimate slots, and room for a second answer of a copy while its rule changes
  const DATA_CACHE_SLOTS = dataCacheSlots ?? 128;
  const dataCache = new Map(); // map type | instance | untagged (| area) -> { sig, json, gz (a promise, made on first ask) }
  function encoded(want, data, area, nodes) {
    const key = want.type;
    const sig = `${data.etag}|${data.stale}`;
    const slot = `${key}|${want.partition}|${want.untagged}|${data.resourcesHere || ""}${area ? "|area" : ""}${nodes ? `|${nodes}` : ""}`;
    let c = dataCache.get(slot);
    if (c && c.sig === sig) { dataCache.delete(slot); dataCache.set(slot, c); } // kept by use: the slot asked for longest ago goes first (delta review N6)
    if (!c || c.sig !== sig) {
      // the nodes on their own carry only themselves: everything about the map is in the other part (#346)
      const answer = nodes === "only" ? { map: key, rows: data.rows } : { map: key, rows: data.rows, seed: data.seed, nextCycleAt: data.nextCycleAt, stale: data.stale, resources: data.resources || null, resourcesOmitted: data.omitted || 0 };
      if (data.nodes) answer.nodes = data.nodes;
      // #213, additive: the instance these rows are of, and, on an instance the feed's live resource list is not of, why it is not used
      if (want.partition !== null) answer.instance = want.partition;
      // "not-per-sietch", or "from-one-sietch" (the feed's untagged live list on the default copy of a map with two or more): the store decides,
      // and the word is in the entity tag (delta review N4)
      if (data.resourcesHere && nodes !== "only") answer.resourcesHere = data.resourcesHere;
      if (area) answer.plantsByArea = data.plantsByArea; // { count, tag } when the plants are asked for by area, null when they are in the rows
      const json = Buffer.from(JSON.stringify(answer));
      c = { sig, json, gz: null };
      dataCache.delete(slot);
      dataCache.set(slot, c);
      // bounded (review L2): an answer can be megabytes, and the copies of a map come and go
      while (dataCache.size > DATA_CACHE_SLOTS) dataCache.delete(dataCache.keys().next().value);
    }
    return c;
  }

  api.get("/data", async (req, res) => {
    const ck = chartKey(req.query.map);
    const chart = ck && chartOffered(CHARTS[ck], assetFiles()) ? store.chart?.(ck) : null;
    const want = chart ? { type: ck, partition: null, untagged: true } : resolveMap(req.query.map);
    if (!want) return res.status(400).json({ error: "unknown map" });
    try {
      // ?plants=area: the plants are left out of the rows and asked for by area (/plants); any other value is the full answer the page has always had
      // ?nodes=apart and ?nodes=only (#346): the same answer in two parts, the places first and the ore, scrap and plant nodes on their own
      const nodes = !chart && (req.query.nodes === "apart" || req.query.nodes === "only") ? req.query.nodes : null; // a chart has no nodes and no plants
      const area = !chart && !nodes && req.query.plants === "area";
      const data = chart || await store.get(want.type, { ...(area ? { plants: "area" } : {}), ...(nodes ? { nodes } : {}), partition: want.partition, untagged: want.untagged, multi: want.multi });
      // The two encodings are different representations of the same data, so each has its own entity tag.
      const wantGzip = acceptsGzip(req.headers["accept-encoding"]);
      const etag = wantGzip ? data.etag.replace(/"$/, '-gz"') : data.etag;
      res.setHeader("vary", "Accept-Encoding");
      res.setHeader("etag", etag);
      if (etagMatches(req.headers["if-none-match"], etag)) return res.status(304).end();
      const c = encoded(want, data, area, nodes);
      res.setHeader("content-type", "application/json; charset=utf-8");
      // A body that is already serialised JSON from our own rows: written as it is, with its length.
      if (!wantGzip) { res.setHeader("content-length", c.json.length); return res.end(c.json); }
      c.gz ||= gzipAsync(c.json, { level: 6 }).catch((error) => { c.gz = null; throw error; });
      const body = await c.gz;
      res.setHeader("content-encoding", "gzip");
      res.setHeader("content-length", body.length);
      return res.end(body);
    } catch {
      res.removeHeader("etag");
      res.removeHeader("content-encoding");
      res.removeHeader("content-length");
      return res.status(503).json({ error: "The Console is not answering. Fixed places will return when it does." });
    }
  });

  // The plants of a map by area (issue 81): ?z= alone is the count of plants in each cell of that depth, ?z=&x=&y= the rows of one cell. The cells are a quadtree
  // over the map's frame (see plantIndex.js). Answers are small by construction (a cell never answers more than a fixed number of rows) and carry the tag of the
  // plants list, which changes only when a plant does.
  const intParam = (v, max) => (typeof v === "string" && /^\d{1,3}$/.test(v) && Number(v) <= max ? Number(v) : null);
  api.get("/plants", async (req, res) => {
    const want = resolveMap(req.query.map);
    if (!want) return res.status(400).json({ error: "unknown map" });
    const key = want.type;
    const z = intParam(req.query.z, PLANTS_MAX_Z);
    const hasCell = req.query.x !== undefined || req.query.y !== undefined;
    const x = hasCell ? intParam(req.query.x, 2 ** PLANTS_MAX_Z - 1) : 0;
    const y = hasCell ? intParam(req.query.y, 2 ** PLANTS_MAX_Z - 1) : 0;
    if (z === null || x === null || y === null || (hasCell && (x >= 2 ** z || y >= 2 ** z))) return res.status(400).json({ error: `z is 0 to ${PLANTS_MAX_Z}; x and y together, inside 2^z` });
    const plants = typeof store.plants === "function" ? await store.plants(key, { partition: want.partition, untagged: want.untagged }) : null;
    if (!plants) return res.status(404).json({ error: "this map has no live list of plants: they are in the data answer" });
    const wantGzip = acceptsGzip(req.headers["accept-encoding"]);
    const base = `"p-${plants.tag}-${z}${hasCell ? `-${x}-${y}` : ""}"`;
    const etag = wantGzip ? base.replace(/"$/, '-gz"') : base;
    res.setHeader("vary", "Accept-Encoding");
    res.setHeader("etag", etag);
    res.setHeader("cache-control", "no-cache"); // always asked again; the tag says in one round trip whether anything changed
    if (etagMatches(req.headers["if-none-match"], etag)) return res.status(304).end();
    const answer = hasCell ? { map: key, tag: plants.tag, frame: plants.frame, state: "possible", ...plants.tile(z, x, y) } : { map: key, tag: plants.tag, frame: plants.frame, state: "possible", ...plants.density(z) };
    const json = Buffer.from(JSON.stringify(answer));
    res.setHeader("content-type", "application/json; charset=utf-8");
    if (!wantGzip) { res.setHeader("content-length", json.length); return res.end(json); }
    const body = await gzipAsync(json, { level: 6 });
    res.setHeader("content-encoding", "gzip");
    res.setHeader("content-length", body.length);
    return res.end(body);
  });

  // #449: the members' sub-fiefs and their pictures, from the operator's folder. Private to the browser that asked: no cache in between keeps a copy of
  // what a member has taken away. Registered only when the operator set the folder.
  if (fiefs) {
    api.get("/fiefs", async (req, res) => {
      const list = await fiefs.current();
      if (!list) { noStore(res); return res.status(404).json({ error: "no sub-fiefs" }); } // no cache in between may keep the "none" for when there is one
      res.setHeader("cache-control", "private, no-cache");
      res.setHeader("etag", list.etag);
      if (etagMatches(req.headers["if-none-match"], list.etag)) return res.status(304).end();
      res.setHeader("content-type", "application/json; charset=utf-8");
      return res.end(list.json);
    });
    api.get("/fiefs/:name", async (req, res) => {
      const picture = await fiefs.picture(req.params.name);
      if (!picture) { noStore(res); return res.status(404).json({ error: "no such picture" }); }
      const { bytes, etag } = picture;
      res.setHeader("cache-control", "private, no-cache"); // asked for again each time: a picture that was taken away is not shown from a browser's copy
      res.setHeader("etag", etag);
      if (etagMatches(req.headers["if-none-match"], etag)) return res.status(304).end();
      res.setHeader("content-type", "image/webp");
      return res.end(bytes);
    });
  }

  api.get("/history", (req, res) => {
    const want = resolveMap(req.query.map);
    if (!want) return res.status(400).json({ error: "unknown map" });
    const key = want.partition === null ? want.type : instanceKey(want.type, want.partition);
    const since = Math.max(0, Number(req.query.since) || 0);
    const of = want.partition ?? hub.defaultPartition?.(want.type) ?? null; // which sietch these frames are of (#349): a page showing another drops them
    res.json({ span: hub.historySpan(key), ...(Number.isInteger(of) ? { instance: of } : {}), frames: hub.history(key, since).slice(-720) });
  });

  // #465: the running version's short notes for the page's release notes panel, as plain text. Read once: they change with the build, as the version does.
  const notes = releaseNotes(VERSION, notesDir);
  api.get("/notes", (_req, res) => res.status(notes ? 200 : 404).type("text/plain").set("x-kynes-version", VERSION).send(notes || "No notes")); // the header: whose notes these are (#468)
  // `nodesDropped`: resource nodes the per-map filter removed (counts and game kinds only), so a wrong allow-list row is visible.
  // `resources`: per map, where the resource list comes from and why (live, stale, incomplete, not ready, route off, failed, none), with counts and ages only (issue 112).
  api.get("/status", (_req, res) => res.json({ ...hub.status(), version: VERSION, nodesDropped: typeof store.dropped === "function" ? store.dropped() : {}, resources: typeof store.resourceStates === "function" ? store.resourceStates() : {} }));

  // Who is looking. Never carries the id or the hash; the CSRF token is for sign-out only.
  api.get("/me", (req, res) => {
    noStore(res);
    if (!auth || !owned) return res.json({ enabled: false, signedIn: false });
    const s = auth.session(req);
    return res.json(s ? { enabled: true, signedIn: true, csrf: s.csrf } : { enabled: true, signedIn: false });
  });

  // The signed-in player's own bases and vehicles. The cookie holds only an opaque session id; the hash is looked up
  // in the service's own session store by that id, never taken from the request.
  api.get("/owned", async (req, res) => {
    noStore(res);
    const s = auth && owned ? auth.session(req) : null;
    if (!s) return res.status(401).json({ error: "sign in first" });
    if (!ownedLimit(s.accountHash)) {
      res.setHeader("retry-after", "30");
      return res.status(429).json({ error: "slow down" });
    }
    try {
      const mine = await owned.get(s.accountHash);
      return res.json(req.query.access === "all" ? mine : ownedOnly(mine));
    } catch {
      return res.status(503).json({ error: "Your places could not be fetched just now." });
    }
  });

  api.get("/stream", (req, res) => {
    const want = resolveMap(req.query.map);
    if (!want) return res.status(400).json({ error: "unknown map" });
    const ip = clientIp(req, config.clientIpHeader);
    const mine = streamsByIp.get(ip) || 0;
    if (streamsTotal >= config.maxViewers || mine >= config.maxViewersPerIp) {
      res.setHeader("retry-after", "30");
      return res.status(429).json({ error: "too many viewers" });
    }
    streamsByIp.set(ip, mine + 1);
    streamsTotal += 1;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
      connection: "keep-alive",
      ...secHeaders
    });
    res.write("retry: 3000\n\n");
    let closed = false;
    let unsubscribe = () => {};
    const heartbeat = setInterval(() => { if (!closed) res.write(": ping\n\n"); }, 15_000);
    function close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      const left = (streamsByIp.get(ip) || 1) - 1;
      if (left > 0) streamsByIp.set(ip, left);
      else streamsByIp.delete(ip);
      streamsTotal -= 1;
      if (!res.writableEnded) res.end();
    }
    unsubscribe = hub.subscribe({
      // a type key follows the map's default instance (an older page); an instance key stays on that instance
      map: want.type,
      pt: want.requested,
      send(event, payload) {
        if (closed) return;
        res.write(sseFrame(event, payload));
        if (res.writableLength > MAX_SSE_BUFFER) close(); // the viewer stopped reading
      }
    });
    // subscribe() sends the first snapshot before it returns. If that write already pushed the buffer past the cap,
    // close() ran while `unsubscribe` was still the empty function: release the viewer as soon as the handle exists.
    if (closed) unsubscribe();
    req.on("close", close);
    res.on("close", close);
    return undefined;
  });

  app.use("/api/map", api);

  app.get("/assets/:name", (req, res) => {
    // Serve the name the directory listing gave us, never the request's own text:
    // the visitor only chooses which of our files, not what path is opened.
    const file = config.assetsDir && ASSET_NAME.test(req.params.name) ? [...assetFiles()].find((f) => f === req.params.name) : undefined;
    if (!file) return res.status(404).end();
    // A map picture is asked about each time (#452): its rectangle comes with /config, so a redrawn one must not come from an old copy. An unchanged one is a 304.
    const picture = MAP_PICTURE.test(file);
    res.setHeader("cache-control", picture ? "public, no-cache" : "public, max-age=86400");
    if (picture) {
      // Its own tag, from the file's size and time: Express sends none here, and a date alone would call a copy with an older time unchanged. Not a hash of the bytes,
      // as the page files have: a picture is megabytes, and a redrawn one of the same size and time to the millisecond is not something a copy of game files makes.
      let tag = "";
      try { const at = statSync(join(config.assetsDir, file)); tag = `"${at.size.toString(16)}-${Math.trunc(at.mtimeMs).toString(16)}"`; } catch { /* gone: sendFile answers that */ }
      if (tag) {
        res.setHeader("etag", tag);
        if (etagMatches(req.headers["if-none-match"], tag)) return res.status(304).end();
      }
    }
    return res.sendFile(file, { root: config.assetsDir, dotfiles: "deny", acceptRanges: false, lastModified: !picture }, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  // Under a prefix the page is the file with its root addresses moved under the prefix and the prefix named on <html> (the page's scripts read it from there:
  // an inline script is not allowed, and the policy's base-uri is none, so a <base> element is not an option). It is made once, here. It is answered for the
  // page's name however it is spelled (a dot segment, a percent-coded letter, another letter case), by looking at the decoded and tidied path, and the static
  // handler below is told to serve no index file, so the raw file is never what a visitor gets. Without a prefix the file is served as it is.
  const extraCss = config.extraCss || null; // #137
  if (extraCss) {
    app.get("/extra.css", (req, res) => {
      res.setHeader("cache-control", PAGE_CACHE);
      res.setHeader("etag", extraCss.tag);
      if (etagMatches(req.headers["if-none-match"], extraCss.tag)) return res.status(304).end();
      return res.type("text/css").send(extraCss.text);
    });
  }
  if (base || extraCss || fiefs) {
    const page = renderIndex(readFileSync(join(WEB_DIR, "index.html"), "utf8"), base, { extraCss: Boolean(extraCss), fiefs: Boolean(fiefs) });
    const pageEtag = contentTag(Buffer.from(page)); // the tag of the page as it is served, with the prefix in it
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      let name;
      try { name = posix.normalize(decodeURIComponent(req.path)).toLowerCase(); } catch { return next(); }
      if (name !== "/" && name !== "/index.html" && name !== "/index") return next();
      res.setHeader("cache-control", PAGE_CACHE);
      res.setHeader("etag", pageEtag);
      if (etagMatches(req.headers["if-none-match"], pageEtag)) return res.status(304).end();
      return res.type("html").send(page);
    });
  }
  // The page files get no-cache and the tag of their bytes (set before the static handler would set its own); there is no Last-Modified, so a date alone
  // never keeps an old copy. Everything else here (the icons, the storm sheets) keeps five minutes and the handler's own tag.
  const pageHeaders = (res, path, stat) => {
    if (!PAGE_FILE.test(path)) return;
    const tag = pageTag(path, stat);
    res.setHeader("cache-control", tag ? PAGE_CACHE : "no-store");
    if (tag) res.setHeader("etag", tag);
  };
  app.use(express.static(WEB_DIR, { dotfiles: "ignore", index: base || extraCss || fiefs ? false : "index.html", maxAge: "5m", extensions: ["html"], lastModified: false, setHeaders: pageHeaders }));
  // A 404 or an error is never cacheable: a file the static handler refused (a failed If-Match or If-Unmodified-Since) reaches here with its own headers
  // already set (five minutes for a picture, or the tag of the real file), and a missing file with none, which an edge may keep by its own default (#153 review).
  const uncacheable = (res) => {
    res.setHeader("cache-control", "no-store");
    for (const h of ["etag", "last-modified", "accept-ranges"]) res.removeHeader(h);
  };
  app.use((_req, res) => { uncacheable(res); res.status(404).type("text/plain").send("Not found"); });

  // The last stop for anything that throws or calls next(error): a malformed address, a bad path, a bug.
  // The visitor gets a fixed plain answer (never the error, a stack or a path, whatever NODE_ENV is), and the
  // log gets one short line without the stack, at most one per ten seconds so a flood cannot fill the journal.
  let lastErrorLog = -Infinity;
  let suppressed = 0;
  app.use((error, req, res, _next) => {
    const wanted = Number(error?.status ?? error?.statusCode);
    const status = wanted >= 400 && wanted < 500 ? 400 : 500;
    if (now() - lastErrorLog >= 10_000) {
      log("map.request_error", { status, suppressed });
      lastErrorLog = now();
      suppressed = 0;
    } else {
      suppressed += 1;
    }
    if (res.headersSent) {
      res.destroy();
      return;
    }
    uncacheable(res);
    res.status(status).type("text/plain").send(status === 400 ? "Bad request" : "Server error");
  });

  outer.locals.kynesDataCache = () => [...dataCache.keys()]; // the data cache's slots, oldest use first (for tests; never served)
  if (!base) {
    outer.use(app);
    return outer;
  }
  const setSecurityHeaders = (res) => { for (const [k, v] of Object.entries(secHeaders)) res.setHeader(k, v); };
  // The page is at the prefix with a closing slash (its relative references need it): the same address without one is sent there, query kept.
  outer.get(base, (req, res, next) => {
    if (req.path.endsWith("/")) return next();
    const q = req.originalUrl.indexOf("?");
    setSecurityHeaders(res);
    res.setHeader("cache-control", "no-store");
    return res.redirect(308, `${base}/${q >= 0 ? req.originalUrl.slice(q) : ""}`);
  });
  outer.use(base, app);
  // Anything outside the prefix is a plain 404, with the same security headers as everything else: no route, no file, not even /healthz.
  outer.use((_req, res) => {
    setSecurityHeaders(res);
    res.setHeader("cache-control", "no-store");
    res.status(404).type("text/plain").send("Not found");
  });
  return outer;
}

// The page for a prefix: every address in it that starts at the root of the site (src="/..." and href="/...", never "//host") moves under the prefix, and
// <html> carries the prefix in data-base for the page's scripts. Throws, so the service does not start, when the file is not what this expects.
export function renderIndex(html, base, { extraCss = false, fiefs = false } = {}) {
  let src = String(html);
  // #449: the page asks for the members' sub-fiefs only when <html> says so
  if (fiefs && !src.includes('<html lang="en">')) throw new Error('index.html has no <html lang="en"> to say that there are sub-fiefs');
  const mark = (page) => (fiefs ? page.replace('<html lang="en"', '<html lang="en" data-fiefs="1"') : page);
  // #137: with an extra stylesheet the page links it on the line after map.css (before the prefix is applied, so it moves with the rest); without one the file is untouched
  if (extraCss) {
    const own = '<link rel="stylesheet" href="/map.css">\n';
    if (!src.includes(own)) throw new Error("index.html has no map.css link for the extra stylesheet to follow");
    src = src.replace(own, `${own}<link rel="stylesheet" href="/extra.css">\n`);
  }
  if (!base) return mark(src);
  const out = src.replace(/\b(src|href)="\/(?!\/)/g, `$1="${base}/`);
  if (!out.includes('<html lang="en">')) throw new Error('index.html has no <html lang="en"> to carry the path prefix');
  return mark(out.replace('<html lang="en">', `<html lang="en" data-base="${base}">`));
}


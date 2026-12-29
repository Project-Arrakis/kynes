// KYNES_BASE_PATH (#118): the map served and embedded under a path prefix of a larger site. With no prefix nothing changes; with one, every request
// the page makes stays under it, everything outside it is a plain 404, and the sign-in cookies and return address follow it.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadMapConfig, MapConfigError, parseBasePath } from "../src/map/config.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { createAuth, STEAM_ENDPOINT } from "../src/map/auth.js";
import { startFakeConsole } from "../scripts/map-fake-console.js";
import { SETTING_NAMES } from "../src/map/env.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "src", "map", "web");
const KEY = "dak_00000000_fake";

function keyFile() {
  const dir = mkdtempSync(join(tmpdir(), "map-base-"));
  const f = join(dir, "key");
  writeFileSync(f, KEY);
  return f;
}
const ENV = () => ({ KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile() });

// ---- the setting ---------------------------------------------------------------------------------------------------------------------------------
test("setting: KYNES_BASE_PATH is known, empty by default, and an unset, empty or blank value means no prefix", () => {
  assert.ok(SETTING_NAMES.includes("BASE_PATH"));
  for (const v of [undefined, "", "   "]) {
    const env = ENV();
    if (v !== undefined) env.KYNES_BASE_PATH = v;
    assert.equal(loadMapConfig(env).basePath, "", JSON.stringify(v));
  }
});

test("setting: a path that starts with / and does not end with one is kept as written", () => {
  for (const v of ["/map", "/a/b", "/Kynes_map-2", "/m", "/a/b/c/d"]) {
    assert.equal(loadMapConfig({ ...ENV(), KYNES_BASE_PATH: v }).basePath, v, v);
    assert.deepEqual(parseBasePath(v), v);
  }
  assert.equal(loadMapConfig({ ...ENV(), KYNES_BASE_PATH: "  /map  " }).basePath, "/map", "the spaces around it are not part of it");
});

test("setting: anything else stops the service at start with one clear message (failure injection)", () => {
  const bad = [
    "map", "/map/", "/", "//", "//map", "/map//x", "/ma p", "/map?x=1", "/map#x", "/..", "/../x", "/.", "/a/./b", "/%2e%2e", "/map%2fx", "/map.v1",
    "https://example.org/map", "/map\n/x", "/map\u0000", "/mäp", "/map\\x", "/" + "a".repeat(101), "/a b", "/map;x", "/map:80", "/*", "/(map)"
  ];
  for (const v of bad) {
    let error = null;
    try { loadMapConfig({ ...ENV(), KYNES_BASE_PATH: v }); } catch (e) { error = e; }
    assert.ok(error instanceof MapConfigError, `${JSON.stringify(v)} is refused`);
    assert.match(error.message, /KYNES_BASE_PATH/);
    assert.ok(!error.message.includes(v.trim()) || v.trim().length < 3, "the message does not echo a long value back");
  }
  assert.equal(parseBasePath(" "), "");
});

// the store keeps two repeating timers once a map is open; a test stops them so the process can end
function stopStore(store) { clearInterval(store.s.poll); clearInterval(store.s.framer); }

// ---- the service --------------------------------------------------------------------------------------------------------------------------------
async function service(t, { basePath = "", assets = false, staticRate, auth = null, frameSelf } = {}) {
  const fake = await startFakeConsole({ port: 0, tickMs: 50 });
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
  const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]) });
  let assetsDir = "";
  if (assets) {
    assetsDir = mkdtempSync(join(tmpdir(), "map-base-assets-"));
    writeFileSync(join(assetsDir, "hagga-basin.png"), "png-bytes");
  }
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir, maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "", basePath, staticRate };
  if (frameSelf !== undefined) config.frameSelf = frameSelf;
  const app = createMapApp({ config, hub, store, auth });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { hub.stop(); server.closeAllConnections?.(); server.close(); await fake.close(); });
  hub.start();
  await new Promise((r) => setTimeout(r, 150));
  return { origin, fake };
}

// every src or href value of a page, and the address each one resolves to from the page's own address
function references(html, pageUrl) {
  return [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => ({ raw: m[1], url: new URL(m[1], pageUrl) }));
}

// a request exactly as written: unlike fetch it does not tidy dot segments or an empty query, and it gives the body
const rawGet = (origin, path) => new Promise((resolve, reject) => {
  http.get({ host: "127.0.0.1", port: new URL(origin).port, path }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
  }).on("error", reject);
});

test("no prefix: the page and the style sheet are served byte for byte as they are in the repository, and nothing moves", async (t) => {
  const { origin } = await service(t);
  const page = Buffer.from(await (await fetch(`${origin}/`)).arrayBuffer());
  assert.ok(page.equals(readFileSync(join(WEB, "index.html"))), "index.html is served as it is");
  const css = Buffer.from(await (await fetch(`${origin}/map.css`)).arrayBuffer());
  assert.ok(css.equals(readFileSync(join(WEB, "map.css"))));
  assert.equal((await fetch(`${origin}/healthz`)).status, 200);
  assert.equal((await fetch(`${origin}/api/map/config`)).status, 200);
  assert.equal((await fetch(`${origin}/map/`)).status, 404, "a prefix nobody asked for is not a route");
  assert.ok(!/data-base/.test(page.toString("utf8")), "no prefix attribute is added");
});

test("prefix: the page is served at the prefix with its own address as the base, and a request without the closing slash is sent there (query kept)", async (t) => {
  const { origin } = await service(t, { basePath: "/map" });
  const res = await fetch(`${origin}/map/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  const html = await res.text();
  assert.match(html, /<html lang="en" data-base="\/map">/);
  // a raw request, because the fetch of some Node versions drops an empty query ("/map?") before it is sent
  const raw = (path) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: new URL(origin).port, path }, (r) => { r.resume(); resolve({ status: r.statusCode, location: r.headers.location }); });
    req.on("error", reject);
    req.end();
  });
  for (const path of ["/map", "/map?x=1&y=2", "/map?"]) {
    const r = await raw(path);
    assert.equal(r.status, 308, path);
    const want = path.includes("?") ? `/map/${path.slice(path.indexOf("?"))}` : "/map/";
    assert.equal(r.location, want, path);
  }
  for (const alias of ["/map/index.html", "/map/index"]) {
    const body = await (await fetch(`${origin}${alias}`)).text();
    assert.equal(body, html, `${alias} is the same rewritten page, never the raw file`);
  }
});

test("prefix: every address the page names resolves under the prefix, and none of them is left at the root", async (t) => {
  const { origin } = await service(t, { basePath: "/map" });
  const html = await (await fetch(`${origin}/map/`)).text();
  const refs = references(html, `${origin}/map/`);
  assert.ok(refs.length >= 3, "the page names its style sheet, its script and the sign-in link");
  for (const { raw, url } of refs) {
    if (/^(https?:)?\/\//.test(raw) || raw.startsWith("#") || raw.startsWith("data:")) continue;
    assert.ok(url.pathname.startsWith("/map/"), `${raw} -> ${url.pathname}`);
    assert.ok(!/^\/(?!map\/)/.test(raw), `${raw} is not a root address`);
  }
  assert.match(html, /href="\/map\/map\.css"/);
  assert.match(html, /src="\/map\/js\/main\.js"/);
});

test("prefix: the files, the pictures, the API, the stream and /healthz are all under the prefix", async (t) => {
  const { origin } = await service(t, { basePath: "/map", assets: true });
  const ok = async (path, type) => {
    const r = await fetch(`${origin}${path}`);
    assert.equal(r.status, 200, path);
    if (type) assert.match(r.headers.get("content-type"), type, path);
    await r.arrayBuffer();
  };
  await ok("/map/map.css", /text\/css/);
  await ok("/map/js/main.js", /javascript/);
  await ok("/map/js/base.js", /javascript/);
  const icon = readdirSync(join(WEB, "icons")).find((f) => /\.(png|webp)$/.test(f));
  await ok(`/map/icons/${icon}`);
  await ok("/map/storm/stormroll.webp", /image\/webp/);
  await ok("/map/assets/hagga-basin.png");
  await ok("/map/healthz", /json/);
  await ok("/map/api/map/config", /json/);
  await ok("/map/api/map/data?map=HaggaBasin", /json/);
  // the stream
  const ctl = new AbortController();
  const res = await fetch(`${origin}/map/api/map/stream?map=HaggaBasin`, { signal: ctl.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const reader = res.body.getReader();
  const first = await reader.read();
  assert.ok(first.value && first.value.length > 0, "the first event arrives under the prefix");
  ctl.abort();
});

test("prefix: everything outside it is a plain 404 with the security headers, and no route is reachable around the prefix", async (t) => {
  const { origin } = await service(t, { basePath: "/map", assets: true });
  for (const path of ["/", "/map.css", "/js/main.js", "/icons/MANIFEST.json", "/storm/stormroll.webp", "/assets/hagga-basin.png", "/healthz", "/api/map/config", "/api/map/stream?map=HaggaBasin", "/auth/steam/login", "/mapx/", "/mapx", "/ma/", "/other/map/", "/map-/", "/MAP/", "/Map", "/MAP/healthz"]) {
    const r = await fetch(`${origin}${path}`);
    assert.equal(r.status, 404, path);
    assert.equal(r.headers.get("content-type").split(";")[0], "text/plain", path);
    assert.equal(await r.text(), "Not found", path);
    assert.match(r.headers.get("content-security-policy"), /default-src 'none'/, `${path} still has the policy`);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  // a dot-dot path under the prefix is refused as it is today, and one that tries to climb out of it is not a route
  assert.equal((await rawGet(origin, "/map/../healthz")).status, 400, "a climbing path is refused outright, as it is without a prefix");
});

test("prefix: the service stays read-only and the static budget counts requests under the prefix", async (t) => {
  const { origin } = await service(t, { basePath: "/map", staticRate: 10 });
  assert.equal((await fetch(`${origin}/map/api/map/config`, { method: "POST" })).status, 405);
  assert.equal((await fetch(`${origin}/map/map.css`, { method: "POST" })).status, 405);
  assert.equal((await fetch(`${origin}/map/map.css`, { method: "HEAD" })).status, 200);
  // the budget is per address; the test connects from the machine itself, which is exempt, so it is only checked that a plain 404 outside the prefix does not take a route
  assert.equal((await fetch(`${origin}/api/map/config`, { method: "POST" })).status, 404, "outside the prefix there is nothing, whatever the method");
});

// ---- the page's scripts ---------------------------------------------------------------------------------------------------------------------------
test("script: base.js reads the prefix once from the page and puts it in front of a root address, and nothing else", async () => {
  const base = await import("../src/map/web/js/base.js");
  assert.equal(base.at("/api/map/config"), "/api/map/config", "no prefix: unchanged");
  base.setBase("/map");
  try {
    assert.equal(base.at("/api/map/config"), "/map/api/map/config");
    assert.equal(base.at("/icons/x.webp"), "/map/icons/x.webp");
    assert.equal(base.at("https://example.org/x"), "https://example.org/x", "an address that is not at the root is left alone");
    assert.equal(base.at("data:image/png;base64,AA=="), "data:image/png;base64,AA==");
    assert.equal(base.at("blob:abc"), "blob:abc");
    assert.equal(base.at("//example.org/x"), "//example.org/x");
    assert.equal(base.at("relative/x"), "relative/x");
    for (const bad of ["map", "/map/", "//x", "/a b", "/..", "/x?y"]) { base.setBase(bad); assert.equal(base.at("/a"), "/a", `a prefix like ${JSON.stringify(bad)} is not used`); }
  } finally { base.setBase(""); }
});

test("script: the store asks for the config, the data, the stream, and the history under the prefix", async () => {
  const base = await import("../src/map/web/js/base.js");
  const { createStore } = await import("../src/map/web/js/store.js");
  base.setBase("/map");
  try {
    const asked = [];
    const fetchImpl = async (url) => {
      asked.push(String(url));
      if (String(url).endsWith("/api/map/config")) return new Response(JSON.stringify({ maps: [{ key: "HaggaBasin", name: "Hagga Basin", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [] }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ rows: [], frames: [], events: [] }), { status: 200, headers: { "content-type": "application/json", etag: "x" } });
    };
    class FakeSource { constructor(url) { asked.push(String(url)); this.close = () => {}; } addEventListener() {} }
    const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: () => 0 });
    try {
      await store.loadConfig();
      await store.openMap("HaggaBasin");
      await new Promise((r) => setTimeout(r, 30));
      for (const part of ["/api/map/config", "/api/map/data?map=HaggaBasin&nodes=apart", "/api/map/stream?map=HaggaBasin", "/api/map/history?map=HaggaBasin"]) assert.ok(asked.some((u) => u.endsWith(part)), `the store asked for ${part}: ${asked.join(", ")}`);
      assert.ok(!asked.some((u) => /chronicle/.test(u)), "the Chronicle is not asked for any more");
      for (const url of asked) assert.ok(url.startsWith("/map/api/map/"), `${url} is under the prefix`);
    } finally { stopStore(store); }
  } finally { base.setBase(""); }
});

test("no prefix: the page loads and every address the scripts ask for is exactly what it was before the setting existed", async (t) => {
  const { origin } = await service(t);
  // the page names the same files as ever, and each of them is served
  const html = await (await fetch(`${origin}/`)).text();
  const names = [...html.matchAll(/\b(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["/map.css", "/auth/steam/login", "/js/main.js"].filter((n) => names.includes(n)).sort((a, b) => names.indexOf(a) - names.indexOf(b)));
  assert.ok(names.includes("/map.css") && names.includes("/js/main.js"));
  for (const n of names.filter((x) => !x.startsWith("/auth/"))) assert.equal((await fetch(`${origin}${n}`)).status, 200, n);
  // the store asks for the old addresses
  const base = await import("../src/map/web/js/base.js");
  const { createStore } = await import("../src/map/web/js/store.js");
  base.setBase("");
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith("/api/map/config")) return new Response(JSON.stringify({ maps: [{ key: "HaggaBasin", name: "Hagga Basin", bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } }], kinds: [] }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ rows: [], frames: [], events: [] }), { status: 200, headers: { "content-type": "application/json", etag: "x" } });
  };
  class FakeSource { constructor(url) { asked.push(String(url)); this.close = () => {}; } addEventListener() {} }
  const store = createStore({ fetchImpl, EventSourceImpl: FakeSource, now: () => 0 });
  try {
    await store.loadConfig();
    await store.openMap("HaggaBasin");
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(asked.includes("/api/map/config"));
    assert.ok(asked.includes("/api/map/data?map=HaggaBasin&nodes=apart"));
    assert.ok(asked.includes("/api/map/stream?map=HaggaBasin"));
    assert.ok(asked.every((u) => u.startsWith("/api/map/")), asked.join(", "));
  } finally { stopStore(store); }
  // icons and storm sheets
  const icons = await import("../src/map/web/js/icons.js");
  assert.equal(icons.iconUrl("x.webp"), "/icons/x.webp");
  const storm = await import("../src/map/web/js/stormCloud.js");
  const wanted = [];
  await storm.loadStormSheets({ makeImage: async (src) => { wanted.push(src); throw new Error("not here"); }, makeCanvas: () => ({}) }).catch(() => {});
  assert.deepEqual(wanted.sort(), ["/storm/stormroll.webp", "/storm/stormwall.webp"]);
});

test("script: icon addresses and storm sheets are prefixed when they are used, and the constants stay as they were", async () => {
  const base = await import("../src/map/web/js/base.js");
  const icons = await import("../src/map/web/js/icons.js");
  const storm = await import("../src/map/web/js/stormCloud.js");
  assert.equal(icons.ICON_BASE, "/icons/");
  assert.deepEqual({ ...storm.STORM_SHEETS }, { roll: "/storm/stormroll.webp", wall: "/storm/stormwall.webp" });
  assert.equal(icons.iconUrl("a.webp"), "/icons/a.webp");
  base.setBase("/map");
  try {
    assert.equal(icons.iconUrl("a.webp"), "/map/icons/a.webp");
    const wanted = [];
    await storm.loadStormSheets({ makeImage: async (src) => { wanted.push(src); throw new Error("not here"); }, makeCanvas: () => ({}) }).catch(() => {});
    assert.ok(wanted.length >= 1 && wanted.every((s) => s.startsWith("/map/storm/")), wanted.join(", "));
  } finally { base.setBase(""); }
});

test("script: no page script holds a root address that is not put through at(): the check that keeps a new one from leaking out", () => {
  const dir = join(WEB, "js");
  const offenders = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "base.js")) {
    readFileSync(join(dir, file), "utf8").split("\n").forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return;
      // a string that starts at the root of the site and names one of the places the service serves
      if (/["'`]\/(api|auth|icons|storm|assets|js|map\.css|healthz)\b/.test(line) && !/\bat\(/.test(line) && !/ICON_BASE\s*=|STORM_SHEETS\s*=|startsWith\(/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test("script: main.js reads the prefix from the page before anything asks for an address", () => {
  const main = readFileSync(join(WEB, "js", "main.js"), "utf8");
  assert.match(main, /import \{[^}]*\bsetBase\b[^}]*\} from "\.\/base\.js"/);
  const first = main.indexOf("setBase(");
  assert.ok(first > 0);
  assert.ok(first < main.indexOf("createStore("), "the prefix is set before the store is made");
  assert.match(main, /dataset\.base/);
});

// ---- sign-in ----------------------------------------------------------------------------------------------------------------------------------
const PUBLIC = "https://kynes.example.org";

test("sign-in without a prefix is exactly what it was: __Host- cookies at the root, the return address at the root", () => {
  const auth = createAuth({ publicUrl: PUBLIC, secret: "s".repeat(48) });
  const { location, setCookie } = auth.beginLogin();
  const params = new URL(location).searchParams;
  assert.match(params.get("openid.return_to"), /^https:\/\/kynes\.example\.org\/auth\/steam\/return\?state=[0-9a-f]{32}$/);
  assert.match(setCookie, /^__Host-kynes_state=/);
  assert.match(setCookie, /; Path=\/;/);
});

test("sign-in with a prefix: the return address and the cookies follow it, and never widen to the root of the site", () => {
  const auth = createAuth({ publicUrl: PUBLIC, secret: "s".repeat(48), basePath: "/map" });
  const { location, setCookie } = auth.beginLogin();
  const params = new URL(location).searchParams;
  assert.match(params.get("openid.return_to"), /^https:\/\/kynes\.example\.org\/map\/auth\/steam\/return\?state=[0-9a-f]{32}$/);
  assert.equal(params.get("openid.realm"), PUBLIC, "the realm is the origin, as Steam wants it");
  // a __Host- cookie must have Path=/, so with a prefix the cookie takes __Secure- and a path of its own
  assert.match(setCookie, /^__Secure-kynes_state=/);
  assert.match(setCookie, /; Path=\/map;/);
  assert.ok(!/Path=\/;/.test(setCookie) && !/__Host-/.test(setCookie));
  assert.match(setCookie, /; Secure/);
  assert.match(setCookie, /HttpOnly/);
  for (const c of [].concat(auth.clearCookies(), auth.clearState())) {
    assert.match(c, /; Path=\/map;/);
    assert.match(c, /Max-Age=0/);
  }
});

test("sign-in with a prefix on plain http (local use): the cookie names have no prefix and the path is the prefix", () => {
  const auth = createAuth({ publicUrl: "http://localhost:3102", secret: "s".repeat(48), basePath: "/a/b" });
  const { setCookie } = auth.beginLogin();
  assert.match(setCookie, /^kynes_state=/);
  assert.match(setCookie, /; Path=\/a\/b;/);
  assert.ok(!/Secure/.test(setCookie));
});

test("sign-in with a prefix: the whole service sends a visitor back under the prefix, and the Steam check names the prefixed return address", async (t) => {
  const asked = [];
  const auth = createAuth({
    publicUrl: "http://127.0.0.1:3102", secret: "s".repeat(48), basePath: "/map",
    fetchImpl: async (url, init) => { asked.push({ url: String(url), body: String(init.body) }); return new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n", { status: 200 }); }
  });
  const { origin: base } = await service(t, { basePath: "/map", auth });
  const login = await fetch(`${base}/map/auth/steam/login`, { redirect: "manual" });
  assert.equal(login.status, 302);
  const location = new URL(login.headers.get("location"));
  assert.equal(location.origin + location.pathname, STEAM_ENDPOINT);
  const returnTo = new URL(location.searchParams.get("openid.return_to"));
  assert.equal(returnTo.pathname, "/map/auth/steam/return");
  const state = returnTo.searchParams.get("state");
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  assert.match(login.headers.getSetCookie()[0], /Path=\/map/);
  const q = new URLSearchParams({
    "openid.ns": "http://specs.openid.net/auth/2.0", "openid.mode": "id_res", "openid.op_endpoint": STEAM_ENDPOINT,
    "openid.claimed_id": "https://steamcommunity.com/openid/id/76561190000000001", "openid.identity": "https://steamcommunity.com/openid/id/76561190000000001",
    "openid.return_to": returnTo.href, "openid.response_nonce": `${new Date().toISOString().slice(0, 19)}Zabc123`, "openid.assoc_handle": "1",
    "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle", "openid.sig": "c2ln", state
  });
  const back = await fetch(`${base}/map/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie } });
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), "/map/?signin=ok", "the visitor lands on the page at the prefix, not on the root of the site");
  assert.ok(back.headers.getSetCookie().every((c) => /Path=\/map;/.test(c)), "every cookie is held at the prefix");
  assert.equal(asked.length, 1);
  assert.match(asked[0].body, /openid.return_to=http%3A%2F%2F127\.0\.0\.1%3A3102%2Fmap%2Fauth%2Fsteam%2Freturn/);
  // the failed return goes back under the prefix too
  const failed = await fetch(`${base}/map/auth/steam/return?state=nope`, { redirect: "manual" });
  assert.equal(failed.headers.get("location"), "/map/?signin=failed");
});

test("prefix: the page cannot be reached unrewritten by another spelling of its name", async (t) => {
  const { origin } = await service(t, { basePath: "/map" });
  const page = (await rawGet(origin, "/map/")).body;
  assert.match(page, /data-base="\/map"/);
  for (const path of ["/map/index.html", "/map/./index.html", "/map/%69ndex.html", "/map/INDEX.HTML", "/map/%49ndex.html", "/map//index.html", "/map/./", "/map/index"]) {
    const r = await rawGet(origin, path);
    assert.ok(r.status === 404 || (r.status === 200 && r.body === page), `${path}: ${r.status} is either not a page or the rewritten page`);
    assert.ok(!(r.status === 200 && /href="\/map\.css"/.test(r.body)), `${path} must never be the raw file`);
  }
});

test("docker health check: it asks for /healthz under the prefix when KYNES_BASE_PATH is set, and at the root when it is not", async (t) => {
  const docker = readFileSync(join(ROOT, "Dockerfile"), "utf8");
  const line = docker.split("\n").find((l, i, all) => /^\s*CMD \["node", "-e"/.test(l) && /HEALTHCHECK/.test(all[i - 1] || ""));
  assert.ok(line, "the image has a health check that runs node -e");
  const code = JSON.parse(line.trim().slice("CMD ".length))[2];
  assert.match(code, /KYNES_BASE_PATH/);
  const check = (port, env) => new Promise((resolve) => {
    execFile(process.execPath, ["-e", code], { env: { PATH: process.env.PATH, KYNES_PORT: String(port), ...env }, timeout: 15000 }, (error) => resolve(error ? error.code || 1 : 0));
  });
  const prefixed = await service(t, { basePath: "/map" });
  const portP = new URL(prefixed.origin).port;
  assert.equal(await check(portP, { KYNES_BASE_PATH: "/map" }), 0, "with the prefix set, the check reaches /map/healthz");
  assert.notEqual(await check(portP, {}), 0, "without the setting the check looks at /healthz, which is a 404 under a prefix: the check is what notices a mismatch");
  const plain = await service(t);
  assert.equal(await check(new URL(plain.origin).port, {}), 0, "with no prefix the check is what it always was");
});

test("docs: the health check, the quick start and the integration notes say where /healthz is under a prefix, and the cookie caveats are written down", () => {
  for (const file of ["deploy.md", "QUICKSTART.md", "console-integration.md"]) {
    assert.match(readFileSync(join(ROOT, "docs", file), "utf8"), /KYNES_BASE_PATH/, `docs/${file}`);
  }
  const map = readFileSync(join(ROOT, "docs", "map.md"), "utf8");
  assert.match(map, /every page of the same origin/i, "under a prefix the whole origin is trusted with the signed-in view");
  assert.match(map, /subdomain/i, "the loss of the __Host- protection against a cookie set from a sibling subdomain");
});

test("docs and settings: the example environment file and docs/map.md name KYNES_BASE_PATH, the plain 404 outside it, the cookie names and what the proxy must forward", () => {
  const example = readFileSync(join(ROOT, ".env.example"), "utf8");
  assert.match(example, /^#?\s*KYNES_BASE_PATH=/m);
  const docs = readFileSync(join(ROOT, "docs", "map.md"), "utf8");
  assert.ok(docs.includes("KYNES_BASE_PATH"));
  assert.match(docs, /404/);
  assert.match(docs, /\/healthz/);
  assert.match(docs, /__Secure-/);
});

test("prefix with the frame setting: every answer, the page, the redirect and the 404 outside the prefix, carries the same policy (#118 with #119)", async (t) => {
  const paths = ["/map/", "/map", "/other", "/healthz", "/map/nothing-here"];
  for (const frameSelf of [false, true]) {
    const { origin } = await service(t, { basePath: "/map", frameSelf });
    for (const path of paths) {
      const { headers } = await rawGet(origin, path);
      const csp = headers["content-security-policy"] || "";
      assert.match(csp, frameSelf ? /frame-ancestors 'self'/ : /frame-ancestors 'none'/, `${path} (frameSelf ${frameSelf})`);
      assert.equal(headers["x-frame-options"], frameSelf ? "SAMEORIGIN" : undefined, `${path} (frameSelf ${frameSelf}) x-frame-options`);
    }
  }
});

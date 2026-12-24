// Sign in with Steam end to end, with real cookie semantics (#184, rule G5): the map service runs over real TLS on a
// made-up host name, a stand-in OpenID provider runs over real TLS on another site, and a browser model with a cookie
// jar that honours Secure, HttpOnly, Path, Max-Age, SameSite and the __Host-/__Secure- prefixes carries the cookies.
// The cookies are never copied by hand: whatever the browser sends is what the jar decided to send.
//
// Certificates are made at test time with openssl (nothing secret is committed). Without openssl the tests skip on a
// developer machine and FAIL in CI (CI is set there), so a missing tool can never pass the gate quietly.
//
// Not covered here (needs a person): the real Steam page and a real browser engine. See docs/map.md.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";

import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { createAuth } from "../src/map/auth.js";
import { createOwnedSource } from "../src/map/ownedSource.js";
import { startFakeConsole, sha256Hex } from "../scripts/map-fake-console.js";
import { Browser, CookieJar, tlsRequest } from "./helpers/cookie-browser.js";

// Invented values only.
const PUBLIC_KEY = "dak_00000000_fake";
const OWNED_KEY = "dak_11111111_fakeowned";
const SECRET = "e".repeat(48);
const ALICE = "76561190000000001";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const HOUR = 3_600_000;

let hasOpenssl = true;
try { execFileSync("openssl", ["version"], { stdio: "ignore" }); } catch { hasOpenssl = false; }
const opts = { skip: !hasOpenssl && !process.env.CI && "openssl is not installed (in CI this is a failure, not a skip)" };

const dir = mkdtempSync(path.join(tmpdir(), "map-auth-e2e-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));
let tls = null;
function certs() {
  if (tls) return tls;
  const keyFile = path.join(dir, "test.key");
  const certFile = path.join(dir, "test.crt");
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", keyFile, "-out", certFile,
    "-days", "2", "-subj", "/CN=kynes.test", "-addext", "subjectAltName=DNS:kynes.test,DNS:steam.test"], { stdio: "ignore" });
  tls = { key: readFileSync(keyFile, "utf8"), cert: readFileSync(certFile, "utf8") };
  return tls;
}

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const close = (server) => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); });

// ---- a stand-in OpenID 2.0 provider, over TLS, on its own site -----------------------------------------------------------------
// It "signs in" whoever `provider.user` is, signs the fields with its own key, and answers check_authentication only
// for a response it really issued, once.
async function startProvider(t) {
  const { key, cert } = certs();
  const assocKey = randomBytes(32);
  const issued = new Set();
  const provider = { user: ALICE, checks: [], cookiesSeen: [], endpoint: "" };
  const kv = (fields, signedList) => signedList.map((f) => `${f}:${fields[`openid.${f}`]}\n`).join("");
  const sig = (fields, signedList) => createHmac("sha256", assocKey).update(kv(fields, signedList)).digest("base64");
  const server = https.createServer({ key, cert }, (req, res) => {
    provider.cookiesSeen.push(req.headers.cookie || "");
    const url = new URL(req.url, provider.endpoint);
    if (url.pathname !== "/openid/login") { res.statusCode = 404; return res.end(); }
    if (req.method === "GET") {
      const q = url.searchParams;
      const returnTo = q.get("openid.return_to") || "";
      if (q.get("openid.ns") !== OPENID_NS || q.get("openid.mode") !== "checkid_setup" || !returnTo.startsWith(`${q.get("openid.realm")}/`)) {
        res.statusCode = 400; return res.end("bad request");
      }
      const id = `https://steamcommunity.com/openid/id/${provider.user}`;
      const fields = {
        "openid.ns": OPENID_NS, "openid.mode": "id_res", "openid.op_endpoint": provider.endpoint, "openid.claimed_id": id, "openid.identity": id,
        "openid.return_to": returnTo, "openid.response_nonce": `${new Date().toISOString().slice(0, 19)}Z${randomBytes(6).toString("hex")}`,
        "openid.assoc_handle": "e2e-handle"
      };
      const signedList = ["signed", "op_endpoint", "claimed_id", "identity", "return_to", "response_nonce", "assoc_handle"];
      fields["openid.signed"] = signedList.join(",");
      fields["openid.sig"] = sig(fields, signedList);
      issued.add(fields["openid.response_nonce"]);
      res.writeHead(302, { location: `${returnTo}&${new URLSearchParams(fields)}` });
      return res.end();
    }
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const p = Object.fromEntries(new URLSearchParams(body));
      const signedList = String(p["openid.signed"] || "").split(",");
      const valid = p["openid.mode"] === "check_authentication" && p["openid.sig"] === sig(p, signedList) && issued.delete(p["openid.response_nonce"]);
      provider.checks.push(valid);
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(`ns:${OPENID_NS}\nis_valid:${valid}\n`);
    });
  });
  const port = await listen(server);
  provider.endpoint = `https://steam.test:${port}/openid/login`;
  t.after(() => close(server));
  return provider;
}

// ---- the map service, over TLS, as a visitor reaches it ----------------------------------------------------------------------------
async function startKynes(t, provider, { basePath = "", ttlMs = 12 * HOUR } = {}) {
  const { key, cert } = certs();
  const fake = await startFakeConsole({ port: 0, tickMs: 50 });
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: PUBLIC_KEY });
  const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]) });
  const server = https.createServer({ key, cert });
  const port = await listen(server);
  const origin = `https://kynes.test:${port}`;
  const clock = { ms: 0 }; // the server's clock, moved forward to let a session expire on the server side only
  // Kynes asks the provider over real TLS too; only the address book (this machine) and the trust (the test's own
  // certificate) differ from production, where the global fetch is used.
  const steamFetch = async (url, init) => {
    const r = await tlsRequest(cert, String(url), { method: init.method, headers: init.headers, body: init.body });
    return new Response(r.body, { status: r.status });
  };
  const auth = createAuth({ publicUrl: origin, secret: SECRET, ttlMs, basePath, steamEndpoint: provider.endpoint, fetchImpl: steamFetch, now: () => Date.now() + clock.ms });
  const owned = createOwnedSource({ client: createConsoleClient({ baseUrl: fake.url, apiKey: OWNED_KEY }), cacheMs: 0 });
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 5, maxViewersPerIp: 5, basePath };
  server.on("request", createMapApp({ config, hub, store, auth, owned }));
  t.after(async () => { hub.stop(); await close(server); await fake.close(); });
  return { origin, base: `${origin}${basePath}`, clock, server };
}

const signIn = (browser, k) => browser.navigate(`${k.base}/auth/steam/login`, { initiator: `${k.base}/` });
const jarCookie = (browser, name) => browser.jar.cookies.find((c) => c.name === name);

// Nothing the map service sent (headers and bodies, Set-Cookie included) holds the id or the hash, and no cookie the
// browser holds does either, in plain text or base64url-decoded. (The provider's own redirect names the id, as Steam's does:
// that is the provider's answer, not this service's.)
function assertNothingCarries(browser, k, label) {
  const hash = sha256Hex(ALICE);
  const fromService = browser.seen.filter((r) => new URL(r.url).origin === k.origin);
  assert.ok(fromService.length > 0, `${label}: the service was reached`);
  for (const r of fromService) {
    const text = `${r.rawHeaders.join("\n")}\n${r.body}`;
    assert.ok(!text.includes(hash), `${label}: the hash is in the response from ${r.url}`);
    assert.ok(!text.includes(ALICE), `${label}: the id is in the response from ${r.url}`);
  }
  for (const c of browser.jar.cookies) {
    for (const piece of c.value.split(".")) {
      const decoded = Buffer.from(piece, "base64url").toString("latin1");
      assert.ok(!c.value.includes(hash) && !decoded.includes(hash), `${label}: the cookie ${c.name} carries the hash`);
    }
  }
}

// ---- the jar itself: these must hold, or the end-to-end tests below could pass without testing anything ----------------
test("cookie jar: it refuses and withholds cookies the way a browser does", () => {
  const jar = new CookieJar();
  jar.store("http://a.test/", ["s=1; Secure; Path=/"]);
  jar.store("http://a.test/", ["__Secure-x=1; Path=/"]);
  jar.store("https://a.test/", ["__Host-a=1; Secure; Path=/x"]);
  jar.store("https://a.test/", ["__Host-b=1; Secure; Path=/; Domain=a.test"]);
  jar.store("https://a.test/", ["__Host-c=1; Path=/"]);
  jar.store("https://a.test/", ["n=1; SameSite=None"]);
  jar.store("https://a.test/", ["d=1; Domain=other.test"]);
  assert.equal(jar.cookies.length, 0, "every one of these is refused");
  assert.equal(jar.refused.length, 7);

  jar.store("https://a.test/x/page", ["lax=1; Secure; HttpOnly; Path=/; SameSite=Lax", "strict=1; Secure; Path=/; SameSite=Strict", "dflt=1; Secure", "deep=1; Secure; Path=/x"]);
  const names = (url, ctx) => jar.matching(url, ctx).map((c) => c.name).sort().join(",");
  assert.equal(names("https://a.test/x/y"), "deep,dflt,lax,strict", "same-site: all of them");
  assert.equal(names("http://a.test/x/y"), "", "Secure cookies are never sent over http");
  assert.equal(names("https://a.test/xy"), "lax,strict", "Path=/x does not match /xy, and the default path /x neither");
  assert.equal(names("https://b.a.test/"), "", "host-only cookies stay on their host");
  assert.equal(names("https://a.test/", { sameSite: false, topLevel: true, method: "GET" }), "lax", "a cross-site top-level GET carries Lax only");
  assert.equal(names("https://a.test/", { sameSite: false, topLevel: true, method: "POST" }), "", "a cross-site form POST carries none");
  assert.equal(names("https://a.test/", { sameSite: false, topLevel: false }), "", "a cross-site fetch carries none");
  assert.deepEqual(jar.scriptCookies("https://a.test/").map((c) => c.name).sort(), ["strict"], "HttpOnly cookies are hidden from script");

  let t = Date.now();
  const timed = new CookieJar(() => t);
  timed.store("https://a.test/", ["m=1; Secure; Max-Age=10", "e=1; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
  assert.equal(timed.header("https://a.test/"), "m=1", "an Expires in the past stores nothing");
  t += 11_000;
  assert.equal(timed.header("https://a.test/"), "", "Max-Age runs out on the browser's clock");
  timed.store("https://a.test/", ["z=1; Secure; Max-Age=60"]);
  timed.store("https://a.test/", ["z=; Secure; Max-Age=0"]);
  assert.equal(timed.header("https://a.test/"), "", "Max-Age=0 deletes");
});

// ---- the flow ----------------------------------------------------------------------------------------------------------------------
test("e2e: the state cookie rides the cross-site return from the provider, the session cookie is stored with its attributes, and nothing carries the hash", opts, async (t) => {
  const provider = await startProvider(t);
  const k = await startKynes(t, provider);
  const browser = new Browser({ ca: certs().cert });
  const started = Date.now();

  // 1. The visitor clicks "Sign in with Steam" on the map page.
  const login = (await browser.navigate(`${k.base}/auth/steam/login`, { initiator: `${k.base}/`, follow: false })).final;
  assert.equal(login.status, 302);
  assert.ok(login.headers.location.startsWith(`${provider.endpoint}?`), "sent to the provider");
  assert.deepEqual(browser.jar.refused, [], "the browser accepted every cookie the service set");
  const state = jarCookie(browser, "__Host-kynes_state");
  assert.ok(state, "a __Host- state cookie is held");
  assert.deepEqual({ secure: state.secure, httpOnly: state.httpOnly, hostOnly: state.hostOnly, domain: state.domain, path: state.path, sameSite: state.sameSite },
    { secure: true, httpOnly: true, hostOnly: true, domain: "kynes.test", path: "/", sameSite: "lax" });
  assert.ok(Math.abs(state.expires - (started + 10 * 60_000)) < 30_000, "the state cookie lasts ten minutes");

  // 2. The provider's page: none of the map's cookies go there.
  const atProvider = (await browser.navigate(login.headers.location, { initiator: `${k.base}/`, follow: false })).final;
  assert.equal(atProvider.status, 302);
  assert.deepEqual(provider.cookiesSeen, [""], "the provider never sees a map cookie");

  // 3. The provider sends the visitor back: a cross-site top-level GET. A Lax cookie rides it; a cross-site fetch would not carry it.
  const returnUrl = new URL(atProvider.headers.location);
  assert.equal(`${returnUrl.origin}${returnUrl.pathname}`, `${k.base}/auth/steam/return`);
  assert.equal(browser.jar.header(returnUrl.href, { sameSite: false, topLevel: false }), "", "a cross-site fetch of the return would carry no state cookie");
  const back = (await browser.navigate(returnUrl.href, { initiator: new URL(provider.endpoint).origin, follow: false })).final;
  assert.match(back.sentCookie, /__Host-kynes_state=/, "the state cookie rode the cross-site return");
  assert.equal(back.status, 302);
  assert.equal(back.headers.location, "/?signin=ok");
  assert.deepEqual(provider.checks, [true], "the service asked the provider once and the provider confirmed");

  // 4. What the browser now holds.
  assert.equal(jarCookie(browser, "__Host-kynes_state"), undefined, "the state cookie is gone");
  const session = jarCookie(browser, "__Host-kynes_session");
  assert.ok(session, "a __Host- session cookie is held");
  assert.deepEqual({ secure: session.secure, httpOnly: session.httpOnly, hostOnly: session.hostOnly, domain: session.domain, path: session.path, sameSite: session.sameSite },
    { secure: true, httpOnly: true, hostOnly: true, domain: "kynes.test", path: "/", sameSite: "lax" });
  assert.ok(Math.abs(session.expires - (started + 12 * HOUR)) < 30_000, "the session cookie lasts the session time");
  assert.deepEqual(browser.jar.scriptCookies(`${k.base}/`), [], "page script sees no cookie at all");
  assert.equal(browser.jar.header(`http://kynes.test:${new URL(k.origin).port}/api/map/owned`), "", "the session cookie is never sent over plain http");

  // 5. The page, same origin: signed in, its own places.
  await browser.navigate(`${k.origin}${back.headers.location}`, { initiator: new URL(provider.endpoint).origin });
  const me = JSON.parse((await browser.fetch(`${k.base}/`, `${k.base}/api/map/me`)).body);
  assert.equal(me.signedIn, true);
  assert.match(me.csrf, /^[0-9a-f]{32}$/);
  const mine = await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`);
  assert.equal(mine.status, 200);
  assert.deepEqual(JSON.parse(mine.body).points.map((p) => p.id), ["b1", "v1"]);

  // 6. Nowhere in any of it: not in a header, not in a body, not in the cookie.
  assertNothingCarries(browser, k, "after sign-in");
});

test("e2e: the session cookie rides same-origin requests only: a cross-site fetch and a cross-site form POST carry none", opts, async (t) => {
  const provider = await startProvider(t);
  const k = await startKynes(t, provider);
  const browser = new Browser({ ca: certs().cert });
  assert.equal((await signIn(browser, k)).final.status, 200);
  const evil = "https://evil.test/page";

  const owned = await browser.fetch(evil, `${k.base}/api/map/owned`);
  assert.equal(owned.sentCookie, "", "no cookie on a cross-site fetch");
  assert.equal(owned.status, 401);
  const me = JSON.parse((await browser.fetch(evil, `${k.base}/api/map/me`)).body);
  assert.equal(me.signedIn, false);
  assert.equal(me.csrf, undefined, "no sign-out token for another site");

  const forged = (await browser.navigate(`${k.base}/auth/logout`, { initiator: evil, method: "POST", form: { x: "1" } })).final;
  assert.equal(forged.sentCookie, "", "no cookie on a cross-site form POST");
  assert.equal(forged.status, 403);
  const still = await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`);
  assert.equal(still.status, 200, "still signed in");
  assertNothingCarries(browser, k, "cross-site");
});

test("e2e: sign-out drops the cookie in the browser and the session on the server; a copied cookie is refused afterwards", opts, async (t) => {
  const provider = await startProvider(t);
  const k = await startKynes(t, provider);
  const browser = new Browser({ ca: certs().cert });
  await signIn(browser, k);
  const copied = jarCookie(browser, "__Host-kynes_session").value;
  const { csrf } = JSON.parse((await browser.fetch(`${k.base}/`, `${k.base}/api/map/me`)).body);

  const out = await browser.fetch(`${k.base}/`, `${k.base}/auth/logout`, { method: "POST", headers: { "x-kynes-csrf": csrf } });
  assert.equal(out.status, 200);
  assert.equal(jarCookie(browser, "__Host-kynes_session"), undefined, "the browser dropped the session cookie");
  assert.equal(JSON.parse((await browser.fetch(`${k.base}/`, `${k.base}/api/map/me`)).body).signedIn, false);

  const replay = await tlsRequest(certs().cert, `${k.base}/api/map/owned`, { headers: { cookie: `__Host-kynes_session=${copied}` } });
  assert.equal(replay.status, 401, "a copy of the signed-out cookie is refused");

  await signIn(browser, k);
  assert.equal((await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`)).status, 200, "signing in again works");
  assertNothingCarries(browser, k, "sign-out");
});

test("e2e: expiry: the browser drops the cookie after Max-Age, and the server refuses a session past its own expiry even when a client keeps the cookie", opts, async (t) => {
  const provider = await startProvider(t);
  const k = await startKynes(t, provider, { ttlMs: 60_000 });
  const browser = new Browser({ ca: certs().cert });
  await signIn(browser, k);
  assert.equal((await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`)).status, 200);
  browser.skew = 61_000;
  const late = await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`);
  assert.equal(late.sentCookie, "", "the browser no longer sends it");
  assert.equal(late.status, 401);

  browser.skew = 0;
  await signIn(browser, k);
  k.clock.ms = 61_000;
  const kept = await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`);
  assert.match(kept.sentCookie, /__Host-kynes_session=/, "this client still sends it");
  assert.equal(kept.status, 401, "the server refuses it");
  k.clock.ms = 0;
  assert.equal((await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`)).status, 401, "an expired session stays gone when the clock is seen earlier again");
});

test("e2e: a restart forgets every session: the same cookie, the same secret, a new process, refused", opts, async (t) => {
  const provider = await startProvider(t);
  const first = await startKynes(t, provider);
  const browser = new Browser({ ca: certs().cert });
  await signIn(browser, first);
  assert.equal((await browser.fetch(`${first.base}/`, `${first.base}/api/map/owned`)).status, 200);
  const second = await startKynes(t, provider); // a new process with the same secret (cookies ignore the port, so the browser sends it)
  const after = await browser.fetch(`${second.base}/`, `${second.base}/api/map/owned`);
  assert.match(after.sentCookie, /__Host-kynes_session=/);
  assert.equal(after.status, 401, "the new process does not know the session");
});

test("e2e: under a path prefix the cookies are __Secure-, held at the prefix and sent nowhere else on the site", opts, async (t) => {
  const provider = await startProvider(t);
  const k = await startKynes(t, provider, { basePath: "/kynes" });
  const browser = new Browser({ ca: certs().cert });
  const nav = await signIn(browser, k);
  assert.equal(nav.hops.at(-2).headers.location, "/kynes/?signin=ok");
  assert.deepEqual(browser.jar.refused, []);
  const session = jarCookie(browser, "__Secure-kynes_session");
  assert.ok(session);
  assert.deepEqual({ secure: session.secure, httpOnly: session.httpOnly, path: session.path }, { secure: true, httpOnly: true, path: "/kynes" });
  assert.equal(jarCookie(browser, "__Host-kynes_session"), undefined);
  assert.equal(browser.jar.header(`${k.origin}/elsewhere`), "", "not sent outside the prefix");
  assert.equal(browser.jar.header(`${k.origin}/kynesx/api`), "", "not sent to a path that only starts with the prefix");
  assert.equal((await browser.fetch(`${k.base}/`, `${k.base}/api/map/owned`)).status, 200);
  assertNothingCarries(browser, k, "prefix");
});

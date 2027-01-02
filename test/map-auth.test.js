import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadMapConfig, MapConfigError, parseNotBefore, signInAddressWarning } from "../src/map/config.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp, ipKey } from "../src/map/server.js";
import { createAuth, hashSteamId, parseCookies, STEAM_ENDPOINT } from "../src/map/auth.js";
import { createOwnedSource, sanitizeOwned } from "../src/map/ownedSource.js";
import { startFakeConsole, FAKE_OWNED, sha256Hex } from "../scripts/map-fake-console.js";

const PUBLIC_KEY = "dak_00000000_fake";
const OWNED_KEY = "dak_11111111_fakeowned";
const SECRET = "s".repeat(48);
const ALICE = "76561190000000001";
const BOB = "76561190000000002";

// Everything on a throwaway port: the fake Console, a stand-in for Steam, and the map service.
async function harness(t, { steamAnswer = "ns:http://specs.openid.net/auth/2.0\nis_valid:true\n", ownedClientKey = OWNED_KEY, signIn = true, ttlMs, notBefore, maxSessions, log } = {}) {
  const fake = await startFakeConsole({ port: 0, tickMs: 50 });
  const client = createConsoleClient({ baseUrl: fake.url, apiKey: PUBLIC_KEY });
  const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
  const store = createStaticStore({ client, publicTypes: new Set(["ore"]) });
  const steam = { asked: [], answer: steamAnswer, down: false };
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = signIn
    ? createAuth({
      publicUrl: base, secret: SECRET, ttlMs, notBefore, maxSessions,
      fetchImpl: async (url, init) => {
        steam.asked.push({ url: String(url), body: String(init.body) });
        if (steam.down) throw new TypeError("fetch failed");
        return new Response(steam.answer, { status: 200 });
      }
    })
    : null;
  const owned = signIn ? createOwnedSource({ client: createConsoleClient({ baseUrl: fake.url, apiKey: ownedClientKey }), cacheMs: 0 }) : null;
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 5, maxViewersPerIp: 5, clientIpHeader: "x-test-ip" };
  server.on("request", createMapApp({ config, hub, store, auth, owned, log }));
  t.after(async () => { hub.stop(); server.closeAllConnections?.(); server.close(); await fake.close(); });
  return { fake, base, steam, auth };
}

// One character of a cookie, changed to a different one. The character is the second to last, so the choice must look at THAT
// character (not the last one, which is kept): looking at the last one left the cookie unchanged about one run in 64.
function changeSecondToLast(cookie) {
  const replaced = cookie.at(-2);
  return cookie.slice(0, -2) + (replaced === "A" ? "B" : "A") + cookie.slice(-1);
}

test("test helper: changing one character of a cookie always changes it, whatever the characters are", () => {
  for (const c of ["kynes_session=abc.defgAh", "kynes_session=abc.defgBA", "kynes_session=abc.defgAA", "kynes_session=abc.defgBB", "kynes_session=abc.defg-_"]) {
    assert.notEqual(changeSecondToLast(c), c, c);
    assert.equal(changeSecondToLast(c).length, c.length, c);
  }
});

const pair = (setCookies) => setCookies.map((c) => c.split(";")[0]).filter((c) => !/=$/.test(c)).join("; ");

// Start a login and return what the browser would hold and what Steam would be sent back.
async function begin(base, ip = "10.1.1.1") {
  const res = await fetch(`${base}/auth/steam/login`, { redirect: "manual", headers: { "x-test-ip": ip } });
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get("location"));
  const returnTo = new URL(location.searchParams.get("openid.return_to"));
  return { location, state: returnTo.searchParams.get("state"), cookie: pair(res.headers.getSetCookie()), setCookie: res.headers.getSetCookie() };
}

function steamQuery(base, state, steamId, overrides = {}) {
  const stamp = `${new Date().toISOString().slice(0, 19)}Z`;
  const q = {
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": STEAM_ENDPOINT,
    "openid.claimed_id": `https://steamcommunity.com/openid/id/${steamId}`,
    "openid.identity": `https://steamcommunity.com/openid/id/${steamId}`,
    "openid.return_to": `${base}/auth/steam/return?state=${state}`,
    "openid.response_nonce": `${stamp}${Math.random().toString(36).slice(2)}`,
    "openid.assoc_handle": "1234567890",
    "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "c2ln",
    state,
    ...overrides
  };
  return new URLSearchParams(q).toString();
}

// Every call comes from an address of its own (#190: one address may spend only five of the Steam calls a minute), as many visitors would.
let signInCount = 0;
async function signIn(h, steamId) {
  signInCount += 1;
  const ip = `10.99.${Math.floor(signInCount / 250)}.${(signInCount % 250) + 1}`;
  const login = await begin(h.base, ip);
  const res = await fetch(`${h.base}/auth/steam/return?${steamQuery(h.base, login.state, steamId)}`, { redirect: "manual", headers: { cookie: login.cookie, "x-test-ip": ip } });
  return { res, cookie: pair(res.headers.getSetCookie()), login };
}

// ---- config ---------------------------------------------------------------------------------
function cfgFiles() {
  const dir = mkdtempSync(join(tmpdir(), "map-auth-"));
  const w = (name, text) => { const f = join(dir, name); writeFileSync(f, text); return f; };
  return { key: w("key", PUBLIC_KEY), owned: w("owned", OWNED_KEY), secret: w("secret", SECRET), short: w("short", "tiny"), same: w("same", PUBLIC_KEY) };
}

test("config: sign-in is all-or-nothing, the owned key differs from the public one, the address is a bare https origin", () => {
  const f = cfgFiles();
  const env = { KYNES_CONSOLE_URL: "http://10.0.0.10:8088", KYNES_API_KEY_FILE: f.key };
  assert.equal(loadMapConfig(env).signIn, null);
  const all = { ...env, KYNES_PUBLIC_URL: "https://kynes.example.org", KYNES_SESSION_SECRET_FILE: f.secret, KYNES_OWNED_KEY_FILE: f.owned };
  const c = loadMapConfig(all);
  assert.equal(c.signIn.publicUrl, "https://kynes.example.org");
  assert.equal(c.signIn.ownedKey, OWNED_KEY);
  assert.throws(() => loadMapConfig({ ...env, KYNES_PUBLIC_URL: "https://kynes.example.org" }), /together/);
  assert.throws(() => loadMapConfig({ ...all, KYNES_OWNED_KEY_FILE: f.same }), /different key/);
  assert.throws(() => loadMapConfig({ ...all, KYNES_SESSION_SECRET_FILE: f.short }), MapConfigError);
  assert.throws(() => loadMapConfig({ ...all, KYNES_PUBLIC_URL: "http://kynes.example.org" }), /https/);
  assert.throws(() => loadMapConfig({ ...all, KYNES_PUBLIC_URL: "https://kynes.example.org/path" }), /bare https origin/);
  assert.doesNotThrow(() => loadMapConfig({ ...all, KYNES_PUBLIC_URL: "http://localhost:3102" }));
});

// ---- the sign-in flow -------------------------------------------------------------------------
test("sign-in: a Steam-confirmed login sets one signed HttpOnly cookie and nothing readable", async (t) => {
  const h = await harness(t);
  const { res, cookie, login } = await signIn(h, ALICE);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/?signin=ok");
  const set = res.headers.getSetCookie().find((c) => c.startsWith("kynes_session="));
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(login.setCookie[0], /HttpOnly/);
  // The cookie carries neither the id nor the hash, in any encoding (#184): it is an opaque random session id and its
  // signature; the hash stays on the server.
  const value = set.split(";")[0].slice("kynes_session=".length);
  assert.match(value, /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/, "a random id and its signature, nothing else");
  for (const piece of [value, ...value.split(".")]) {
    const decoded = Buffer.from(piece, "base64url").toString("latin1");
    for (const secret of [ALICE, sha256Hex(ALICE)]) assert.ok(!piece.includes(secret) && !decoded.includes(secret), "the cookie holds no id or hash");
  }
  // Steam was asked to confirm, with check_authentication, at its own address.
  assert.equal(h.steam.asked.length, 1);
  assert.equal(h.steam.asked[0].url, STEAM_ENDPOINT);
  assert.match(h.steam.asked[0].body, /openid\.mode=check_authentication/);

  const me = await (await fetch(`${h.base}/api/map/me`, { headers: { cookie } })).json();
  assert.equal(me.signedIn, true);
  assert.ok(!JSON.stringify(me).includes(ALICE) && !JSON.stringify(me).includes(sha256Hex(ALICE)));
});

test("sign-in: each player sees only their own places, and the browser cannot choose the hash", async (t) => {
  const h = await harness(t);
  const alice = (await signIn(h, ALICE)).cookie;
  const bob = (await signIn(h, BOB)).cookie;
  const a = await (await fetch(`${h.base}/api/map/owned`, { headers: { cookie: alice } })).json();
  const b = await (await fetch(`${h.base}/api/map/owned`, { headers: { cookie: bob } })).json();
  assert.deepEqual(a.points.map((p) => p.id), ["b1", "v1"]);
  assert.deepEqual(b.points.map((p) => p.id), ["b2"]);
  // Asking for the other account's hash by query, header or cookie value changes nothing.
  const sneaky = await (await fetch(`${h.base}/api/map/owned?accountHash=${sha256Hex(BOB)}`, { headers: { cookie: alice, "x-account-hash": sha256Hex(BOB) } })).json();
  assert.deepEqual(sneaky.points.map((p) => p.id), ["b1", "v1"]);
  // The Console was only ever asked about the two signed-in hashes.
  assert.deepEqual([...new Set(h.fake.state.ownedAsks)].sort(), [sha256Hex(ALICE), sha256Hex(BOB)].sort());
  assert.ok(h.fake.state.ownedAsks.every((x) => /^[0-9a-f]{64}$/.test(x)));
  // The hash travelled in a header: no URL the Console saw carried it.
  assert.ok(h.fake.state.ownedUrls.length > 0 && h.fake.state.ownedUrls.every((u) => u === "/api/map/owned?access=all")); // the service always asks for all (#467); what a page gets depends on what it asks
  // Only the fields we list come through.
  for (const p of a.points) assert.deepEqual(Object.keys(p).sort(), ["id", "kind", "map", "name", "x", "y", "z"]);
});

test("sign-in: no cookie, a forged cookie, a tampered cookie and an expired cookie are all 'not signed in'", async (t) => {
  const h = await harness(t, { ttlMs: 1 });
  const anon = await fetch(`${h.base}/api/map/owned`);
  assert.equal(anon.status, 401);
  assert.equal((await (await fetch(`${h.base}/api/map/me`)).json()).signedIn, false);

  const forgedBody = Buffer.from(JSON.stringify({ h: sha256Hex(ALICE), c: "x", exp: Date.now() + 1e9 })).toString("base64url");
  for (const bad of [`${forgedBody}.AAAA`, forgedBody, `${forgedBody}.${forgedBody}`, "", "x.y.z"]) {
    const r = await fetch(`${h.base}/api/map/owned`, { headers: { cookie: `kynes_session=${bad}` } });
    assert.equal(r.status, 401, `forged: ${bad.slice(0, 20)}`);
  }
  // A real cookie, then one character changed.
  const h2 = await harness(t);
  const good = (await signIn(h2, ALICE)).cookie;
  assert.equal((await fetch(`${h2.base}/api/map/owned`, { headers: { cookie: good } })).status, 200);
  const flipped = changeSecondToLast(good);
  assert.notEqual(flipped, good, "the test's own change must change the cookie");
  assert.equal((await fetch(`${h2.base}/api/map/owned`, { headers: { cookie: flipped } })).status, 401);
  // A cookie signed with another secret.
  const other = createAuth({ publicUrl: h2.base, secret: "o".repeat(48), fetchImpl: async () => new Response("is_valid:true\n") });
  const login = other.beginLogin();
  const state = new URL(new URL(login.location).searchParams.get("openid.return_to")).searchParams.get("state");
  const done = await other.finishLogin({ headers: { cookie: pair([login.setCookie]) }, query: Object.fromEntries(new URLSearchParams(steamQuery(h2.base, state, ALICE))) });
  assert.equal((await fetch(`${h2.base}/api/map/owned`, { headers: { cookie: pair(done.setCookie) } })).status, 401);
  // Expired: ttl of 1 ms.
  const quick = await signIn(h, ALICE);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: quick.cookie } })).status, 401);
});

test("sign-in: every way of faking Steam's answer fails and signs nobody in", async (t) => {
  const h = await harness(t);
  let n = 0;
  const fails = async (label, mutate, cookieFor) => {
    const ip = `10.2.0.${++n}`; // each case from its own address, so the login limiter does not stand in for the check under test
    const login = await begin(h.base, ip);
    const q = mutate(login);
    const res = await fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { "x-test-ip": ip, cookie: cookieFor ? cookieFor(login) : login.cookie } });
    assert.equal(res.headers.get("location"), "/?signin=failed", label);
    assert.ok(!res.headers.getSetCookie().some((c) => /kynes_session=[^;]+\./.test(c)), `${label}: no session issued`);
  };
  await fails("no state cookie", (l) => steamQuery(h.base, l.state, ALICE), () => "");
  await fails("wrong state", (l) => steamQuery(h.base, "0".repeat(32), ALICE));
  await fails("return_to elsewhere", (l) => steamQuery(h.base, l.state, ALICE, { "openid.return_to": "https://evil.example/auth/steam/return?state=" + l.state }));
  await fails("other provider", (l) => steamQuery(h.base, l.state, ALICE, { "openid.op_endpoint": "https://evil.example/openid/login" }));
  await fails("claimed id not Steam", (l) => steamQuery(h.base, l.state, ALICE, { "openid.claimed_id": "https://evil.example/id/76561190000000001", "openid.identity": "https://evil.example/id/76561190000000001" }));
  await fails("identity differs from claimed id", (l) => steamQuery(h.base, l.state, ALICE, { "openid.identity": `https://steamcommunity.com/openid/id/${BOB}` }));
  await fails("short id", (l) => steamQuery(h.base, l.state, "123"));
  await fails("wrong mode", (l) => steamQuery(h.base, l.state, ALICE, { "openid.mode": "cancel" }));
  await fails("signed list missing fields", (l) => steamQuery(h.base, l.state, ALICE, { "openid.signed": "signed,op_endpoint" }));
  await fails("stale nonce", (l) => steamQuery(h.base, l.state, ALICE, { "openid.response_nonce": "2020-01-01T00:00:00Zabc" }));
  await fails("repeated parameter", (l) => `${steamQuery(h.base, l.state, ALICE)}&openid.identity=${encodeURIComponent(`https://steamcommunity.com/openid/id/${BOB}`)}`);
  await fails("no openid fields", (l) => `state=${l.state}`);
  assert.equal(h.steam.asked.length, 0, "nothing reached Steam before the local checks passed");

  // Steam itself says no.
  const refusing = await harness(t, { steamAnswer: "ns:http://specs.openid.net/auth/2.0\nis_valid:false\n" });
  const login = await begin(refusing.base);
  const res = await fetch(`${refusing.base}/auth/steam/return?${steamQuery(refusing.base, login.state, ALICE)}`, { redirect: "manual", headers: { cookie: login.cookie } });
  assert.equal(res.headers.get("location"), "/?signin=failed");
  assert.equal(refusing.steam.asked.length, 1);
});

test("sign-in: login attempts from one address are rate limited", async (t) => {
  const h = await harness(t);
  const codes = [];
  for (let i = 0; i < 25; i += 1) codes.push((await fetch(`${h.base}/auth/steam/login`, { redirect: "manual", headers: { "x-test-ip": "10.3.0.1" } })).status);
  assert.equal(codes.filter((c) => c === 302).length, 20);
  assert.equal(codes.filter((c) => c === 429).length, 5);
  assert.equal((await fetch(`${h.base}/auth/steam/login`, { redirect: "manual", headers: { "x-test-ip": "10.3.0.2" } })).status, 302, "another address is unaffected");
});

test("sign-in: a Steam reply cannot be used twice", async (t) => {
  const h = await harness(t);
  const login = await begin(h.base);
  const q = steamQuery(h.base, login.state, ALICE);
  const first = await fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie: login.cookie } });
  assert.equal(first.headers.get("location"), "/?signin=ok");
  const replay = await fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie: login.cookie } });
  assert.equal(replay.headers.get("location"), "/?signin=failed");
});

// ---- sign-out and CSRF --------------------------------------------------------------------------
test("sign-out: a POST needs the CSRF token and this site's own Origin; nothing else may POST", async (t) => {
  const h = await harness(t);
  const { cookie } = await signIn(h, ALICE);
  const me = await (await fetch(`${h.base}/api/map/me`, { headers: { cookie } })).json();
  const post = (headers) => fetch(`${h.base}/auth/logout`, { method: "POST", headers: { cookie, ...headers } });
  assert.equal((await post({})).status, 403, "no token, no origin");
  assert.equal((await post({ origin: h.base })).status, 403, "origin but no token");
  assert.equal((await post({ "x-kynes-csrf": me.csrf })).status, 403, "token but no origin");
  assert.equal((await post({ origin: "https://evil.example", "x-kynes-csrf": me.csrf })).status, 403, "wrong origin");
  assert.equal((await post({ origin: h.base, "x-kynes-csrf": "0".repeat(32) })).status, 403, "wrong token");
  assert.equal((await fetch(`${h.base}/auth/logout`, { method: "POST", headers: { origin: h.base, "x-kynes-csrf": me.csrf } })).status, 403, "no session");
  assert.equal((await fetch(`${h.base}/auth/logout`)).status, 404, "GET does not sign out");
  assert.equal((await fetch(`${h.base}/api/map/owned`, { method: "POST", headers: { cookie } })).status, 405);
  // Still signed in after all of that.
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie } })).status, 200);
  const ok = await post({ origin: h.base, "x-kynes-csrf": me.csrf });
  assert.equal(ok.status, 200);
  assert.ok(ok.headers.getSetCookie().some((c) => /^kynes_session=;/.test(c) && /Max-Age=0/.test(c)));
  // Signing out is real on the server: a copy of the old cookie no longer works, though it has not expired.
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie } })).status, 401);
  assert.deepEqual(await (await fetch(`${h.base}/api/map/me`, { headers: { cookie } })).json(), { enabled: true, signedIn: false });
});

test("a not-before time signs out every session made before it, and keeps later ones", async (t) => {
  const old = await harness(t, { notBefore: Date.now() + 3_600_000 });
  const a = await signIn(old, ALICE);
  assert.equal((await fetch(`${old.base}/api/map/owned`, { headers: { cookie: a.cookie } })).status, 401);
  const fresh = await harness(t, { notBefore: Date.now() - 3_600_000 });
  const b = await signIn(fresh, ALICE);
  assert.equal((await fetch(`${fresh.base}/api/map/owned`, { headers: { cookie: b.cookie } })).status, 200);
});

test("config: the not-before time is a date or empty", () => {
  assert.equal(parseNotBefore(""), 0);
  assert.equal(parseNotBefore("2026-12-07T08:00:00Z"), Date.parse("2026-12-07T08:00:00Z"));
  assert.throws(() => parseNotBefore("tomorrow"), /KYNES_SESSIONS_NOT_BEFORE/);
  assert.throws(() => parseNotBefore("12345"), /KYNES_SESSIONS_NOT_BEFORE/);
});

test("sign-in off: no sign-in routes exist and POST stays refused", async (t) => {
  const h = await harness(t, { signIn: false });
  assert.equal((await fetch(`${h.base}/auth/steam/login`)).status, 404);
  assert.equal((await fetch(`${h.base}/auth/logout`, { method: "POST" })).status, 405);
  assert.deepEqual(await (await fetch(`${h.base}/api/map/me`)).json(), { enabled: false, signedIn: false });
  assert.equal((await fetch(`${h.base}/api/map/owned`)).status, 401);
});

// ---- keys and privacy -----------------------------------------------------------------------------
test("keys: no response carries a Console key or the session secret, and the public key cannot reach the owned route", async (t) => {
  const h = await harness(t);
  const { cookie, res } = await signIn(h, ALICE);
  const seen = [];
  for (const path of ["/api/map/config", "/api/map/me", "/api/map/owned", "/api/map/status", "/healthz"]) {
    const r = await fetch(`${h.base}${path}`, { headers: { cookie } });
    seen.push(JSON.stringify([...r.headers]) + (await r.text()));
  }
  seen.push(JSON.stringify([...res.headers]));
  for (const text of seen) {
    for (const secret of [PUBLIC_KEY, OWNED_KEY, SECRET, ALICE, sha256Hex(ALICE)]) assert.ok(!text.includes(secret), `leaked ${secret.slice(0, 8)}`);
  }
  // Private answers are never cached or shared.
  const r = await fetch(`${h.base}/api/map/owned`, { headers: { cookie } });
  assert.match(r.headers.get("cache-control"), /private/);
  assert.match(r.headers.get("vary") || "", /cookie/i);
  // An owned client holding the PUBLIC key is refused by the Console, and the page just sees "unavailable".
  const wrong = await harness(t, { ownedClientKey: PUBLIC_KEY });
  const c = (await signIn(wrong, ALICE)).cookie;
  assert.equal((await fetch(`${wrong.base}/api/map/owned`, { headers: { cookie: c } })).status, 503);
  // And the owned key opens nothing else on the Console.
  const probe = await fetch(`${h.fake.url}/api/map/poi?map=HaggaBasin`, { headers: { authorization: `Bearer ${OWNED_KEY}` } });
  assert.equal(probe.status, 401);
});

test("owned source: copies field by field, keeps only our maps and kinds, caps the count", () => {
  const rows = [
    { kind: "base", id: 1, name: "A", map: "HaggaBasin", x: 1, y: 2, z: 3, owner: "secret", steam: ALICE },
    { kind: "vehicle", id: "v", name: "B", map: "PolarCap_1", x: 4, y: 5 },
    { kind: "player", id: "p", name: "C", map: "HaggaBasin", x: 1, y: 1 },
    { kind: "base", id: "q", name: "D", map: "Story_Hub", x: 1, y: 1 },
    { kind: "base", id: "r", name: "E", map: "HaggaBasin", x: "1", y: 1 },
    { kind: "base", id: "s", name: "F", map: "DeepDesert", x: Number.NaN, y: 1 }
  ];
  const out = sanitizeOwned({ found: true, points: rows, extra: "x" });
  assert.deepEqual(out, {
    found: true,
    truncated: false,
    points: [
      { kind: "base", id: "1", name: "A", map: "HaggaBasin", x: 1, y: 2, z: 3 },
      { kind: "vehicle", id: "v", name: "B", map: "PolarCap", x: 4, y: 5, z: 0 }
    ]
  });
  const many = sanitizeOwned({ found: true, points: Array.from({ length: 500 }, (_, i) => ({ kind: "base", id: i, name: "n", map: "HaggaBasin", x: i, y: i })) });
  assert.equal(many.points.length, 400); // #467: the Console sends up to 200 bases and 200 vehicles
  assert.deepEqual(sanitizeOwned(null), { found: false, truncated: false, points: [] });
});

test("helpers: the hash is SHA-256 of the decimal id, and cookie parsing keeps the first of a repeated name", () => {
  assert.equal(hashSteamId(ALICE), sha256Hex(ALICE));
  assert.equal(hashSteamId(ALICE).length, 64);
  assert.equal(parseCookies("a=1; b=2; a=3").a, "1");
  assert.equal(parseCookies(undefined).a, undefined);
  assert.ok(Object.keys(FAKE_OWNED).length >= 2);
});

// ---- review fixes ---------------------------------------------------------------------------------
test("sign-in: a failed return clears only the login-state cookie and never the live session", async (t) => {
  const h = await harness(t);
  const login = await begin(h.base);
  const bad = steamQuery(h.base, login.state, ALICE, { "openid.mode": "cancel" });
  const res = await fetch(`${h.base}/auth/steam/return?${bad}`, { redirect: "manual", headers: { cookie: login.cookie, "x-test-ip": "10.9.9.9" } });
  assert.equal(res.headers.get("location"), "/?signin=failed");
  const cookies = res.headers.getSetCookie().join("\n");
  assert.match(cookies, /kynes_state=/);
  assert.doesNotMatch(cookies, /kynes_session=/);
});

test("sign-in: two concurrent returns with the same Steam reply sign in only once", async (t) => {
  const h = await harness(t);
  const login = await begin(h.base);
  const q = steamQuery(h.base, login.state, ALICE);
  const go = (ip) => fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie: login.cookie, "x-test-ip": ip } });
  const [a, b] = await Promise.all([go("10.2.2.1"), go("10.2.2.2")]);
  const ok = [a, b].filter((r) => r.headers.get("location") === "/?signin=ok").length;
  assert.equal(ok, 1);
});

test("rate limits: an IPv6 visitor is keyed by its /64, IPv4 and mapped addresses by themselves", () => {
  assert.equal(ipKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), ipKey("2001:db8:1:2:1:2:3:4"));
  assert.notEqual(ipKey("2001:db8:1:2::1"), ipKey("2001:db8:1:3::1"));
  assert.equal(ipKey("::1"), ipKey("::1"));
  assert.equal(ipKey("203.0.113.9"), "203.0.113.9");
  assert.equal(ipKey("::ffff:203.0.113.9"), "::ffff:203.0.113.9");
  assert.notEqual(ipKey("::ffff:203.0.113.9"), ipKey("::ffff:198.51.100.7"));
  assert.equal(ipKey("unknown"), "unknown");
});

// ---- the session lives on the server (#184) -------------------------------------------------------------------------------
// The cookie holds an opaque random id; the hash, the CSRF token and the expiry are held in this process's memory.

test("session store: a restart forgets every session, even with the same secret", async (t) => {
  const h = await harness(t);
  const { cookie } = await signIn(h, ALICE);
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie } })).status, 200);
  const restarted = createAuth({ publicUrl: h.base, secret: SECRET });
  assert.equal(restarted.session({ headers: { cookie } }), null);
});

test("session store: a cookie in the old format (hash in a signed payload), signed with the right secret, is refused (upgrade signs everyone out once)", async (t) => {
  const h = await harness(t);
  const body = Buffer.from(JSON.stringify({ h: sha256Hex(ALICE), c: "a".repeat(32), i: Date.now(), exp: Date.now() + 3_600_000 })).toString("base64url");
  const mac = createHmac("sha256", SECRET).update(`session.${body}`).digest("base64url");
  const r = await fetch(`${h.base}/api/map/owned`, { headers: { cookie: `kynes_session=${body}.${mac}` } });
  assert.equal(r.status, 401);
  assert.equal(h.auth.session({ headers: { cookie: `kynes_session=${body}.${mac}` } }), null);
});

test("session store: a well-formed id that was never issued, or one signed with another secret, is refused", async (t) => {
  const h = await harness(t);
  const { cookie } = await signIn(h, ALICE);
  const [id] = cookie.slice("kynes_session=".length).split(".");
  const unknown = "A".repeat(43);
  for (const [label, value] of [
    ["unknown id, right signature", `${unknown}.${createHmac("sha256", SECRET).update(`session-id.${unknown}`).digest("base64url")}`],
    ["real id, signature from another secret", `${id}.${createHmac("sha256", "o".repeat(48)).update(`session-id.${id}`).digest("base64url")}`],
    ["real id, no signature", id],
    ["real id, empty signature", `${id}.`],
    ["too long", `${"A".repeat(2000)}.${"A".repeat(43)}`]
  ]) {
    assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: `kynes_session=${value}` } })).status, 401, label);
  }
});

test("session store: sign-out removes the session from the server, and the count says so", async (t) => {
  const h = await harness(t);
  const a = await signIn(h, ALICE);
  await signIn(h, BOB);
  assert.equal(h.auth.activeSessions(), 2);
  const me = await (await fetch(`${h.base}/api/map/me`, { headers: { cookie: a.cookie } })).json();
  const out = await fetch(`${h.base}/auth/logout`, { method: "POST", headers: { cookie: a.cookie, origin: h.base, "x-kynes-csrf": me.csrf } });
  assert.equal(out.status, 200);
  assert.equal(h.auth.activeSessions(), 1);
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: a.cookie } })).status, 401, "the copied cookie is dead");
});

test("session store (failure injection): the provider unreachable, or refusing, leaves no session behind and the reply can be tried again", async (t) => {
  const h = await harness(t);
  const login = await begin(h.base);
  const q = steamQuery(h.base, login.state, ALICE);
  h.steam.down = true;
  const failed = await fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie: login.cookie } });
  assert.equal(failed.headers.get("location"), "/?signin=failed");
  assert.ok(!failed.headers.getSetCookie().some((c) => /kynes_session=[^;]+\./.test(c)), "no session cookie");
  assert.equal(h.auth.activeSessions(), 0, "nothing was stored");
  // Rollback: the nonce was released, so the same reply works once the provider is back.
  h.steam.down = false;
  const retry = await fetch(`${h.base}/auth/steam/return?${q}`, { redirect: "manual", headers: { cookie: login.cookie } });
  assert.equal(retry.headers.get("location"), "/?signin=ok");
  assert.equal(h.auth.activeSessions(), 1);

  const refusing = await harness(t, { steamAnswer: "is_valid:false\n" });
  const l2 = await begin(refusing.base);
  await fetch(`${refusing.base}/auth/steam/return?${steamQuery(refusing.base, l2.state, ALICE)}`, { redirect: "manual", headers: { cookie: l2.cookie } });
  assert.equal(refusing.auth.activeSessions(), 0);
});

test("session store: it is bounded: a full store refuses a new sign-in and keeps the live sessions; expired ones make room", async (t) => {
  const h = await harness(t, { maxSessions: 2, ttlMs: 1500 });
  const a = await signIn(h, ALICE);
  const b = await signIn(h, BOB);
  const full = await signIn(h, "76561190000000003");
  assert.equal(full.res.headers.get("location"), "/?signin=failed", "no room: the sign-in is refused");
  assert.ok(!full.res.headers.getSetCookie().some((c) => /kynes_session=[^;]+\./.test(c)));
  assert.equal(h.auth.activeSessions(), 2);
  for (const c of [a.cookie, b.cookie]) assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: c } })).status, 200, "nobody was pushed out");
  await new Promise((r) => setTimeout(r, 1600));
  const later = await signIn(h, "76561190000000003");
  assert.equal(later.res.headers.get("location"), "/?signin=ok", "expired sessions were swept and made room");
  assert.equal(h.auth.activeSessions(), 1);
});

test("session store: one account holds at most five sessions; a sixth sign-in ends that account's oldest, nobody else's", async (t) => {
  const h = await harness(t);
  const bob = await signIn(h, BOB);
  const alice = [];
  for (let i = 0; i < 6; i += 1) alice.push(await signIn(h, ALICE));
  const status = async (c) => (await fetch(`${h.base}/api/map/owned`, { headers: { cookie: c } })).status;
  assert.equal(await status(alice[0].cookie), 401, "the oldest of the six is gone");
  for (const s of alice.slice(1)) assert.equal(await status(s.cookie), 200);
  assert.equal(await status(bob.cookie), 200);
  assert.equal(h.auth.activeSessions(), 6);
});

test("session store: the CSRF token is not the session id, and neither is derived from the hash", async (t) => {
  const h = await harness(t);
  const one = await signIn(h, ALICE);
  const two = await signIn(h, ALICE);
  const id = (c) => c.slice("kynes_session=".length).split(".")[0];
  assert.notEqual(id(one.cookie), id(two.cookie), "every sign-in gets a new id");
  const me = await (await fetch(`${h.base}/api/map/me`, { headers: { cookie: one.cookie } })).json();
  assert.match(me.csrf, /^[0-9a-f]{32}$/);
  assert.ok(!id(one.cookie).includes(me.csrf) && !sha256Hex(ALICE).includes(me.csrf));
});

// ---- follow-ups from the independent review of the session-store change ---------------------------------------------
// One attempt from a given address: login, then the return with Steam's fields (changed by `overrides`), with the login cookie
// unless `cookie` is given. Returns the answer and every cookie value the browser was handed, for the leak checks.
async function attempt(h, ip, steamId, { overrides = {}, cookie } = {}) {
  const login = await begin(h.base, ip);
  const res = await fetch(`${h.base}/auth/steam/return?${steamQuery(h.base, login.state, steamId, overrides)}`, { redirect: "manual", headers: { "x-test-ip": ip, cookie: cookie ?? login.cookie } });
  const values = [...login.setCookie, ...res.headers.getSetCookie()].map((c) => c.split(";")[0].split("=").slice(1).join("=")).filter(Boolean);
  return { res, location: res.headers.get("location"), cookie: pair(res.headers.getSetCookie()), values };
}

test("sign-in refusals: each refusal leaves one log line with a fixed reason code and nothing about the visitor", async (t) => {
  const logs = [];
  const h = await harness(t, { maxSessions: 1, log: (event, fields) => logs.push({ event, fields }) });
  const seen = [];
  const go = async (...a) => { const r = await attempt(h, ...a); seen.push(...r.values); return r; };
  assert.equal((await go("10.4.0.1", ALICE, { cookie: "" })).location, "/?signin=failed");
  assert.equal((await go("10.4.0.2", ALICE, { overrides: { "openid.response_nonce": "2020-01-01T00:00:00Zabc" } })).location, "/?signin=failed");
  h.steam.answer = "is_valid:false\n";
  assert.equal((await go("10.4.0.3", ALICE)).location, "/?signin=failed");
  h.steam.answer = "is_valid:true\n";
  h.steam.down = true;
  assert.equal((await go("10.4.0.4", ALICE)).location, "/?signin=failed");
  h.steam.down = false;
  const before = logs.length;
  assert.equal((await go("10.4.0.5", ALICE)).location, "/?signin=ok");
  assert.equal(logs.length, before, "a sign-in that works logs nothing");
  assert.equal((await go("10.4.0.6", BOB)).location, "/?signin=failed", "the store (of one) is full");

  const refusals = logs.filter((l) => l.event === "map.signin_refused");
  assert.equal(refusals.length, logs.length, "the only lines are the refusals");
  assert.deepEqual(refusals.map((l) => l.fields.reason), ["state", "nonce", "not-confirmed", "steam-unreachable", "store-full"]);
  for (const l of refusals) assert.deepEqual(Object.keys(l.fields), ["reason"], "the reason and nothing else");
  const text = JSON.stringify(logs);
  assert.ok(seen.length >= 6, "the test collected the cookie values it must not find");
  for (const secret of [ALICE, BOB, sha256Hex(ALICE), sha256Hex(BOB), "steamcommunity.com/openid/id", "10.4.0.", SECRET, ...seen]) {
    assert.ok(!text.includes(secret), `the log holds ${secret.slice(0, 12)}`);
  }
});

test("sign-in refusals: the shared Steam budget running out is logged as rate-limited", async (t) => {
  const logs = [];
  const h = await harness(t, { steamAnswer: "is_valid:false\n", log: (event, fields) => logs.push({ event, fields }) });
  // 60 calls to Steam a minute from every visitor together; each address here makes five attempts (ten requests, under its own limit of 20).
  for (let i = 0; i < 61; i += 1) await attempt(h, `10.5.${Math.floor(i / 5)}.1`, ALICE);
  assert.equal(h.steam.asked.length, 60);
  const reasons = logs.filter((l) => l.event === "map.signin_refused").map((l) => l.fields.reason);
  assert.equal(reasons.filter((r) => r === "not-confirmed").length, 60);
  assert.equal(reasons.at(-1), "rate-limited");
});

test("a not-before time in the future refuses the sign-in itself: no session is held, no cookie is set, Steam is not asked", async (t) => {
  const logs = [];
  const h = await harness(t, { notBefore: Date.now() + 3_600_000, log: (event, fields) => logs.push({ event, fields }) });
  const r = await attempt(h, "10.6.0.1", ALICE);
  assert.equal(r.location, "/?signin=failed");
  assert.ok(!r.res.headers.getSetCookie().some((c) => /kynes_session=[^;]+\./.test(c)), "no session cookie");
  assert.equal(h.auth.activeSessions(), 0, "no slot is held by a session that could never be used");
  assert.equal(h.steam.asked.length, 0, "the shared Steam budget is not spent on it");
  assert.deepEqual(logs.map((l) => [l.event, l.fields.reason]), [["map.signin_refused", "not-before"]]);
});

test("session store: two accounts racing for the last place: exactly one is signed in, the other is refused as store-full", async (t) => {
  const logs = [];
  const h = await harness(t, { maxSessions: 1, log: (event, fields) => logs.push({ event, fields }) });
  const [a, b] = await Promise.all([attempt(h, "10.7.0.1", ALICE), attempt(h, "10.7.0.2", BOB)]);
  assert.deepEqual([a.location, b.location].sort(), ["/?signin=failed", "/?signin=ok"]);
  assert.equal(h.auth.activeSessions(), 1);
  assert.deepEqual(logs.map((l) => l.fields.reason), ["store-full"]);
  const winner = a.location === "/?signin=ok" ? a : b;
  assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: winner.cookie } })).status, 200);
});

test("session store: what the code does for an account that holds five sessions when the store is full: its new sign-in is refused and its five stay", async (t) => {
  // Pinned behaviour: the full-store check runs before Steam is asked, so the account's oldest session is not ended to make room.
  const logs = [];
  const h = await harness(t, { maxSessions: 5, log: (event, fields) => logs.push({ event, fields }) });
  const five = [];
  for (let i = 0; i < 5; i += 1) five.push(await attempt(h, `10.8.${i}.1`, ALICE));
  assert.ok(five.every((s) => s.location === "/?signin=ok"));
  const sixth = await attempt(h, "10.8.9.1", ALICE);
  assert.equal(sixth.location, "/?signin=failed");
  assert.deepEqual(logs.map((l) => l.fields.reason), ["store-full"]);
  assert.equal(h.auth.activeSessions(), 5);
  for (const s of five) assert.equal((await fetch(`${h.base}/api/map/owned`, { headers: { cookie: s.cookie } })).status, 200, "none of the five was ended");
});

// ---- #190 (F7): one visitor cannot use up the shared Steam budget

const reasonsOf = (logs) => logs.filter((l) => l.event === "map.signin_refused").map((l) => l.fields.reason);

test("Steam budget (F7): one address may spend five of the 60 calls a minute, and the rest of its attempts are refused as rate-limited", async (t) => {
  const logs = [];
  const h = await harness(t, { steamAnswer: "is_valid:false\n", log: (event, fields) => logs.push({ event, fields }) });
  for (let i = 0; i < 9; i += 1) await attempt(h, "10.7.0.1", ALICE); // 18 requests, under the address's own limit of 20 a minute
  assert.equal(h.steam.asked.length, 5, "Steam was asked five times, not nine");
  const reasons = reasonsOf(logs);
  assert.equal(reasons.filter((r) => r === "not-confirmed").length, 5);
  assert.equal(reasons.filter((r) => r === "rate-limited").length, 4);
});

test("Steam budget (F7): ten addresses together cannot refuse everyone else: an eleventh visitor still signs in", async (t) => {
  const h = await harness(t, { steamAnswer: "is_valid:false\n" });
  for (let a = 0; a < 10; a += 1) for (let i = 0; i < 9; i += 1) await attempt(h, `10.8.${a}.1`, ALICE);
  assert.equal(h.steam.asked.length, 50, "each address spent its five and no more");
  h.steam.answer = "is_valid:true\n";
  assert.equal((await attempt(h, "10.8.99.1", BOB)).location, "/?signin=ok", "the shared budget still has room for another visitor");
});

test("Steam budget (F7): an IPv6 visitor is one visitor for its whole /64, another /64 is another visitor", async (t) => {
  const h = await harness(t, { steamAnswer: "is_valid:false\n" });
  for (let i = 0; i < 9; i += 1) await attempt(h, `2001:db8:7:7::${i + 1}`, ALICE);
  assert.equal(h.steam.asked.length, 5, "nine addresses of one /64 share one allowance");
  await attempt(h, "2001:db8:7:8::1", ALICE);
  assert.equal(h.steam.asked.length, 6, "a different /64 has its own");
});

test("Steam budget (F7): the allowance of one address is not spent by a sign-in that never reached Steam, and a refusal at the budget does not keep the nonce", async (t) => {
  const h = await harness(t, { steamAnswer: "is_valid:false\n" });
  for (let i = 0; i < 4; i += 1) await attempt(h, "10.7.5.1", ALICE, { overrides: { "openid.response_nonce": "2020-01-01T00:00:00Zold" } }); // refused as a stale nonce: no call to Steam
  assert.equal(h.steam.asked.length, 0);
  for (let i = 0; i < 5; i += 1) await attempt(h, "10.7.5.1", ALICE);
  assert.equal(h.steam.asked.length, 5, "all five calls of the address were still there");
});

// ---- #190 (F8): the nits that still apply

test("session (F8): a fresh sign-in ends the session the browser presented, and a failed one leaves it alone", async (t) => {
  const h = await harness(t);
  const first = await attempt(h, "10.9.0.1", ALICE);
  assert.equal(h.auth.activeSessions(), 1);
  const signInPresenting = async (steamId, ip, presented, overrides = {}) => {
    const login = await begin(h.base, ip);
    const res = await fetch(`${h.base}/auth/steam/return?${steamQuery(h.base, login.state, steamId, overrides)}`, { redirect: "manual", headers: { "x-test-ip": ip, cookie: `${login.cookie}; ${presented}` } });
    return { location: res.headers.get("location"), cookie: pair(res.headers.getSetCookie()) };
  };
  const failed = await signInPresenting(BOB, "10.9.0.2", first.cookie, { "openid.response_nonce": "2020-01-01T00:00:00Zold" });
  assert.equal(failed.location, "/?signin=failed");
  assert.ok(h.auth.session({ headers: { cookie: first.cookie } }), "a refused sign-in does not sign the browser out");
  const second = await signInPresenting(BOB, "10.9.0.3", first.cookie);
  assert.equal(second.location, "/?signin=ok");
  assert.equal(h.auth.session({ headers: { cookie: first.cookie } }), null, "the presented session is gone on the server");
  assert.ok(h.auth.session({ headers: { cookie: second.cookie } }), "the new one works");
  assert.equal(h.auth.activeSessions(), 1);
});

test("docs (F7, F8): the per-visitor share, the single running instance and the wall clock are written down", () => {
  const doc = readFileSync(new URL("../docs/map.md", import.meta.url), "utf8");
  assert.match(doc, /five of those calls a minute|five calls a minute/i, "the per-visitor share of the Steam budget");
  assert.match(doc, /one running (copy|instance)/i, "the session store needs one running instance");
  assert.match(doc, /wall clock/i, "sessions are timed by the wall clock");
});

// ---- #190, review of the PR: the share per IPv6 /48, the tests that only claimed things, eviction only when needed, the warning without an address header

test("Steam budget (review M1): twelve /64s of one /48 spend only that /48's share (15 of the 60), and an unrelated IPv4 visitor still signs in", async (t) => {
  const h = await harness(t, { steamAnswer: "is_valid:false\n" });
  for (let n = 1; n <= 12; n += 1) for (let i = 0; i < 6; i += 1) await attempt(h, `2001:db8:77:${n}::1`, ALICE);
  assert.equal(h.steam.asked.length, 15, "twelve /64s times five would be 60: the /48 stops at 15");
  h.steam.answer = "is_valid:true\n";
  assert.equal((await attempt(h, "10.20.30.40", BOB)).location, "/?signin=ok", "an IPv4 visitor is not refused");
  assert.equal((await attempt(h, "2001:db8:78::1", BOB)).location, "/?signin=ok", "another /48 is another visitor");
});

test("Steam budget (review M1): IPv4 stays one visitor per address, and a /64 keeps its own five inside its /48's fifteen", async (t) => {
  const h = await harness(t, { steamAnswer: "is_valid:false\n" });
  for (let i = 0; i < 9; i += 1) await attempt(h, "10.30.0.1", ALICE);
  assert.equal(h.steam.asked.length, 5);
  for (let i = 0; i < 9; i += 1) await attempt(h, "2001:db8:90:1::1", ALICE);
  assert.equal(h.steam.asked.length, 10, "one /64 alone: five");
  for (let i = 0; i < 9; i += 1) await attempt(h, "2001:db8:90:2::1", ALICE);
  assert.equal(h.steam.asked.length, 15, "a second /64 of the same /48: five more");
  for (let i = 0; i < 9; i += 1) await attempt(h, "2001:db8:90:3::1", ALICE);
  assert.equal(h.steam.asked.length, 20, "a third: five more (15 for the /48 in all)");
  for (let i = 0; i < 9; i += 1) await attempt(h, "2001:db8:90:4::1", ALICE);
  assert.equal(h.steam.asked.length, 20, "a fourth /64 of the same /48 finds the /48's fifteen used");
});

// An auth with a clock of its own, called without HTTP: a sign-in needs the state cookie of a login begun on the same auth.
function direct({ notBefore, maxSessions } = {}) {
  const clock = { t: Date.parse("2026-12-27T12:00:00Z") };
  const asked = [];
  const mode = { steam: "ok", onAsk: null }; // what Steam answers; onAsk runs while Steam is being asked
  const auth = createAuth({
    publicUrl: "https://kynes.example.org", secret: SECRET, now: () => clock.t, notBefore, maxSessions,
    fetchImpl: async () => {
      asked.push(clock.t);
      if (mode.onAsk) mode.onAsk(clock);
      if (mode.steam === "down") throw new TypeError("fetch failed");
      return new Response(mode.steam === "no" ? "is_valid:false\n" : "is_valid:true\n", { status: 200 });
    }
  });
  let n = 0;
  const reqFor = (steamId, { presented = "", nonce, login } = {}) => {
    const b = login || auth.beginLogin();
    const state = new URL(new URL(b.location).searchParams.get("openid.return_to")).searchParams.get("state");
    const stamp = `${new Date(clock.t).toISOString().slice(0, 19)}Z`;
    n += 1;
    const q = {
      "openid.ns": "http://specs.openid.net/auth/2.0", "openid.mode": "id_res", "openid.op_endpoint": STEAM_ENDPOINT,
      "openid.claimed_id": `https://steamcommunity.com/openid/id/${steamId}`, "openid.identity": `https://steamcommunity.com/openid/id/${steamId}`,
      "openid.return_to": `https://kynes.example.org/auth/steam/return?state=${state}`, "openid.response_nonce": nonce || `${stamp}n${n}`,
      "openid.assoc_handle": "1", "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle", "openid.sig": "c2ln", state
    };
    return { query: q, headers: { cookie: [b.setCookie.split(";")[0], presented].filter(Boolean).join("; ") }, login: b };
  };
  const cookieOf = (result) => result.setCookie.map((c) => c.split(";")[0]).find((c) => /kynes_session=/.test(c));
  const live = (cookie) => Boolean(auth.session({ headers: { cookie } }));
  return { auth, clock, asked, mode, reqFor, cookieOf, live };
}
const reasonOf = async (promise) => { try { await promise; return null; } catch (e) { return e.reason; } };

test("Steam budget (review L1): a nonce refused at the budget is not kept: after the minute the same return is asked of Steam", async () => {
  const d = direct();
  const V = "10.0.0.1";
  for (let i = 0; i < 5; i += 1) await d.auth.finishLogin(d.reqFor(ALICE), V);
  assert.equal(d.asked.length, 5);
  const login = d.auth.beginLogin();
  const N = `${new Date(d.clock.t).toISOString().slice(0, 19)}Zreplayed`;
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(ALICE, { login, nonce: N }), V)), "rate-limited");
  assert.equal(d.asked.length, 5, "Steam was not asked");
  d.clock.t += 61_000;
  await d.auth.finishLogin(d.reqFor(ALICE, { login, nonce: N }), V);
  assert.equal(d.asked.length, 6, "the nonce was released, so the same return is asked of Steam once the allowance is back");
});

test("Steam budget (review L1): a visitor's allowance, and its /48's, come back 60 seconds later (a version that never prunes fails)", async () => {
  const d = direct();
  for (let i = 0; i < 5; i += 1) await d.auth.finishLogin(d.reqFor(ALICE), "10.0.0.2");
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(ALICE), "10.0.0.2")), "rate-limited");
  d.clock.t += 59_000;
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(ALICE), "10.0.0.2")), "rate-limited", "59 s later: still refused");
  d.clock.t += 2_000;
  await d.auth.finishLogin(d.reqFor(ALICE), "10.0.0.2");
  assert.equal(d.asked.length, 6);
  // the wide share too: fifteen calls from three /64s of one /48, then the minute passes
  const d2 = direct();
  const wide = "2001:db8:5::/48";
  for (const narrow of ["a::/64", "b::/64", "c::/64"]) for (let i = 0; i < 5; i += 1) await d2.auth.finishLogin(d2.reqFor(ALICE), narrow, wide);
  assert.equal(await reasonOf(d2.auth.finishLogin(d2.reqFor(ALICE), "d::/64", wide)), "rate-limited");
  d2.clock.t += 61_000;
  await d2.auth.finishLogin(d2.reqFor(ALICE), "d::/64", wide);
  assert.equal(d2.asked.length, 16);
});

test("session (review L1): the presented session survives every way a sign-in can fail, including a failure at the moment the new session is made", async () => {
  const d = direct();
  const first = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), "10.1.0.1"));
  assert.ok(d.live(first));
  d.mode.steam = "no";
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(BOB, { presented: first }), "10.1.0.2")), "not-confirmed");
  assert.ok(d.live(first), "Steam said no");
  d.mode.steam = "down";
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(BOB, { presented: first }), "10.1.0.3")), "steam-unreachable");
  assert.ok(d.live(first), "Steam is down");
  // the clock steps back below the not-before time while Steam is being asked: the session cannot be made
  const T0 = Date.parse("2026-12-27T12:00:00Z");
  const e = direct({ notBefore: T0 });
  e.clock.t = T0 + 600_000;
  const mine = e.cookieOf(await e.auth.finishLogin(e.reqFor(ALICE), "10.1.0.4"));
  assert.ok(e.live(mine));
  e.mode.onAsk = (clock) => { clock.t = T0 - 1000; };
  assert.equal(await reasonOf(e.auth.finishLogin(e.reqFor(BOB, { presented: mine }), "10.1.0.5")), "not-before");
  e.mode.onAsk = null;
  e.clock.t = T0 + 600_000;
  assert.ok(e.live(mine), "a failure when the session is made leaves the presented session alone");
});

test("session (#255): with the store full, signing in again while presenting one of its sessions works (the presented place is the new one's place)", async (t) => {
  const logs = [];
  const h = await harness(t, { maxSessions: 1, log: (event, fields) => logs.push({ event, fields }) });
  const first = await attempt(h, "10.10.0.1", ALICE);
  assert.equal(first.location, "/?signin=ok");
  assert.equal(h.auth.activeSessions(), 1, "the store (of one) is full");
  const login = await begin(h.base, "10.10.0.2");
  const res = await fetch(`${h.base}/auth/steam/return?${steamQuery(h.base, login.state, ALICE)}`, { redirect: "manual", headers: { "x-test-ip": "10.10.0.2", cookie: `${login.cookie}; ${first.cookie}` } });
  assert.equal(res.headers.get("location"), "/?signin=ok", "the presented session frees the place the new one takes");
  const second = pair(res.headers.getSetCookie());
  assert.equal(h.auth.activeSessions(), 1, "one out, one in");
  assert.equal(h.auth.session({ headers: { cookie: first.cookie } }), null, "the presented one is gone");
  assert.ok(h.auth.session({ headers: { cookie: second } }), "the new one works");
  assert.deepEqual(logs.map((l) => l.fields.reason), [], "nothing was refused");
  // a visitor who presents nothing (or a session that is not live) still gets store-full: the allowance is for the presented session only
  assert.equal((await attempt(h, "10.10.0.3", BOB)).location, "/?signin=failed");
  assert.deepEqual(logs.map((l) => l.fields.reason), ["store-full"]);
  assert.equal(h.auth.activeSessions(), 1);
});

// ---- #255 review (Low): the full-store allowance belongs to a LIVE presented session only, and to one sign-in only

const CAROL = "76561190000000003";

test("session (#255 review a): a full store, presenting a TAMPERED cookie of a live session: store-full, and the real session stays", async () => {
  const d = direct({ maxSessions: 1 });
  const mine = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), "10.20.0.1"));
  assert.ok(d.live(mine));
  const tampered = `${mine.slice(0, -1)}${mine.endsWith("A") ? "B" : "A"}`;
  assert.notEqual(tampered, mine);
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(BOB, { presented: tampered }), "10.20.0.2")), "store-full");
  assert.equal(d.auth.activeSessions(), 1);
  assert.ok(d.live(mine), "a forged cookie ended nobody's session");
  const unknown = `${"x".repeat(43)}.${mine.split(".")[1]}`;
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(BOB, { presented: unknown }), "10.20.0.3")), "store-full", "an unknown id gets nothing either");
  assert.ok(d.live(mine));
});

test("session (#255 review b): a full store, presenting an EXPIRED session: store-full (an expired place is not an allowance)", async () => {
  const d = direct({ maxSessions: 2 });
  const old = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), "10.21.0.1"));
  d.clock.t += 11 * 3_600_000;
  const second = d.cookieOf(await d.auth.finishLogin(d.reqFor(BOB), "10.21.0.2"));
  d.clock.t += 2 * 3_600_000; // the first is now past its 12 hours, the second is not
  assert.equal(d.live(old), false, "the presented session has expired");
  const third = d.cookieOf(await d.auth.finishLogin(d.reqFor(CAROL), "10.21.0.3"));
  assert.ok(d.live(second) && d.live(third));
  assert.equal(d.auth.activeSessions(), 2, "the store is full of live sessions");
  assert.equal(await reasonOf(d.auth.finishLogin(d.reqFor(ALICE, { presented: old }), "10.21.0.4")), "store-full");
  assert.equal(d.auth.activeSessions(), 2);
  assert.ok(d.live(second) && d.live(third), "nobody else was ended for it");
});

test("session (#255 review c): two returns presenting the same session at a full store: exactly one is signed in, the other is store-full", async () => {
  const d = direct({ maxSessions: 1 });
  const mine = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), "10.22.0.1"));
  const results = await Promise.allSettled([
    d.auth.finishLogin(d.reqFor(ALICE, { presented: mine }), "10.22.0.2"),
    d.auth.finishLogin(d.reqFor(ALICE, { presented: mine }), "10.22.0.3")
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "one return took the presented place");
  const refused = results.filter((r) => r.status === "rejected");
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason.reason, "store-full");
  assert.equal(d.auth.activeSessions(), 1, "one out, one in: the store never held more than its one");
  assert.equal(d.live(mine), false, "the presented session ended with the sign-in that took its place");
});

test("session (review L2): an account holding five sessions that signs in again presenting one of them loses only that one", async () => {
  const d = direct();
  const cookies = [];
  for (let i = 0; i < 5; i += 1) cookies.push(d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), `10.2.0.${i + 1}`)));
  assert.equal(d.auth.activeSessions(), 5);
  const sixth = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE, { presented: cookies[4] }), "10.2.0.9"));
  assert.equal(d.auth.activeSessions(), 5, "one out, one in");
  for (const c of cookies.slice(0, 4)) assert.ok(d.live(c), "sessions 1 to 4 survive");
  assert.ok(!d.live(cookies[4]), "the presented one is gone");
  assert.ok(d.live(sixth));
  // without presenting one, the sixth sign-in still ends the oldest (as before)
  const seventh = d.cookieOf(await d.auth.finishLogin(d.reqFor(ALICE), "10.2.0.10"));
  assert.ok(!d.live(cookies[0]) && d.live(cookies[1]) && d.live(seventh));
  assert.equal(d.auth.activeSessions(), 5);
});

test("warning (review M2): sign-in on without a visitor-address header is said at start, by reason only; every other case is quiet", () => {
  const on = { signIn: { publicUrl: "https://kynes.example.org" }, clientIpHeader: "" };
  const note = signInAddressWarning(on);
  assert.match(note, /KYNES_CLIENT_IP_HEADER/);
  assert.match(note, /five/i);
  assert.equal(signInAddressWarning({ ...on, clientIpHeader: "cf-connecting-ip" }), null);
  assert.equal(signInAddressWarning({ signIn: null, clientIpHeader: "" }), null);
  assert.doesNotMatch(String(note), /kynes\.example\.org/, "no address in the line");
  const main = readFileSync(new URL("../src/map/main.js", import.meta.url), "utf8");
  assert.match(main, /signInAddressWarning\(config\)/);
});

test("docs (review M2, L3): the deploy guide says what one visitor is without the header, and the notes say 'memory only' and the backward clock step", () => {
  const deploy = readFileSync(new URL("../docs/deploy.md", import.meta.url), "utf8");
  assert.match(deploy, /five Steam calls a minute/i);
  assert.match(deploy, /block(s)? (every|all) sign-in/i);
  const doc = readFileSync(new URL("../docs/map.md", import.meta.url), "utf8");
  assert.match(doc, /\/48/);
  assert.match(doc, /backwards/i);
  assert.match(doc, /Steam budget[^.]*clock|clock[^.]*Steam budget/i);
  const src = readFileSync(new URL("../src/map/auth.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /never stored with a session or logged/);
  assert.match(src, /memory only/i);
});

test("#511 the config says signIn exactly where /api/map/me is enabled", async (t) => {
  for (const signIn of [true, false]) {
    const { base } = await harness(t, { signIn });
    assert.equal((await (await fetch(`${base}/api/map/config`)).json()).signIn, signIn);
    assert.equal((await (await fetch(`${base}/api/map/me`)).json()).enabled, signIn);
  }
});

test("#467 a page gets the bases shared with the player only when it asks for all, and an older page gets today's answer", async (t) => {
  const h = await harness(t);
  const { cookie } = await signIn(h, ALICE);
  const old = await (await fetch(`${h.base}/api/map/owned`, { headers: { cookie } })).json();
  assert.deepEqual(Object.keys(old), ["found", "points"]);
  assert.ok(old.points.length && old.points.every((p) => !("access" in p) && !("partition_id" in p)));
  assert.equal(old.points.length, 2, "its own base and vehicle, nothing shared");
  const r = await fetch(`${h.base}/api/map/owned?access=all`, { headers: { cookie } });
  assert.match(r.headers.get("cache-control"), /no-store/);
  const all = await r.json();
  assert.equal(all.truncated, false);
  assert.deepEqual(all.points.map((p) => p.access).sort(), ["co-owner", "owner", "owner", "shared"]);
});

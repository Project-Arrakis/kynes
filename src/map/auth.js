// auth.js -- "Sign in with Steam" for the public map, done by this service itself.
//
// What it keeps: the browser holds one HttpOnly cookie with an opaque random
// session id and its HMAC signature, nothing else. The SHA-256 of the player's
// SteamID64 (never the id itself, never a profile name), a random CSRF token and
// the expiry are held in this process's memory, keyed by that id, so the hash
// never reaches the browser (#184). The 17-digit id exists in memory only between
// Steam's answer and the hash. The store is bounded (MAX_SESSIONS in all, five per
// account) and forgets everything on a restart: a restart signs everyone out. A
// forged, altered, unknown, expired or signed-out cookie is simply "not signed in".
//
// OpenID 2.0 against Steam: we redirect the visitor to Steam, Steam redirects back
// with signed fields, and we ask Steam to confirm them (check_authentication).
// The login is also bound to the browser that started it (a signed state cookie)
// and a response nonce is accepted once.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const STEAM_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const REQUIRED_SIGNED = ["op_endpoint", "claimed_id", "identity", "return_to", "response_nonce", "assoc_handle"];
const MAX_PARAMS = 40;
const MAX_VALUE = 2000;
const STATE_TTL_MS = 10 * 60_000;
const NONCE_WINDOW_MS = 5 * 60_000;
const MAX_NONCES = 10_000; // reserved nonces held at once
const MAX_STEAM_CALLS_PER_MIN = 60; // calls to Steam, from every visitor together
const MAX_STEAM_CALLS_PER_VISITOR = 5; // of those, what one visitor (one address, or one IPv6 /64) may spend in a minute: a few visitors cannot use up the whole budget (#190)
const MAX_STEAM_CALLS_PER_WIDE = 15; // ...and of one IPv6 /48 (a host with many /64s of its own), for the same reason
const MAX_SESSIONS = 10_000; // live sessions held at once; when full (after expired ones are swept) a new sign-in is refused
const MAX_SESSIONS_PER_ACCOUNT = 5; // a sixth sign-in of one account ends that account's oldest session, nobody else's
const SESSION_ID = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url

// Why a sign-in was refused, as fixed codes: the only thing about a refusal that is logged (never the id, the hash, a
// cookie, the claimed identity or the visitor's address).
export const REFUSAL_REASONS = Object.freeze([
  "state", "shape", "mode", "endpoint", "identity", "unsigned-fields", "nonce", "nonce-table-full",
  "not-before", "store-full", "rate-limited", "steam-unreachable", "not-confirmed"
]);

export class AuthError extends Error {
  constructor(reason) {
    super(`sign-in refused: ${reason}`);
    this.name = "AuthError";
    this.reason = reason;
  }
}

const b64 = (buffer) => Buffer.from(buffer).toString("base64url");

export function hashSteamId(steamId64) {
  return createHash("sha256").update(String(steamId64)).digest("hex");
}

export function parseCookies(header) {
  const out = Object.create(null);
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    if (!(name in out)) out[name] = part.slice(i + 1).trim();
  }
  return out;
}

export function createAuth({ publicUrl, secret, ttlMs = 12 * 3_600_000, notBefore = 0, now = Date.now, fetchImpl = globalThis.fetch, steamEndpoint = STEAM_ENDPOINT, basePath = "", maxSessions = MAX_SESSIONS }) {
  const origin = new URL(publicUrl).origin;
  const secure = origin.startsWith("https:");
  // Under a path prefix (KYNES_BASE_PATH) the cookies are held at that path and nowhere wider. A __Host- cookie must have Path=/, so with a prefix the
  // name takes __Secure- instead (still only over https); without a prefix everything is exactly what it was.
  const cookiePath = basePath || "/";
  const prefix = secure ? (basePath ? "__Secure-" : "__Host-") : "";
  const SESSION_COOKIE = `${prefix}kynes_session`;
  const STATE_COOKIE = `${prefix}kynes_state`;
  const usedNonces = new Map(); // nonce -> expiry
  const steamCalls = []; // recent calls to Steam: { t: time, who: the visitor's key, wide: its /48 key }, at most 60 of them; memory only, never logged
  // session id -> { h: account hash, c: CSRF token, i: made at, exp }. Memory only: never written out, never logged.
  // Signing out deletes the entry, so a copied cookie is dead at once and for good.
  const sessions = new Map();

  function mac(purpose, body) {
    return b64(createHmac("sha256", secret).update(`${purpose}.${body}`).digest());
  }
  function sign(purpose, payload) {
    const body = b64(JSON.stringify(payload));
    return `${body}.${mac(purpose, body)}`;
  }
  function verify(purpose, token) {
    if (typeof token !== "string" || token.length > 1024) return null;
    const dot = token.indexOf(".");
    if (dot < 1) return null;
    const body = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1));
    const want = Buffer.from(mac(purpose, body));
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      return payload && typeof payload === "object" && Number.isFinite(payload.exp) && payload.exp > now() ? payload : null;
    } catch {
      return null;
    }
  }

  function cookie(name, value, maxAgeSec) {
    return `${name}=${value}; Path=${cookiePath}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
  }
  const expire = (name) => cookie(name, "", 0);

  // The cookie value: "<id>.<signature>". The signature (its own purpose, so no other signed value of this service, nor a
  // cookie of the old format, can stand in for it) is checked before the store is looked at.
  function sessionId(token) {
    if (typeof token !== "string" || token.length > 200) return null;
    const dot = token.indexOf(".");
    if (dot < 1) return null;
    const id = token.slice(0, dot);
    if (!SESSION_ID.test(id) || !safeEqual(token.slice(dot + 1), mac("session-id", id))) return null;
    return id;
  }

  function sweepSessions() {
    const t = now();
    for (const [id, s] of sessions) if (s.exp <= t) sessions.delete(id);
  }

  function session(req) {
    const id = sessionId(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    const s = id ? sessions.get(id) : undefined;
    if (!s) return null;
    if (s.exp <= now()) { sessions.delete(id); return null; } // expired: gone for good, even if the clock is later seen earlier
    // Sessions made before the operator's "not before" time are refused.
    if (s.i < notBefore) return null;
    return { id, accountHash: s.h, csrf: s.c, exp: s.exp };
  }

  // Sign this session out for good on the server side, not only in the browser.
  function revoke(s) {
    if (s && typeof s.id === "string") sessions.delete(s.id);
  }

  // A new session for this hash. Refused (fail closed, nothing stored) before the operator's "not before" time, since
  // session() would refuse it anyway and it would only hold a slot, and when the store is full of live sessions.
  // `replacing` is the session the browser presented: it ends with the new one, in the same step, and only when the new one was made. Its place is
  // the new one's place, so it counts for neither the five of the account nor the size of the store, and nothing else is pushed out for it.
  function createSession(accountHash, replacing = null) {
    if (now() < notBefore) throw new AuthError("not-before");
    sweepSessions();
    const mine = [];
    for (const [id, s] of sessions) if (s.h === accountHash && id !== replacing) mine.push(id); // Map order: oldest first
    while (mine.length >= MAX_SESSIONS_PER_ACCOUNT) sessions.delete(mine.shift());
    if (sessions.size - (replacing && sessions.has(replacing) ? 1 : 0) >= maxSessions) throw new AuthError("store-full");
    const id = randomBytes(32).toString("base64url");
    const t = now();
    sessions.set(id, { h: accountHash, c: randomBytes(16).toString("hex"), i: t, exp: t + ttlMs });
    if (replacing) sessions.delete(replacing);
    return `${id}.${mac("session-id", id)}`;
  }

  function beginLogin() {
    const state = randomBytes(16).toString("hex");
    const returnTo = `${origin}${basePath}/auth/steam/return?state=${state}`;
    const params = new URLSearchParams({
      "openid.ns": OPENID_NS,
      "openid.mode": "checkid_setup",
      "openid.return_to": returnTo,
      "openid.realm": origin,
      "openid.identity": IDENTIFIER_SELECT,
      "openid.claimed_id": IDENTIFIER_SELECT
    });
    return {
      location: `${steamEndpoint}?${params}`,
      setCookie: cookie(STATE_COOKIE, sign("state", { s: state, exp: now() + STATE_TTL_MS }), STATE_TTL_MS / 1000)
    };
  }

  function sweepNonces() {
    const t = now();
    for (const [n, exp] of usedNonces) if (exp <= t) usedNonces.delete(n);
  }

  // query: Express's parsed query. Resolves { setCookie: [..] } for a verified login.
  // `visitor` is the key of the visitor's address (an IPv4 address, or an IPv6 /64) and `wide` the wider key of the same visitor (the IPv6 /48; the address itself for IPv4), as the
  // server derives them. They are used only to share the Steam budget: held in memory for the minute their call counts, never kept with a session, never logged.
  async function finishLogin(req, visitor = "", wide = visitor) {
    const query = req.query || {};
    const stateCookie = verify("state", parseCookies(req.headers.cookie)[STATE_COOKIE]);
    const state = typeof query.state === "string" ? query.state : "";
    if (!stateCookie || !/^[0-9a-f]{32}$/.test(state) || stateCookie.s !== state) throw new AuthError("state");

    const entries = Object.entries(query).filter(([k]) => k.startsWith("openid."));
    if (entries.length === 0 || entries.length > MAX_PARAMS) throw new AuthError("shape");
    const p = Object.create(null);
    for (const [k, v] of entries) {
      if (typeof v !== "string" || v.length > MAX_VALUE) throw new AuthError("shape");
      p[k] = v;
    }
    const returnTo = `${origin}${basePath}/auth/steam/return?state=${state}`;
    if (p["openid.ns"] !== OPENID_NS || p["openid.mode"] !== "id_res") throw new AuthError("mode");
    if (p["openid.op_endpoint"] !== steamEndpoint || p["openid.return_to"] !== returnTo) throw new AuthError("endpoint");
    const claimed = CLAIMED_ID.exec(p["openid.claimed_id"] || "");
    if (!claimed || p["openid.identity"] !== p["openid.claimed_id"]) throw new AuthError("identity");
    const signed = String(p["openid.signed"] || "").split(",");
    if (!REQUIRED_SIGNED.every((f) => signed.includes(f))) throw new AuthError("unsigned-fields");

    // The nonce is "YYYY-MM-DDThh:mm:ssZ" plus Steam's own suffix: fresh, and only once.
    const nonce = p["openid.response_nonce"] || "";
    const stamp = Date.parse(nonce.slice(0, 20));
    sweepNonces();
    if (!Number.isFinite(stamp) || Math.abs(now() - stamp) > NONCE_WINDOW_MS || usedNonces.has(nonce)) throw new AuthError("nonce");

    // Reserve the nonce before the Steam call, so two concurrent returns with the same nonce cannot both pass. The table is capped.
    if (usedNonces.size >= MAX_NONCES) throw new AuthError("nonce-table-full");
    // No session could be made (before the "not before" time, or no room): say so before Steam is asked (both are checked
    // again when the session is made).
    if (now() < notBefore) throw new AuthError("not-before");
    sweepSessions();
    // The session the browser presents (if live) ends with the new one and its place is the new one's place (createSession), so it does not count here (#255).
    if (sessions.size - (session(req) ? 1 : 0) >= maxSessions) throw new AuthError("store-full");
    usedNonces.set(nonce, now() + 2 * NONCE_WINDOW_MS);
    // A global ceiling on calls to Steam, whoever asks: this service must not get its own address throttled there.
    // Within it, one visitor's share: the list holds at most 60 entries, so counting a visitor's own is cheap and nothing here can grow.
    const t = now();
    while (steamCalls.length && t - steamCalls[0].t > 60_000) steamCalls.shift();
    const who = String(visitor);
    const site = String(wide);
    if (steamCalls.length >= MAX_STEAM_CALLS_PER_MIN || steamCalls.filter((c) => c.who === who).length >= MAX_STEAM_CALLS_PER_VISITOR || steamCalls.filter((c) => c.wide === site).length >= MAX_STEAM_CALLS_PER_WIDE) { usedNonces.delete(nonce); throw new AuthError("rate-limited"); }
    steamCalls.push({ t, who, wide: site });

    // Ask Steam whether it really signed these fields.
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) form.set(k, k === "openid.mode" ? "check_authentication" : v);
    let text;
    try {
      const response = await fetchImpl(steamEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/plain" },
        body: form.toString(),
        redirect: "error",
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error("status");
      text = (await response.text()).slice(0, 2000);
    } catch {
      usedNonces.delete(nonce); // Steam could not be asked: let the visitor try again
      throw new AuthError("steam-unreachable");
    }
    if (!text.split(/\r?\n/).includes("is_valid:true")) throw new AuthError("not-confirmed");

    // The session the browser presented (if any) ends with this sign-in, once the new one exists (a refused sign-in leaves it alone).
    const presented = session(req);
    const token = createSession(hashSteamId(claimed[1]), presented ? presented.id : null);
    return { setCookie: [cookie(SESSION_COOKIE, token, Math.floor(ttlMs / 1000)), expire(STATE_COOKIE)] };
  }

  // Sign-out is the one POST this service accepts: same origin, plus the CSRF token.
  function allowsLogout(req, s) {
    return Boolean(s) && req.headers.origin === origin && typeof req.headers["x-kynes-csrf"] === "string" && safeEqual(req.headers["x-kynes-csrf"], s.csrf);
  }

  return {
    origin, session, beginLogin, finishLogin, allowsLogout, revoke,
    activeSessions: () => { sweepSessions(); return sessions.size; },
    clearCookies: () => [expire(SESSION_COOKIE), expire(STATE_COOKIE)],
    clearState: () => [expire(STATE_COOKIE)]
  };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

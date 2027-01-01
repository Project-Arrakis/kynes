// fake-register.js -- a stand-in for a sub-fief register (#479), in memory, for the tests and the browser checks. It keeps the rules the page's client is written
// against (the routes, the codes, the limits, what is safe to repeat). Every person, character and place in it is invented, and nothing here is a real check of
// anybody: a token is a word it made itself. Never run it for people.
import { createHash, randomBytes } from "node:crypto";

import { FAKE_PICTURE } from "./fake-fiefs.js";

const ROOT = "/api/fief-register/";
const METHODS = { session: "POST", mine: "GET", list: "GET", picture: "GET", pictures: "POST", claim: "POST", replace: "POST", relinquish: "POST", waiting: "GET", decide: "POST" };
// The name of a route. A picture's address goes on with the name of the picture, without an ending: an ending would make a cache on the way take it for a file.
export const routeOf = (path) => path.slice(path.indexOf(ROOT) + ROOT.length).replace(/^picture\/[0-9a-f]{32}$/, "picture");
// Every code a register may answer with, and the status each one comes with.
export const CODES = Object.freeze({
  request: 400, "sign-in": 401, session: 401, origin: 403, blocked: 403, approver: 403, fief: 404, draft: 404, picture: 404, route: 404, method: 405, length: 411, character: 409, limit: 409,
  full: 409, "too-large": 413, "picture-type": 415, name: 422, map: 422, place: 422, "picture-damaged": 422, "picture-size": 422, "picture-slow": 422, "upload-slow": 422,
  "slow-down": 429, "too-many": 429, busy: 503, storage: 503
});
export const NAME_FAULTS = Object.freeze(["short", "long", "characters", "letters"]);

const WINDOW_MS = 600_000;
const SESSION_MS = 2 * 3_600_000;
const DRAFT_MS = 1_800_000;
const TOKEN_MS = 600_000;
const ARRIVAL_MS = 60_000; // a picture has this long to arrive
const ARRIVALS_MS = 180_000; // and all of a member's in ten minutes this long together
const LIMITS = { fiefs: 30, pictureBytes: 20 * 1024 * 1024 };
const BOUNDS = {
  HaggaBasin: { minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 },
  PolarCap: { minX: -203200, maxX: 203200, minY: -203200, maxY: 203200 }
};
export const FAKE_MEMBERS = Object.freeze({
  one: { name: "example-one", characters: [{ name: "Example Pilot", slot: 0, found: true }, { name: "Example Smith", slot: 1, found: false }] },
  two: { name: "example-two", characters: [{ name: "Example Trader", slot: 0, found: true }] }
});

// what tells one member from another: always the same one, and nobody's id can be read from it
const keyOf = (who) => createHash("sha256").update(`fake-register ${who}`).digest("hex").slice(0, 32);
// What the proxy before the service says by itself: its refusals are in the service's words, and when the service does not run it is a page of its own, not JSON.
const proxy = (status, words) => ({ status, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(words)) });
const tooMany = () => proxy(429, { error: "too-many", retryAfter: 10 }); // everybody behind one address together, so not of one member
const notRunning = () => ({ status: 502, headers: { "content-type": "text/html" }, body: Buffer.from("<html><body>Bad gateway</body></html>") });

class Refused extends Error {
  constructor(code, more = {}) { super(code); this.code = code; this.more = more; }
}
const hex = (bytes) => randomBytes(bytes).toString("hex");
const starts = (bytes, text, from = 0) => Buffer.from(bytes).subarray(from, from + text.length).toString("latin1") === text;
const isPicture = (bytes) => starts(bytes, "\xff\xd8\xff") || starts(bytes, "\x89PNG\r\n\x1a\n") || (starts(bytes, "RIFF") && starts(bytes, "WEBP", 8));

export function cleanName(raw) {
  const name = raw.normalize("NFC").replace(/[\u2018\u2019]/g, "'").trim().replace(/ +/g, " ");
  const length = Array.from(name).length;
  if (length < 2) throw new Refused("name", { why: "short" });
  if (length > 40) throw new Refused("name", { why: "long" });
  if (!/^[\p{L}\p{M}\p{Nd} '\-.,&!()]+$/u.test(name) || /\p{M}{3}/u.test(name)) throw new Refused("name", { why: "characters" });
  if (!/[\p{L}\p{Nd}]/u.test(name)) throw new Refused("name", { why: "letters" });
  return name;
}

// `list`: the version of the list it writes now (1 or 2). `origin`: the one a POST must name. `approval`: a picture is approved before other members get it (#509).
// Without it this is a service from before that: none of the fields and routes for it are there. `approvers`: who may approve.
export function createFakeRegister({ approval = false, approvers = [], now = () => Date.now(), members = FAKE_MEMBERS, list = 2, sietch = "Sietch Example", origin = "http://127.0.0.1", lasts = SESSION_MS } = {}) {
  const tokens = new Map(); // token -> { who, until }; gone once used
  const sessions = new Map(); // session -> { who, until }
  const drafts = new Map(); // draft -> { who, at }
  const used = new Map(); // draft -> { who, how, id, published }: what makes a claim or a replace safe to repeat
  const counts = new Map(); // `${who}|uploads` -> the times of the last ones
  const blocked = new Set();
  const fiefs = []; // { who, fief, waiting, since, refused }. `fief` is what everybody gets, and its picture an approved one; the rest is for its owner and the approvers
  const mayApprove = new Set(approval ? approvers : []);
  const lostFiles = new Set();
  const planned = []; // { route, how }: failures asked for by a test
  const calls = []; // every request that reached it: { method, route, headers, body }
  let published = true;
  let held = null; // the list as it was when it was held back
  let arrival = 0; // how long an upload takes to arrive
  const arrivals = new Map(); // who -> [{ at, ms }]: how long their last ones took, however each one ended
  let signIns = []; // the times of the last ones, as the proxy before the service counts them
  let uploading = false;

  const listNow = () => ({ v: 2, fiefs: fiefs.map((f) => f.fief) });
  const listed = () => { const all = held ?? listNow(); return list === 1 ? { v: 1, map: "HaggaBasin", sietch, fiefs: all.fiefs } : all; };
  const own = ({ fief, waiting, refused }) => ({ ...fief, ...(waiting ? { waiting } : refused ? { refused: true } : {}) });
  const fiefsOf = (who) => fiefs.filter((f) => f.who === who).map(own);
  const toCheck = () => fiefs.filter((f) => f.waiting && !blocked.has(f.who)).sort((a, b) => a.since - b.since);
  // a new picture for a sub-fief: it waits, or it is there for everybody at once
  function give(one) {
    const picture = `${hex(16)}.webp`;
    if (approval) Object.assign(one, { waiting: picture, since: now(), refused: false }); else one.fief = { ...one.fief, picture };
  }
  function settle(one, approve) {
    if (approve) one.fief = { ...one.fief, picture: one.waiting };
    Object.assign(one, { waiting: undefined, refused: !approve });
  }
  const mine = (who) => ({
    member: { name: members[who].name, key: keyOf(who) }, characters: members[who].characters,
    maps: [{ map: "HaggaBasin", sietch, bounds: BOUNDS.HaggaBasin }, ...(list === 2 ? [{ map: "PolarCap", sietch: null, bounds: BOUNDS.PolarCap }] : [])],
    limits: LIMITS, fiefs: fiefsOf(who), list, ...(approval ? { approval } : {}), ...(mayApprove.has(who) ? { toCheck: toCheck().length } : {})
  });
  function count(who, what, most, code = "slow-down") {
    const times = (counts.get(`${who}|${what}`) || []).filter((t) => now() - t < WINDOW_MS);
    if (times.length >= most) throw new Refused(code, { retryAfter: Math.ceil((WINDOW_MS - (now() - times[0])) / 1000) });
    counts.set(`${who}|${what}`, [...times, now()]);
  }
  // a JSON body with exactly these fields, each of its type
  function fields(headers, body, want) {
    if (!/^application\/json\b/.test(headers["content-type"] || "")) throw new Refused("request");
    let value;
    try { value = JSON.parse(Buffer.from(body).toString("utf8")); } catch { throw new Refused("request"); }
    const good = value !== null && typeof value === "object" && Object.keys(value).sort().join() === Object.keys(want).sort().join() && Object.entries(want).every(([k, type]) => typeof value[k] === type);
    if (!good) throw new Refused("request");
    return value;
  }
  function takeDraft(who, draft, how) {
    const before = used.get(draft);
    const one = before?.who === who && before.how === how && fiefs.find((f) => f.fief.id === before.id);
    if (one) return { fief: own(one), published: before.published }; // as it is now
    const found = drafts.get(draft);
    if (!found || found.who !== who || now() - found.at > DRAFT_MS) throw new Refused("draft");
    return null;
  }
  function done(who, draft, how, one) {
    drafts.delete(draft);
    used.set(draft, { who, how, id: one.fief.id, published });
    return { fief: own(one), published };
  }
  function approver(who) { if (!mayApprove.has(who)) throw new Refused("approver"); } // before anything is looked up

  const routes = {
    session({ headers, body }) {
      const { token } = fields(headers, body, { token: "string" });
      const { who, until } = tokens.get(token) ?? {};
      if (!who || until <= now() || token.length > 4096) throw new Refused("sign-in");
      if (blocked.has(who)) throw new Refused("blocked"); // and the token is not used up
      tokens.delete(token);
      const session = hex(32);
      sessions.set(session, { who, until: now() + lasts });
      return [200, { session, expiresAt: now() + lasts, expiresIn: lasts / 1000, ...mine(who) }];
    },
    mine: ({ who }) => [200, mine(who)],
    // everybody's, for everybody who is signed in, also without a character
    list({ headers }) {
      const all = listed();
      const tag = `"${createHash("sha256").update(JSON.stringify(all)).digest("hex").slice(0, 16)}"`;
      const plain = (t) => t.trim().replace(/^W\//, ""); // a proxy that packs the answer makes the tag a weak one
      return (headers["if-none-match"] || "").split(",").map(plain).includes(tag) ? [304, new Uint8Array(), { etag: `W/${tag}` }] : [200, all, { etag: `W/${tag}` }];
    },
    picture({ who, path }) {
      const name = `${path.split("/").pop()}.webp`;
      const theirs = fiefs.some((f) => f.waiting === name && (f.who === who || (mayApprove.has(who) && !blocked.has(f.who))));
      if (lostFiles.has(name) || (!theirs && !listed().fiefs.some((f) => f.picture === name))) throw new Refused("picture"); // only one that a sub-fief of the list has now
      return [200, FAKE_PICTURE, { "content-type": "image/webp" }];
    },
    pictures({ who, body }) {
      count(who, "uploads", 10);
      const took = (arrivals.get(who) || []).filter((a) => now() - a.at < WINDOW_MS);
      let spent = took.reduce((sum, a) => sum + a.ms, 0);
      if (spent >= ARRIVALS_MS) { // until so many of them are ten minutes old that the rest is under it
        const last = took.find((a) => (spent -= a.ms) < ARRIVALS_MS);
        throw new Refused("slow-down", { retryAfter: Math.ceil((WINDOW_MS - (now() - last.at)) / 1000) });
      }
      arrivals.set(who, [...took, { at: now(), ms: Math.min(arrival, ARRIVAL_MS) }]);
      if (arrival > ARRIVAL_MS) throw new Refused("upload-slow");
      if (!isPicture(body)) throw new Refused("picture-type");
      const own = [...drafts].filter(([, d]) => d.who === who);
      if (own.length >= 3) drafts.delete(own[0][0]);
      const draft = hex(16);
      drafts.set(draft, { who, at: now() });
      return [201, FAKE_PICTURE, { "content-type": "image/webp", "x-fief-draft": draft }];
    },
    claim({ who, headers, body }) {
      const ask = fields(headers, body, { character: "string", name: "string", map: "string", x: "number", y: "number", draft: "string" });
      const how = `claim ${JSON.stringify(ask)}`;
      const again = takeDraft(who, ask.draft, how);
      if (again) return [201, again];
      count(who, "writes", 20);
      if (members[who].characters.filter((c) => c.found && c.name === ask.character).length !== 1) throw new Refused("character");
      const name = cleanName(ask.name);
      const open = mine(who).maps.find((m) => m.map === ask.map);
      if (!open) throw new Refused("map");
      const { bounds: b } = open;
      if (ask.x < b.minX || ask.x > b.maxX || ask.y < b.minY || ask.y > b.maxY) throw new Refused("place");
      if (fiefsOf(who).length >= LIMITS.fiefs) throw new Refused("limit");
      const fief = { id: hex(8), map: ask.map, ...(open.sietch ? { sietch: open.sietch } : {}), name, member: members[who].name, character: ask.character, x: Math.round(ask.x), y: Math.round(ask.y) };
      const one = { who, fief };
      give(one);
      fiefs.push(one);
      return [201, done(who, ask.draft, how, one)];
    },
    replace({ who, headers, body }) {
      const ask = fields(headers, body, { id: "string", draft: "string" });
      const how = `replace ${ask.id}`;
      const again = takeDraft(who, ask.draft, how);
      if (again) return [200, again];
      count(who, "writes", 20);
      const found = fiefs.find((f) => f.who === who && f.fief.id === ask.id);
      if (!found) throw new Refused("fief");
      give(found); // one that still waited is gone
      return [200, done(who, ask.draft, how, found)];
    },
    relinquish({ who, headers, body }) {
      const { id } = fields(headers, body, { id: "string" });
      count(who, "writes", 20);
      const at = fiefs.findIndex((f) => f.who === who && f.fief.id === id);
      if (at < 0) throw new Refused("fief");
      fiefs.splice(at, 1);
      return [200, { removed: id, published }];
    },
    waiting({ who }) {
      approver(who);
      const all = toCheck();
      return [200, { total: all.length, pictures: all.slice(0, 20).map(({ fief: { id, name, member, character, map }, waiting, since }) => ({ picture: waiting, id, name, ...(member ? { member } : {}), ...(character ? { character } : {}), map, since })) }];
    },
    decide({ who, headers, body }) {
      approver(who);
      const ask = fields(headers, body, { picture: "string", approve: "boolean" });
      count(who, "decisions", 60, "too-many");
      const one = toCheck().find((f) => f.waiting === ask.picture);
      if (!one || (ask.approve && lostFiles.has(ask.picture))) throw new Refused("picture");
      settle(one, ask.approve);
      return [200, { toCheck: toCheck().length }];
    }
  };

  // One request, answered: { status, headers, body }. Header names are small letters; `body` is bytes.
  function answer({ method, path, headers, body = new Uint8Array() }) {
    const send = (status, value, more = {}) => {
      const bytes = value instanceof Uint8Array;
      return { status, headers: { "cache-control": "no-store", "content-type": "application/json", ...more }, body: bytes ? value : Buffer.from(JSON.stringify(value)) };
    };
    try {
      const route = routeOf(path);
      if (route !== "pictures" && body.length > 8192) return proxy(413, { error: "too-large" });
      if (route === "session") {
        signIns = signIns.filter((t) => now() - t < 60_000);
        if (signIns.length >= 10) return tooMany();
        signIns.push(now());
      }
      if (!path.includes(ROOT) || !Object.hasOwn(METHODS, route) || (!approval && (route === "waiting" || route === "decide")) || (route === "picture" && path.endsWith("/picture"))) throw new Refused("route");
      calls.push({ method, route, headers, body });
      if (METHODS[route] !== method) throw new Refused("method");
      if (headers.origin !== origin && !(method === "GET" && headers.origin === undefined)) throw new Refused("origin");
      if (route === "session") return send(...routes.session({ headers, body }));
      const session = sessions.get(/^Bearer (.+)$/.exec(headers.authorization || "")?.[1]);
      if (!session || session.until <= now()) throw new Refused("session");
      if (blocked.has(session.who)) throw new Refused("blocked");
      if (route === "pictures" && headers["content-length"] === undefined) throw new Refused("length");
      if (body.length > LIMITS.pictureBytes) throw new Refused("too-large");
      return send(...routes[route]({ who: session.who, headers, body, path }));
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return send(CODES[error.code], { error: error.code, ...error.more });
    }
  }

  // The next planned failure of a route, or null.
  function failure(path) {
    const at = planned.findIndex((p) => p.route === routeOf(path));
    return at < 0 ? null : planned.splice(at, 1)[0].how;
  }
  // What a browser would get: an answer, null for none, or a promise that never ends. `how` is one of
  //   "offline" nothing reaches the service        "lost" the service does it, and the answer does not come back
  //   "silent"  nothing is ever answered           "page" a page of the proxy comes instead, and the service is not asked
  //   { status, body } this answer, as it is       { error, ...more } this refusal
  function exchange(request) {
    const how = failure(request.path);
    if (how === null) return answer(request);
    if (how === "offline") return null;
    if (how === "silent") return new Promise(() => {});
    if (how === "lost") { answer(request); return null; }
    if (how === "page") return notRunning();
    if (how.error) return { status: CODES[how.error], headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(how)) };
    return { status: how.status, headers: { "content-type": "application/json" }, body: Buffer.from(typeof how.body === "string" ? how.body : JSON.stringify(how.body)) };
  }

  const fetchImpl = (path, { method = "GET", headers = {}, body, signal } = {}) => new Promise((yes, no) => {
    const failed = () => no(new TypeError("fetch failed"));
    signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError")), { once: true });
    const bytes = body === undefined ? new Uint8Array() : Buffer.from(body);
    Promise.resolve(exchange({ method, path, headers: { ...headers, ...(method === "POST" ? { origin, "content-length": String(bytes.length) } : {}) }, body: bytes }))
      .then((got) => (got ? yes(new Response(got.status === 304 ? null : got.body, { status: got.status, headers: got.headers })) : failed()), no);
  });

  // As much of an XMLHttpRequest as an upload needs.
  class XHR {
    constructor() { this.upload = {}; this.headers = {}; this.timeout = 0; }
    open(method, path) { this.method = method; this.path = path; }
    setRequestHeader(name, value) { this.headers[name.toLowerCase()] = value; }
    getResponseHeader(name) { return this.got?.headers[name.toLowerCase()] ?? null; }
    abort() { if (!this.over) { this.free(); clearTimeout(this.timer); this.onabort?.(); } }
    free() { this.over = true; if (this.only) uploading = false; }
    async send(file) {
      const end = (name) => { if (!this.over) { this.free(); clearTimeout(this.timer); this[name]?.(); } };
      if (this.timeout) this.timer = setTimeout(() => end("ontimeout"), this.timeout);
      this.only = !uploading; // the proxy takes one at a time
      uploading = true;
      const body = new Uint8Array(await file.arrayBuffer());
      for (const share of [0.5, 1]) { if (this.over) return; this.upload.onprogress?.({ lengthComputable: true, loaded: body.length * share, total: body.length }); await null; }
      if (this.over) return;
      const got = !this.only ? tooMany() : await exchange({ method: this.method, path: this.path, headers: { ...this.headers, origin, "content-length": String(body.length) }, body });
      if (!got) { end("onerror"); return; }
      this.got = got; this.status = got.status; this.response = new Blob([got.body], { type: got.headers["content-type"] });
      end("onload");
    }
  }

  return {
    answer, exchange, fetchImpl, XHR, calls,
    token: (who = "one") => { const token = `fake.${hex(24)}`; tokens.set(token, { who, until: now() + TOKEN_MS }); return token; },
    fail: (route, how, times = 1) => { for (let i = 0; i < times; i++) planned.push({ route, how }); },
    endSessions: () => sessions.clear(),
    block: (who) => { blocked.add(who); }, // the session stays: whatever it asks for from now on is refused with the reason
    unblock: (who) => { blocked.delete(who); for (const [key, one] of sessions) if (one.who === who) sessions.delete(key); }, // none from before comes back to life
    decide: (id, approve) => { settle(fiefs.find((f) => f.fief.id === id), approve); }, // the picture of this sub-fief that waits, as by an approver
    approvers: mayApprove, // who may approve: the setting of the host
    loseFile: (name) => { lostFiles.add(name); }, // a picture that waits still does, but its file is gone: it can't be read or approved, only deleted
    change: (id, fields) => { const found = fiefs.find((f) => f.fief.id === id); found.fief = { ...found.fief, ...fields }; }, // as an admin does
    remove: (id) => { const at = fiefs.findIndex((f) => f.fief.id === id); if (at >= 0) fiefs.splice(at, 1); },
    arrival: (ms) => { arrival = ms; }, // from now on a picture takes this long to arrive
    add: (who, { waiting, refused, since = now(), ...fief }) => { fiefs.push({ who, fief: { member: members[who].name, ...fief }, waiting, refused, since }); }, // one from before the register: it may have no character and no picture
    holdList: () => { published = false; held = listNow(); }, // what is saved from now on is not in the list yet
    list: listNow
  };
}

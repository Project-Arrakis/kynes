// fiefRegister.js -- the page's client of a sub-fief register (#479): the sign-in, the calls, and what to say when one of them fails. No DOM. The tokens come
// from fiefToken.js.
//
// A register is a small service of the operator's own beside the map, where members put their sub-fiefs on it. A page talks to one only when its <html> says
// data-fief-register="1".
//
// The token and the session are kept in memory only: never in an address, in storage, in a log or in an error. The token goes into the one request that signs
// in, the session into a header of the other calls. What the service answers is checked before it is used.
//
// Only a signed-in member sees anything of a register (#501). When the session is over, a member is blocked or somebody else signs in, the client says so at once
// (`onState`), and whatever it was still reading for them is stopped and never handed on. It says so too when a call that reads is refused with a 401 or a 403 and
// no reason the page knows: nobody can tell then whether the member may still see them.

import { at } from "./base.js";
import { OPEN_AGAIN, PICTURE_NAME, readFiefs } from "./fiefs.js";
import { cleanText } from "./hostLayers.js";

const address = (route) => at(`/api/fief-register/${route}`);
const MAX_PICTURE = 1024 * 1024; // a finished picture, as the map serves it
export const CALL_MS = 20_000;
export const SPARE_MS = 35 * 60_000; // a new token is used only when the session has no more than this left: the site around the map brings one every 30 minutes
const SESSION_S = 7200; // no session counts for longer, whatever its answer says
export const UPLOAD_MS = 100_000; // the service gives a picture 60 seconds to arrive, and its answer may take about 20 more: this is for a line that went dead

// ---- what to say ----------------------------------------------------------------------------------------------------------------------

const OUT_OF_DATE = "This page may be out of date. Reload it and try again.";

// "30 seconds", "1 minute", "5 minutes": never less than what was asked for
function wait(seconds) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) return "a few minutes";
  const [n, unit] = seconds < 60 ? [seconds, "second"] : [Math.ceil(seconds / 60), "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
const size = (bytes) => (bytes >= 1024 * 1024 ? `${Math.floor(bytes / (1024 * 1024))} MB` : `${Math.max(1, Math.floor(bytes / 1024))} KB`);

const NAME = {
  short: "This base name is too short. Use at least 2 characters.",
  long: "This base name is too long. Use 40 characters or fewer.",
  characters: "A base name can only contain letters, digits, spaces and ' - . , & ! ( ). Remove any other characters.",
  letters: "This base name has no letters or digits. Add at least one."
};

// A base name by the service's rules, so most faults are said while the member is still typing (#482): { name } tidied as the service does it, or { why }. The
// service has the last word.
export function readName(raw) {
  const name = raw.normalize("NFC").replace(/[\u2018\u2019]/g, "'").trim().replace(/ +/g, " ");
  const length = Array.from(name).length;
  if (length < 2) return { why: "short" };
  if (length > 40) return { why: "long" };
  if (!/^[\p{L}\p{M}\p{Nd} '\-.,&!()]+$/u.test(name) || /\p{M}{3}/u.test(name)) return { why: "characters" };
  return /[\p{L}\p{Nd}]/u.test(name) ? { name } : { why: "letters" };
}

// What only reads says nothing of saving. The sign-in comes before both.
const WRITES = ["pictures", "claim", "replace", "relinquish", "decide"];
const reads = (route) => route !== undefined && !WRITES.includes(route);
function notNow(route = "", when = "a few minutes") {
  const what = route === "" || route === "session" ? "Sub-fiefs can't be saved or loaded" : route === "decide" ? "Your decision can't be saved" : route === "waiting" ? "The pictures to check can't be loaded"
    : route.startsWith("picture/") ? "This picture can't be loaded" : reads(route) ? "Your sub-fiefs can't be loaded" : "Sub-fiefs can't be saved or loaded";
  return `${what} right now. Try again in ${when}.`;
}

// One for each code of the service: what happened, and what to do next.
const REFUSED = {
  request: () => OUT_OF_DATE,
  route: () => OUT_OF_DATE,
  method: () => OUT_OF_DATE,
  length: () => OUT_OF_DATE,
  "sign-in": () => `You couldn't be signed in. Wait a minute. ${OPEN_AGAIN}`, // the token was too old, or from before the service was restored
  session: () => `Your session has ended. ${OPEN_AGAIN}`,
  origin: () => "Sub-fiefs can't be changed from this web address. Open the map from its usual website and try again.",
  blocked: () => "You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin.",
  approver: () => "You can't approve pictures any more.",
  fief: () => "This sub-fief doesn't exist any more. Check your list.",
  picture: () => "This picture isn't there any more.",
  draft: () => "The picture you uploaded is no longer available. Choose it again.",
  character: () => "This character can't be used right now. Choose another one, or try again later.",
  limit: ({ limits }) => `${limits ? `You've reached your limit of ${limits.fiefs} sub-fief${limits.fiefs === 1 ? "" : "s"}.` : "You've reached your limit of sub-fiefs."} Remove one before you add another.`,
  full: () => "The map has no room for more sub-fiefs right now. Tell an admin, or try again later.",
  "too-large": ({ limits }) => `This picture file is too large. Choose one that is ${size(limits?.pictureBytes ?? 20 * 1024 * 1024)} or smaller.`,
  "picture-type": () => "This kind of file can't be used. Choose a JPEG, PNG or WebP picture. If it's an iPhone photo (HEIC), save it as a JPEG first, or choose a screenshot of it.",
  name: ({ why }) => (typeof why === "string" && Object.hasOwn(NAME, why) ? NAME[why] : "This base name can't be used. Choose another one."),
  map: () => "Sub-fiefs can't be added to this map. Choose another map and try again.",
  place: () => "The pin is outside the map. Move it onto the map and try again.",
  "picture-damaged": () => "This picture is damaged and can't be opened. Choose another one.",
  "picture-size": () => "This picture is too large or too small. Choose one with up to 36 million pixels and at least 16 on each side.",
  "picture-slow": () => "This picture took too long to process. Choose a smaller one.",
  "upload-slow": () => "Your picture took too long to send. Choose a smaller one, or try again on a faster connection.",
  // for pictures the service counts both, how many there were and how long they took to arrive, and does not say which of them it was
  "slow-down": ({ retryAfter, route }) => route === "pictures" ? `Your uploads in the last ten minutes took too long, or there were too many. Try again in ${wait(retryAfter)}.` : `You're doing that too often. Wait ${wait(retryAfter)}, then try again.`,
  // of a decision the service says it too, for more than 60 in ten minutes
  "too-many": ({ retryAfter, route }) => `Too many requests${route === "decide" ? "" : " from your network"} right now. Try again in ${wait(retryAfter)}.`, // the proxy's: it counts all who share an address
  busy: ({ retryAfter, route }) => reads(route) || route === "decide" ? notNow(route, wait(retryAfter)) : route === "pictures" ? `Another picture is being uploaded right now, maybe by you in another tab. Try again in ${wait(retryAfter)}.` : `Too many people are saving sub-fiefs right now. Try again in ${wait(retryAfter)}.`,
  storage: ({ route }) => (reads(route) || route === "decide" ? notNow(route) : "Sub-fiefs can't be saved right now. Try again in a few minutes.")
};
// The calls that got no good answer and may have been done all the same, in the words that come first.
const LOST = {
  offline: "You're offline.",
  timeout: "The sub-fief service took too long to answer.",
  down: "Something went wrong.",
  answer: "Something went wrong."
};
// What the page finds out by itself. "The website this map belongs to": the map may have a sign-in of its own, which is another one.
const FOUND = {
  "no-token": () => "You're not signed in to the website this map belongs to. Sign in there, then open the map again.",
  "other-member": () => "You're now signed in as a different member. Check your list, then try again.",
  offline: () => `${LOST.offline} Check your internet connection, then try again.`,
  timeout: () => `${LOST.timeout} Try again in a few minutes.`,
  down: ({ route }) => notNow(route),
  denied: () => notNow("list"),
  answer: () => `${LOST.answer} Try again in a few minutes.`,
  cancelled: () => "The upload was cancelled. Choose a picture to start again."
};
export const REGISTER_CODES = Object.freeze({ refused: Object.freeze(Object.keys(REFUSED)), found: Object.freeze(Object.keys(FOUND)), name: Object.freeze(Object.keys(NAME)) });

// What to do next when the service may have done what was asked and its answer was lost.
const PERHAPS = {
  claim: "Your sub-fief may already be saved, so check your list before you try again.",
  replace: "Your new picture may already be saved, so check your list before you try again.",
  relinquish: "Your sub-fief may already have been removed, so check your list before you try again.",
  decide: "Your decision may already be saved, so check before you decide again."
};

// `text` is what the member reads. `perhaps`: the service may have done it all the same. The message is the code alone, so nothing private reaches a log.
export class RegisterError extends Error {
  constructor(code, { why, retryAfter, route, limits = null, sent = false } = {}) {
    super(code);
    this.name = "RegisterError";
    this.code = code;
    this.retryAfter = Number.isInteger(retryAfter) && retryAfter > 0 ? retryAfter : null; // seconds
    this.sent = sent; // the call went out, and nothing says that it was refused
    this.perhaps = false;
    this.refused = null; // "denied": the route that was refused itself. Without it the call was only stopped, as another one was refused
    this.stray = false; // refused with a 401 or a 403 by something that does not say why
    this.text = (REFUSED[code] ?? FOUND[code])({ why, retryAfter, route, limits });
  }
}
function mayBeDone(error, call) {
  if (error instanceof RegisterError && error.sent && Object.hasOwn(LOST, error.code)) {
    error.perhaps = true;
    error.text = `${LOST[error.code]} ${PERHAPS[call]}`;
  }
  return error;
}

// ---- the answers ----------------------------------------------------------------------------------------------------------------------

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.length >= 1 && v.length <= 1024;
const isCount = (v) => Number.isSafeInteger(v) && v > 0;
const isNumber = (v) => v === 0 || isCount(v);
const isList = (v, each) => Array.isArray(v) && v.length <= 100 && v.every(each);
const DRAFT = /^[0-9a-f]{32}$/;
const MEMBER_KEY = /^[0-9a-f]{32}$/;
const SESSION = /^[A-Za-z0-9._~+/=-]{1,512}$/; // what may stand in an Authorization header
const ETAG = /^(?:W\/)?"[\x21\x23-\x7e]{1,200}"$/;
const isBounds = (b) => isObject(b) && ["minX", "maxX", "minY", "maxY"].every((k) => Number.isFinite(b[k])) && b.minX < b.maxX && b.minY < b.maxY;
const isCharacter = (c) => isObject(c) && isText(c.name) && typeof c.found === "boolean";
const isOpenMap = (m) => isObject(m) && isText(m.map) && isBounds(m.bounds) && (m.sietch === null || (isText(m.sietch) && cleanText(m.sietch) !== ""));

// By the same rules as the map's own list, and with what only the owner is told of a picture (#509): `waiting`, the name of the one that is not approved yet, or
// `refused`. A `picture` is always an approved one.
function readOwn(raw, maps) {
  const fiefs = readFiefs({ v: 2, fiefs: raw }, maps).list?.fiefs;
  const sound = ({ waiting, refused }) => (waiting === undefined || (typeof waiting === "string" && PICTURE_NAME.test(waiting))) && (refused === undefined || typeof refused === "boolean");
  if (!fiefs || !raw.every(sound)) return null;
  const told = new Map(raw.map((f) => [f.id, f.waiting ? { waiting: f.waiting } : f.refused ? { refused: true } : {}]));
  return fiefs.map((f) => ({ ...f, ...told.get(f.id) }));
}

// What is the member's, checked whole; null for anything else. `key` tells one member from another and is not handed on: not shown, not kept. `name` of a character is what the service wants to hear again, `label` is what is shown.
export function readMine(raw, maps) {
  if (!isObject(raw) || !isObject(raw.member) || !isText(raw.member.name) || typeof raw.member.key !== "string" || !MEMBER_KEY.test(raw.member.key) || (raw.list !== 1 && raw.list !== 2)) return null;
  if (!isList(raw.characters, isCharacter) || !isList(raw.maps, isOpenMap)) return null;
  if (!isObject(raw.limits) || !isCount(raw.limits.fiefs) || !isCount(raw.limits.pictureBytes)) return null;
  if (raw.approval !== undefined && typeof raw.approval !== "boolean") return null;
  if (raw.toCheck !== undefined && !isNumber(raw.toCheck)) return null;
  const fiefs = readOwn(raw.fiefs, maps);
  if (!fiefs) return null;
  return {
    member: { name: cleanText(raw.member.name) || "Unnamed member", key: raw.member.key },
    characters: raw.characters.map((c) => ({ name: c.name, label: cleanText(c.name) || "Unnamed character", slot: Number.isInteger(c.slot) ? c.slot : null, found: c.found })),
    maps: raw.maps.filter((m) => maps.includes(m.map)).map(({ map, sietch, bounds: b }) => ({ map, sietch: sietch === null ? null : cleanText(sietch), bounds: { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY } })),
    limits: { fiefs: raw.limits.fiefs, pictureBytes: raw.limits.pictureBytes },
    list: raw.list, // what other members see beside a sub-fief: the member's name only (1), or the character too (2)
    approval: raw.approval === true, // other members see a picture only when it has been approved (#509)
    ...(raw.toCheck === undefined ? {} : { toCheck: raw.toCheck }), // how many pictures wait for this member to approve them. Only a member who may has it, also when it is 0
    fiefs
  };
}
// The pictures that wait, the oldest first and not all of them when there are many: { total, pictures }, or null. Their words were written by members; a member or a character that is not known is "".
const isWaiting = (p) => isObject(p) && typeof p.picture === "string" && PICTURE_NAME.test(p.picture) && ["name", "map"].every((k) => isText(p[k])) && ["member", "character"].every((k) => p[k] === undefined || typeof p[k] === "string") && Number.isFinite(p.since);
export function readWaiting(raw) {
  if (!isObject(raw) || !isNumber(raw.total) || !isList(raw.pictures, isWaiting) || raw.pictures.length > raw.total || (raw.total > 0 && !raw.pictures.length)) return null;
  return {
    total: raw.total,
    pictures: raw.pictures.map(({ picture, name, member, character, map, since }) => ({ picture, name: cleanText(name) || "Unnamed sub-fief", member: cleanText(member ?? ""), character: cleanText(character ?? ""), map, since }))
  };
}

const parsed = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
// A finished picture, or null. Its type is said here, so it is never taken for anything else.
async function readPicture(blob) {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const word = (from) => String.fromCharCode(...head.slice(from, from + 4));
  return blob.size <= MAX_PICTURE && word(0) === "RIFF" && word(8) === "WEBP" ? blob.slice(0, blob.size, "image/webp") : null;
}

// ---- the client -----------------------------------------------------------------------------------------------------------------------

// `signIn()` resolves to a token, or to null when nobody is signed in. `maps()` is the keys of this page's maps. Every call resolves to its checked answer or
// rejects with a RegisterError. `onMine` hears each list of the member's own sub-fiefs, the time it was asked for, and whether it is the first one of
// another member than before. `onState` hears "in" after each sign-in, and the moment nothing of the member before may be shown any more "session" (the service
// said that it has ended), "over" (its time is over), "blocked", "denied" (a 401 or a 403 that does not say why) or "other-member", with the error that says it. After
// "denied" the session is kept to ask again with, and the first good answer says "in". `onStray` hears that a save was refused with a 401 or a 403 that does not say
// why: whether the member may still see anything is for a call that reads to find out. `onSignIn` hears each sign-in, and unlike "in" nothing else.
export function createRegister({ signIn, maps, onMine = () => {}, onState = () => {}, onStray = () => {}, onSignIn = () => {}, now = () => Date.now(), fetchImpl = (...a) => fetch(...a), XHR = globalThis.XMLHttpRequest, isOnline = () => globalThis.navigator?.onLine !== false, callMs = CALL_MS, uploadMs = UPLOAD_MS }) {
  let session = null; // { key, member, ends, blocked }. A block does not end it: the service goes on saying why it refuses, until an unblock ends it
  let member = null; // the key of the last one who signed in: it outlives the session
  let refusal = null; // why the last token was not taken: said again until there is a new one
  let signing = null; // the sign-in under way: calls made at the same time wait for the one
  let token = null; // one the service has not answered for yet: a sign-in that did not get through is tried again with it
  let limits = null;
  let clock = null; // rings when the session is over
  let denied = false; // the last answer to a call that reads was a 401 or a 403 without a reason
  const running = new Set(); // the calls under way: { stop(code), write }

  const fault = (code, more) => new RegisterError(code, { limits, ...more });
  const valid = () => session !== null && !session.blocked && now() < session.ends;
  // Nothing of this member may be shown from now on. What is being read for them is stopped. What is being saved is not, as only its answer says what came of it,
  // unless it is somebody else who would hear that.
  function shut(code, state = code, error = fault(code)) {
    for (const call of [...running]) if (!call.write || code === "other-member") call.stop(code);
    onState(state, error);
  }
  function deny(error) { if (session?.blocked) return; denied = true; shut("denied", "denied", error); }
  // The time is over. The service decides, and the page does not wait to hear it: it may be the very thing that cannot be reached.
  function check() {
    if (session === null || now() < session.ends) return;
    const { blocked } = session;
    session = null;
    if (blocked) refusal = "blocked"; else shut("session", "over");
  }
  function setClock() {
    clearTimeout(clock);
    clock = setTimeout(() => { check(); if (session) setClock(); }, Math.min(session.ends - now(), 2 ** 31 - 1)); // a clock that was set back: once more
    clock?.unref?.();
  }

  // How long a 429 that is not in the service's words asks to wait: whole seconds, an hour at most, or nothing.
  const seconds429 = (seconds) => (Number.isInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : undefined);
  // An answer that is not a good one. What is not JSON did not come from the service but from what stands before it.
  function refused(route, status, body) {
    const code = isObject(body) && typeof body.error === "string" && Object.hasOwn(REFUSED, body.error) ? body.error : null;
    // A 429 says that there were too many requests, whatever comes with it: it may be from something before the service (#503). Nothing was done.
    if (status === 429 && code !== "slow-down" && code !== "too-many") return fault("too-many", { retryAfter: seconds429(body?.retryAfter), route });
    const closed = status === 401 || status === 403;
    const reason = route === "session" ? ["sign-in", "blocked"] : ["session", "blocked", ...(route === "waiting" ? ["approver"] : [])]; // not to approve any more takes nothing else away (#509)
    if (closed && reads(route) && !reason.includes(code)) return Object.assign(fault("denied"), { refused: route });
    // Any other 4xx was refused: nothing was done. A 401 or a 403 that is not in the service's words is somebody else's, and nobody knows what the service has done.
    const sent = status < 400 || status >= 500 || (closed && code === null);
    const mark = (error) => Object.assign(error, { stray: closed && code === null });
    if (body === undefined) return mark(fault(status === 413 ? (route === "pictures" ? "too-large" : "answer") : "down", { sent, route }));
    return code ? fault(code, { why: body.why, retryAfter: body.retryAfter, route }) : mark(fault("answer", { sent }));
  }

  // `tag`: of the answer the page has already; then { notModified } when it is still the same. `as` "picture": the answer is one, and not JSON. `write`: it changes
  // something.
  async function ask(route, { body, key, tag, as, signal, write = false }) {
    const stop = new AbortController();
    const sent = isOnline();
    let why = null;
    const call = { write, stop(code) { why ??= code; stop.abort(); } };
    const cancel = () => call.stop("cancelled");
    if (signal?.aborted) throw fault("cancelled");
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => call.stop("timeout"), callMs);
    if (route !== "session") running.add(call);
    let status, text, blob, etag;
    try {
      const response = await fetchImpl(address(route), {
        method: body === undefined ? "GET" : "POST", cache: "no-store", redirect: "error", signal: stop.signal,
        headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(tag ? { "if-none-match": tag } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      status = response.status;
      etag = response.headers.get("etag");
      if (as === "picture" && status === 200) blob = await response.blob(); else text = await response.text();
    } catch {
      throw fault(why ?? (isOnline() ? "down" : "offline"), { sent, route });
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", cancel); running.delete(call); }
    if (why) throw fault(why, { sent });
    if (tag && status === 304) return { notModified: true };
    if (blob) return blob;
    const answer = parsed(text);
    if (status < 200 || status > 299 || answer === undefined) {
      const error = refused(route, status, answer);
      if (error.code === "denied") deny(error);
      throw error;
    }
    return route === "list" ? { answer, etag } : answer;
  }

  async function begin() {
    if (!maps().length) throw fault("down"); // the answer could not be checked yet, and the token would be used up for nothing
    if (!token) {
      try { token = await signIn(); } catch { throw fault("down"); }
      if (!token) throw fault(refusal ?? (member ? "session" : "no-token"));
    }
    const asked = now();
    const going = session !== null; // it is renewed, and until it is over its own answers say what the member is told, not a refused token
    let answer;
    try { answer = await ask("session", { body: { token } }); } catch (error) {
      if (error.code === "sign-in" || error.code === "blocked" || error.code === "answer") { token = null; if (!going) refusal = error.code === "blocked" ? "blocked" : "sign-in"; }
      if (error.code === "blocked") block(session);
      if (error.code === "sign-in" && valid()) deny(); // the session that still runs has to show that it is good
      error.sent = false; // the call this sign-in was for has not been made
      throw error;
    }
    token = null; // it is good for one sign-in
    if (!going) refusal = "sign-in";
    const mine = readMine(answer, maps());
    if (!mine || typeof answer.session !== "string" || !SESSION.test(answer.session) || !isCount(answer.expiresIn)) throw fault("answer");
    refusal = null;
    const before = member;
    const another = before !== null && before !== mine.member.key;
    if (another) { session = null; shut("other-member"); } // all of the one before goes first
    member = mine.member.key;
    session = { key: answer.session, member, ends: now() + Math.min(answer.expiresIn, SESSION_S) * 1000, blocked: false };
    denied = false;
    setClock();
    const own = heard(mine, asked, another);
    onSignIn();
    onState("in");
    // Somebody else than before: whatever was asked for, the member before asked for it. Said once; from now on it is the new one who asks.
    if (another) throw fault("other-member");
    return { session, mine: own };
  }
  function heard({ member: { name }, ...mine }, asked, another = false) {
    limits = mine.limits;
    onMine(mine.fiefs, asked, another);
    return { member: { name }, ...mine };
  }
  const start = () => { signing ??= begin().finally(() => { signing = null; }); return signing; };
  const ready = async () => { check(); return session ?? (await start()).session; };
  function block(one) { if (!one || one.blocked) return; one.blocked = true; shut("blocked"); }

  // Makes a call with the session. One that has ended is renewed once and the call is made once more: it was refused, so nothing was done. An answer for a member
  // who is not the one signed in any more is nobody's.
  async function signedIn(call) {
    const run = async (one) => {
      let answer;
      try { answer = await call(one.key); } catch (error) {
        if (error.code === "session" && session === one) { session = null; refusal = null; shut("session"); }
        if (error.code === "blocked" && session === one) block(one);
        throw error;
      }
      if (one.member !== member) throw fault("other-member");
      return answer;
    };
    const first = await ready();
    try { return await run(first); } catch (error) {
      if (error.code !== "session") throw error;
      const next = await ready();
      if (next.member !== first.member) throw fault("other-member"); // another call has signed in meanwhile
      return await run(next);
    }
  }

  // The same for a call that reads: the first good answer after "denied" shows that the member may see them.
  async function seen(call) {
    const answer = await signedIn(call);
    if (denied) { denied = false; onState("in"); }
    return answer;
  }

  // `asked`: what the sub-fief in the answer must have as it was asked for, its id or its map
  const readDone = (asked) => (answer) => {
    const fief = isObject(answer) && typeof answer.published === "boolean" ? readOwn([answer.fief], maps())?.[0] : null;
    if (!fief || Object.entries(asked).some(([k, v]) => fief[k] !== v)) throw fault("answer", { sent: true });
    return { fief, published: answer.published };
  };

  // fetch() cannot say how much of a file has been sent, so this one call is an XMLHttpRequest.
  function upload(file, key, { onProgress, signal }) {
    return new Promise((yes, no) => {
      if (signal?.aborted) { no(fault("cancelled")); return; }
      const xhr = new XHR();
      let why = "cancelled";
      const call = { write: true, stop(code) { why = code; xhr.abort(); } };
      const cancel = () => xhr.abort();
      const end = (settle, value) => { running.delete(call); signal?.removeEventListener("abort", cancel); settle(value); };
      running.add(call);
      xhr.open("POST", address("pictures"));
      xhr.responseType = "blob";
      xhr.timeout = uploadMs;
      xhr.setRequestHeader("authorization", `Bearer ${key}`);
      xhr.setRequestHeader("content-type", "application/octet-stream"); // the service goes by the bytes, not by what a file is called
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress?.(Math.min(1, e.loaded / e.total)); };
      xhr.upload.onload = () => onProgress?.(1);
      xhr.onload = () => end(yes, { status: xhr.status, draft: xhr.getResponseHeader("x-fief-draft"), blob: xhr.response ?? new Blob([]) });
      xhr.onerror = () => end(no, fault(isOnline() ? "down" : "offline"));
      xhr.ontimeout = () => end(no, fault("upload-slow"));
      xhr.onabort = () => end(no, fault(why));
      signal?.addEventListener("abort", cancel, { once: true });
      xhr.send(file);
    });
  }
  async function sendPicture(file, key, options) {
    if (file.size > limits.pictureBytes) throw fault("too-large"); // not sent only to be refused
    const { status, draft, blob } = await upload(file, key, options);
    if (status < 200 || status > 299) throw refused("pictures", status, parsed(await blob.slice(0, 8192).text()));
    const picture = await readPicture(blob);
    if (!DRAFT.test(draft ?? "") || !picture) throw fault("answer");
    if (options.signal?.aborted) throw fault("cancelled"); // while the answer was being read
    return { draft, picture };
  }

  const saving = async (call) => { try { return await signedIn(call); } catch (error) { if (error.stray) onStray(); throw error; } };
  const write = async (call, body, read) => {
    try { return read(await saving((key) => ask(call, { key, body, write: true }))); } catch (error) { throw mayBeDone(error, call); }
  };

  return {
    // The name as it will be saved, or the sentence that says what is wrong with it.
    name(raw) {
      const { name, why } = readName(raw);
      return why ? { fault: fault("name", { why }).text } : { name };
    },
    // Whether anything can be asked for: there is a session, or a token that has not been used.
    can: () => session !== null || token !== null,
    valid,
    check, // the page is looked at again: a timer may not have run meanwhile
    // A new token from the site around the map. It is dropped unused while the session has enough time left. Otherwise, or without a valid session, it signs in at once.
    // A session that still runs stays in use when that does not work.
    async renew(next) {
      await signing?.catch(() => {});
      check();
      if (valid() && session.ends - now() > SPARE_MS) return;
      token = next;
      try { await start(); } catch (error) { if (error.code !== "other-member" && !valid()) throw error; } // the new member has heard it by onState
    },
    // Everybody's sub-fiefs, as the map shows them: { list, etag }, or { notModified } when it is still the one with this `tag`.
    async list(tag = null) {
      const got = await seen((key) => ask("list", { key, tag }));
      if (got.notModified) return got;
      const { list } = readFiefs(got.answer, maps());
      if (!list) throw fault("answer");
      return { list, etag: ETAG.test(got.etag ?? "") ? got.etag : null };
    },
    // The picture of a sub-fief in the list, by its name there.
    async image(name, { signal } = {}) {
      const picture = await readPicture(await seen((key) => ask(`picture/${name.replace(/\.webp$/, "")}`, { key, as: "picture", signal })));
      if (signal?.aborted) throw fault("cancelled");
      if (!picture) throw fault("answer");
      return picture;
    },
    // What is the member's. Signs in first when there is no session yet.
    async mine() {
      check();
      if (!session) return (await start()).mine;
      const asked = now();
      const mine = readMine(await seen((key) => ask("mine", { key })), maps());
      if (!mine || mine.member.key !== member) throw fault("answer");
      return heard(mine, asked);
    },
    // Sends a picture file. Resolves to { draft, picture }: the word to claim with, and the finished picture as other members will see it. `onProgress` is told how much
    // has been sent, 0 to 1; `signal` cancels.
    picture: (file, { onProgress, signal } = {}) => saving((key) => sendPicture(file, key, { onProgress, signal })),
    // Resolve to { fief, published }; `published` false: it is saved, and the map's list follows in a few minutes. The same call with the same draft makes nothing new.
    claim: ({ character, name, map, x, y, draft }) => write("claim", { character, name, map, x: Math.round(x), y: Math.round(y), draft }, readDone({ map })),
    replace: ({ id, draft }) => write("replace", { id, draft }, readDone({ id })),
    // For a member who may approve (#509): { total, pictures }, the pictures that wait. Both calls reject with "approver" when the member may not, or not any more.
    async waiting() {
      const got = readWaiting(await seen((key) => ask("waiting", { key })));
      if (!got) throw fault("answer");
      return got;
    },
    // Says of one waiting picture, by its name, whether others may see it. Resolves to { toCheck }, how many wait now. Rejects with "picture" when it does not wait any more.
    decide: ({ picture, approve }) => write("decide", { picture, approve }, (answer) => {
      if (!isObject(answer) || !isNumber(answer.toCheck)) throw fault("answer", { sent: true });
      return { toCheck: answer.toCheck };
    }),
    // Resolves to { removed, published }. Rejects with "fief" when the service has no such sub-fief of this member: read mine() again before you say anything.
    relinquish: (id) => write("relinquish", { id }, (answer) => {
      if (!isObject(answer) || answer.removed !== id || typeof answer.published !== "boolean") throw fault("answer", { sent: true });
      return { removed: id, published: answer.published };
    })
  };
}

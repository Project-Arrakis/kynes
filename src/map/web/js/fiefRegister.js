// fiefRegister.js -- the page's client of a sub-fief register (#479): the sign-in, the six calls, and what to say when one of them fails. No DOM. The token comes
// from fiefToken.js.
//
// A register is a small service of the operator's own beside the map, where members put their sub-fiefs on it. A page talks to one only when its <html> says
// data-fief-register="1".
//
// The token and the session are kept in memory only: never in an address, in storage, in a log or in an error. The token goes into the one request that signs
// in, the session into a header of the other calls. What the service answers is checked before it is used.

import { at } from "./base.js";
import { readFiefs } from "./fiefs.js";
import { cleanText } from "./hostLayers.js";

const address = (route) => at(`/api/fief-register/${route}`);
const MAX_PICTURE = 1024 * 1024; // a finished picture, as the map serves it
export const CALL_MS = 20_000;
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

// A new token comes only from the site around the map: to load this page again brings none, and loses the picture. So these do not say "reload".
const ENDED = "Your session has ended. Sign in again on the website this map belongs to, then open the map again.";

// One for each code of the service: what happened, and what to do next.
const REFUSED = {
  request: () => OUT_OF_DATE,
  route: () => OUT_OF_DATE,
  method: () => OUT_OF_DATE,
  length: () => OUT_OF_DATE,
  "sign-in": () => "You couldn't be signed in. Wait a minute, then open the map again from the website it belongs to. If that doesn't help, sign in there again.", // the token was too old, or from before the service was restored
  session: () => ENDED,
  origin: () => "Sub-fiefs can't be changed from this web address. Open the map from its usual website and try again.",
  blocked: () => "You're not allowed to add or change sub-fiefs. If you think this is a mistake, contact an admin.",
  fief: () => "This sub-fief doesn't exist any more. Check your list.",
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
  busy: ({ retryAfter, route }) => route === "pictures" ? `Another picture is being uploaded right now, maybe by you in another tab. Try again in ${wait(retryAfter)}.` : `Too many people are saving sub-fiefs right now. Try again in ${wait(retryAfter)}.`,
  storage: () => "Sub-fiefs can't be saved right now. Try again in a few minutes."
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
  down: () => "Sub-fiefs can't be saved or loaded right now. Try again in a few minutes.",
  answer: () => `${LOST.answer} Try again in a few minutes.`,
  cancelled: () => "The upload was cancelled. Choose a picture to start again."
};
export const REGISTER_CODES = Object.freeze({ refused: Object.freeze(Object.keys(REFUSED)), found: Object.freeze(Object.keys(FOUND)), name: Object.freeze(Object.keys(NAME)) });

// What to do next when the service may have done what was asked and its answer was lost.
const PERHAPS = {
  claim: "Your sub-fief may already be saved, so check your list before you try again.",
  replace: "Your new picture may already be saved, so check your list before you try again.",
  relinquish: "Your sub-fief may already have been removed, so check your list before you try again."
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
const isList = (v, each) => Array.isArray(v) && v.length <= 100 && v.every(each);
const DRAFT = /^[0-9a-f]{32}$/;
const MEMBER_KEY = /^[0-9a-f]{32}$/;
const SESSION = /^[A-Za-z0-9._~+/=-]{1,512}$/; // what may stand in an Authorization header
const isBounds = (b) => isObject(b) && ["minX", "maxX", "minY", "maxY"].every((k) => Number.isFinite(b[k])) && b.minX < b.maxX && b.minY < b.maxY;
const isCharacter = (c) => isObject(c) && isText(c.name) && typeof c.found === "boolean";
const isOpenMap = (m) => isObject(m) && isText(m.map) && isBounds(m.bounds) && (m.sietch === null || (isText(m.sietch) && cleanText(m.sietch) !== ""));

const readOwn = (raw, maps) => readFiefs({ v: 2, fiefs: raw }, maps).list?.fiefs ?? null; // by the same rules as the map's own list

// What is the member's, checked whole; null for anything else. `key` tells one member from another and is not handed on: not shown, not kept. `name` of a character is what the service wants to hear again, `label` is what is shown.
export function readMine(raw, maps) {
  if (!isObject(raw) || !isObject(raw.member) || !isText(raw.member.name) || typeof raw.member.key !== "string" || !MEMBER_KEY.test(raw.member.key) || (raw.list !== 1 && raw.list !== 2)) return null;
  if (!isList(raw.characters, isCharacter) || !isList(raw.maps, isOpenMap)) return null;
  if (!isObject(raw.limits) || !isCount(raw.limits.fiefs) || !isCount(raw.limits.pictureBytes)) return null;
  const fiefs = readOwn(raw.fiefs, maps);
  if (!fiefs) return null;
  return {
    member: { name: cleanText(raw.member.name) || "Unnamed member", key: raw.member.key },
    characters: raw.characters.map((c) => ({ name: c.name, label: cleanText(c.name) || "Unnamed character", slot: Number.isInteger(c.slot) ? c.slot : null, found: c.found })),
    maps: raw.maps.filter((m) => maps.includes(m.map)).map(({ map, sietch, bounds: b }) => ({ map, sietch: sietch === null ? null : cleanText(sietch), bounds: { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY } })),
    limits: { fiefs: raw.limits.fiefs, pictureBytes: raw.limits.pictureBytes },
    list: raw.list, // what other members see beside a sub-fief: the member's name only (1), or the character too (2)
    fiefs
  };
}

const parsed = (text) => { try { return JSON.parse(text); } catch { return undefined; } };

// ---- the client -----------------------------------------------------------------------------------------------------------------------

// `signIn()` resolves to a token, or to null when nobody is signed in. `maps()` is the keys of this page's maps. Every call resolves to its checked answer or
// rejects with a RegisterError. `onMine` hears each list of the member's own sub-fiefs, the time it was asked for, and whether it is the first one of
// another member than before.
export function createRegister({ signIn, maps, onMine = () => {}, now = () => Date.now(), fetchImpl = (...a) => fetch(...a), XHR = globalThis.XMLHttpRequest, isOnline = () => globalThis.navigator?.onLine !== false, callMs = CALL_MS, uploadMs = UPLOAD_MS }) {
  let session = null; // { key, member }
  let member = null; // the key of the last one who signed in: it outlives the session
  let refusal = null; // why the last token was not taken: said again until there is a new one
  let signing = null; // the sign-in under way: calls made at the same time wait for the one
  let token = null; // one the service has not answered for yet: a sign-in that did not get through is tried again with it
  let limits = null;

  const fault = (code, more) => new RegisterError(code, { limits, ...more });

  // An answer that is not a good one. What is not JSON did not come from the service but from what stands before it.
  function refused(route, status, body) {
    const sent = status < 400 || status >= 500; // a 4xx was refused: nothing was done
    if (body === undefined) return fault(status === 413 ? (route === "pictures" ? "too-large" : "answer") : status === 429 ? "slow-down" : "down", { sent });
    const known = isObject(body) && typeof body.error === "string" && Object.hasOwn(REFUSED, body.error);
    return known ? fault(body.error, { why: body.why, retryAfter: body.retryAfter, route }) : fault("answer", { sent });
  }

  async function ask(route, { body, key }) {
    const stop = new AbortController();
    const sent = isOnline();
    let late = false;
    const timer = setTimeout(() => { late = true; stop.abort(); }, callMs);
    let status, text;
    try {
      const response = await fetchImpl(address(route), {
        method: body === undefined ? "GET" : "POST", cache: "no-store", redirect: "error", signal: stop.signal,
        headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      status = response.status;
      text = await response.text();
    } catch {
      throw fault(late ? "timeout" : isOnline() ? "down" : "offline", { sent });
    } finally { clearTimeout(timer); }
    const answer = parsed(text);
    if (status < 200 || status > 299 || answer === undefined) throw refused(route, status, answer);
    return answer;
  }

  async function begin() {
    if (!maps().length) throw fault("down"); // the answer could not be checked yet, and the token would be used up for nothing
    if (!token) {
      try { token = await signIn(); } catch { throw fault("down"); }
      if (!token) throw fault(refusal ?? (member ? "session" : "no-token"));
    }
    const asked = now();
    let answer;
    try { answer = await ask("session", { body: { token } }); } catch (error) {
      if (error.code === "sign-in" || error.code === "blocked" || error.code === "answer") { token = null; refusal = error.code === "blocked" ? "blocked" : "sign-in"; }
      error.sent = false; // the call this sign-in was for has not been made
      throw error;
    }
    token = null; // it is good for one sign-in
    refusal = "sign-in";
    const mine = readMine(answer, maps());
    if (!mine || typeof answer.session !== "string" || !SESSION.test(answer.session)) throw fault("answer");
    refusal = null;
    const before = member;
    member = mine.member.key;
    session = { key: answer.session, member };
    const another = before !== null && before !== member;
    const own = heard(mine, asked, another);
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
  const ready = async () => session ?? (await start()).session;

  // Makes a call with the session. One that has ended is renewed once and the call is made once more: it was refused, so nothing was done.
  async function signedIn(call) {
    const run = async (one) => {
      try { return await call(one.key); } catch (error) { if (error.code === "session" && session === one) session = null; throw error; }
    };
    const first = await ready();
    try { return await run(first); } catch (error) {
      if (error.code !== "session") throw error;
      const next = await ready();
      if (next.member !== first.member) throw fault("other-member"); // another call has signed in meanwhile
      return await run(next);
    }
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
      const cancel = () => xhr.abort();
      const end = (settle, value) => { signal?.removeEventListener("abort", cancel); settle(value); };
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
      xhr.onabort = () => end(no, fault("cancelled"));
      signal?.addEventListener("abort", cancel, { once: true });
      xhr.send(file);
    });
  }
  async function sendPicture(file, key, options) {
    if (file.size > limits.pictureBytes) throw fault("too-large"); // not sent only to be refused
    const { status, draft, blob } = await upload(file, key, options);
    if (status < 200 || status > 299) throw refused("pictures", status, parsed(await blob.slice(0, 8192).text()));
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const word = (from) => String.fromCharCode(...head.slice(from, from + 4));
    if (!DRAFT.test(draft ?? "") || blob.size > MAX_PICTURE || word(0) !== "RIFF" || word(8) !== "WEBP") throw fault("answer");
    if (options.signal?.aborted) throw fault("cancelled"); // while the answer was being read
    return { draft, picture: blob.slice(0, blob.size, "image/webp") }; // its type is said here, so it is never taken for anything else
  }

  const write = async (call, body, read) => {
    try { return read(await signedIn((key) => ask(call, { key, body }))); } catch (error) { throw mayBeDone(error, call); }
  };

  return {
    // The name as it will be saved, or the sentence that says what is wrong with it.
    name(raw) {
      const { name, why } = readName(raw);
      return why ? { fault: fault("name", { why }).text } : { name };
    },
    // What is the member's. Signs in first when there is no session yet.
    async mine() {
      if (!session) return (await start()).mine;
      const asked = now();
      const mine = readMine(await signedIn((key) => ask("mine", { key })), maps());
      if (!mine || mine.member.key !== member) throw fault("answer");
      return heard(mine, asked);
    },
    // Sends a picture file. Resolves to { draft, picture }: the word to claim with, and the finished picture as other members will see it. `onProgress` is told how much
    // has been sent, 0 to 1; `signal` cancels.
    picture: (file, { onProgress, signal } = {}) => signedIn((key) => sendPicture(file, key, { onProgress, signal })),
    // Resolve to { fief, published }; `published` false: it is saved, and the map's list follows in a few minutes. The same call with the same draft makes nothing new.
    claim: ({ character, name, map, x, y, draft }) => write("claim", { character, name, map, x: Math.round(x), y: Math.round(y), draft }, readDone({ map })),
    replace: ({ id, draft }) => write("replace", { id, draft }, readDone({ id })),
    // Resolves to { removed, published }. Rejects with "fief" when the service has no such sub-fief of this member: read mine() again before you say anything.
    relinquish: (id) => write("relinquish", { id }, (answer) => {
      if (!isObject(answer) || answer.removed !== id || typeof answer.published !== "boolean") throw fault("answer", { sent: true });
      return { removed: id, published: answer.published };
    })
  };
}

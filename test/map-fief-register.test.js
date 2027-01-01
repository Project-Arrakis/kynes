// The page's client of a sub-fief register (#479), against a stand-in of the service in memory (scripts/fake-register.js). Here: the token leaves the address at
// once and goes into one request only, every refusal and every failure has its sentence, a session that ended is renewed once, and what may have been done is said.
// browser/fief-register.spec.js runs the same client in the real page. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { FIEF_NOTES } from "../src/map/web/js/fiefs.js";
import { setBase } from "../src/map/web/js/base.js";
import { SPARE_MS, UPLOAD_MS, createRegister, readMine, readWaiting, REGISTER_CODES, RegisterError } from "../src/map/web/js/fiefRegister.js";
import { signInWith, takeToken, watchTokens } from "../src/map/web/js/fiefToken.js";
import { CODES, createFakeRegister, NAME_FAULTS } from "../scripts/fake-register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const KEYS = ["HaggaBasin", "DeepDesert", "PolarCap"];
const file = (bytes = FAKE_PICTURE) => new Blob([bytes]);
const claimOf = (draft, over = {}) => ({ character: "Example Pilot", name: "Example Hold", map: "HaggaBasin", x: -95000, y: -70000, draft, ...over });

// A page and its register. `tokens`: how many times the page can sign in.
function pair({ tokens = 1, who = "one", online = () => true, callMs, uploadMs, ...options } = {}) {
  const service = createFakeRegister(options);
  const given = Array.from({ length: tokens }, () => service.token(who));
  const left = [...given];
  const register = createRegister({ signIn: async () => left.shift() ?? null, maps: () => KEYS, fetchImpl: service.fetchImpl, XHR: service.XHR, isOnline: online, callMs, uploadMs });
  return { service, register, given, routes: () => service.calls.map((c) => c.route) };
}
const fails = async (promise) => {
  const error = await promise.then(() => assert.fail("it did not fail"), (e) => e);
  assert.ok(error instanceof RegisterError, String(error?.stack || error));
  return error;
};

// ---- the token ------------------------------------------------------------------------------------------------------------------------

function windowAt(href, { framed = true } = {}) {
  const w = { location: new URL(href), written: [], history: { state: { n: 1 }, replaceState(state, _, to) { w.written.push([state, to]); w.location = new URL(to, w.location); } } };
  w.parent = framed ? {} : w;
  return w;
}

test("token: it leaves the address at once, wherever it stands, and the rest of the link stays as it is", () => {
  for (const [hash, rest] of [
    ["#fief-token=a.b-c_d", ""], ["#map=HaggaBasin&x=1&fief-token=a.b-c_d", "#map=HaggaBasin&x=1"], ["#fief-token=a.b-c_d&sel=m%3A1&q=a+b", "#sel=m%3A1&q=a+b"],
    ["#map=HaggaBasin&fief%2Dtoken=a.b-c_d&z=2", "#map=HaggaBasin&z=2"]
  ]) {
    const w = windowAt(`https://example.org/atlas/?a=1${hash}`);
    assert.equal(takeToken(w), "a.b-c_d", hash);
    assert.equal(w.location.href, `https://example.org/atlas/?a=1${rest}`);
    assert.deepEqual(w.written.map(([state]) => state), [{ n: 1 }], "written once, and the state of the entry stays");
  }
});

test("token: an address without one is not touched; one that is empty or too long is taken out and not used", () => {
  for (const hash of ["", "#", "#map=HaggaBasin", "#q=fief-token", "#my-fief-token=x"]) {
    const w = windowAt(`https://example.org/${hash}`);
    assert.equal(takeToken(w), null);
    assert.deepEqual(w.written, [], hash);
  }
  for (const token of ["", "x".repeat(4097)]) {
    const w = windowAt(`https://example.org/#z=2&fief-token=${token}`);
    assert.equal(takeToken(w), null);
    assert.equal(w.location.hash, "#z=2");
  }
  assert.equal(takeToken(windowAt(`https://example.org/#fief-token=${"x".repeat(4096)}`)).length, 4096);
});

test("token: with two in one address both are taken out and none is used: one of them is somebody else's", () => {
  for (const second of ["second", "a.b-c_d", ""]) {
    const w = windowAt(`https://example.org/#fief-token=a.b-c_d&z=2&fief%2Dtoken=${second}`);
    assert.equal(takeToken(w), null);
    assert.equal(w.location.hash, "#z=2");
  }
});

test("token: a page that stands by itself does not use one, so a link cannot sign its reader in as its sender; a local page does", () => {
  for (const [origin, framed, used] of [
    ["https://example.org", true, true], ["https://example.org", false, false], ["http://127.0.0.1:8080", false, true], ["http://localhost:8080", false, true],
    ["https://localhost.example.org", false, false], ["https://127.0.0.1.example.org", false, false]
  ]) {
    const w = windowAt(`${origin}/#z=2&fief-token=a.b-c_d`, { framed });
    assert.equal(takeToken(w), used ? "a.b-c_d" : null, `${origin} ${framed}`);
    assert.equal(w.location.hash, "#z=2", "taken out all the same");
  }
});

test("token: it is given once", async () => {
  const signIn = signInWith("word");
  assert.deepEqual([await signIn(), await signIn()], ["word", null]);
  assert.equal(await signInWith(null)(), null);
});

// As a browser does it: the address changes first, and the event says what it was.
function openWindow(href) {
  const w = windowAt(href);
  const heard = [];
  w.addEventListener = (name, run) => { assert.equal(name, "hashchange"); heard.push(run); };
  w.go = (to) => { const oldURL = w.location.href; w.location = new URL(to, w.location); return () => heard.forEach((run) => run({ oldURL, newURL: w.location.href })); };
  return w;
}

test("token: one that comes while the page is open leaves the address too, and the page's own link is back", () => {
  const link = "#map=HaggaBasin&x=1&sel=m%3A1";
  for (const [to, rest, got] of [["#fief-token=a.b-c_d", link, ["a.b-c_d"]], ["#map=PolarCap&fief-token=a.b-c_d", "#map=PolarCap", ["a.b-c_d"]], ["#fief-token=a&fief-token=b", link, []], ["#map=PolarCap", "#map=PolarCap", []]]) {
    const w = openWindow(`https://example.org/atlas/${link}`);
    const tokens = [];
    watchTokens(w, (token) => tokens.push(token));
    w.go(to)();
    assert.deepEqual([tokens, w.location.href], [got, `https://example.org/atlas/${rest}`], to);
  }
});

test("token: two that come one after the other, and one that the page's own link took first: each is used once, and none stays", () => {
  const w = openWindow("https://example.org/#map=HaggaBasin");
  const tokens = [];
  watchTokens(w, (token) => tokens.push(token));
  const first = w.go("#fief-token=first");
  const second = w.go("#fief-token=second");
  first(); second();
  assert.deepEqual([tokens, w.location.hash], [["second"], "#map=HaggaBasin"], "and the first one is not put back");
  const third = w.go("#fief-token=third");
  assert.equal(takeToken(w), "third");
  third();
  assert.deepEqual(tokens, ["second"]);
});

test("token: every page takes it out before its own link is read or written; only a marked page loads the client", () => {
  const main = read("src/map/web/js/main.js");
  assert.match(main, /const hasRegister = document\.documentElement\.dataset\.fiefRegister === "1";/);
  assert.equal(main.match(/watchTokens\(/g).length, 1);
  assert.match(main, /^if \(hasRegister\) watchTokens\(window, /m, "a page without a register listens to nothing");
  assert.match(main, /if \(hasRegister\) newToken\(takeToken\(window\)\);[^\n]*\n[^]*?history\.replaceState\(null, "", `#\$\{p\}`\);/, "the page's own link is written after a token was taken out");
  const taken = main.indexOf("const fiefToken = takeToken(window);");
  assert.ok(taken > 0);
  assert.doesNotMatch(main, /^import .*fiefRegister\.js/m, "an unmarked page does not load it");
  assert.match(main, /async function startRegister\(\) \{\n\s*if \(!hasRegister\) return;/);
  const start = main.indexOf("async function startRegister()");
  for (const part of ["fiefPanel", "pointPicker", "fiefRegister", "fiefFeed", "fiefPictures"]) assert.ok(main.indexOf(`import("./${part}.js")`) > start, part);
  for (const later of ["location.hash", "location.search", "history.replaceState", "createStore({"]) assert.ok(main.indexOf(later) > taken, later);
  assert.ok(!/fief-register/.test(read("src/map/web/index.html")), "the page ships unmarked");
  // the other scripts run before main.js: none of them may look at the link
  for (const f of readdirSync(new URL("../src/map/web/js/", import.meta.url)).filter((n) => n.endsWith(".js") && n !== "main.js" && n !== "fiefToken.js")) assert.doesNotMatch(read(`src/map/web/js/${f}`), /location\.(hash|href)|\bhistory\.|hashchange/, f);
});

test("token and session: each goes only where it belongs, and no error repeats them", async () => {
  const { service, register, given: [token] } = pair();
  await register.mine();
  const { draft } = await register.picture(file());
  await register.claim(claimOf(draft));
  const error = await fails(register.claim(claimOf("0".repeat(32))));
  const session = /^Bearer (.+)$/.exec(service.calls[1].headers.authorization)[1];
  for (const { route, headers, body } of service.calls) {
    const text = Buffer.from(body).toString("latin1");
    assert.equal(text.includes(token), route === "session", route);
    assert.ok(!JSON.stringify(headers).includes(token) && !text.includes(session));
    assert.equal(headers.authorization, route === "session" ? undefined : `Bearer ${session}`);
  }
  for (const secret of [token, session, "Example Hold", "Example Pilot"]) assert.ok(!`${error.stack} ${error.message} ${JSON.stringify(error)}`.includes(secret));
  for (const f of ["fiefRegister.js", "fiefToken.js", "fiefFeed.js", "fiefPictures.js"]) assert.doesNotMatch(read(`src/map/web/js/${f}`), /localStorage|sessionStorage|indexedDB|document\.cookie|console\.|innerHTML|postMessage|sendBeacon/);
});

// ---- the sentences --------------------------------------------------------------------------------------------------------------------

const OLD = "This page may be out of date. Reload it and try again.";
const SENTENCES = {
  request: OLD, route: OLD, method: OLD, length: OLD,
  "sign-in": "You couldn't be signed in. Wait a minute. Make sure you're signed in on the website this map belongs to, then open the map again.",
  session: "Your session has ended. Make sure you're signed in on the website this map belongs to, then open the map again.",
  origin: "Sub-fiefs can't be changed from this web address. Open the map from its usual website and try again.",
  blocked: "You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin.",
  approver: "You can't approve pictures any more.",
  fief: "This sub-fief doesn't exist any more. Check your list.",
  picture: "This picture isn't there any more.",
  draft: "The picture you uploaded is no longer available. Choose it again.",
  character: "This character can't be used right now. Choose another one, or try again later.",
  limit: "You've reached your limit of 30 sub-fiefs. Remove one before you add another.",
  full: "The map has no room for more sub-fiefs right now. Tell an admin, or try again later.",
  "too-large": "This picture file is too large. Choose one that is 20 MB or smaller.",
  "picture-type": "This kind of file can't be used. Choose a JPEG, PNG or WebP picture. If it's an iPhone photo (HEIC), save it as a JPEG first, or choose a screenshot of it.",
  name: "This base name can't be used. Choose another one.",
  map: "Sub-fiefs can't be added to this map. Choose another map and try again.",
  place: "The pin is outside the map. Move it onto the map and try again.",
  "picture-damaged": "This picture is damaged and can't be opened. Choose another one.",
  "picture-size": "This picture is too large or too small. Choose one with up to 36 million pixels and at least 16 on each side.",
  "picture-slow": "This picture took too long to process. Choose a smaller one.",
  "upload-slow": "Your picture took too long to send. Choose a smaller one, or try again on a faster connection.",
  "slow-down": "You're doing that too often. Wait a few minutes, then try again.",
  "too-many": "Too many requests from your network right now. Try again in a few minutes.",
  busy: "Too many people are saving sub-fiefs right now. Try again in a few minutes.",
  storage: "Sub-fiefs can't be saved right now. Try again in a few minutes.",
  "no-token": "You're not signed in to the website this map belongs to. Sign in there, then open the map again.",
  "other-member": "You're now signed in as a different member. Check your list, then try again.",
  offline: "You're offline. Check your internet connection, then try again.",
  timeout: "The sub-fief service took too long to answer. Try again in a few minutes.",
  down: "Sub-fiefs can't be saved or loaded right now. Try again in a few minutes.",
  denied: "Your sub-fiefs can't be loaded right now. Try again in a few minutes.",
  answer: "Something went wrong. Try again in a few minutes.",
  cancelled: "The upload was cancelled. Choose a picture to start again."
};

const SAID = Object.keys(CODES);
test("sentences: every code of the service has one, with a next step", () => {
  assert.deepEqual([...REGISTER_CODES.refused].sort(), SAID.sort());
  assert.deepEqual([...REGISTER_CODES.name].sort(), [...NAME_FAULTS].sort());
  assert.deepEqual(Object.keys(SENTENCES).sort(), [...REGISTER_CODES.refused, ...REGISTER_CODES.found].sort());
  const limits = { fiefs: 30, pictureBytes: 20 * 1024 * 1024 };
  for (const [code, text] of Object.entries(SENTENCES)) assert.equal(new RegisterError(code, { limits }).text, text, code);
  for (const [bytes, size] of [[1024 * 1024, "1 MB"], [3.9 * 1024 * 1024, "3 MB"], [1024 * 1024 - 1, "1023 KB"], [500 * 1024, "500 KB"], [100, "1 KB"]]) {
    assert.equal(new RegisterError("too-large", { limits: { ...limits, pictureBytes: bytes } }).text, `This picture file is too large. Choose one that is ${size} or smaller.`);
  }
  for (const text of Object.values(SENTENCES)) if (text !== OLD) assert.doesNotMatch(text, /reload/i, "the picture is lost by it");
  assert.equal(new RegisterError("limit").text, "You've reached your limit of sub-fiefs. Remove one before you add another.");
  assert.equal(new RegisterError("limit", { limits: { ...limits, fiefs: 1 } }).text, "You've reached your limit of 1 sub-fief. Remove one before you add another.");
});

test("sentences: the filters and the panel stand side by side, and give one advice for a refused sign-in and for a session that has ended (#503)", () => {
  const advice = (text) => text.slice(text.indexOf(". ") + 2);
  for (const [note, code] of [["refused", "sign-in"], ["ended", "session"]]) assert.equal(advice(FIEF_NOTES[note]), advice(new RegisterError(code).text), note);
});

test("sentences: a name that is refused says why; a wait is said in words and is never shorter than asked", () => {
  const name = (why) => new RegisterError("name", { why }).text;
  assert.equal(name("short"), "This base name is too short. Use at least 2 characters.");
  assert.equal(name("long"), "This base name is too long. Use 40 characters or fewer.");
  assert.equal(name("characters"), "A base name can only contain letters, digits, spaces and ' - . , & ! ( ). Remove any other characters.");
  assert.equal(name("letters"), "This base name has no letters or digits. Add at least one.");
  for (const why of [undefined, "constructor", 5, { toString: 1 }, ["short"]]) assert.equal(name(why), SENTENCES.name);
  for (const [seconds, words] of [[1, "1 second"], [59, "59 seconds"], [60, "1 minute"], [61, "2 minutes"], [600, "10 minutes"], [3600, "60 minutes"], [3601, "a few minutes"], [0, "a few minutes"], [-5, "a few minutes"], [1.5, "a few minutes"], ["30", "a few minutes"]]) {
    assert.equal(new RegisterError("busy", { retryAfter: seconds }).text, `Too many people are saving sub-fiefs right now. Try again in ${words}.`, String(seconds));
  }
});

test("sentences: when the member's own list cannot be read, nothing is said of saving", async () => {
  for (const [how, when] of [["page", "a few minutes"], [{ error: "storage" }, "a few minutes"], [{ error: "busy", retryAfter: 30 }, "30 seconds"]]) {
    const { service, register } = pair();
    await register.mine();
    service.fail("mine", how);
    assert.equal((await fails(register.mine())).text, `Your sub-fiefs can't be loaded right now. Try again in ${when}.`);
    const first = pair();
    first.service.fail("session", how);
    assert.equal((await fails(first.register.mine())).text, `Sub-fiefs can't be saved or loaded right now. Try again in ${when}.`, "the sign-in comes before both");
  }
});

test("sentences: each refusal of the service reaches the member as its own sentence", async () => {
  for (const code of SAID.filter((c) => c !== "session" && c !== "sign-in")) {
    const { service, register } = pair();
    await register.mine();
    service.fail("claim", { error: code });
    const error = await fails(register.claim(claimOf("0".repeat(32))));
    assert.deepEqual([error.code, error.text, error.perhaps], [code, SENTENCES[code], false]);
  }
});

// ---- the calls ------------------------------------------------------------------------------------------------------------------------

test("the whole way: sign in, picture, claim, a new picture, remove", async () => {
  const { service, register, routes } = pair();
  const mine = await register.mine();
  assert.deepEqual(mine.characters, [{ name: "Example Pilot", label: "Example Pilot", slot: 0, found: true }, { name: "Example Smith", label: "Example Smith", slot: 1, found: false }]);
  assert.deepEqual([mine.member.name, mine.list, mine.fiefs, mine.limits.fiefs, mine.maps.map((m) => [m.map, m.sietch])], ["example-one", 2, [], 30, [["HaggaBasin", "Sietch Example"], ["PolarCap", null]]]);
  const sent = [];
  const { draft, picture } = await register.picture(file(), { onProgress: (share) => sent.push(share) });
  assert.match(draft, /^[0-9a-f]{32}$/);
  assert.deepEqual([picture.type, picture.size, sent], ["image/webp", FAKE_PICTURE.length, [0.5, 1]]);
  const { fief, published } = await register.claim(claimOf(draft, { name: "  Example   Hold ", x: -95000.4, y: -70000.6 }));
  assert.deepEqual({ ...fief, id: "", picture: "" }, { id: "", map: "HaggaBasin", sietch: "Sietch Example", name: "Example Hold", member: "example-one", character: "Example Pilot", x: -95000, y: -70001, picture: "" });
  assert.equal(published, true);
  assert.deepEqual((await register.mine()).fiefs, [fief]);
  const second = await register.replace({ id: fief.id, draft: (await register.picture(file())).draft });
  assert.deepEqual([second.fief.id, second.fief.picture === fief.picture], [fief.id, false]);
  assert.deepEqual(await register.relinquish(fief.id), { removed: fief.id, published: true });
  const gone = await fails(register.relinquish(fief.id));
  assert.deepEqual([gone.code, gone.text], ["fief", SENTENCES.fief], "it is not said to be removed: the caller reads the list again");
  assert.deepEqual(service.list().fiefs, []);
  assert.equal(routes().filter((r) => r === "session").length, 1);
});

test("saved but not in the list yet is said", async () => {
  const { service, register } = pair();
  service.holdList();
  const { draft } = await register.picture(file());
  assert.equal((await register.claim(claimOf(draft))).published, false);
});

// ---- a picture that is approved first (#509) -------------------------------------------------------------------------------------------

const WAITS = `${"a".repeat(32)}.webp`;
test("approved first: the member reads that their picture waits, then that it is approved, or not; nobody else does", async () => {
  const { service, register } = pair({ approval: true });
  const { draft } = await register.picture(file());
  const { fief } = await register.claim(claimOf(draft));
  assert.match(fief.waiting, /^[0-9a-f]{32}\.webp$/);
  assert.equal(fief.picture, undefined);
  const mine = await register.mine();
  assert.deepEqual([mine.approval, mine.fiefs[0].waiting], [true, fief.waiting]);
  assert.deepEqual(service.list().fiefs.map((f) => [f.id, f.picture, "waiting" in f, "refused" in f]), [[fief.id, undefined, false, false]]);
  service.decide(fief.id, true);
  const [approved] = (await register.mine()).fiefs;
  assert.deepEqual([approved.picture, approved.waiting, approved.refused], [fief.waiting, undefined, undefined], "the same name");
  const next = await register.picture(file());
  const again = { id: fief.id, draft: next.draft };
  const replaced = (await register.replace(again)).fief;
  assert.equal(replaced.picture, fief.waiting, "the approved one stays");
  assert.notEqual(replaced.waiting, fief.waiting);
  service.decide(fief.id, false);
  const refused = (await register.replace(again)).fief;
  assert.deepEqual([refused.picture, refused.waiting, refused.refused], [fief.waiting, undefined, true], "the same draft again: as it is now");
  assert.equal("refused" in service.list().fiefs[0], false);
});

test("approved first: a waiting picture is given to its owner and to an approver, and to nobody else", async () => {
  const service = createFakeRegister({ approval: true, approvers: ["three"], members: { one: { name: "example-one", characters: [] }, two: { name: "example-two", characters: [] }, three: { name: "example-three", characters: [] } } });
  service.add("one", { ...CAMP, picture: undefined, waiting: WAITS });
  const sessions = {}; // one sign-in each: more than ten in a minute are too many
  const ask = async (who, route, body) => {
    const exchange = (method, path, headers, json) => service.exchange({ method, path: `/api/fief-register/${path}`, headers: { "content-type": "application/json", origin: "http://127.0.0.1", "content-length": String(json?.length ?? 0), ...headers }, body: json });
    sessions[who] ??= JSON.parse(Buffer.from((await exchange("POST", "session", {}, JSON.stringify({ token: service.token(who) }))).body).toString()).session;
    const got = await exchange(body ? "POST" : "GET", route, { authorization: `Bearer ${sessions[who]}` }, body && JSON.stringify(body));
    return [got.status, route.startsWith("picture/") && got.status === 200 ? null : JSON.parse(Buffer.from(got.body).toString())];
  };
  const picture = `picture/${"a".repeat(32)}`;
  assert.equal((await ask("one", picture))[0], 200);
  assert.deepEqual(await ask("two", picture), [404, { error: "picture" }]);
  assert.equal((await ask("three", picture))[0], 200);
  assert.deepEqual(await ask("two", "waiting"), [403, { error: "approver" }]);
  assert.deepEqual(await ask("two", "decide", { picture: WAITS, approve: true }), [403, { error: "approver" }]);
  assert.equal((await ask("three", "mine"))[1].toCheck, 1);
  assert.equal("toCheck" in (await ask("one", "mine"))[1], false);
  const [, { total, pictures }] = await ask("three", "waiting");
  assert.deepEqual([total, pictures.map((p) => [p.picture, p.id, p.name, p.member])], [1, [[WAITS, "a1", "Example Camp", "example-one"]]]);
  assert.deepEqual(await ask("three", "decide", { picture: WAITS, approve: true }), [200, { toCheck: 0 }]);
  assert.deepEqual(await ask("three", "decide", { picture: WAITS, approve: true }), [404, { error: "picture" }], "decided once");
  assert.equal((await ask("two", picture))[0], 200);
});

test("approved first: what is said of a picture is checked, and a service that says nothing of it has no approval", () => {
  const mine = (fief, more = {}) => readMine({ member: { name: "example-one", key: "ab".repeat(16) }, characters: [], maps: [], limits: { fiefs: 30, pictureBytes: 1000 }, list: 2, fiefs: [{ id: "a1", map: "HaggaBasin", name: "Example Camp", x: 1, y: 2, ...fief }], ...more }, KEYS);
  assert.equal(mine({}).approval, false);
  assert.equal(mine({}, { approval: true }).approval, true);
  for (const approval of [null, 1, "true"]) assert.equal(mine({}, { approval }), null, `approval ${approval}`);
  for (const waiting of [null, 5, "", "a.webp", "../x.webp", `${"a".repeat(32)}.png`]) assert.equal(mine({ waiting }), null, `waiting ${waiting}`);
  for (const refused of [null, 1, "true"]) assert.equal(mine({ refused }), null, `refused ${refused}`);
  assert.equal(mine({ waiting: WAITS }).fiefs[0].waiting, WAITS);
  assert.equal(mine({ refused: true }).fiefs[0].refused, true);
  assert.equal("refused" in mine({ waiting: WAITS, refused: true }).fiefs[0], false, "never both");
  assert.equal("toCheck" in mine({}), false, "only who may approve has it");
  for (const toCheck of [0, 3]) assert.equal(mine({}, { toCheck }).toCheck, toCheck);
  for (const toCheck of [null, -1, 1.5, "3", true]) assert.equal(mine({}, { toCheck }), null, `toCheck ${toCheck}`);
});

const waits = (more = {}) => ({ picture: WAITS, id: "a1", name: "Example Camp", member: "example-two", character: "Example Trader", map: "HaggaBasin", since: 1000, ...more });
test("pictures to check: what the service says of them is checked, and a member or a character that is not known may be left out", () => {
  assert.deepEqual(readWaiting({ total: 0, pictures: [] }), { total: 0, pictures: [] });
  assert.deepEqual(readWaiting({ total: 30, pictures: [waits({ name: " Example\u202e Camp " })] }), { total: 30, pictures: [{ picture: WAITS, name: "Example Camp", member: "example-two", character: "Example Trader", map: "HaggaBasin", since: 1000 }] });
  const { member, character, ...bare } = waits();
  const [one] = readWaiting({ total: 1, pictures: [bare] }).pictures;
  assert.deepEqual([one.member, one.character], ["", ""]);
  for (const bad of [null, [], {}, { total: 1 }, { total: -1, pictures: [] }, { total: 0, pictures: [waits()] }, { total: 2, pictures: [] }, { total: 1, pictures: {} },
    ...[{ picture: "../x.webp" }, { picture: undefined }, { name: 5 }, { name: "" }, { member: 5 }, { character: null }, { map: undefined }, { since: "1000" }, { since: undefined }].map((more) => ({ total: 1, pictures: [waits(more)] }))]) {
    assert.equal(readWaiting(bad), null, JSON.stringify(bad));
  }
});

test("pictures to check: who may approve reads what waits and decides, by the name of the picture", async () => {
  const { service, register } = pair({ approval: true, approvers: ["one"] });
  service.add("two", { ...CAMP, picture: undefined, waiting: WAITS });
  service.add("two", { ...CAMP, id: "a2", picture: undefined, waiting: `${"b".repeat(32)}.webp` });
  assert.equal((await register.mine()).toCheck, 2);
  const { total, pictures } = await register.waiting();
  assert.deepEqual([total, pictures.map((p) => p.picture)], [2, [WAITS, `${"b".repeat(32)}.webp`]]);
  assert.deepEqual(await register.decide({ picture: WAITS, approve: true }), { toCheck: 1 });
  assert.equal((await fails(register.decide({ picture: WAITS, approve: false }))).code, "picture");
  assert.equal(service.list().fiefs[0].picture, WAITS, "and it stays approved");
  service.approvers.delete("one");
  for (const call of [register.waiting(), register.decide({ picture: pictures[1].picture, approve: true })]) {
    const error = await fails(call);
    assert.deepEqual([error.code, error.perhaps], ["approver", false]);
  }
  assert.equal("toCheck" in (await register.mine()), false, "and nothing else is refused");
});

test("pictures to check: what went wrong is said of the pictures, not of sub-fiefs, and a lost answer leaves the decision open", async () => {
  const { service, register } = pair({ approval: true, approvers: ["one"] });
  service.add("two", { ...CAMP, picture: undefined, waiting: WAITS });
  await register.mine();
  const text = async (route, how, call) => { service.fail(route, how); const { text: words, perhaps } = await fails(call()); return [words, perhaps]; };
  const decide = () => register.decide({ picture: WAITS, approve: true });
  assert.deepEqual(await text("waiting", { error: "storage" }, () => register.waiting()), ["The pictures to check can't be loaded right now. Try again in a few minutes.", false]);
  assert.deepEqual(await text("picture", { error: "busy", retryAfter: 30 }, () => register.image(WAITS)), ["This picture can't be loaded right now. Try again in 30 seconds.", false]);
  assert.deepEqual(await text("decide", { error: "storage" }, decide), ["Your decision can't be saved right now. Try again in a few minutes.", false]);
  assert.deepEqual(await text("decide", { error: "too-many", retryAfter: 90 }, decide), ["Too many requests right now. Try again in 2 minutes.", false]);
  const [words, perhaps] = await text("decide", "lost", decide);
  assert.equal(perhaps, true);
  assert.match(words, /Your decision may already be saved, so check before you decide again\.$/);
  assert.equal(service.calls.filter((c) => c.route === "decide").length, 1, "a decision is never sent twice by itself");
});

test("calls made at the same time sign in once", async () => {
  const { register, routes } = pair();
  await Promise.all([register.mine(), register.mine(), register.picture(file())]);
  assert.equal(routes().filter((r) => r === "session").length, 1);
});

test("a picture over the limit is not sent, and an upload can be cancelled before and while it runs", async () => {
  const { register, routes } = pair();
  await register.mine();
  const big = { size: 20 * 1024 * 1024 + 1 };
  assert.equal((await fails(register.picture(big))).code, "too-large");
  const stop = new AbortController();
  assert.equal((await fails(register.picture(file(), { signal: stop.signal, onProgress: () => stop.abort() }))).code, "cancelled");
  assert.equal((await fails(register.picture(file(), { signal: stop.signal }))).code, "cancelled");
  assert.ok(!routes().includes("pictures"));
  const late = new AbortController();
  const service = createFakeRegister();
  class XHR extends service.XHR { set onload(f) { this.loaded = f; } get onload() { return () => { this.loaded(); late.abort(); }; } } // cancelled while the answer is being read
  const other = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl: service.fetchImpl, XHR, isOnline: () => true });
  assert.equal((await fails(other.picture(file(), { signal: late.signal }))).code, "cancelled");
});

// ---- what goes wrong ------------------------------------------------------------------------------------------------------------------

test("a session that ended in the middle is renewed once, and the call is made once more", async () => {
  const { service, register, routes } = pair({ tokens: 2 });
  const { draft } = await register.picture(file());
  service.endSessions();
  await register.claim(claimOf(draft));
  assert.deepEqual(routes(), ["session", "pictures", "claim", "session", "claim"]);
  assert.equal(service.list().fiefs.length, 1);
  service.endSessions();
  const error = await fails(register.mine());
  assert.deepEqual([error.code, error.text], ["session", SENTENCES.session], "there is no other token: they were signed in, so it says that this ended");
  assert.equal((await fails(register.mine())).code, "session");
});

test("a session that is refused again after it was renewed is not tried a third time; an upload is renewed too", async () => {
  const { service, register, routes } = pair({ tokens: 5 });
  service.fail("mine", { error: "session" }, 9);
  await register.mine();
  assert.equal((await fails(register.mine())).code, "session");
  assert.deepEqual(routes(), ["session", "session"]);
  await register.picture(file());
  service.endSessions();
  assert.match((await register.picture(file())).draft, /^[0-9a-f]{32}$/);
  assert.deepEqual(routes().slice(2), ["session", "pictures", "pictures", "session", "pictures"]);
});

// A page where first one member and then another is signed in, and the first one's sub-fief.
async function change(options) {
  const service = createFakeRegister(options);
  const left = [service.token("one"), service.token("two")];
  const heard = [];
  const register = createRegister({ signIn: async () => left.shift() ?? null, maps: () => KEYS, fetchImpl: service.fetchImpl, XHR: service.XHR, isOnline: () => true, onMine: (fiefs, _, another) => heard.push([fiefs.length, another]) });
  const { fief } = await register.claim(claimOf((await register.picture(file())).draft));
  service.endSessions();
  service.calls.length = 0;
  return { service, register, fief, heard, routes: () => service.calls.map((c) => c.route) };
}

test("another member: whichever call signs in says so once and does nothing, the next ones are the new member's", async () => {
  const ask = {
    mine: (r) => r.mine(), picture: (r) => r.picture(file()), claim: (r) => r.claim(claimOf("0".repeat(32))),
    replace: (r, id) => r.replace({ id, draft: "0".repeat(32) }), relinquish: (r, id) => r.relinquish(id)
  };
  for (const [what, call] of Object.entries(ask)) {
    const { service, register, fief, routes } = await change();
    const error = await fails(call(register, fief.id));
    assert.deepEqual([error.code, error.text, error.perhaps], ["other-member", SENTENCES["other-member"], false], what);
    assert.deepEqual(routes(), [what === "picture" ? "pictures" : what, "session"], what);
    assert.equal((await register.mine()).member.name, "example-two");
    assert.deepEqual(service.list().fiefs, [fief], `${what}: the first member's sub-fief is as it was`);
  }
});

test("another member: a removal is never said to be done when it was not (the list was renewed as somebody else)", async () => {
  const { service, register, fief, heard } = await change();
  assert.equal((await fails(register.mine())).code, "other-member");
  assert.deepEqual(heard, [[0, false], [0, true]]);
  assert.equal((await fails(register.relinquish(fief.id))).code, "fief");
  assert.deepEqual(service.list().fiefs, [fief]);
});

test("another member: nor when the renewal failed first and the next press signed in as somebody else", async () => {
  const { service, register, fief } = await change();
  service.fail("session", "offline");
  assert.equal((await fails(register.relinquish(fief.id))).code, "down");
  assert.equal((await fails(register.relinquish(fief.id))).code, "other-member");
  assert.equal((await fails(register.relinquish(fief.id))).code, "fief");
  assert.deepEqual(service.list().fiefs, [fief]);
});

test("another member: a call that was refused while the other one signed in is not made for them either", async () => {
  const service = createFakeRegister();
  const left = [service.token("one"), service.token("two")];
  let release = null;
  const fetchImpl = async (path, o) => { const r = await service.fetchImpl(path, o); if (release === null && /relinquish/.test(path)) await new Promise((ok) => { release = ok; }); return r; };
  const register = createRegister({ signIn: async () => left.shift() ?? null, maps: () => KEYS, fetchImpl, XHR: service.XHR, isOnline: () => true });
  await register.mine();
  service.endSessions();
  const waiting = fails(register.relinquish("1"));
  assert.equal((await fails(register.mine())).code, "other-member");
  release();
  assert.equal((await waiting).code, "other-member");
  assert.equal(service.calls.filter((c) => c.route === "relinquish").length, 1);
});

test("members are told apart by their key, not by the name that is shown", async () => {
  const characters = [{ name: "Example Pilot", slot: 0, found: true }];
  const { register } = await change({ members: { one: { name: "example", characters }, two: { name: "exam\u200bple", characters } } });
  assert.equal((await fails(register.mine())).code, "other-member");
  const service = createFakeRegister(); // the same member under a new name
  const left = [service.token(), service.token()];
  let name = "example-one";
  const fetchImpl = async (path, o) => { const r = await service.fetchImpl(path, o); if (!r.ok) return r; const body = await r.json(); body.member.name = name; return new Response(JSON.stringify(body)); };
  const same = createRegister({ signIn: async () => left.shift() ?? null, maps: () => KEYS, fetchImpl, XHR: service.XHR, isOnline: () => true });
  await same.mine();
  service.endSessions();
  name = "example-renamed";
  assert.deepEqual((await same.mine()).member, { name: "example-renamed" }, "and the key is not handed on");
});

test("an answer about another sub-fief or another map is not taken for the one that was asked for", async () => {
  const { service, register } = pair();
  const { draft } = await register.picture(file());
  const { fief } = await register.claim(claimOf(draft));
  service.fail("replace", { status: 200, body: { fief: { ...fief, id: "other" }, published: true } });
  const replaced = await fails(register.replace({ id: fief.id, draft: "0".repeat(32) }));
  service.fail("claim", { status: 201, body: { fief: { ...fief, map: "PolarCap" }, published: true } });
  const claimed = await fails(register.claim(claimOf("0".repeat(32))));
  assert.deepEqual([replaced.code, replaced.perhaps, claimed.code, claimed.perhaps], ["answer", true, "answer", true]);
});

test("the member's own list is handed on with the time it was asked for", async () => {
  const { service } = pair();
  const heard = [];
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl: service.fetchImpl, XHR: service.XHR, isOnline: () => true, now: () => 5000, onMine: (...a) => heard.push(a) });
  await register.mine();
  const { fief } = await register.claim(claimOf((await register.picture(file())).draft));
  await register.mine();
  assert.deepEqual(heard, [[[], 5000, false], [[fief], 5000, false]]);
});

test("a sign-in before the page knows its maps does not use up the token", async () => {
  const service = createFakeRegister();
  let keys = [];
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => keys, fetchImpl: service.fetchImpl, isOnline: () => true });
  assert.equal((await fails(register.mine())).code, "down");
  assert.deepEqual(service.calls, []);
  keys = KEYS;
  assert.equal((await register.mine()).member.name, "example-one");
});

test("every call goes under the page's path prefix", async () => {
  const service = createFakeRegister();
  const asked = [];
  class XHR extends service.XHR { open(method, path) { asked.push(path); super.open(method, path); } }
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, isOnline: () => true, XHR, fetchImpl: (path, o) => { asked.push(path); return service.fetchImpl(path, o); } });
  setBase("/atlas");
  try {
    await register.mine();
    await register.mine();
    const { fief } = await register.claim(claimOf((await register.picture(file())).draft));
    await register.replace({ id: fief.id, draft: (await register.picture(file())).draft });
    await register.relinquish(fief.id);
    await register.list();
    await fails(register.image(`${"0".repeat(32)}.webp`));
  } finally { setBase(""); }
  assert.deepEqual(asked, ["session", "mine", "pictures", "claim", "pictures", "replace", "relinquish", "list", `picture/${"0".repeat(32)}`].map((r) => `/atlas/api/fief-register/${r}`));
});

test("not signed in, a refused token, and a sign-in that did not get through", async () => {
  const none = pair({ tokens: 0 });
  assert.equal((await fails(none.register.mine())).code, "no-token");
  assert.deepEqual(none.routes(), []);

  const bad = pair();
  bad.service.fail("session", { error: "sign-in" });
  assert.equal((await fails(bad.register.mine())).code, "sign-in");
  assert.equal((await fails(bad.register.mine())).code, "sign-in", "it is not sent again, and the reason stays the same");
  assert.deepEqual(bad.routes(), []);

  const blocked = pair();
  blocked.service.block("one");
  assert.equal((await fails(blocked.register.mine())).code, "blocked");
  assert.equal((await fails(blocked.register.picture(file()))).code, "blocked");
  assert.deepEqual(blocked.routes(), ["session"]);

  const during = pair(); // a block does not end the session: every call says why it is refused
  await during.register.mine();
  const { draft } = await during.register.picture(file());
  during.service.block("one");
  for (const call of [during.register.mine(), during.register.picture(file()), during.register.claim(claimOf(draft)), during.register.relinquish("0".repeat(16))]) assert.equal((await fails(call)).code, "blocked");
  assert.equal(during.routes().filter((r) => r === "session").length, 1);

  const after = pair({ tokens: 2 }); // an unblock ends the sessions from before, and the page signs in again
  await after.register.mine();
  after.service.block("one");
  assert.equal((await fails(after.register.mine())).code, "blocked");
  after.service.unblock("one");
  assert.equal((await after.register.mine()).member.name, "example-one");
  assert.deepEqual(after.routes(), ["session", "mine", "mine", "session", "mine"]);

  const refused = pair(); // a token that was refused for a block is not used up
  refused.service.block("one");
  const signIn = () => refused.service.fetchImpl("/api/fief-register/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: refused.given[0] }) });
  assert.deepEqual([await (await signIn()).json(), await (await signIn()).json()], [{ error: "blocked" }, { error: "blocked" }]);

  const again = pair({ tokens: 2 });
  again.service.fail("session", { error: "sign-in" });
  await fails(again.register.mine());
  assert.equal((await again.register.mine()).member.name, "example-one", "a new token is used");

  const down = pair();
  down.service.fail("session", "page");
  const error = await fails(down.register.claim(claimOf("0".repeat(32))));
  assert.deepEqual([error.code, error.perhaps, error.text], ["down", false, SENTENCES.down], "the claim was never sent, so nothing is said of it");
  assert.equal((await down.register.mine()).member.name, "example-one", "the same token, which nobody has used, signs in");

  const broken = createRegister({ signIn: async () => { throw new Error("x"); }, maps: () => KEYS, fetchImpl: () => assert.fail("asked"), isOnline: () => true });
  assert.equal((await fails(broken.mine())).code, "down");
});

test("no answer, a page instead of one, and an answer that is not understood", async () => {
  const sentence = {
    claim: "Your sub-fief may already be saved, so check your list before you try again.", replace: "Your new picture may already be saved, so check your list before you try again.",
    relinquish: "Your sub-fief may already have been removed, so check your list before you try again."
  };
  const first = { down: "Something went wrong.", timeout: "The sub-fief service took too long to answer.", answer: "Something went wrong." };
  const call = { claim: (r) => r.claim(claimOf("0".repeat(32))), replace: (r) => r.replace({ id: "1", draft: "0".repeat(32) }), relinquish: (r) => r.relinquish("1") };
  for (const route of Object.keys(call)) {
    for (const [how, code, perhaps] of [
      ["offline", "down", true], ["page", "down", true], ["silent", "timeout", true], [{ status: 200, body: "<html>" }, "down", true], [{ status: 200, body: {} }, "answer", true],
      [{ status: 200, body: null }, "answer", true], [{ status: 500, body: { error: "new-word" } }, "answer", true], [{ status: 400, body: { error: "new-word" } }, "answer", false],
      [{ status: 403, body: "<html>" }, "down", true], [{ status: 401, body: "" }, "down", true], [{ status: 401, body: { error: "new-word" } }, "answer", true], [{ status: 403, body: null }, "answer", true], [{ status: 429, body: "<html>" }, "too-many", false], [{ status: 413, body: "<html>" }, "answer", false], [{ status: 409, body: { error: "constructor" } }, "answer", false]
    ]) {
      const { service, register } = pair({ callMs: how === "silent" ? 30 : undefined });
      await register.mine();
      service.fail(route, how);
      const error = await fails(call[route](register));
      assert.deepEqual([error.code, error.perhaps, error.text], [code, perhaps, perhaps ? `${first[code]} ${sentence[route]}` : SENTENCES[code]], `${route} ${JSON.stringify(how)}`);
    }
  }
});

// #503: a 429 may come from something before the service, and then its body is not in the service's words.
test("a 429 is too many requests, whatever its body is: nothing was done, nobody is signed out, and a number of seconds is said only when one was given", async () => {
  const draft = "0".repeat(32);
  const calls = {
    list: (r) => r.list(), mine: (r) => r.mine(), picture: (r) => r.image(CAMP.picture), pictures: (r) => r.picture(file()),
    claim: (r) => r.claim(claimOf(draft)), replace: (r) => r.replace({ id: "1", draft }), relinquish: (r) => r.relinquish("1")
  };
  const bodies = ["<html>", "", null, [], {}, { success: false }, { error: "new-word" }, { error: "session" }, { error: "blocked" }, { error: { code: 1 } }, { retryAfter: 90 }, { error: "new-word", retryAfter: 3600 }, ...["90", -1, 0, 1.5, 3601, null].map((retryAfter) => ({ retryAfter }))];
  for (const [route, call] of Object.entries(calls)) for (const body of bodies) {
    const { service, register, states } = visit();
    await register.mine();
    service.fail(route, { status: 429, body });
    const error = await fails(call(register));
    const given = { 90: "2 minutes", 3600: "60 minutes" }[typeof body?.retryAfter === "number" ? body.retryAfter : ""];
    assert.deepEqual([error.code, error.perhaps, error.retryAfter, error.text, states], ["too-many", false, given ? body.retryAfter : null, `Too many requests from your network right now. Try again in ${given ?? "a few minutes"}.`, ["in"]], `${route} ${JSON.stringify(body)}`);
  }
  for (const error of ["slow-down", "too-many"]) { // the service's own words stay
    const { service, register } = visit();
    await register.mine();
    service.fail("claim", { error, retryAfter: 7200 });
    const got = await fails(register.claim(claimOf(draft)));
    assert.deepEqual([got.code, got.retryAfter, got.text], [error, 7200, SENTENCES[error]]);
  }
});
test("a 429 for the sign-in itself: the token is not used up, whatever the body is", async () => {
  for (const body of ["<html>", {}, { error: "sign-in" }, { error: "blocked" }]) {
    const { service, register, states } = visit();
    service.fail("session", { status: 429, body });
    assert.equal((await fails(register.list())).code, "too-many");
    assert.equal((await register.list()).list.fiefs.length, 1, JSON.stringify(body));
    assert.deepEqual(states, ["in"]);
  }
});

test("offline: said as such, and only what was sent before may have been done", async () => {
  let online = true;
  const { service, register } = pair({ online: () => online });
  await register.mine();
  online = false;
  service.fail("claim", "offline", 2);
  const before = await fails(register.claim(claimOf("0".repeat(32))));
  assert.deepEqual([before.code, before.text], ["offline", SENTENCES.offline]);
  service.fail("pictures", "offline");
  assert.equal((await fails(register.picture(file()))).code, "offline");
  online = true;
  const register2 = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, isOnline: () => online, fetchImpl: async (path, o) => { if (/claim/.test(path)) { online = false; throw new TypeError("x"); } return service.fetchImpl(path, o); } });
  const during = await fails(register2.claim(claimOf("0".repeat(32))));
  assert.deepEqual([during.code, during.perhaps, during.text], ["offline", true, "You're offline. Your sub-fief may already be saved, so check your list before you try again."]);
});

test("an answer that was lost after the claim was saved: the same call gives the same sub-fief and makes no second one", async () => {
  const { service, register } = pair();
  const { draft } = await register.picture(file());
  service.fail("claim", "lost");
  assert.equal((await fails(register.claim(claimOf(draft)))).perhaps, true);
  const { fief } = await register.claim(claimOf(draft));
  assert.deepEqual(service.list().fiefs, [fief]);

  const next = await register.picture(file());
  service.fail("replace", "lost");
  await fails(register.replace({ id: fief.id, draft: next.draft }));
  const changed = await register.replace({ id: fief.id, draft: next.draft });
  assert.deepEqual(service.list().fiefs, [changed.fief]);

  service.fail("relinquish", "lost");
  await fails(register.relinquish(fief.id));
  assert.equal((await fails(register.relinquish(fief.id))).code, "fief");
  assert.deepEqual((await register.mine()).fiefs, []);
});

test("the same claim after its sub-fief was removed: the picture is gone with it", async () => {
  const { register } = pair();
  const { draft } = await register.picture(file());
  const { fief } = await register.claim(claimOf(draft));
  await register.relinquish(fief.id);
  assert.equal((await fails(register.claim(claimOf(draft)))).code, "draft");
});

test("upload: a page, no answer, a slow one, a refusal and a picture that is not one", async () => {
  for (const [how, code] of [["page", "down"], ["offline", "down"], ["lost", "down"], ["silent", "upload-slow"], [{ error: "upload-slow" }, "upload-slow"], [{ error: "picture-damaged" }, "picture-damaged"], [{ error: "busy", retryAfter: 5 }, "busy"], [{ status: 413, body: "<html>" }, "too-large"], [{ status: 201, body: "{}" }, "answer"]]) {
    const { service, register } = pair({ uploadMs: 200 });
    service.fail("pictures", how);
    const error = await fails(register.picture(file()));
    assert.equal(error.code, code, JSON.stringify(how));
    assert.equal(error.perhaps, false);
  }
  const { register } = pair();
  assert.equal((await fails(register.picture(file(Buffer.from("not a picture"))))).code, "picture-type");
});

test("upload: busy is about pictures there, as it may be the member's own in another tab; an answer before all is sent ends it", async () => {
  const { service, register } = pair();
  service.fail("pictures", { error: "busy", retryAfter: 5 });
  assert.equal((await fails(register.picture(file()))).text, "Another picture is being uploaded right now, maybe by you in another tab. Try again in 5 seconds.");
  const seen = [];
  class Early extends service.XHR {
    send() {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 });
      Object.assign(this, { status: 503, response: new Blob([JSON.stringify({ error: "storage" })]) });
      this.onload();
    }
  }
  const early = createRegister({ signIn: async () => service.token(), maps: () => KEYS, fetchImpl: service.fetchImpl, XHR: Early });
  assert.equal((await fails(early.picture(file(), { onProgress: (share) => seen.push(share) }))).code, "storage");
  assert.deepEqual(seen, [0.25]);
});
test("upload: the page waits longer than the service may take, a minute to arrive and about 20 seconds after that", () => {
  assert.ok(UPLOAD_MS >= 95_000);
});

// ---- the answers ----------------------------------------------------------------------------------------------------------------------

test("what is the member's is checked whole", () => {
  const good = () => structuredClone({
    member: { name: "example-one", key: "ab".repeat(16) }, characters: [{ name: "Example Pilot", slot: 0, found: true }], maps: [{ map: "HaggaBasin", sietch: null, bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 } }],
    limits: { fiefs: 30, pictureBytes: 1000 }, fiefs: [{ id: "1", map: "HaggaBasin", name: "Example Hold", x: 1, y: 2 }], list: 1
  });
  const wrong = (change) => { const m = good(); change(m); return readMine(m, KEYS); };
  assert.ok(wrong(() => {}));
  for (const raw of [null, undefined, [], "x", {}]) assert.equal(readMine(raw, KEYS), null);
  for (const list of [undefined, null, 0, 3, "1", true]) assert.equal(wrong((m) => { m.list = list; }), null, `list ${list}`);
  for (const [what, change] of Object.entries({
    member: (m) => { delete m.member; }, "member name": (m) => { m.member.name = ""; }, "no key": (m) => { delete m.member.key; }, "a key of another shape": (m) => { m.member.key = "x"; }, characters: (m) => { m.characters = {}; }, "character name": (m) => { m.characters[0].name = 5; }, found: (m) => { m.characters[0].found = "yes"; },
    "too many": (m) => { m.characters = Array(101).fill(m.characters[0]); }, maps: (m) => { delete m.maps; }, sietch: (m) => { m.maps[0].sietch = "\u200b"; }, "no sietch": (m) => { delete m.maps[0].sietch; },
    bounds: (m) => { m.maps[0].bounds.maxX = -1; }, "bounds text": (m) => { m.maps[0].bounds.minY = "0"; }, limits: (m) => { m.limits.fiefs = 0; }, "picture limit": (m) => { m.limits.pictureBytes = null; },
    fiefs: (m) => { m.fiefs = null; }, "a fief": (m) => { m.fiefs[0].x = null; }, "a null": (m) => { m.fiefs[0].character = null; }
  })) assert.equal(wrong(change), null, what);
  const kept = wrong((m) => { m.extra = 1; m.member.name = "a\u202eb"; m.characters[0].name = "Example\u200b Pilot"; m.maps.push({ ...m.maps[0], map: "Elsewhere" }); });
  assert.deepEqual(Object.keys(kept).sort(), ["approval", "characters", "fiefs", "limits", "list", "maps", "member"]);
  assert.equal(kept.member.name, "ab");
  assert.deepEqual([kept.characters[0].name, kept.characters[0].label], ["Example\u200b Pilot", "Example Pilot"], "the service hears the name as it gave it");
  assert.deepEqual(kept.maps.map((m) => m.map), ["HaggaBasin"], "a map this page does not have is not offered");
});

test("a sign-in answer with a fault in it is not used", async () => {
  for (const change of [{ session: undefined }, { session: "a\r\nb" }, { session: 5 }, { list: undefined }, ...[undefined, 0, -1, 1.5, "7200"].map((expiresIn) => ({ expiresIn }))]) {
    const service = createFakeRegister();
    const fetchImpl = async (path, o) => { const r = await service.fetchImpl(path, o); return new Response(JSON.stringify({ ...await r.json(), ...change })); };
    const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl, isOnline: () => true });
    assert.equal((await fails(register.mine())).code, "answer", JSON.stringify(change));
    assert.equal((await fails(register.mine())).code, "sign-in", "the token may be used up, so another sign-in is needed");
  }
  const service = createFakeRegister();
  const fetchImpl = async (path, o) => { const body = await (await service.fetchImpl(path, o)).json(); delete body.expiresAt; return new Response(JSON.stringify(body)); };
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl, isOnline: () => true });
  assert.equal((await register.mine()).member.name, "example-one", "a time of day is not needed: a page's clock may be wrong, so it counts the seconds from the answer on");
});

// ---- only who is signed in (#501) -----------------------------------------------------------------------------------------------------

const CAMP = { id: "a1", map: "HaggaBasin", name: "Example Camp", x: 1, y: 2, picture: `${"a".repeat(32)}.webp` };
// A page whose site brings it a token now and then. `states` is what it heard of who is signed in.
function visit(options = {}) {
  let time = 1_000_000;
  const service = createFakeRegister({ now: () => time, ...options });
  service.add("two", CAMP);
  const states = [];
  const heard = [];
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, now: () => time, fetchImpl: service.fetchImpl, XHR: service.XHR, isOnline: () => true, onState: (code) => states.push(code), onMine: (fiefs, _, another) => heard.push(another) });
  return { service, register, states, heard, pass: (ms) => { time += ms; }, routes: () => service.calls.map((c) => c.route) };
}
const MINUTE = 60_000;

test("the list: for who is signed in, also without a character; asked for again it is sent only when it has changed", async () => {
  for (const version of [1, 2]) {
    const { service, register, routes } = visit({ list: version, members: { one: { name: "example-one", characters: [] }, two: { name: "example-two", characters: [] } } });
    const { list, etag } = await register.list();
    assert.deepEqual([list.v, list.fiefs.map((f) => [f.id, f.name, f.member, f.picture])], [version, [["a1", "Example Camp", "example-two", CAMP.picture]]]);
    assert.match(etag, /^W\/"/, "a proxy that packs the answer makes it a weak one");
    assert.deepEqual(await register.list(etag), { notModified: true });
    assert.equal(service.calls.at(-1).headers["if-none-match"], etag);
    service.change("a1", { name: "Example Tower" });
    assert.equal((await register.list(etag)).list.fiefs[0].name, "Example Tower");
    assert.deepEqual(routes(), ["session", "list", "list", "list"]);
  }
});

test("the list: one that is not understood is a fault, and not an empty one", async () => {
  const { service, register } = visit();
  for (const body of [{ v: 3, fiefs: [] }, { v: 2 }, [], "<html>"]) {
    service.fail("list", { status: 200, body });
    assert.equal((await fails(register.list())).code, typeof body === "string" ? "down" : "answer", JSON.stringify(body));
  }
});

test("a picture: fetched with the session and never by its address alone, and it is checked", async () => {
  const { service, register } = visit();
  const picture = await register.image(CAMP.picture);
  assert.deepEqual([picture.type, picture.size], ["image/webp", FAKE_PICTURE.length]);
  assert.match(service.calls.at(-1).headers.authorization, /^Bearer /);
  assert.equal((await fails(register.image(`${"b".repeat(32)}.webp`))).code, "picture", "only one that the list has now");
  for (const body of ["<html>", "RIFF0000WEBM", `RIFF0000WEBP${" ".repeat(1024 * 1024)}`]) {
    service.fail("picture", { status: 200, body });
    assert.equal((await fails(register.image(CAMP.picture))).code, "answer", body.slice(0, 12));
  }
  const stop = new AbortController();
  service.fail("picture", "silent");
  const waiting = fails(register.image(CAMP.picture, { signal: stop.signal }));
  await new Promise((done) => { setTimeout(done, 5); });
  stop.abort();
  assert.equal((await waiting).code, "cancelled");
  assert.equal((await fails(register.image(CAMP.picture, { signal: stop.signal }))).code, "cancelled");
});

test("a new token: dropped while the session has more than 35 minutes left, used when it has not", async () => {
  assert.equal(SPARE_MS, 35 * MINUTE);
  const { service, register, states, routes, pass } = visit();
  await register.mine();
  const first = service.calls.length;
  for (const wait of [0, 30, 30, 24]) { pass(wait * MINUTE); await register.renew(service.token()); } // 84 minutes: 36 are left
  assert.equal(service.calls.length, first, "nothing was asked");
  pass(MINUTE);
  await register.renew(service.token());
  assert.deepEqual([routes().slice(first), states], [["session"], ["in", "in"]], "and the page is told nothing of an end");
  pass(119 * MINUTE);
  await register.list();
  assert.equal(states.length, 2, "the new session has its own two hours");
});

test("a new token: without a valid session it is used at once: signed out, over, refused, unblocked", async () => {
  const signedOut = createFakeRegister();
  const states = [];
  const register = createRegister({ signIn: signInWith(null), maps: () => KEYS, fetchImpl: signedOut.fetchImpl, isOnline: () => true, onState: (code) => states.push(code) });
  assert.equal((await fails(register.list())).code, "no-token");
  assert.equal(register.can(), false);
  await register.renew(signedOut.token());
  assert.deepEqual(states, ["in"]);

  const over = visit();
  await over.register.mine();
  over.service.endSessions();
  assert.equal((await fails(over.register.list())).code, "session");
  await over.register.renew(over.service.token());
  assert.deepEqual([over.states, (await over.register.list()).list.fiefs.length], [["in", "session", "in"], 1]);

  const refused = visit();
  refused.service.fail("session", { error: "sign-in" });
  assert.equal((await fails(refused.register.list())).code, "sign-in");
  await refused.register.renew(refused.service.token());
  assert.equal((await refused.register.list()).list.fiefs.length, 1);

  const blocked = visit();
  await blocked.register.mine();
  blocked.service.block("one");
  assert.equal((await fails(blocked.register.list())).code, "blocked");
  assert.equal((await fails(blocked.register.renew(blocked.service.token()))).code, "blocked", "it is used at once, and refused");
  blocked.service.unblock("one");
  assert.equal((await fails(blocked.register.list())).code, "session", "what the service says now, not what it said then");
  await blocked.register.renew(blocked.service.token());
  assert.equal((await blocked.register.list()).list.fiefs.length, 1);
  assert.deepEqual(blocked.states, ["in", "blocked", "session", "in"], "each said once");
});

// A save is not a read: what shows is taken away by the next read, and the member hears of the save only what is known.
test("a save that is refused for this web address was not done; the sub-fiefs are not taken away by it", async () => {
  const { service, register, states } = visit();
  await register.mine();
  service.fail("claim", { error: "origin" });
  const error = await fails(register.claim(claimOf("0".repeat(32))));
  assert.deepEqual([error.text, error.perhaps, states], [SENTENCES.origin, false, ["in"]]);
});

test("a 401 or a 403 without a reason on a call that reads: said at once, the session is kept to ask again with, and a good answer says that all is well", async () => {
  const bodies = ["<html>", "", null, {}, [], { error: "unknown" }, { error: "origin" }, { error: "constructor" }];
  const reads = { list: (r) => r.list(), mine: (r) => r.mine(), picture: (r) => r.image(CAMP.picture) };
  for (const status of [401, 403]) for (const body of bodies) {
    for (const [route, call] of Object.entries(reads)) {
      const { service, register, states, routes } = visit();
      await register.mine();
      service.fail(route, { status, body });
      const error = await fails(call(register));
      const what = `${route} ${status} ${JSON.stringify(body)}`;
      assert.deepEqual([error.code, error.text, states, register.can()], ["denied", SENTENCES.denied, ["in", "denied"], true], what);
      await call(register);
      assert.deepEqual([states, routes()], [["in", "denied", "in"], ["session", route]], what);
    }
    const { service, register, states } = visit();
    service.fail("session", { status, body });
    assert.equal((await fails(register.list())).code, "denied");
    await register.list();
    assert.deepEqual(states, ["denied", "in"], "the token was not used up");
  }
});

test("a 401 without a reason stops what is being read, and is said once", async () => {
  const { service, states } = visit();
  const fetchImpl = (path, o) => (/picture\//.test(path) ? new Promise((_, no) => { o.signal.addEventListener("abort", () => no(new Error("x"))); }) : service.fetchImpl(path, o));
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl, isOnline: () => true, now: () => 1_000_000, onState: (code) => states.push(code) });
  await register.mine();
  const reading = [fails(register.image(CAMP.picture)), fails(register.image(CAMP.picture))];
  await new Promise((done) => { setTimeout(done, 5); });
  service.fail("list", { status: 401, body: "<html>" });
  await fails(register.list());
  for (const one of reading) assert.equal((await one).code, "denied");
  assert.deepEqual(states, ["in", "denied"]);
});

test("a new token that is refused while a session still runs: nothing is shown until that session has shown that it is good", async () => {
  const { service, register, states, pass } = visit();
  await register.mine();
  pass(100 * MINUTE);
  service.fail("session", { error: "sign-in" });
  await register.renew(service.token());
  assert.deepEqual(states, ["in", "denied"]);
  await register.list();
  assert.deepEqual(states, ["in", "denied", "in"]);
});

test("a new token that does not get through takes nothing from a session that still runs", async () => {
  for (const how of ["offline", { error: "too-many", retryAfter: 10 }]) {
    const { service, register, states, pass } = visit();
    await register.mine();
    pass(100 * MINUTE);
    service.fail("session", how);
    await register.renew(service.token());
    assert.equal((await register.list()).list.fiefs.length, 1, JSON.stringify(how));
    assert.deepEqual(states, ["in"]);
  }
  const { service, register, states, pass } = visit(); // blocked meanwhile: that is said at once
  await register.mine();
  pass(100 * MINUTE);
  service.block("one");
  assert.equal((await fails(register.renew(service.token()))).code, "blocked");
  assert.deepEqual(states, ["in", "blocked"]);
});

test("a new token that comes while the first one signs in waits for that, and is then not needed", async () => {
  const { service, register, routes } = visit();
  const first = register.mine();
  await Promise.all([register.renew(service.token()), first]);
  assert.deepEqual(routes(), ["session"]);
});

test("the time of a session is over: said at once, without asking, and a call in between is stopped", async () => {
  const { service, register, states, pass } = visit();
  await register.mine();
  service.fail("list", "silent");
  const waiting = fails(register.list());
  await new Promise((done) => { setTimeout(done, 5); });
  pass(120 * MINUTE - 1);
  register.check();
  assert.deepEqual(states, ["in"]);
  pass(1);
  const before = service.calls.length;
  register.check();
  assert.deepEqual([states, register.can(), register.valid()], [["in", "over"], false, false]);
  assert.equal((await waiting).code, "session");
  assert.equal((await fails(register.image(CAMP.picture))).code, "session");
  assert.equal(service.calls.length, before, "nothing was asked");
});

test("the time of a session is over by itself, while nobody does anything", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const service = createFakeRegister();
  const states = [];
  const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl: service.fetchImpl, isOnline: () => true, onState: (code) => states.push(code) });
  await register.mine();
  t.mock.timers.tick(120 * MINUTE - 1);
  assert.deepEqual(states, ["in"]);
  t.mock.timers.tick(1);
  assert.deepEqual(states, ["in", "over"]);
});

test("a 401 and a 403 are said the moment they come, and stop what is being read; what is being saved still gets its own answer", async () => {
  for (const [end, code] of [[(s) => s.endSessions(), "session"], [(s) => s.block("one"), "blocked"]]) {
    const { service, states } = visit();
    let release = null;
    const fetchImpl = async (path, o) => { // the picture never comes, and the answer to the claim comes late
      if (/picture\//.test(path)) return new Promise((_, no) => { o.signal.addEventListener("abort", () => no(new Error("x"))); });
      const got = await service.fetchImpl(path, o);
      if (/claim/.test(path)) await new Promise((done) => { release = done; });
      return got;
    };
    const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl, XHR: service.XHR, isOnline: () => true, now: () => 1_000_000, onState: (c) => states.push(c) });
    const { draft } = await register.picture(file());
    const saving = register.claim(claimOf(draft));
    const reading = fails(register.image(CAMP.picture));
    await new Promise((done) => { setTimeout(done, 5); });
    end(service);
    const error = await fails(register.list());
    assert.deepEqual([error.code, states], [code, ["in", code]]);
    assert.equal((await reading).code, code);
    release();
    assert.equal((await saving).fief.name, "Example Hold", "it was saved before, and the member is told");
  }
});

test("another member's token: all of the one before is stopped and gone first, then they are signed in; nothing of the first reaches them", async () => {
  const { service, states, heard } = visit();
  const order = [];
  const silent = [];
  const fetchImpl = (path, o) => (/picture\/|claim|mine/.test(path) ? new Promise((_, no) => { silent.push(path); o.signal.addEventListener("abort", () => no(new Error("x"))); }) : service.fetchImpl(path, o));
  const register = createRegister({ signIn: signInWith(service.token("one")), maps: () => KEYS, fetchImpl, XHR: service.XHR, isOnline: () => true, now: () => time, onState: (c) => { order.push(c); states.push(c); }, onMine: (_, __, another) => { order.push(`mine ${another}`); heard.push(another); } });
  let time = 1_000_000;
  const { draft } = await register.picture(file());
  const calls = [fails(register.claim(claimOf(draft))), fails(register.image(CAMP.picture)), fails(register.mine()), fails(register.list().then(() => register.image(CAMP.picture)))];
  for (let i = 0; i < 1000 && silent.length < 4; i++) await new Promise((done) => { setTimeout(done, 1); });
  assert.equal(silent.length, 4);
  time += 90 * MINUTE;
  await register.renew(service.token("two"));
  assert.deepEqual(order, ["mine false", "in", "other-member", "mine true", "in"]);
  for (const call of calls) assert.deepEqual([(await call).code, (await call).perhaps], ["other-member", false]);
  assert.equal((await register.list()).list.fiefs.length, 1);
});

// ---- the stand-in itself --------------------------------------------------------------------------------------------------------------

test("the stand-in keeps the rules the client is written against", async () => {
  let time = 1_000_000;
  const { service, register } = pair({ now: () => time, list: 1 });
  const refused = async (over) => { const { draft } = await register.picture(file()); time += 60_000; return (await fails(register.claim(claimOf(draft, over)))).text; };
  assert.deepEqual((await register.mine()).maps.map((m) => m.map), ["HaggaBasin"], "version 1 of the list is for one map");
  assert.equal(await refused({ map: "PolarCap" }), SENTENCES.map);
  assert.equal(await refused({ character: "Example Smith" }), SENTENCES.character);
  assert.equal(await refused({ x: 367793 }), SENTENCES.place);
  assert.equal(await refused({ name: "x" }), "This base name is too short. Use at least 2 characters.");
  assert.equal(await refused({ name: "<b>" }), "A base name can only contain letters, digits, spaces and ' - . , & ! ( ). Remove any other characters.");
  assert.equal(await refused({ name: "--" }), "This base name has no letters or digits. Add at least one.");
  const { draft } = await register.picture(file());
  time += 1_800_001;
  assert.equal((await fails(register.claim(claimOf(draft)))).code, "draft");
  for (let i = 0; i < 10; i++) await register.picture(file());
  const slow = await fails(register.picture(file()));
  assert.deepEqual([slow.text, slow.retryAfter], ["Your uploads in the last ten minutes took too long, or there were too many. Try again in 10 minutes.", 600]);
  time += 2 * 3_600_000;
  assert.equal((await fails(register.mine())).code, "session");
  assert.equal(service.answer({ method: "POST", path: "/api/fief-register/claim", headers: { origin: "https://example.org" } }).status, 403);
  assert.equal(service.answer({ method: "GET", path: "/api/fief-register/claim", headers: {} }).status, 405);
  assert.equal(service.answer({ method: "GET", path: "/api/fief-register/other", headers: {} }).status, 404);
});

test("uploads on a slow line: after three minutes of them in ten the next one is refused, and the sentence says why and until when", async () => {
  let time = 1_000_000;
  const { service, register } = pair({ now: () => time });
  await register.mine();
  service.arrival(50_000);
  for (let i = 0; i < 3; i++) { await register.picture(file()); time += 60_000; }
  service.arrival(61_000); // too late, and it counts for its minute
  assert.equal((await fails(register.picture(file()))).code, "upload-slow");
  service.arrival(0);
  const slow = await fails(register.picture(file()));
  assert.deepEqual([slow.code, slow.text], ["slow-down", "Your uploads in the last ten minutes took too long, or there were too many. Try again in 7 minutes."]);
  assert.equal((await register.mine()).member.name, "example-one", "only uploads wait");
  time += slow.retryAfter * 1000;
  assert.match((await register.picture(file())).draft, /^[0-9a-f]{32}$/);
});

test("the stand-in: a token lives ten minutes; the proxy before it takes ten sign-ins a minute and one upload at a time", async () => {
  let time = 1_000_000;
  const old = pair({ now: () => time });
  time += 600_001;
  assert.equal((await fails(old.register.mine())).code, "sign-in");

  const many = pair({ now: () => time });
  for (let i = 0; i < 10; i++) assert.equal((await many.service.fetchImpl("/api/fief-register/session", { method: "POST", headers: { "content-type": "application/json" }, body: '{"token":"x"}' })).status, 401);
  const slow = await fails(many.register.mine());
  assert.deepEqual([slow.code, slow.text], ["too-many", "Too many requests from your network right now. Try again in 10 seconds."]);
  const big = await many.service.fetchImpl("/api/fief-register/claim", { method: "POST", headers: { "content-type": "application/json" }, body: " ".repeat(8193) });
  assert.deepEqual([big.status, await big.json()], [413, { error: "too-large" }]);
  time += 60_001;
  assert.equal((await many.register.mine()).member.name, "example-one", "the token was not used up");

  const { register } = pair();
  await register.mine();
  const [first, second] = await Promise.allSettled([register.picture(file()), register.picture(file())]);
  assert.deepEqual([first.status, second.reason?.code], ["fulfilled", "too-many"]);
  assert.match((await register.picture(file())).draft, /^[0-9a-f]{32}$/);

  const stopped = pair();
  await stopped.register.mine();
  stopped.service.fail("mine", "page", 2); // the service does not run: the proxy's own page is not JSON
  const own = await stopped.service.fetchImpl("/api/fief-register/mine");
  assert.deepEqual([own.status, own.headers.get("content-type")], [502, "text/html"]);
  assert.equal((await fails(stopped.register.mine())).code, "down");
});

test("the stand-in: a picture that does not arrive in a minute; a sub-fief from before, without a character or a picture", async () => {
  const { service, register } = pair();
  service.arrival(60_001);
  assert.equal((await fails(register.picture(file()))).text, SENTENCES["upload-slow"]);
  service.arrival(0);
  service.add("one", { id: "imported-1", map: "HaggaBasin", name: "Example Outpost", x: 1, y: 2 });
  assert.deepEqual((await register.mine()).fiefs, [{ id: "imported-1", map: "HaggaBasin", name: "Example Outpost", member: "example-one", x: 1, y: 2 }]);
  const { fief } = await register.replace({ id: "imported-1", draft: (await register.picture(file())).draft });
  assert.match(fief.picture, /^[0-9a-f]{32}\.webp$/);
});

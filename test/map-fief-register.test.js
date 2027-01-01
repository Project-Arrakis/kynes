// The page's client of a sub-fief register (#479), against a stand-in of the service in memory (scripts/fake-register.js). Here: the token leaves the address at
// once and goes into one request only, every refusal and every failure has its sentence, a session that ended is renewed once, and what may have been done is said.
// browser/fief-register.spec.js runs the same client in the real page. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { setBase } from "../src/map/web/js/base.js";
import { createRegister, readMine, REGISTER_CODES, RegisterError, signInWith, takeToken } from "../src/map/web/js/fiefRegister.js";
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

function windowAt(href) {
  const w = { location: new URL(href), written: [], history: { state: { n: 1 }, replaceState(state, _, to) { w.written.push([state, to]); w.location = new URL(to, w.location); } } };
  return w;
}

test("token: it leaves the address at once, wherever it stands, and the rest of the link stays as it is", () => {
  for (const [hash, rest] of [
    ["#fief-token=a.b-c_d", ""], ["#map=HaggaBasin&x=1&fief-token=a.b-c_d", "#map=HaggaBasin&x=1"], ["#fief-token=a.b-c_d&sel=m%3A1&q=a+b", "#sel=m%3A1&q=a+b"],
    ["#map=HaggaBasin&fief%2Dtoken=a.b-c_d&z=2", "#map=HaggaBasin&z=2"], ["#fief-token=a.b-c_d&z=2&fief-token=second", "#z=2"]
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

test("token: it is given once", async () => {
  const signIn = signInWith("word");
  assert.deepEqual([await signIn(), await signIn()], ["word", null]);
  assert.equal(await signInWith(null)(), null);
});

test("token: the page takes it only when it is marked for a register, and before its own link is read or written", () => {
  const main = read("src/map/web/js/main.js");
  const taken = main.indexOf('document.documentElement.dataset.fiefRegister === "1" ? signInWith(takeToken(window)) : null');
  assert.ok(taken > 0);
  for (const later of ["location.hash", "location.search", "history.replaceState", "createStore({"]) assert.ok(main.indexOf(later) > taken, later);
  assert.ok(!/fief-register/.test(read("src/map/web/index.html")), "the page ships unmarked");
  // the other scripts run before main.js: none of them may look at the link
  for (const f of readdirSync(new URL("../src/map/web/js/", import.meta.url)).filter((n) => n.endsWith(".js") && n !== "main.js" && n !== "fiefRegister.js")) assert.doesNotMatch(read(`src/map/web/js/${f}`), /location\.(hash|href)|\bhistory\.|hashchange/, f);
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
  assert.doesNotMatch(read("src/map/web/js/fiefRegister.js"), /localStorage|sessionStorage|indexedDB|document\.cookie|console\.|innerHTML|postMessage|sendBeacon/);
});

// ---- the sentences --------------------------------------------------------------------------------------------------------------------

const OLD = "This page may be out of date. Reload it and try again.";
const SENTENCES = {
  request: OLD, route: OLD, method: OLD, length: OLD,
  "sign-in": "Your sign-in has expired or wasn't accepted. Reload the page and try again.",
  session: "Your session has ended. Reload the page to sign in again.",
  origin: "Sub-fiefs can't be changed from this web address. Open the map from its usual website and try again.",
  blocked: "You're not allowed to add or change sub-fiefs. If you think this is a mistake, contact an admin.",
  fief: "This sub-fief doesn't exist any more. Reload the page to see your current list.",
  draft: "The picture you uploaded is no longer available. Choose it again.",
  character: "This character can't be used right now. Choose another one, or reload the page and try again.",
  limit: "You've reached your limit of 30 sub-fiefs. Remove one before you add another.",
  full: "The map has no room for more sub-fiefs right now. Tell an admin, or try again later.",
  "too-large": "This picture file is too large. Choose one that is 20 MB or smaller.",
  "picture-type": "This file isn't a picture that can be used. Choose a JPEG, PNG or WebP file.",
  name: "This base name can't be used. Choose another one.",
  map: "Sub-fiefs can't be added to this map. Choose another map and try again.",
  place: "The pin is outside the map. Move it onto the map and try again.",
  "picture-damaged": "This picture is damaged and can't be opened. Choose another one.",
  "picture-size": "This picture has too few or too many pixels. Choose one that is at least 16 by 16 pixels and no more than 40 megapixels.",
  "picture-slow": "This picture took too long to process. Choose a smaller one.",
  "slow-down": "You're doing that too often. Wait a few minutes, then try again.",
  busy: "The sub-fief service is busy right now. Wait a few minutes, then try again.",
  storage: "The sub-fief service can't save anything right now. Try again in a few minutes.",
  "no-token": "You're not signed in. Sign in to this website, then open the map again.",
  "other-member": "You're now signed in as a different member. Check your list, then try again.",
  offline: "You're offline. Check your internet connection, then try again.",
  timeout: "The sub-fief service took too long to answer. Try again in a few minutes.",
  down: "The sub-fief service isn't available right now. Try again in a few minutes.",
  answer: "Something went wrong. Reload the page and try again.",
  cancelled: "The upload was cancelled. Choose a picture to start again."
};

test("sentences: every code of the service has one, with a next step", () => {
  assert.deepEqual([...REGISTER_CODES.refused].sort(), Object.keys(CODES).sort());
  assert.deepEqual([...REGISTER_CODES.name].sort(), [...NAME_FAULTS].sort());
  assert.deepEqual(Object.keys(SENTENCES).sort(), [...REGISTER_CODES.refused, ...REGISTER_CODES.found].sort());
  const limits = { fiefs: 30, pictureBytes: 20 * 1024 * 1024 };
  for (const [code, text] of Object.entries(SENTENCES)) assert.equal(new RegisterError(code, { limits }).text, text, code);
  assert.equal(new RegisterError("limit").text, "You've reached your limit of sub-fiefs. Remove one before you add another.");
  assert.equal(new RegisterError("limit", { limits: { ...limits, fiefs: 1 } }).text, "You've reached your limit of 1 sub-fief. Remove one before you add another.");
});

test("sentences: a name that is refused says why; a wait is said in words and is never shorter than asked", () => {
  const name = (why) => new RegisterError("name", { why }).text;
  assert.equal(name("short"), "This base name is too short. Use at least 2 characters.");
  assert.equal(name("long"), "This base name is too long. Use 40 characters or fewer.");
  assert.equal(name("characters"), "A base name can only contain letters, digits, spaces and ' - . , & ! ( ). Remove any other characters.");
  assert.equal(name("letters"), "This base name has no letters or digits. Add at least one.");
  for (const why of [undefined, "constructor", 5]) assert.equal(name(why), SENTENCES.name);
  for (const [seconds, words] of [[1, "1 second"], [59, "59 seconds"], [60, "1 minute"], [61, "2 minutes"], [600, "10 minutes"], [3600, "60 minutes"], [3601, "a few minutes"], [0, "a few minutes"], [-5, "a few minutes"], [1.5, "a few minutes"], ["30", "a few minutes"]]) {
    assert.equal(new RegisterError("busy", { retryAfter: seconds }).text, `The sub-fief service is busy right now. Wait ${words}, then try again.`, String(seconds));
  }
});

test("sentences: each refusal of the service reaches the member as its own sentence", async () => {
  for (const code of Object.keys(CODES).filter((c) => c !== "session" && c !== "sign-in")) {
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
  assert.deepEqual(await register.relinquish(fief.id), { removed: fief.id, published: true }, "gone before is as good as removed");
  assert.deepEqual(service.list().fiefs, []);
  assert.equal(routes().filter((r) => r === "session").length, 1);
});

test("saved but not in the list yet is said", async () => {
  const { service, register } = pair();
  service.holdList();
  const { draft } = await register.picture(file());
  assert.equal((await register.claim(claimOf(draft))).published, false);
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

test("a renewed session of another member does not do what the first one asked for", async () => {
  const service = createFakeRegister();
  const left = [service.token("one"), service.token("two")];
  const register = createRegister({ signIn: async () => left.shift() ?? null, maps: () => KEYS, fetchImpl: service.fetchImpl, XHR: service.XHR, isOnline: () => true });
  await register.mine();
  service.endSessions();
  assert.equal((await fails(register.claim(claimOf("0".repeat(32))))).code, "other-member");
  assert.deepEqual(service.calls.map((c) => c.route), ["session", "claim", "session"]);
  assert.equal((await register.mine()).member.name, "example-two");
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
  } finally { setBase(""); }
  assert.deepEqual(asked, ["session", "mine", "pictures", "claim", "pictures", "replace", "relinquish"].map((r) => `/atlas/api/fief-register/${r}`));
});

test("not signed in, a refused token, and a sign-in that did not get through", async () => {
  const none = pair({ tokens: 0 });
  assert.equal((await fails(none.register.mine())).code, "no-token");
  assert.deepEqual(none.routes(), []);

  const bad = pair();
  bad.service.fail("session", { error: "sign-in" });
  assert.equal((await fails(bad.register.mine())).code, "sign-in");
  assert.equal((await fails(bad.register.mine())).code, "no-token", "a refused token is not sent again");

  const down = pair();
  down.service.fail("session", "page");
  const error = await fails(down.register.claim(claimOf("0".repeat(32))));
  assert.deepEqual([error.code, error.perhaps, error.text], ["down", false, SENTENCES.down], "the claim was never sent, so nothing is said of it");
  assert.equal((await down.register.mine()).member.name, "example-one", "the same token, which nobody has used, signs in");

  const broken = createRegister({ signIn: async () => { throw new Error("x"); }, maps: () => KEYS, fetchImpl: () => assert.fail("asked"), isOnline: () => true });
  assert.equal((await fails(broken.mine())).code, "down");
});

test("no answer, a page instead of one, and an answer that is not understood", async () => {
  const sentence = { claim: "Your sub-fief may already be saved, so check your list first.", replace: "Your new picture may already be saved, so check your list first.", relinquish: "Your sub-fief may already be removed, so check your list first." };
  const call = { claim: (r) => r.claim(claimOf("0".repeat(32))), replace: (r) => r.replace({ id: "1", draft: "0".repeat(32) }), relinquish: (r) => r.relinquish("1") };
  for (const route of Object.keys(call)) {
    for (const [how, code, perhaps] of [
      ["offline", "down", true], ["page", "down", true], ["silent", "timeout", true], [{ status: 200, body: "<html>" }, "down", true], [{ status: 200, body: {} }, "answer", true],
      [{ status: 200, body: null }, "answer", true], [{ status: 500, body: { error: "new-word" } }, "answer", true], [{ status: 400, body: { error: "new-word" } }, "answer", false],
      [{ status: 403, body: "<html>" }, "down", false], [{ status: 429, body: "<html>" }, "slow-down", false], [{ status: 413, body: "<html>" }, "too-large", false], [{ status: 409, body: { error: "constructor" } }, "answer", false]
    ]) {
      const { service, register } = pair({ callMs: how === "silent" ? 30 : undefined });
      await register.mine();
      service.fail(route, how);
      const error = await fails(call[route](register));
      assert.deepEqual([error.code, error.perhaps, error.text], [code, perhaps, perhaps ? `${SENTENCES[code]} ${sentence[route]}` : SENTENCES[code]], `${route} ${JSON.stringify(how)}`);
    }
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
  assert.deepEqual([during.code, during.perhaps], ["offline", true]);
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
  assert.equal((await register.relinquish(fief.id)).removed, fief.id);
});

test("upload: a page, no answer, a slow one, a refusal and a picture that is not one", async () => {
  for (const [how, code] of [["page", "down"], ["offline", "down"], ["lost", "down"], ["silent", "timeout"], [{ error: "picture-damaged" }, "picture-damaged"], [{ error: "busy", retryAfter: 5 }, "busy"], [{ status: 413, body: "<html>" }, "too-large"], [{ status: 201, body: "{}" }, "answer"]]) {
    const { service, register } = pair({ uploadMs: 200 });
    service.fail("pictures", how);
    const error = await fails(register.picture(file()));
    assert.equal(error.code, code, JSON.stringify(how));
    assert.equal(error.perhaps, false);
  }
  const { register } = pair();
  assert.equal((await fails(register.picture(file(Buffer.from("not a picture"))))).code, "picture-type");
});

// ---- the answers ----------------------------------------------------------------------------------------------------------------------

test("what is the member's is checked whole", () => {
  const good = () => structuredClone({
    member: { name: "example-one" }, characters: [{ name: "Example Pilot", slot: 0, found: true }], maps: [{ map: "HaggaBasin", sietch: null, bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 } }],
    limits: { fiefs: 30, pictureBytes: 1000 }, fiefs: [{ id: "1", map: "HaggaBasin", name: "Example Hold", x: 1, y: 2 }], list: 1
  });
  const wrong = (change) => { const m = good(); change(m); return readMine(m, KEYS); };
  assert.ok(wrong(() => {}));
  for (const raw of [null, undefined, [], "x", {}]) assert.equal(readMine(raw, KEYS), null);
  for (const list of [undefined, null, 0, 3, "1", true]) assert.equal(wrong((m) => { m.list = list; }), null, `list ${list}`);
  for (const [what, change] of Object.entries({
    member: (m) => { delete m.member; }, "member name": (m) => { m.member.name = ""; }, characters: (m) => { m.characters = {}; }, "character name": (m) => { m.characters[0].name = 5; }, found: (m) => { m.characters[0].found = "yes"; },
    "too many": (m) => { m.characters = Array(101).fill(m.characters[0]); }, maps: (m) => { delete m.maps; }, sietch: (m) => { m.maps[0].sietch = "\u200b"; }, "no sietch": (m) => { delete m.maps[0].sietch; },
    bounds: (m) => { m.maps[0].bounds.maxX = -1; }, "bounds text": (m) => { m.maps[0].bounds.minY = "0"; }, limits: (m) => { m.limits.fiefs = 0; }, "picture limit": (m) => { m.limits.pictureBytes = null; },
    fiefs: (m) => { m.fiefs = null; }, "a fief": (m) => { m.fiefs[0].x = null; }, "a null": (m) => { m.fiefs[0].character = null; }
  })) assert.equal(wrong(change), null, what);
  const kept = wrong((m) => { m.extra = 1; m.member.name = "a\u202eb"; m.characters[0].name = "Example\u200b Pilot"; m.maps.push({ ...m.maps[0], map: "Elsewhere" }); });
  assert.deepEqual(Object.keys(kept).sort(), ["characters", "fiefs", "limits", "list", "maps", "member"]);
  assert.equal(kept.member.name, "ab");
  assert.deepEqual([kept.characters[0].name, kept.characters[0].label], ["Example\u200b Pilot", "Example Pilot"], "the service hears the name as it gave it");
  assert.deepEqual(kept.maps.map((m) => m.map), ["HaggaBasin"], "a map this page does not have is not offered");
});

test("a sign-in answer with a fault in it is not used", async () => {
  for (const change of [{ session: undefined }, { session: "a\r\nb" }, { session: 5 }, { expiresAt: "soon" }, { list: undefined }]) {
    const service = createFakeRegister();
    const fetchImpl = async (path, o) => { const r = await service.fetchImpl(path, o); return new Response(JSON.stringify({ ...await r.json(), ...change })); };
    const register = createRegister({ signIn: signInWith(service.token()), maps: () => KEYS, fetchImpl, isOnline: () => true });
    assert.equal((await fails(register.mine())).code, "answer", JSON.stringify(change));
  }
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
  assert.deepEqual([slow.text, slow.retryAfter], ["You're doing that too often. Wait 10 minutes, then try again.", 600]);
  time += 2 * 3_600_000;
  assert.equal((await fails(register.mine())).code, "session");
  assert.equal(service.answer({ method: "POST", path: "/api/fief-register/claim", headers: { origin: "https://example.org" } }).status, 403);
  assert.equal(service.answer({ method: "GET", path: "/api/fief-register/claim", headers: {} }).status, 405);
  assert.equal(service.answer({ method: "GET", path: "/api/fief-register/other", headers: {} }).status, 404);
});

// When a page with a sub-fief register reads the members' sub-fiefs, and what it says while it shows none (#501): src/map/web/js/fiefFeed.js with the real client
// (fiefRegister.js) against the stand-in in memory. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";

import { createFiefPictures } from "../src/map/web/js/fiefPictures.js";
import { createFiefFeed, EVERY_MS, SPREAD_MS, waitAfter } from "../src/map/web/js/fiefFeed.js";
import { createRegister } from "../src/map/web/js/fiefRegister.js";
import { FIEF_NOTES } from "../src/map/web/js/fiefs.js";
import { signInWith } from "../src/map/web/js/fiefToken.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";
import { createFakeRegister } from "../scripts/fake-register.js";

const MINUTE = 60_000;
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise((done) => { setImmediate(done); }); };

// A page with its register: `shown` is the list on it, null for none; `notes` every line the filter panel had.
async function page(t, { signed = true, random = () => 0.5, hidden = () => false, prepare = () => {}, ...options } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const service = createFakeRegister(options);
  service.add("two", { id: "a1", map: "HaggaBasin", name: "Example Camp", x: 1, y: 2 });
  prepare(service);
  const p = { service, shown: null, notes: [], faults: [], cleared: 0, tag: null };
  const register = createRegister({ signIn: signInWith(signed ? service.token() : null), maps: () => ["HaggaBasin", "PolarCap"], fetchImpl: async (...call) => { await p.held; return service.fetchImpl(...call); }, XHR: service.XHR, isOnline: () => true, onState: (code) => p.feed.heard(code), onStray: () => void p.feed.ask() });
  p.register = register;
  p.feed = createFiefFeed({
    client: async () => register, random, isHidden: hidden,
    load: () => p.fault ? Promise.reject(p.fault) : p.feed.read(p.tag).then((got) => { if (!got.notModified) { p.shown = got.list.fiefs.map((f) => f.name); p.tag = got.etag; } }, () => {}),
    clear: () => { p.cleared += 1; p.shown = null; p.tag = null; },
    onNote: (words) => p.notes.push(words), onFault: (error) => p.faults.push(error)
  });
  p.routes = () => service.calls.map((c) => c.route);
  p.after = async (ms) => { t.mock.timers.tick(ms); await settled(); return p.routes().length; };
  void p.feed.start();
  await settled();
  return p;
}

test("signed in: the list at once, then once a minute and up to ten seconds more, and nothing is said", async (t) => {
  for (const [random, more] of [[() => 0, 0], [() => 0.99, SPREAD_MS * 0.99]]) {
    const p = await page(t, { random });
    assert.deepEqual([p.routes(), p.shown, p.notes], [["session", "list"], ["Example Camp"], [FIEF_NOTES.loading, ""]]);
    assert.equal(await p.after(EVERY_MS + more - 1), 2);
    assert.equal(await p.after(1), 3);
    assert.ok(p.service.calls.at(-1).headers["if-none-match"]);
    assert.deepEqual(p.shown, ["Example Camp"]);
    t.mock.timers.reset();
  }
});

test("signed out: nothing is asked, it says so, and a token that comes later brings the list", async (t) => {
  const p = await page(t, { signed: false });
  await p.after(10 * MINUTE);
  p.feed.wake();
  await settled();
  assert.deepEqual([p.routes(), p.shown, p.notes, p.feed.open()], [[], null, [FIEF_NOTES.out], false]);
  await p.feed.renew(p.service.token());
  await settled();
  assert.deepEqual([p.routes(), p.shown, p.notes.at(-1), p.feed.open()], [["session", "list"], ["Example Camp"], "", true]);
});

test("blocked: gone with the next list, and it says so; unblocked: ended; the next token brings it back", async (t) => {
  const p = await page(t);
  p.service.block("one");
  await p.after(70_000);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.blocked]);
  const { cleared } = p;
  await p.after(70_000);
  assert.equal(p.cleared, cleared, "it goes on asking, and nothing is said twice");
  p.service.unblock("one");
  await p.after(70_000);
  assert.equal(p.notes.at(-1), FIEF_NOTES.ended);
  const before = p.routes().length;
  assert.equal(await p.after(10 * MINUTE), before, "there is nothing to ask with");
  await p.feed.renew(p.service.token());
  await settled();
  assert.deepEqual([p.shown, p.notes.at(-1)], [["Example Camp"], ""]);
});

test("the session's two hours are over: everything goes at that moment, before the next list", async (t) => {
  const p = await page(t);
  for (let i = 0; i < 119; i++) await p.after(MINUTE);
  assert.deepEqual(p.shown, ["Example Camp"]);
  const before = p.routes().length;
  await p.after(MINUTE);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.ended]);
  assert.ok(p.routes().length <= before + 1);
});

test("an answer that says the session lasts for ages: the page counts two hours, also when the service cannot be reached by then", async (t) => {
  const p = await page(t, { lasts: 1e15 }); // expiresIn: 1e12
  p.service.fail("list", "page", 1000);
  for (let i = 0; i < 119; i++) await p.after(MINUTE);
  assert.deepEqual(p.shown, ["Example Camp"]);
  await p.after(MINUTE);
  assert.deepEqual([p.shown, p.notes.at(-1), p.feed.open()], [null, FIEF_NOTES.ended, false]);
});

for (const [what, how] of [
  ["a page of a proxy", { status: 403, body: "<html>" }], ["nothing", { status: 401, body: "" }], ["a code it does not know", { status: 401, body: { error: "unknown" } }],
  ["origin", { status: 403, body: { error: "origin" } }], ["null", { status: 403, body: null }]
]) {
  test(`the list is refused with a ${how.status} and ${what}: everything goes at once, and it comes back with the first good answer`, async (t) => {
    const p = await page(t);
    p.service.fail("list", how);
    const asked = await p.after(66_000);
    assert.deepEqual([p.shown, p.notes.at(-1), p.feed.open()], [null, FIEF_NOTES.down, false]);
    assert.equal(await p.after(7_499), asked, "it asks again as after any failure: five seconds, and half of five");
    await p.after(1);
    assert.deepEqual([p.shown, p.notes.at(-1), p.feed.open()], [["Example Camp"], "", true]);
  });
}

test("the sign-in is refused with a 403 without a reason: it says that they can't be loaded, and the same token is used again", async (t) => {
  const p = await page(t, { prepare: (s) => s.fail("session", { status: 403, body: "<html>" }) });
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.down]);
  await p.after(7_500);
  assert.deepEqual([p.routes(), p.shown, p.notes.at(-1)], [["session", "list"], ["Example Camp"], ""]);
});

test("refused again and again without a reason: each wait is longer than the one before, also when a good answer came in between", async (t) => {
  const p = await page(t);
  const refuse = (times) => p.service.fail("list", { status: 403, body: "<html>" }, times);
  refuse(2);
  await p.after(66_000);
  const asked = await p.after(7_500); // the second time
  assert.equal(await p.after(17_499), asked);
  await p.after(1);
  assert.deepEqual(p.shown, ["Example Camp"]);
  refuse(1);
  await p.after(66_000);
  assert.equal(p.shown, null);
  const before = p.routes().length;
  assert.equal(await p.after(32_499), before);
  await p.after(1);
  assert.deepEqual(p.shown, ["Example Camp"]);
});

test("the service cannot be reached: what is shown stays until the session ends, and then it says so, as the panel does: nothing would change that line later", async (t) => {
  const p = await page(t);
  p.service.fail("list", "page", 1000);
  for (let i = 0; i < 119; i++) await p.after(MINUTE);
  assert.deepEqual([p.shown, p.notes], [["Example Camp"], [FIEF_NOTES.loading, ""]]);
  await p.after(MINUTE);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.ended]);
  const asked = p.routes().length;
  await p.after(10 * MINUTE); // and no clock runs hot over what was to be asked again
  assert.deepEqual([p.notes.at(-1), p.routes().length], [FIEF_NOTES.ended, asked]);
});

test("the time is over while a list is on its way, after failures: it says that the session has ended", async (t) => {
  const p = await page(t);
  for (let i = 0; i < 119; i++) await p.after(MINUTE);
  await p.after(40_000);
  p.service.fail("list", "page");
  p.feed.wake();
  await settled();
  p.service.fail("list", "silent");
  await p.after(8_000); // the next try is on its way, and has not been answered when the two hours are over
  assert.deepEqual(p.shown, ["Example Camp"]);
  await p.after(12_000);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.ended]);
});

test("the session ended on the service's side after some failures: it has answered, so it is not called down", async (t) => {
  const p = await page(t);
  p.service.fail("list", "page");
  await p.after(66_000);
  p.service.endSessions();
  await p.after(8_000);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.ended]);
});

test("an error of the page itself while it shows a list: it is handed on, and the list is read on, so that a block is still heard", async (t) => {
  const p = await page(t);
  p.fault = new Error("drawing");
  await p.after(66_000);
  assert.deepEqual(p.faults, [p.fault]);
  p.fault = null;
  p.service.block("one");
  await p.after(66_000);
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.blocked]);
});

test("a first list that fails is said, and comes by itself", async (t) => {
  const p = await page(t, { prepare: (s) => s.fail("list", "page") });
  assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.down]);
  await p.after(10_000);
  assert.deepEqual([p.shown, p.notes.at(-1)], [["Example Camp"], ""]);
});

test("a token that is refused: it says so, and not that somebody was signed in", async (t) => {
  const p = await page(t, { prepare: (s) => s.fail("session", { error: "sign-in" }) });
  assert.equal(p.notes.at(-1), FIEF_NOTES.refused);
  await p.after(10 * MINUTE);
  assert.deepEqual(p.routes(), []);
});

test("every retry waits what the service asks for and a few seconds more, by chance; being looked at again does not shorten it", async (t) => {
  const p = await page(t, { prepare: (s) => s.fail("list", { error: "busy", retryAfter: 40 }) });
  assert.equal(await p.after(42_499), 1, "the sign-in alone: 40 seconds and half of five");
  p.feed.wake();
  await settled();
  assert.equal(p.routes().length, 1);
  assert.equal(await p.after(1), 2);
  assert.deepEqual(p.shown, ["Example Camp"]);
  assert.deepEqual([0, 0.5, 1].map((r) => waitAfter({ retryAfter: 10 }, 1, () => r)), [10_000, 12_500, 15_000]);
  assert.deepEqual([1, 2, 3, 4, 9].map((n) => waitAfter({}, n, () => 0)), [5_000, 15_000, 30_000, 60_000, 60_000]);
  assert.equal(waitAfter({ retryAfter: 10 }, 4, () => 0), 60_000);
  assert.ok(waitAfter({ retryAfter: 1e9 }, 1, () => 1) < 2 ** 31, "a timer takes no longer time: it would ring at once, again and again");
});

// #503: too many requests, said for an hour. Once by the service, and once by something before it, whose body the page does not know.
const CROWDED = [{ error: "too-many", retryAfter: 10 }, { status: 429, body: { success: false } }];
// #505: only the list says that a member is blocked, so no answer may put it off for long. Nobody can tell the service's words from a copy of them.
test("an answer that asks for an hour or a day: the list is read again after five minutes, and a member who was blocked meanwhile sees nothing any more", async (t) => {
  for (const how of [{ error: "too-many", retryAfter: 3600 }, { status: 429, body: { error: "new-word", retryAfter: 3600 } }, { error: "busy", retryAfter: 86_400 }]) {
    const p = await page(t);
    p.service.fail("list", how);
    await p.after(65_000); // the second list
    p.service.block("one");
    await p.after(299_000);
    assert.deepEqual([p.shown, p.routes().length], [["Example Camp"], 2], "a wait that was asked for is kept until then");
    await p.after(1_000);
    assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.blocked], JSON.stringify(how));
    t.mock.timers.reset();
  }
});
test("too many requests for an hour: the list stays and is asked for about once a minute; a page that is opened meanwhile signs in with the same token", async (t) => {
  for (const how of CROWDED) {
    const p = await page(t);
    let asked = 0;
    const { fetchImpl } = p.service;
    p.service.fetchImpl = (path, o) => { if (path.endsWith("/list")) { asked++; p.service.fail("list", how); } return fetchImpl(path, o); };
    for (let i = 0; i < 3600; i++) await p.after(1000);
    assert.deepEqual(p.shown, ["Example Camp"]);
    assert.ok(asked >= 50 && asked <= 64, `${asked} in an hour`);
    t.mock.timers.reset();

    const late = await page(t, { prepare: (s) => s.fail("session", how, 3) });
    assert.equal(late.notes.at(-1), FIEF_NOTES.down);
    await late.after(20_000); await late.after(20_000);
    assert.deepEqual([late.shown, late.notes.at(-1)], [null, FIEF_NOTES.down]);
    await late.after(40_000);
    assert.deepEqual([late.shown, late.notes.at(-1)], [["Example Camp"], ""]);
    t.mock.timers.reset();
  }
});
test("too many requests for an hour: each picture keeps its place, they are asked for about once a minute together, and then all come", async (t) => {
  const before = globalThis.document;
  t.after(() => { globalThis.document = before; });
  const node = () => ({ nodeType: 1, isConnected: true, setAttribute() {}, addEventListener() {}, append() {}, closest: () => null, remove() { this.isConnected = false; } });
  globalThis.document = { createElement: node };
  for (const how of CROWDED) {
    const p = await page(t);
    const names = ["a", "b", "c", "d", "e"].map((c) => `${c.repeat(32)}.webp`);
    names.forEach((picture, i) => p.service.add("two", { id: `p${i}`, map: "HaggaBasin", name: "Example Hold", x: 1, y: 2, picture }));
    const asked = [];
    let crowded = true;
    const pictures = createFiefPictures({ random: () => 0.5, image: (name, o) => { asked.push(Date.now()); if (crowded) p.service.fail("picture", how); return p.register.image(name, o); } });
    const show = (picture) => pictures.picture({ picture, title: "Example Hold" }, "");
    const began = Date.now();
    const imgs = names.slice(0, 4).map(show);
    for (let i = 0; i < 3600; i++) {
      t.mock.timers.tick(1000);
      await settled();
      if (i === 1800) imgs.push(show(names[4])); // a card that is opened meanwhile
    }
    const late = asked.filter((at) => at - began > 120_000);
    assert.ok(asked.length <= 66, `${asked.length} in an hour`);
    assert.ok(late.length >= 50 && late.every((at, i) => i === 0 || at - late[i - 1] >= 60_000), "and never two within a minute, once it has lasted");
    assert.ok(imgs.every((img) => img.isConnected && !img.src?.startsWith("blob:")), "each one keeps its place");
    crowded = false;
    for (let i = 0; i < 70; i++) { t.mock.timers.tick(1000); await settled(); }
    assert.ok(imgs.every((img) => img.isConnected && img.src.startsWith("blob:")), "all are here");
    for (const img of imgs) URL.revokeObjectURL(img.src);
    t.mock.timers.reset();
  }
});

// #503: something before the service refuses a save. That says nothing of who may see the sub-fiefs: the list does, and it is not waited for.
const SAVE = { character: "Example Pilot", name: "Example Hold", map: "HaggaBasin", x: 1, y: 2, draft: "0".repeat(32) };
const lists = (p) => p.routes().filter((r) => r === "list").length;
test("a save that is refused with a 401 or a 403 without a reason: the list is read right after it, also during a wait of the page's own", async (t) => {
  for (const status of [401, 403]) for (const [route, body] of [["claim", SAVE], ["replace", { id: "a1", draft: SAVE.draft }], ["relinquish", "a1"], ["picture", new Blob([FAKE_PICTURE])]]) {
    const p = await page(t);
    const save = async (how) => { p.service.fail(route === "picture" ? "pictures" : route, how); await p.register[route](body).then(() => assert.fail("it was not refused"), () => {}); await settled(); };
    await save({ status, body: "<html>" });
    assert.equal(lists(p), 2, `${route} ${status}`);
    p.service.fail("list", "page");
    await p.after(EVERY_MS + SPREAD_MS); // the next one fails, and the page waits for a few seconds
    assert.equal(lists(p), 2);
    await save({ status, body: {} });
    assert.equal(lists(p), 3, `${route} ${status} during a wait`);
    await save({ error: "busy", retryAfter: 30 });
    await save({ error: "origin" });
    assert.equal(lists(p), 3, "a refusal that gives its reason leaves nothing to find out");
    p.service.fail("list", { status: 403, body: "<html>" });
    await save({ status, body: "<html>" });
    assert.deepEqual([p.shown, p.notes.at(-1)], [null, FIEF_NOTES.down], "and a list that is refused too takes everything away at once");
    t.mock.timers.reset();
  }
});
test("a save that is refused without a reason does not cut short a wait the service asked for", async (t) => {
  const p = await page(t);
  p.service.fail("list", { error: "too-many", retryAfter: 300 });
  await p.after(EVERY_MS + SPREAD_MS);
  p.service.fail("claim", { status: 403, body: "<html>" });
  await p.register.claim(SAVE).catch(() => {});
  await settled();
  assert.equal(lists(p), 1);
  await p.after(299_000);
  assert.equal(lists(p), 1);
  await p.after(7_000);
  assert.equal(lists(p), 2);
});
test("a save that is refused without a reason while the page is hidden: looked at again, the page keeps to its own wait", async (t) => {
  let hidden = false;
  const p = await page(t, { hidden: () => hidden });
  p.service.fail("list", "page");
  await p.after(EVERY_MS + SPREAD_MS);
  assert.equal(lists(p), 1);
  hidden = true;
  p.service.fail("claim", { status: 403, body: "<html>" });
  await p.register.claim(SAVE).catch(() => {});
  await settled();
  hidden = false;
  void p.feed.wake();
  await settled();
  assert.equal(lists(p), 1);
  await p.after(10_000);
  assert.equal(lists(p), 2);
});
test("a save that is refused without a reason while a list is on its way: that one may be from before, so it is read once more", async (t) => {
  const p = await page(t);
  let come;
  p.held = new Promise((done) => { come = done; });
  await p.after(EVERY_MS + SPREAD_MS);
  p.held = null;
  p.service.fail("claim", { status: 403, body: "<html>" });
  await p.register.claim(SAVE).catch(() => {});
  await settled();
  assert.equal(lists(p), 1);
  come();
  await settled();
  assert.equal(lists(p), 3);

  p.held = new Promise((done) => { come = done; }); // and when that one fails, the page's own wait after it does not hold this up
  await p.after(EVERY_MS + SPREAD_MS);
  p.held = null;
  p.service.fail("claim", { status: 403, body: "<html>" });
  await p.register.claim(SAVE).catch(() => {});
  p.service.fail("list", "page");
  come();
  await settled();
  assert.equal(lists(p), 4, "after one that failed");
});

test("a hidden page asks nothing; looked at again it asks at once, and when the session has ended meanwhile everything goes first", async (t) => {
  let hidden = false;
  const p = await page(t, { hidden: () => hidden });
  hidden = true;
  assert.equal(await p.after(70 * MINUTE), 2);
  hidden = false;
  p.feed.wake();
  await settled();
  assert.equal(p.routes().length, 3);
  t.mock.timers.setTime(1_000_000 + 121 * MINUTE); // as after a computer was asleep: time has gone by and no timer has run
  p.feed.wake();
  assert.equal(p.shown, null, "in the same moment");
});

test("looked at again in a second way: the list is left alone when it was asked for a moment ago, an end is seen all the same, and no wait is cut short", async (t) => {
  const p = await page(t);
  await p.after(4_000);
  void p.feed.wake(5_000);
  assert.equal(await p.after(0), 2);
  await p.after(1_000);
  void p.feed.wake(5_000);
  assert.equal(await p.after(0), 3);
  p.service.fail("list", { error: "busy", retryAfter: 60 });
  await p.after(66_000);
  await p.after(10_000);
  void p.feed.wake(5_000);
  assert.equal(await p.after(0), 3, "the service asked for a minute");
  await p.after(60_000);
  assert.equal(p.routes().length, 4);
  t.mock.timers.setTime(1_000_000 + 121 * MINUTE); // asleep
  void p.feed.wake(5_000);
  assert.equal(p.shown, null, "in the same moment");
});

test("another member: what was shown goes first, then the list is read for them", async (t) => {
  const p = await page(t);
  const { cleared } = p;
  await p.after(90 * MINUTE);
  const notes = p.notes.length;
  await p.feed.renew(p.service.token("two"));
  await settled();
  assert.deepEqual([p.cleared - cleared, p.notes.slice(notes), p.shown], [1, [FIEF_NOTES.loading, FIEF_NOTES.loading, ""], ["Example Camp"]]);
  assert.equal(p.service.calls.at(-1).headers["if-none-match"], undefined, "nothing is known of what was there before");
});

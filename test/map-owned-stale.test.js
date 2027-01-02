// #184: after a failed poll of the player's own places the page must not keep drawing the marks of the last good poll.
// Source-level checks, because the page is plain files with no browser in the suite (as in map-ui-fixes.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8");
const loadMine = main.slice(main.indexOf("async function loadMine()"), main.indexOf("function setSignedOut()"));

test("#184 owned layer: a refused answer (503, 429, anything not ok) clears the marks instead of keeping the old ones", () => {
  assert.ok(loadMine.length > 0, "loadMine is found");
  assert.doesNotMatch(loadMine, /if \(!r\.ok\) return;/, "the old early return that kept the marks is gone");
  assert.match(loadMine, /if \(!r\.ok\) \{ clearMine\(\); return; \}/);
});

test("#184 owned layer: a network failure or a broken answer clears the marks too", () => {
  assert.match(loadMine, /catch \{ clearMine\(\); \}/);
});

test("#184 owned layer: clearing empties the marks, resets the count on the sign-out button and redraws, and keeps the visitor signed in", () => {
  const clear = main.slice(main.indexOf("function clearMine()"), main.indexOf("async function loadMine()"));
  assert.match(clear, /view\.mine = \[\];/);
  assert.match(clear, /\$\("signout"\)\.textContent = "Sign out";/);
  assert.match(clear, /dirty = true;/);
  assert.doesNotMatch(clear, /setSignedOut|clearInterval|csrf/, "a failed poll does not sign the visitor out or stop the polling");
});

// Behaviour, not source text: the page's own sign-in functions (the slice of main.js from `let csrf` to initSignIn), run in a
// sandbox with a stand-in for the DOM and a fetch whose answers the test releases by hand.
import vm from "node:vm";

function pageSignIn() {
  const start = main.indexOf('let csrf = "";');
  const end = main.indexOf("async function initSignIn()");
  assert.ok(start > 0 && end > start, "the sign-in block of main.js is found");
  const els = { signin: { hidden: true, textContent: "Sign in with Steam" }, signout: { hidden: false, textContent: "Sign out" } };
  const pending = [];
  const context = vm.createContext({
    $: (id) => els[id],
    at: (path) => path,
    fetch: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    clearInterval: () => {},
    view: { mine: [] },
    panels: { refreshMine: () => {}, refreshResults: () => {}, forgetMine: () => {} }, tipOf: null // #467: the legend and the tooltip follow the list
  });
  const api = vm.runInContext(`let dirty = false;\n${main.slice(start, end)}\n({ loadMine, setSignedOut })`, context);
  return { api, els, pending, view: context.view };
}
const answer = (points, json = async () => ({ points })) => ({ status: 200, ok: true, json });
const MARK = { id: "b1", kind: "base", name: "Home", map: "HaggaBasin", x: 1, y: 2, z: 0 };

test("#184 owned layer (behaviour): a poll that answers while signed in draws the marks (control for the tests below)", async () => {
  const p = pageSignIn();
  const poll = p.api.loadMine();
  p.pending[0].resolve(answer([MARK]));
  await poll;
  assert.equal(p.view.mine.length, 1);
  assert.equal(p.els.signout.textContent, "Sign out · 1 place");
});

test("#184 owned layer (behaviour): an answer that arrives after sign-out is ignored, so no private mark comes back", async () => {
  const p = pageSignIn();
  const poll = p.api.loadMine();
  assert.equal(p.pending.length, 1, "the poll is in flight");
  p.api.setSignedOut();
  p.pending[0].resolve(answer([MARK]));
  await poll;
  assert.deepEqual([...p.view.mine], [], "no marks after sign-out");
  assert.equal(p.els.signout.textContent, "Sign out", "no count on the (hidden) sign-out button");
  assert.equal(p.els.signout.hidden, true);
  assert.equal(p.els.signin.hidden, false);
});

test("#184 owned layer (behaviour): a body that is read after sign-out is ignored too", async () => {
  const p = pageSignIn();
  let release;
  const body = new Promise((resolve) => { release = resolve; });
  const poll = p.api.loadMine();
  p.pending[0].resolve(answer(null, () => body));
  await new Promise((r) => setImmediate(r)); // the answer is in; its body is being read
  p.api.setSignedOut();
  release({ points: [MARK] });
  await poll;
  assert.deepEqual([...p.view.mine], []);
});

test("#467 a poll that brings the same places leaves the tooltip of one up; it goes with its place", async () => {
  const { minePlaces } = await import("../src/map/web/js/mine.js");
  const start = main.indexOf('let csrf = "";');
  let hidden = 0;
  const pending = [];
  const context = vm.createContext({
    $: () => ({}), at: (path) => path, fetch: () => new Promise((resolve) => pending.push(resolve)), clearInterval: () => {},
    view: { mine: [MARK] }, panels: { refreshMine: () => {} }, store: { s: { mapKey: "HaggaBasin" }, copyShown: () => ({ partition: null, count: 1 }) }, minePlaces, hideTip: () => { hidden += 1; },
    tipOf: minePlaces([MARK], "HaggaBasin", { partition: null, count: 1 })[0]
  });
  const api = vm.runInContext(`let dirty = false;\n${main.slice(start, main.indexOf("async function initSignIn()"))}\n({ loadMine })`, context);
  for (const [points, times] of [[[MARK], 0], [[], 1]]) {
    const poll = api.loadMine();
    pending.at(-1)(answer(points));
    await poll;
    assert.equal(hidden, times);
  }
});

test("sign-out takes away an origin set from a private place, and keeps one the visitor set by hand", () => {
  const p = pageSignIn();
  p.view.origin = { x: 1, y: 2, mine: true };
  p.api.setSignedOut();
  assert.equal(p.view.origin, null);
  p.view.origin = { x: 3, y: 4 };
  p.api.setSignedOut();
  assert.deepEqual(p.view.origin, { x: 3, y: 4 });
});

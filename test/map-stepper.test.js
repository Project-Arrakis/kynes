import test from "node:test";
import assert from "node:assert/strict";
import { createStepper } from "../src/map/web/js/stepper.js";

// The key glue of the chart: Tab, Shift+Tab, Enter, Escape and blur, driven with fake events and a fake renderer.
const STOPS = [
  { x: 0, y: 0, kk: "res-copper", cluster: true, n: 38, label: "Copper", sp: 0 },
  { x: 10, y: 5, kk: "poi-cave", cluster: false, item: { title: "Hidden cave", kind: "Cave", sector: "E4", spent: false } },
  { x: 20, y: 9, kk: "res-spice", cluster: true, n: 3, label: "Spice", sp: 0 },
];

function rig({ stops = STOPS } = {}) {
  const log = { said: [], flown: [], opened: [], left: 0, dirty: 0 };
  const state = { stops };
  const view = { focus: null };
  const r = {
    stops: () => state.stops,
    summary: () => (state.stops.length ? { places: 41, kinds: 3, top: [{ label: "Copper", n: 38 }] } : { places: 0, kinds: 0, top: [] }),
  };
  const s = createStepper({
    renderer: () => r, view, cam: { zoom: 1, fitZoom: 1 },
    app: { flyTo: (...a) => log.flown.push(a), selectItem: (i) => log.opened.push(i) },
    say: (t) => log.said.push(t), where: () => "around sector E4",
    markDirty: () => { log.dirty++; }, leave: () => { log.left++; },
  });
  const key = (k, o = {}) => {
    const e = { key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, prevented: false, stopped: false, ...o,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    s.keydown(e);
    return e;
  };
  return { s, key, log, view, state };
}

test("keys: Tab on the map leaves it like any control; nothing is stepped, nothing is said", () => {
  const { key, log, view } = rig();
  const e = key("Tab");
  assert.equal(e.prevented, false, "the browser moves focus on");
  assert.equal(view.focus, null);
  assert.deepEqual(log.said, []);
  assert.equal(key("Tab", { shiftKey: true }).prevented, false);
});

test("keys: Enter starts stepping at the marker nearest the centre; Tab and Shift+Tab step; the ring follows", () => {
  const { s, key, log, view } = rig();
  assert.equal(key("Enter").prevented, true);
  assert.equal(s.stepping(), true);
  assert.deepEqual(view.focus, { x: 0, y: 0, kk: "res-copper" });
  assert.match(log.said.at(-1), /^1 of 3: 38 x Copper, around sector E4\. Press Enter to zoom in\. Tab for the next, Escape to leave\.$/);
  assert.equal(key("Tab").prevented, true);
  assert.deepEqual(view.focus, { x: 10, y: 5, kk: "poi-cave" });
  assert.match(log.said.at(-1), /^2 of 3: Hidden cave, Cave · E4\. Press Enter to open it\.$/);
  key("Tab", { shiftKey: true });
  assert.deepEqual(view.focus, { x: 0, y: 0, kk: "res-copper" });
});

test("keys: Tab past the last marker and Shift+Tab before the first leave the map and clear the ring", () => {
  const { s, key, view } = rig();
  key("Enter"); key("Tab"); key("Tab");
  const last = key("Tab");
  assert.equal(last.prevented, false, "past the last: the browser moves on");
  assert.equal(s.stepping(), false);
  assert.equal(view.focus, null);
  key("Enter");
  const first = key("Tab", { shiftKey: true });
  assert.equal(first.prevented, false, "before the first: the browser moves back");
  assert.equal(s.stepping(), false);
  assert.equal(view.focus, null);
});

test("keys: Enter on a group zooms to it, on a place opens it, and either ends stepping", () => {
  const { s, key, log } = rig();
  key("Enter"); // on the Copper group
  key("Enter");
  assert.equal(log.flown.length, 1);
  assert.deepEqual(log.flown[0].slice(0, 2), [0, 0]);
  assert.ok(log.flown[0][3].zoomBoost >= 2.6);
  assert.equal(s.stepping(), false);
  key("Enter"); key("Tab"); // on the cave
  key("Enter");
  assert.deepEqual(log.opened, [STOPS[1].item]);
  assert.equal(s.stepping(), false);
});

test("keys: Escape while stepping clears the ring and moves focus on, without also dropping the selection; otherwise it is left alone", () => {
  const { s, key, log, view } = rig();
  const idle = key("Escape");
  assert.equal(idle.prevented, false);
  assert.equal(idle.stopped, false, "not stepping: the page's own Escape handling runs");
  assert.equal(log.left, 0);
  key("Enter");
  const e = key("Escape");
  assert.equal(e.stopped, true);
  assert.equal(log.left, 1);
  assert.equal(s.stepping(), false);
  assert.equal(view.focus, null);
});

test("keys: blur clears the ring; a marker that scrolled away restarts from the end the keyboard came from", () => {
  const { s, key, view, state } = rig();
  key("Enter"); key("Tab");
  s.blur();
  assert.equal(s.stepping(), false);
  assert.equal(view.focus, null);
  key("Enter"); key("Tab");
  state.stops = [STOPS[0], STOPS[2]]; // the cave is no longer in view
  key("Tab");
  assert.deepEqual(view.focus, { x: 0, y: 0, kk: "res-copper" }, "forward: start again at the first");
  key("Enter"); // leaves stepping via Enter on the copper group
  state.stops = STOPS;
  key("Enter"); key("Tab");
  state.stops = [STOPS[0], STOPS[2]];
  key("Tab", { shiftKey: true });
  assert.deepEqual(view.focus, { x: 20, y: 9, kk: "res-spice" }, "backward: start again at the last");
});

test("keys: modifier chords and an empty view are left to the browser; Enter on an empty view says so", () => {
  const { s, key, log, state } = rig();
  assert.equal(key("Enter", { ctrlKey: true }).prevented, false);
  assert.equal(s.stepping(), false);
  state.stops = [];
  assert.equal(key("Enter").prevented, true);
  assert.equal(s.stepping(), false);
  assert.match(log.said.at(-1), /^Nothing in view/);
});

test("keys: the view is described when the keyboard focuses the map, never after a mouse press", () => {
  const { s, log } = rig();
  s.focus();
  assert.deepEqual(log.said, ["In view: 41 places of 3 kinds. Most: Copper 38."]);
  assert.equal(s.fromKeyboard(), true);
  s.blur();
  s.pointer(); // a press: the pointer handler marks it, then focuses the canvas
  s.focus();
  assert.equal(log.said.length, 1, "no announcement for a mouse focus");
  assert.equal(s.fromKeyboard(), false, "nor after the next pan or zoom");
  s.keydown({ key: "ArrowLeft", ctrlKey: false, metaKey: false, altKey: false, preventDefault() {}, stopPropagation() {} });
  assert.equal(s.fromKeyboard(), true, "a key on the map makes it the keyboard's again");
  s.blur(); s.focus();
  assert.equal(log.said.length, 2);
});

// #445: two host marks may stand on one spot, and a host mark may move while the keyboard is on it: it is known by its own id
test("keys: host marks on one spot are told apart, and a moved one is still found, by their own id", () => {
  const stop = (uid, x) => ({ host: true, uid, kk: "host-0", x, y: 0, cluster: false, n: 1, label: uid, item: { title: uid, kind: "Players", uid } });
  const marks = [stop("h:a", 0), stop("h:b", 0), stop("h:c", 10)];
  const { key, view, state, log } = rig({ stops: marks });
  key("Enter");
  assert.equal(view.focus.uid, "h:a");
  key("Tab");
  assert.equal(view.focus.uid, "h:b", "the second mark on the same spot, not the first again");
  state.stops = [marks[0], stop("h:b", 40), marks[2]];
  key("Tab");
  assert.equal(view.focus.uid, "h:c", "the one after it, though it moved");
  key("Enter");
  assert.deepEqual(log.opened.map((i) => i.uid), ["h:c"]);
});

test("keys: while the framing page waits for a point, Escape goes on to the page, which ends the pick; the next one leaves the markers", () => {
  const { s, key, log, view } = rig();
  let picking = true;
  view.host = { picking: () => picking };
  key("Enter");
  const first = key("Escape");
  assert.equal(first.prevented, false);
  assert.equal(first.stopped, false, "the page's own Escape handler has to see it");
  assert.equal(s.stepping(), true);
  assert.equal(log.left, 0);
  picking = false;
  assert.equal(key("Escape").stopped, true);
  assert.equal(s.stepping(), false);
  assert.equal(log.left, 1);
});

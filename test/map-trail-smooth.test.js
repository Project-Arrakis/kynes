// test/map-trail-smooth.test.js -- the paths behind worms, storms and followed objects are smooth curves through every
// reported position (#327): no loops or overshoot, nothing past the newest point, and the odd cases behave as before.
import { test } from "node:test";
import assert from "node:assert/strict";

import { smoothTrail } from "../src/map/web/js/trails.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";

// The cubic pieces as [p0, c1, c2, p1].
const pieces = (pts) => smoothTrail(pts).map(([ax, ay, bx, by], i) => [pts[i], [ax, ay], [bx, by], pts[i + 1]]);
const at = ([a, b, c, d], t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
};
const sample = (pts, n = 40) => pieces(pts).flatMap((p) => Array.from({ length: n }, (_, i) => at(p, i / n))).concat([pts[pts.length - 1]]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const crosses = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < -1e-9 && cross(c, d, a) * cross(c, d, b) < -1e-9;

// A piece stays beside its own straight line: never further than a sixth of its length, and never past either end of it.
function assertHugs(pts, what) {
  for (const p of pieces(pts)) {
    const [a, , , d] = p;
    const len = dist(a, d);
    if (len < 2) continue;
    for (let i = 0; i <= 40; i += 1) {
      const q = at(p, i / 40);
      const along = ((q[0] - a[0]) * (d[0] - a[0]) + (q[1] - a[1]) * (d[1] - a[1])) / len;
      assert.ok(Math.abs(cross(a, d, q)) / len <= len / 6 + 1e-6, `${what}: ${q} strays from ${a} - ${d}`);
      assert.ok(along >= -1e-6 && along <= len + 1e-6, `${what}: ${q} goes past an end of ${a} - ${d}`);
    }
  }
}
function assertNoLoop(pts, what) {
  const s = sample(pts, 20);
  for (let i = 0; i + 1 < s.length; i += 1) {
    for (let j = i + 2; j + 1 < s.length; j += 1) assert.ok(!crosses(s[i], s[i + 1], s[j], s[j + 1]), `${what}: the path crosses itself at ${s[i]}`);
  }
}

test("smooth: a turn has no corner, and every reported position stays on the path", () => {
  const pts = [[0, 0], [100, 0], [170, 70], [170, 170], [100, 240]];
  const all = pieces(pts);
  assert.equal(all.length, 4, "one piece for each step, so each keeps its own strength and width");
  for (let i = 1; i < all.length; i += 1) {
    const into = [pts[i][0] - all[i - 1][2][0], pts[i][1] - all[i - 1][2][1]];
    const out = [all[i][1][0] - pts[i][0], all[i][1][1] - pts[i][1]];
    assert.ok(Math.hypot(...into) > 1 && Math.hypot(...out) > 1, `both sides of ${pts[i]} have a direction`);
    assert.ok(Math.abs(into[0] * out[1] - into[1] * out[0]) < 1e-6 && into[0] * out[0] + into[1] * out[1] > 0, `no corner at ${pts[i]}`);
  }
  assertHugs(pts, "a turn");
  assertNoLoop(pts, "a turn");
});

test("smooth: sharp turns, a doubling back and uneven steps make no loop and no overshoot", () => {
  const cases = {
    zigzag: [[0, 0], [100, 4], [6, 20], [104, 36], [10, 52]],
    hairpin: [[0, 0], [100, 0], [100, 3], [0, 6]],
    back: [[0, 0], [100, 0], [40, 0]],
    uneven: [[0, 0], [300, 0], [303, 2], [303, 200], [305, 201], [500, 201]]
  };
  for (const [what, pts] of Object.entries(cases)) {
    assertHugs(pts, what);
    if (what !== "back") assertNoLoop(pts, what);
  }
});

test("smooth: repeated and nearly repeated positions give finite numbers and do not break the curve", () => {
  const pts = [[0, 0], [100, 0], [100, 0], [100.2, 0.1], [170, 70]];
  const flat = smoothTrail(pts).flat();
  assert.ok(flat.every(Number.isFinite), `finite: ${flat}`);
  assertHugs(pts, "repeats");
  const [first, , , last] = pieces(pts);
  assert.ok(Math.abs(first[2][1]) > 1 && Math.abs(last[1][1] - 0.1) > 1, "the turn is still rounded on both sides of the repeat");
  assert.ok(smoothTrail([[5, 5], [5, 5], [5, 5]]).flat().every((v) => v === 5), "a standing worm draws a dot, not a shape");
});

test("smooth: none, one and two points; nothing runs past the newest one", () => {
  assert.deepEqual(smoothTrail([]), []);
  assert.deepEqual(smoothTrail([[1, 2]]), []);
  assert.deepEqual(smoothTrail([[0, 0], [90, 0]]), [[0, 0, 90, 0]], "two points stay a straight line");
  const pts = [[0, 0], [100, 0], [170, 70]];
  const last = smoothTrail(pts).at(-1);
  assert.deepEqual(last.slice(2), [170, 70], "the last piece arrives at the newest point from behind it");
});

test("smooth: a long jump stays a nearly straight line, as before", () => {
  const pts = [[0, 0], [30, 0], [30, 30], [3000, 2000], [3030, 2000], [3060, 2030]];
  const jump = pieces(pts)[2];
  for (const [end, ctrl] of [[jump[0], jump[1]], [jump[3], jump[2]]]) assert.ok(dist(end, ctrl) <= 10 + 1e-9, "its handles are as short as the small steps beside it");
  assertHugs(pts, "a jump");
});

// ---- the chart ------------------------------------------------------------------------------------------------------------------
function draw(items, frames) {
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { constructor() { this.complete = true; this.naturalWidth = 80; this.naturalHeight = 80; } set src(_) { if (this.onload) this.onload(); } };
  const bounds = { minX: -200000, maxX: 200000, minY: -200000, maxY: 200000 };
  const cam = createCamera();
  cam.setBounds(bounds);
  cam.resize(1000, 1000, { l: 0, t: 0, r: 0, b: 0 });
  const followed = new Map(items.filter((i) => i.cat !== "worm" && i.cat !== "storm").map((i) => [i.id, []]));
  const store = {
    s: { config: {}, mapKey: "HaggaBasin", mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items: [], byUid: new Map(), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: followed },
    drawable: () => items.map((item) => ({ item, x: item.x, y: item.y })), serverNow: () => 0, breachAge: () => 0,
    trail: (id) => (frames[id] || []).map((p) => [p[1], p[2]]), trailTimed: (id) => (frames[id] || []).slice()
  };
  const view = { skin: "survey", reduced: true, layers: { trails: true, counts: false, labels: false, grid: false, picture: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1000, 1000, 1, { l: 0, t: 0, r: 0, b: 0 });
  renderer.draw(0, 0);
  return { calls, cam };
}

test("chart: a worm's trail and a followed object's trail are drawn as curves through the reported positions, not as straight pieces", () => {
  const path = [[1000, -60000, -60000], [2000, 0, -60000], [3000, 40000, -20000], [4000, 40000, 40000]];
  const other = path.map(([t, x, y]) => [t, -x - 100000, -y]);
  const items = [
    { id: "w1", uid: "w1", cat: "worm", title: "Sandworm", x: 40000, y: 40000 },
    { id: "v1", uid: "v1", cat: "ship", kind: "ship", title: "Ship", x: -140000, y: -40000 }
  ];
  const { calls, cam } = draw(items, { w1: path, v1: other });
  for (const [what, trail] of [["worm", path], ["followed", other]]) {
    for (let i = 1; i < trail.length; i += 1) {
      const [sx, sy] = cam.toScreen(trail[i][1], trail[i][2]);
      const hit = calls.findIndex((c) => c[0] === "bezierCurveTo" && Math.abs(c[5] - sx) < 0.01 && Math.abs(c[6] - sy) < 0.01);
      assert.ok(hit > 0, `${what}: the piece ending at point ${i} is a curve`);
      const [px, py] = cam.toScreen(trail[i - 1][1], trail[i - 1][2]);
      assert.deepEqual(calls[hit - 1].slice(0, 1), ["moveTo"]);
      assert.ok(Math.abs(calls[hit - 1][1] - px) < 0.01 && Math.abs(calls[hit - 1][2] - py) < 0.01, `${what}: it starts at point ${i - 1}`);
      assert.ok(!calls.some((c) => c[0] === "lineTo" && Math.abs(c[1] - sx) < 0.01 && Math.abs(c[2] - sy) < 0.01), `${what}: no straight piece to point ${i}`);
    }
  }
});

// The "last position somewhere else" is found step by step, so tiny steps can bring it back to where the point is: a
// handle of no length divided by itself is not a number, and canvas drops the whole piece (a gap in the trail).
test("smooth: tiny steps that come back to a position already reported give finite numbers", () => {
  const found = [[9, 0], [10.5, 0], [9.6, 0], [9, 0], [20, 0]];
  const paths = [found, [...found].reverse(), found.map(([x, y]) => [y, x])];
  let seed = 327;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let n = 0; n < 2000; n += 1) {
    paths.push(Array.from({ length: 3 + Math.floor(next() * 8) }, () => [9 + Math.floor(next() * 6) * 0.6, Math.floor(next() * 3) * 0.6]));
  }
  for (const pts of paths) {
    for (const handles of smoothTrail(pts)) assert.ok(handles.every(Number.isFinite), `${JSON.stringify(pts)} gave ${handles}`);
  }
});

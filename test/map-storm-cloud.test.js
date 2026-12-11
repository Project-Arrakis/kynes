// The sandstorm cloud (kynes#43): Survey dust, Thumper interference; pure drawing, no page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOLT_CHANCE, BOLT_LIFE_MS, BOLT_SLOT_MS, EDGE, FEATHER, LAYERS, MAX_DIM, PALETTE, RENDER_MS, TEX, boltAt, createStormCloud, featherAlpha, generateTexture, table, tilePixels } from "../src/map/web/js/stormCloud.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// A canvas that records what is drawn on it.
function fakeCanvas(w, h, log) {
  const calls = [];
  const g = {
    calls, canvas: { width: w, height: h },
    globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: null,
    setTransform() {}, save() {}, restore() {}, beginPath() {}, arc() {}, clip() {}, moveTo() {}, lineTo(...a) { calls.push(["lineTo", ...a]); }, stroke() { calls.push(["stroke", this.globalAlpha, this.strokeStyle]); }, translate() {}, rotate() {}, clearRect() {}, fillRect(...a) { calls.push(["fillRect", this.globalCompositeOperation, ...a]); },
    drawImage(...a) { calls.push(["drawImage", this.globalAlpha, a.length]); },
    createRadialGradient() { return { stops: [], addColorStop(p, c) { this.stops.push([p, c]); } }; },
    createPattern() { return "pattern"; },
    createImageData(a, b) { return { data: new Uint8ClampedArray(a * b * 4) }; }, putImageData() {}
  };
  log?.push(g);
  return { width: w, height: h, getContext: () => g };
}

test("storm cloud: the texture is made from a fixed seed, the same on every machine, and is mostly puffs with gaps", () => {
  const a = generateTexture(), b = generateTexture();
  assert.equal(a.length, TEX * TEX);
  assert.deepEqual([...a], [...b]);
  assert.ok(a.some((v) => v === 0) && a.some((v) => v === 255), "clear gaps and full dust both exist");
  const dense = a.filter((v) => v > 128).length / a.length;
  assert.ok(dense > 0.15 && dense < 0.85, `dust share ${dense}`);
  assert.equal(table(), table(), "made once");
});

test("storm cloud: the texture joins itself on every side (no seam when it is tiled)", () => {
  const t = table();
  const at = (x, y) => t[((y + TEX) % TEX) * TEX + ((x + TEX) % TEX)];
  let worst = 0;
  for (let i = 0; i < TEX; i++) worst = Math.max(worst, Math.abs(at(TEX - 1, i) - at(TEX, i)), Math.abs(at(i, TEX - 1) - at(i, TEX)));
  assert.ok(worst < 40, `the biggest step across the join is ${worst}`);
});

test("storm cloud: dense inside the radius, soft beyond it, nothing past the edge; the same shape in both skins", () => {
  for (const skin of ["survey", "thumper"]) {
    let prev = 2;
    for (let k = 0; k <= 30; k++) {
      const rho = (k / 30) * (EDGE + 0.2);
      const a = featherAlpha(skin, rho);
      assert.ok(a <= prev + 1e-9, `${skin}: never gets denser going out (${rho})`);
      prev = a;
    }
    assert.ok(featherAlpha(skin, 1) >= 0.4, `${skin}: still dense at the radius, so a place the game counts as inside never looks clear`);
    assert.ok(featherAlpha(skin, 0.5) > featherAlpha(skin, 1.22));
    assert.equal(featherAlpha(skin, EDGE), 0);
    assert.equal(featherAlpha(skin, EDGE + 1), 0);
  }
  assert.deepEqual(FEATHER.survey.map((s) => s[0]), FEATHER.thumper.map((s) => s[0]));
});

test("storm cloud: Survey is tan dust with a shaded side; Thumper is amber with grain, never green", () => {
  const sv = tilePixels("survey"), th = tilePixels("thumper");
  assert.equal(sv.length, TEX * TEX * 4);
  const avg = (px) => { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 100) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } return [r / n, g / n, b / n]; };
  const [sr, sg, sb] = avg(sv), [tr, tg, tb] = avg(th);
  assert.ok(sr > sg && sg > sb, "Survey: tan, red over green over blue");
  assert.ok(tr > tg && tg > tb && tr > 150, "Thumper: amber");
  const lum = new Set(); for (let i = 0; i < sv.length; i += 4) if (sv[i + 3] > 100) lum.add(Math.round((sv[i] + sv[i + 1] + sv[i + 2]) / 30));
  assert.ok(lum.size > 8, "the shaded and lit sides give the dust some depth");
  assert.notDeepEqual(PALETTE.survey, PALETTE.thumper);
});

test("storm cloud: three layers at three scales, big and slow under, small and quick over", () => {
  assert.equal(LAYERS.length, 3);
  for (let i = 1; i < LAYERS.length; i++) { assert.ok(LAYERS[i].f < LAYERS[i - 1].f); assert.ok(LAYERS[i].v > LAYERS[i - 1].v); }
});

test("storm cloud: it is drawn at most ~20 times a second, and still under reduced motion", () => {
  const made = []; const log = [];
  const cloud = createStormCloud({ makeCanvas: (w, h) => { const c = fakeCanvas(w, h, log); made.push(c); return c; } });
  const main = fakeCanvas(800, 600).getContext("2d");
  const o = { key: "s1", sx: 400, sy: 300, R: 120, t: 1000, skin: "survey", reduced: false, compact: false };
  cloud.draw(main, o);
  const renders = () => log.reduce((n, g) => n + g.calls.filter((c) => c[0] === "fillRect" && c[1] === "destination-in").length, 0);
  assert.equal(renders(), 1);
  cloud.draw(main, { ...o, t: 1020 });
  assert.equal(renders(), 1, "a frame 20 ms later shows the picture already made");
  cloud.draw(main, { ...o, t: 1000 + RENDER_MS.full + 1 });
  assert.equal(renders(), 2);
  const still = { ...o, key: "s2", reduced: true };
  cloud.draw(main, still); cloud.draw(main, { ...still, t: 99999 });
  assert.equal(renders(), 3, "reduced motion: made once, then reused whatever the clock says");
  cloud.draw(main, { ...still, t: 1e6, skin: "thumper" });
  assert.equal(renders(), 4, "a new skin makes it again");
});

test("storm cloud: a small screen gets a smaller picture, and a storm that is gone is forgotten", () => {
  const sizes = [];
  const cloud = createStormCloud({ makeCanvas: (w, h) => { sizes.push([w, h]); return fakeCanvas(w, h); } });
  const main = fakeCanvas(800, 600).getContext("2d");
  cloud.draw(main, { key: "a", sx: 0, sy: 0, R: 2000, t: 0, skin: "survey", reduced: false, compact: true });
  cloud.draw(main, { key: "b", sx: 0, sy: 0, R: 2000, t: 0, skin: "survey", reduced: false, compact: false });
  const big = Math.max(...sizes.map((s) => s[0]));
  assert.equal(big, MAX_DIM.full);
  assert.ok(sizes.some((s) => s[0] === MAX_DIM.compact), "compact is capped lower");
  assert.ok(MAX_DIM.compact < MAX_DIM.full && RENDER_MS.compact > RENDER_MS.full);
  assert.equal(cloud.size(), 2);
  cloud.forget(new Set(["a"]));
  assert.equal(cloud.size(), 1);
});

test("storm cloud: the renderer draws it behind the marks, only under the Show storm area switch, and thumper tears rows sparingly", () => {
  const render = text("src/map/web/js/render.js");
  assert.match(render, /drawStorms\(storms, S, perf, reduced\);\s*\n\s*if \(view\.layers\.trails\)/, "drawn before the trails and the marks");
  assert.match(render, /view\.layers\.stormArea === false\) return;/);
  const src = text("src/map/web/js/stormCloud.js");
  assert.ok(!/\.(png|webp)\b|\bfetch\(|new Image\(/.test(src), "drawn by code: no pictures, no network");
  assert.match(src, /% 100 < 14/, "about one row in seven is torn");
  assert.match(text("src/map/web/js/panels.js"), /Draws the storm as a cloud/);
});

test("lightning: purple strikes at random, a pure function of the clock; never more than one a second", () => {
  const seed = 12345;
  let slotsWith = 0; let maxAliveMs = 0;
  const SLOTS = 3000;
  for (let s = 0; s < SLOTS; s++) {
    let alive = 0;
    for (let ms = 0; ms < BOLT_SLOT_MS; ms += 20) if (boltAt(s * BOLT_SLOT_MS + ms, seed)) alive += 20;
    if (alive) slotsWith++;
    maxAliveMs = Math.max(maxAliveMs, alive);
  }
  const share = slotsWith / SLOTS;
  assert.ok(share > BOLT_CHANCE - 0.06 && share < BOLT_CHANCE + 0.06, `a strike in ${share} of the seconds`);
  assert.ok(maxAliveMs <= BOLT_LIFE_MS + 20, `one strike lasts at most ${BOLT_LIFE_MS} ms`);
  let when = 0; while (!boltAt(when, seed)) when += 10;
  assert.deepEqual(boltAt(when, seed), boltAt(when, seed), "same clock, same answer");
  assert.notDeepEqual([...Array(200).keys()].map((s) => Boolean(boltAt(s * 1000 + 400, 1))), [...Array(200).keys()].map((s) => Boolean(boltAt(s * 1000 + 400, 2))), "two storms do not strike together");
});

test("lightning: a strike stays inside the storm's reach, is brightest first, and has a branch", () => {
  const seen = [];
  for (let ms = 0; ms < 400000 && seen.length < 30; ms += 20) { const b = boltAt(ms, 7); if (b) seen.push(b); }
  assert.ok(seen.length >= 30);
  for (const b of seen) {
    assert.ok(b.a >= 0 && b.a <= 1);
    assert.equal(b.pts.length, 9);
    assert.ok(b.branch.length >= 4);
    for (const p of [...b.pts, ...b.branch]) assert.ok(Math.hypot(p[0], p[1]) <= 1.151, "within 1.15 radii of the centre");
  }
  let first = null;
  for (let ms = 0; ms < 20000; ms += 10) if (boltAt(ms, 7)) { first = ms; break; }
  assert.ok(boltAt(first, 7).a > boltAt(first + 120, 7).a || boltAt(first + 120, 7) === null, "a strike fades");
});

test("lightning and static: only in Thumper, and none of it under reduced motion", () => {
  const strokes = (skin, reduced, tFind) => {
    const log = [];
    const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log) });
    const main = fakeCanvas(800, 600); const g = main.getContext("2d");
    const key = "s1";
    const seed = [...key].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
    let t = 0; while (!boltAt(t, seed)) t += 10;
    cloud.draw(g, { key, sx: 400, sy: 300, R: 100, t: tFind ?? t, skin, reduced, compact: false });
    return g.calls.filter((c) => c[0] === "stroke").length;
  };
  assert.equal(strokes("thumper", false), 6, "three passes over the strike and over its branch");
  assert.equal(strokes("thumper", true), 0, "reduced motion: no strike");
  assert.equal(strokes("survey", false), 0, "Survey has no lightning");
});

test("static: a different set of specks every rebuild, only in Thumper", () => {
  const log = [];
  const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log) });
  const main = fakeCanvas(800, 600).getContext("2d");
  const atop = () => log.reduce((n, g) => n + g.calls.filter((c) => c[0] === "drawImage").length, 0);
  cloud.draw(main, { key: "a", sx: 0, sy: 0, R: 100, t: 5, skin: "survey", reduced: false, compact: false });
  const survey = atop();
  const thumper = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log) });
  const before = atop();
  thumper.draw(main, { key: "b", sx: 0, sy: 0, R: 100, t: 5, skin: "thumper", reduced: false, compact: false });
  assert.ok(atop() - before > survey, "Thumper lays specks over the dust that Survey does not");
  const src = text("src/map/web/js/stormCloud.js");
  assert.match(src, /frame % SNOW_VARIANTS/, "the specks change with the rebuild");
  assert.match(src, /source-atop/, "and sit only where there is dust");
});

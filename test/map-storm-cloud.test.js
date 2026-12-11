// The sandstorm cloud (kynes#43): Survey dust, Thumper interference; pure drawing, no page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CH_ENVELOPE, EDGE, FEATHER, GLOW_ENVELOPE, LAYERS, LIGHTNING, MAX_DIM, PALETTE, RENDER_MS, TEX, boltShape, createStormCloud, featherAlpha, generateTexture, hazeAt, hazePatch, lightningAt, table, tilePixels } from "../src/map/web/js/stormCloud.js";
import { OPT_DEFAULTS, decodeFilters, defaultState, encodeFilters } from "../src/map/web/js/filters.js";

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

// Walk a storm's clock and measure the strikes from the outside, the way a viewer meets them: lightningAt sampled every `step` ms.
// Brightness is the brighter of the channel and the haze; a flash is a peak of it that rose and fell by at least 0.15.
function scan(seed, seconds, step = 5) {
  const out = { strikes: 0, maxAlive: 0, minGap: Infinity, maxStep: 0, maxPerWindow: 0, flashes: 0, flashesPerStrike: 0, peakCh: 0, peakGlow: 0, slots: new Set() };
  const flashT = []; // times of flashes still inside the last second
  let prev = 0, alive = 0, aliveSince = null, lastEnd = null, up = false, hi = 0, hiT = 0, lo = 0, inStrike = 0, lastSlot = null;
  for (let t = 0; t < seconds * 1000; t += step) {
    const lg = lightningAt(t, seed);
    const v = lg ? Math.max(lg.ch, lg.glow) : 0;
    if (lg) {
      out.peakCh = Math.max(out.peakCh, lg.ch); out.peakGlow = Math.max(out.peakGlow, lg.glow);
      if (aliveSince === null) { aliveSince = t; out.strikes++; out.slots.add(lg.slot); if (lastEnd !== null) out.minGap = Math.min(out.minGap, t - lastEnd); lastSlot = lg.slot; inStrike = 0; }
      else if (lg.slot !== lastSlot) throw new Error("two strikes alive with no gap");
    } else if (aliveSince !== null) { out.maxAlive = Math.max(out.maxAlive, t - aliveSince); aliveSince = null; lastEnd = t; out.flashesPerStrike = Math.max(out.flashesPerStrike, inStrike); }
    out.maxStep = Math.max(out.maxStep, Math.abs(v - prev)); prev = v;
    const flash = (at) => { out.flashes++; inStrike++; flashT.push(at); while (flashT[0] <= at - 1000) flashT.shift(); out.maxPerWindow = Math.max(out.maxPerWindow, flashT.length); };
    if (up) { if (v > hi) { hi = v; hiT = t; } else if (hi - v >= 0.15) { flash(hiT); up = false; lo = v; } }
    else if (v < lo) lo = v; else if (v - lo >= 0.15) { up = true; hi = v; hiT = t; }
  }
  return out;
}

test("lightning: purple strikes at random, a pure function of the clock, about one every three and a half seconds", () => {
  const r = scan(12345, 3000);
  const perSecond = r.strikes / 3000;
  assert.ok(perSecond > 0.25 && perSecond < 0.34, `${perSecond} strikes a second (about ${LIGHTNING.chance / (LIGHTNING.slotMs / 1000)})`);
  assert.ok(r.maxAlive <= LIGHTNING.endMs + 5, `one strike lives at most ${LIGHTNING.endMs} ms, not ${r.maxAlive}`);
  let when = 0; while (!lightningAt(when, 12345)) when += 10;
  assert.deepEqual(lightningAt(when, 12345), lightningAt(when, 12345), "same clock, same answer");
  assert.deepEqual(boltShape(4, 9), boltShape(4, 9), "the same strike has the same shape on every redraw");
  const a = [...Array(300).keys()].map((s) => Boolean(lightningAt(s * 1350 + 400, 1))), b = [...Array(300).keys()].map((s) => Boolean(lightningAt(s * 1350 + 400, 2)));
  assert.notDeepEqual(a, b, "two storms do not strike together");
});

test("lightning: safe for people sensitive to flashing, by construction, over ten thousand seconds of clock on several storms", () => {
  assert.ok(LIGHTNING.flashesPerStrike <= LIGHTNING.maxFlashesPerSecond && LIGHTNING.maxFlashesPerSecond <= 3, "the limit is 3 flashes in any second");
  assert.ok(LIGHTNING.slotMs - LIGHTNING.jitterMs >= 1000, "two strikes are at least a second apart");
  assert.ok(LIGHTNING.slotMs - LIGHTNING.jitterMs - LIGHTNING.endMs >= LIGHTNING.minGapMs, "and at least minGapMs from the end of one to the start of the next");
  for (const seed of [1, 2, 7, 12345, 987654321]) {
    const r = scan(seed, 10000);
    assert.ok(r.strikes > 2500, `storm ${seed} is struck`);
    assert.ok(r.maxPerWindow >= 2, "the scan does see the two flashes of a strike");
    assert.ok(r.maxPerWindow <= LIGHTNING.maxFlashesPerSecond, `storm ${seed}: ${r.maxPerWindow} flashes in one second`);
    assert.ok(r.flashesPerStrike <= LIGHTNING.flashesPerStrike, `storm ${seed}: ${r.flashesPerStrike} flashes in one strike`);
    assert.ok(r.minGap >= LIGHTNING.minGapMs - 5, `storm ${seed}: only ${r.minGap} ms between two strikes`);
    assert.ok(r.maxAlive <= LIGHTNING.endMs + 5);
    assert.ok(r.maxStep <= 5 / LIGHTNING.rampMs + 1e-9, `storm ${seed}: brightness jumps by ${r.maxStep} in 5 ms (a full swing takes at least ${LIGHTNING.rampMs} ms)`);
    assert.ok(r.peakCh <= 1 && r.peakGlow <= 1);
  }
  for (const keys of [CH_ENVELOPE, GLOW_ENVELOPE]) {
    assert.equal(keys[0][1], 0, "it starts from nothing"); assert.equal(keys[keys.length - 1][1], 0, "it ends in nothing");
    for (let i = 1; i < keys.length; i++) assert.ok(Math.abs(keys[i][1] - keys[i - 1][1]) <= (keys[i][0] - keys[i - 1][0]) / LIGHTNING.rampMs + 1e-9, "no rise or fall faster than rampMs");
  }
});

test("lightning: the haze is a small faint patch and the bolt stays small, however far the map is zoomed in", () => {
  const WCAG_AREA = 0.25 * 341 * 256; // general-flash area: a quarter of a 10-degree field, about 341 x 256 px at 1024 x 768
  assert.ok(Math.PI * LIGHTNING.patchMaxPx ** 2 <= 0.5 * WCAG_AREA, "the patch is under half the general-flash area");
  assert.ok(LIGHTNING.hazeMaxAlpha <= 0.4);
  for (const R of [12, 40, 80, 130, 300, 1000, 8000]) {
    for (let slot = 0; slot < 40; slot++) {
      const shape = boltShape(slot, 31);
      for (const poly of shape.polys) for (const p of poly.pts) assert.ok(Math.hypot(p[0], p[1]) <= 1.151, "the bolt stays inside the storm");
      for (const glow of [1, 0.5]) {
        const patch = hazePatch(shape, R, glow);
        assert.ok(patch.r <= LIGHTNING.patchMaxPx, `patch radius ${patch.r} px at R ${R}`);
        for (const s of patch.spots) assert.ok(Math.hypot(s.x - patch.cx, s.y - patch.cy) + s.r <= patch.r + 1e-6, "every blob is inside the patch");
        let peak = 0;
        for (let x = patch.cx - patch.r; x <= patch.cx + patch.r; x += 3) for (let y = patch.cy - patch.r; y <= patch.cy + patch.r; y += 3) peak = Math.max(peak, hazeAt(patch, x, y));
        assert.ok(peak <= LIGHTNING.hazeMaxAlpha * glow + 1e-9, `haze peak ${peak} at R ${R}`);
        assert.ok(peak > 0.1 * glow, "and it is there");
      }
    }
  }
});

test("lightning and static: only in Thumper, none under reduced motion or with the Storm lightning switch off (its default), and the drawn bolt stays small", () => {
  const key = "s1";
  const seed = [...key].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
  let t = 0; while (!lightningAt(t, seed) || lightningAt(t, seed).ch < 0.6) t += 5;
  const drawn = (opts) => {
    const log = [];
    const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log) });
    const main = fakeCanvas(2000, 2000); const g = main.getContext("2d");
    cloud.draw(g, { key, sx: 1000, sy: 1000, R: 100, t, skin: "thumper", reduced: false, compact: false, lightning: true, ...opts });
    return { strokes: g.calls.filter((c) => c[0] === "stroke").length, far: Math.max(0, ...g.calls.filter((c) => c[0] === "lineTo").map((c) => Math.hypot(c[1] - 1000, c[2] - 1000))), glow: g.calls.filter((c) => c[0] === "fillRect").length };
  };
  const on = drawn({}), off = drawn({ lightning: false }); // the cloud's own scan-line fill is in both: only the haze and the bolt differ
  assert.equal(off.strokes, 0);
  assert.ok(on.strokes > 0 && on.glow > off.glow, "a strike is drawn: lines and haze");
  const same = (x, y) => x.strokes === y.strokes && x.glow === y.glow;
  assert.ok(same(drawn({ reduced: true }), off), "reduced motion: no strike at all");
  assert.ok(same(drawn({ lightning: undefined }), off), "not asked for: no strike either, it is off unless switched on");
  assert.equal(drawn({ skin: "survey" }).strokes, 0, "Survey has no lightning");
  const zoomed = drawn({ R: 2000 });
  assert.ok(zoomed.far <= 1.151 * LIGHTNING.boltMaxR, `zoomed right in, the bolt reaches ${zoomed.far} px at the most`);
});

// A 2D context that refuses what a real browser refuses: a negative or non-finite radius, a gradient stop outside 0..1, a colour that is not a colour.
function strictCanvas(w, h, log) {
  const c = fakeCanvas(w, h, log), g = c.getContext("2d");
  const bad = (...a) => a.some((v) => typeof v === "number" && !Number.isFinite(v));
  g.arc = (x, y, r) => { if (bad(x, y, r)) throw new TypeError("arc: non-finite"); if (r < 0) throw new RangeError("arc: IndexSizeError, negative radius " + r); };
  g.ellipse = (x, y, rx, ry) => { if (bad(x, y, rx, ry)) throw new TypeError("ellipse: non-finite"); if (rx < 0 || ry < 0) throw new RangeError("ellipse: IndexSizeError"); };
  g.createRadialGradient = (x0, y0, r0, x1, y1, r1) => {
    if (bad(x0, y0, r0, x1, y1, r1)) throw new TypeError("createRadialGradient: non-finite");
    if (r0 < 0 || r1 < 0) throw new RangeError("createRadialGradient: IndexSizeError");
    return { addColorStop(p, col) { if (!(p >= 0 && p <= 1)) throw new RangeError("addColorStop: offset " + p); if (/NaN|undefined|Infinity/.test(String(col))) throw new SyntaxError("addColorStop: bad colour " + col); } };
  };
  return c;
}

test("lightning: extreme sizes, positions and clocks never throw, on a context that rejects what a real browser rejects", () => {
  const key = "s1";
  const seed = [...key].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
  let tS = 0; while (!lightningAt(tS, seed) || lightningAt(tS, seed).ch < 0.6) tS += 5;
  const radii = [0, 1e-9, 0.01, 0.5, 1, 5, 100, 5000, 1e6, -5, NaN, Infinity, -Infinity];
  const spots = [[1000, 1000], [0, 0], [-1e6, 1e6], [NaN, 5], [1e308, 1e308]];
  const clocks = [tS, tS + 60, tS + 300, NaN, Infinity, -1e9, 1e15, 0];
  assert.equal(lightningAt(NaN, seed), null); assert.equal(lightningAt(Infinity, seed), null);
  for (const compact of [false, true]) for (const R of radii) {
    const cloud = createStormCloud({ makeCanvas: (w, h) => strictCanvas(w, h) });
    const g = strictCanvas(2000, 2000).getContext("2d");
    for (const [sx, sy] of spots) for (const t of clocks) {
      assert.doesNotThrow(() => cloud.draw(g, { key, sx, sy, R, t, skin: "thumper", reduced: false, compact, lightning: true }), `R ${R} at (${sx}, ${sy}), clock ${t}`);
    }
  }
  for (const R of [0, 1e-9, 0.01, 1, 130, 1e6, 1e12]) for (const glow of [0, 0.3, 1]) {
    const patch = hazePatch(boltShape(2, seed), R, glow);
    assert.ok(Number.isFinite(patch.r) && patch.r >= 0 && patch.r <= LIGHTNING.patchMaxPx, `patch radius at R ${R}`);
    for (const s of patch.spots) assert.ok([s.x, s.y, s.r, s.a].every(Number.isFinite) && s.r >= 0 && s.a >= 0, `blob at R ${R}`);
  }
});

test("lightning: a Storm lightning switch under Weather, OFF by default, remembered and shared like the other display options", () => {
  assert.equal(OPT_DEFAULTS.lightning, false, "the default lives in one place: flip it there");
  assert.match(text("src/map/web/js/render.js"), /lightning: view\.layers\.lightning === true/);
  assert.match(text("src/map/web/js/panels.js"), /prefRow\("lightning", "Storm lightning"/);
  assert.deepEqual(encodeFilters(defaultState()), { f: "d" }, "off is the default link");
  const on = defaultState(); on.opts.lightning = true;
  assert.deepEqual(encodeFilters(on), { f: "c", opt: "lightning" }, "switched on, the link says so");
  assert.equal(decodeFilters((k) => ({ f: "c", opt: "lightning" })[k] ?? null).opts.lightning, true);
  assert.equal(decodeFilters((k) => ({ f: "d" })[k] ?? null)?.opts?.lightning ?? false, false);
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

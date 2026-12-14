// The storm cloud: the ported base cloud for both looks, Thumper's layers, the one strike clock of the view (test/map-storm-cloud.test.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { BURST, CH_ENVELOPE, GLOW_ENVELOPE, LIGHTNING, RENDER_MS, STRIKE_SEED, STORM_SPEED, boltShape, circleShape, createStormCloud, hazeAt, hazePatch, lightningAt, loadStormSheets, STORM_SHEETS, stormBase, strikeSite } from "../src/map/web/js/stormCloud.js";
import { OPT_DEFAULTS, decodeFilters, defaultState, encodeFilters } from "../src/map/web/js/filters.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// A canvas that records what is drawn on it.
function fakeCanvas(w, h, log) {
  const calls = [];
  const g = {
    calls, canvas: { width: w, height: h },
    globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: null,
    setTransform() {}, save() {}, restore() {}, beginPath() {}, arc(...a) { calls.push(["arc", ...a]); }, clip() { calls.push(["clip"]); }, moveTo() {}, lineTo(...a) { calls.push(["lineTo", ...a]); }, stroke() { calls.push(["stroke", this.globalAlpha, this.strokeStyle]); }, translate() {}, rotate() {}, clearRect() {}, fillRect(...a) { calls.push(["fillRect", this.globalCompositeOperation, ...a]); },
    drawImage(...a) { calls.push(["drawImage", this.globalAlpha, a.length]); },
    createRadialGradient() { return { stops: [], addColorStop(p, c) { this.stops.push([p, c]); } }; },
    createPattern() { return "pattern"; },
    createImageData(a, b) { return { data: new Uint8ClampedArray(a * b * 4) }; }, putImageData() {}
  };
  log?.push(g);
  return { width: w, height: h, getContext: () => g };
}


// A context that accepts anything: every method is a no-op, every property is writable, the few that return something return the right kind of thing.
function loose(w, h) {
  const store = { canvas: { width: w, height: h } };
  const g = new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "getImageData") return (x, y, a, b) => ({ data: new Uint8ClampedArray(Math.max(0, a * b * 4)), width: a, height: b });
      if (k === "createImageData") return (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b });
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
      if (k === "createPattern") return () => "pattern";
      if (k === "measureText") return () => ({ width: 0 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return { width: w, height: h, getContext: () => g };
}

// A stand-in for the base cloud that records how it was asked to draw.
function spyBase() {
  const asked = [];
  return { asked, LOOK: { spy: true }, drawCloud(ctx, sh, e, o) { asked.push({ sh, e, o, alpha: ctx.globalAlpha }); return { seen: true }; }, setSheets() {} };
}

test("storm cloud: the base is the ported storm drawing; its header says where it comes from and holds no private reference", () => {
  const src = text("src/map/web/js/stormCloudBase.js");
  assert.match(src.slice(0, 1200), /port of the sandstorm drawing of the maintainer's own map project/);
  assert.match(src.slice(0, 1200), /MIT licence/);
  assert.ok(!/[A-Za-z]:[\\/]|\/(?:home|Users)\/|#\d{3,4}\b/.test(src), "no local path or issue number");
  assert.equal(typeof stormBase.drawCloud, "function");
  assert.equal(stormBase.LOOK.core, 0.985, "the look's numbers are the original's");
  assert.equal(stormBase.LOOK.sprites.body, 44);
  assert.equal(stormBase.SOFT.REACH.toFixed(3), "0.532");
});

test("storm cloud: the real base draws a storm without throwing, on screen and off, at sizes from a speck to the whole map", () => {
  const cloud = createStormCloud({ makeCanvas: (w, h) => loose(w, h) });
  const g = loose(1440, 900).getContext("2d");
  for (const skin of ["survey", "thumper"]) for (const reduced of [false, true]) for (const [sx, sy, R] of [[700, 450, 0.6], [700, 450, 20], [700, 450, 160], [700, 450, 500], [-300, 450, 400], [700, 2000, 90], [1e6, 1e6, 50]]) {
    assert.doesNotThrow(() => cloud.draw(g, { key: "s", sx, sy, R, Ruu: 424000, t: 123456, skin, reduced, width: 1440, height: 900 }), `${skin} ${reduced} R ${R} at ${sx},${sy}`);
  }
});

test("storm cloud: one storm, one shape, in both looks: the same circle at the same place and size, the same seed, the same clock", () => {
  const cloud = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: spyBase() });
  const sp = spyBase(); const c2 = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: sp });
  const g = loose(1000, 800).getContext("2d");
  const o = { key: "uid-7", sx: 500, sy: 400, R: 120, Ruu: 424000, t: 5000, reduced: false, width: 1000, height: 800 };
  c2.draw(g, { ...o, skin: "survey" }); c2.draw(g, { ...o, skin: "thumper" });
  assert.equal(sp.asked.length, 2);
  const [a, b] = sp.asked;
  assert.deepEqual(a.sh, b.sh, "the same shape");
  assert.equal(a.o.seed, b.o.seed, "the same storm seed");
  assert.equal(a.o.t, b.o.t, "the same clock");
  assert.equal(a.sh.zones.length, 1); assert.equal(a.sh.zones[0].halfLength, 424000); assert.equal(a.sh.zones[0].halfWidth, 424000);
  assert.deepEqual(circleShape(424000), a.sh); assert.equal(a.sh.speed, STORM_SPEED);
  // the circle's points land where the page puts the storm, R screen pixels from its centre for Ruu game units
  const [px, py] = a.o.pt(424000, 0); assert.ok(Math.abs(px - 620) < 1e-6 && Math.abs(py - 400) < 1e-6, `edge of the circle at ${px},${py}`);
  assert.equal(a.o.dark, false, "Survey: the plain cloud"); assert.equal(b.o.dark, true);
  assert.equal(a.o.look, sp.LOOK, "drawn with the look");
  void cloud;
});

test("storm cloud: under reduced motion it is drawn once, at clock zero; the clock the base gets is in seconds", () => {
  const sp = spyBase(); const c = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: sp });
  const g = loose(1000, 800).getContext("2d");
  c.draw(g, { key: "a", sx: 500, sy: 400, R: 100, Ruu: 1000, t: 9000, skin: "survey", reduced: false, width: 1000, height: 800 });
  c.draw(g, { key: "a", sx: 500, sy: 400, R: 100, Ruu: 1000, t: 9000, skin: "survey", reduced: true, width: 1000, height: 800 });
  assert.equal(sp.asked[0].o.t, 9); assert.equal(sp.asked[1].o.t, 0);
});

test("storm cloud: Thumper's picture (static, amber wash) is made again at most every RENDER_MS, and a storm that is gone is forgotten", () => {
  const sp = spyBase(); const c = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: sp });
  const g = loose(1000, 800).getContext("2d");
  const at = (t) => c.draw(g, { key: "a", sx: 500, sy: 400, R: 100, Ruu: 1000, t, skin: "thumper", reduced: false, width: 1000, height: 800 });
  at(1000); at(1000 + RENDER_MS / 2 - 1); assert.equal(sp.asked.length, 1, "inside one frame: not made again");
  at(1000 + RENDER_MS); assert.equal(sp.asked.length, 2);
  assert.equal(c.size(), 1);
  c.forget(new Set()); assert.equal(c.size(), 0);
});

test("storm cloud: the renderer draws it behind the marks (#98), only under the Show storm area switch, one strike pass for the whole view", () => {
  const render = text("src/map/web/js/render.js");
  assert.match(render, /drawStorms\(storms, S, perf, reduced\);\s*\n\s*if \(view\.layers\.trails\)/, "drawn before the trails and the marks (the marks inside it are dimmed to a fifth)");
  assert.match(render, /view\.layers\.stormArea === false\) \{ stormCloud\?\.forget\(new Set\(\)\); return; \}/);
  assert.equal((render.match(/stormCloud\.strike\(/g) || []).length, 1, "ONE strike call per frame, outside the per-storm loop");
  assert.ok(render.indexOf("stormCloud.strike(") > render.indexOf("stormCloud.draw(") && render.indexOf("stormCloud.strike(") > render.indexOf("inView.push("));
  const src = text("src/map/web/js/stormCloud.js");
  assert.ok(!/\bfetch\(/.test(src), "no network in the drawing");
  assert.match(src, /% 100 < 14/, "about one row in seven is torn");
  assert.match(text("src/map/web/js/panels.js"), /STORM_AREA_TIP/);
  assert.match(text("src/map/web/js/stormZones.js"), /Draws the storm as a cloud/, "the switch's tip now lives with the other storm words");
});

// ---- the strike clock of the view ------------------------------------------------------------------------------------------------
const VIEW = { w: 1440, h: 900 };
const storms = (n, R = 300) => Array.from({ length: n }, (_, i) => ({ key: "storm-" + i, sx: 200 + ((i * 337) % 1000), sy: 150 + ((i * 211) % 600), R }));

test("strike site: one storm and one point per strike, always inside that storm and inside the view, the same every time", () => {
  for (const n of [1, 2, 3, 5, 9]) {
    const list = storms(n, 250);
    for (let slot = 0; slot < 400; slot++) {
      const a = strikeSite(slot, list, VIEW.w, VIEW.h), b = strikeSite(slot, [...list].reverse(), VIEW.w, VIEW.h);
      assert.deepEqual(a, b, "the order of the list does not matter");
      const s = list.find((x) => x.key === a.key);
      assert.ok(Math.hypot(a.x - s.sx, a.y - s.sy) <= s.R + 1e-6, "inside the storm");
      assert.ok(a.x >= 0 && a.x <= VIEW.w && a.y >= 0 && a.y <= VIEW.h, "inside the view");
    }
  }
  const seen = new Set(); for (let slot = 0; slot < 400; slot++) seen.add(strikeSite(slot, storms(5), VIEW.w, VIEW.h).key);
  assert.equal(seen.size, 5, "every storm in view is struck in turn");
});

test("strike site: a storm whose centre is off screen is struck on the part that is on screen; a storm out of the view is never struck; nothing in view, nothing struck", () => {
  const edge = [{ key: "edge", sx: -500, sy: 450, R: 700 }]; // reaches 200 px into the view
  for (let slot = 0; slot < 300; slot++) { const a = strikeSite(slot, edge, VIEW.w, VIEW.h); assert.ok(a.x >= 0 && a.x <= VIEW.w && a.y >= 0 && a.y <= VIEW.h); assert.ok(Math.hypot(a.x + 500, a.y - 450) <= 700 + 1e-6, `(${a.x}, ${a.y}) is inside the storm`); }
  const away = [{ key: "far", sx: -5000, sy: 450, R: 700 }, { key: "near", sx: 700, sy: 450, R: 200 }];
  for (let slot = 0; slot < 100; slot++) assert.equal(strikeSite(slot, away, VIEW.w, VIEW.h).key, "near");
  assert.equal(strikeSite(1, [away[0]], VIEW.w, VIEW.h), null); assert.equal(strikeSite(1, [], VIEW.w, VIEW.h), null);
});

test("lightning, the flash limit is for the view: with 1, 2, 5 and 12 storms in view the page as a whole never shows more than 3 flashes a second, a gap under 400 ms, or two strikes at once (issue 56)", () => {
  // The strike clock is the one clock; whatever storms are on screen only choose where a strike lands. Measure it from the draw call, the way a viewer meets it.
  for (const n of [1, 2, 5, 12]) {
    const list = storms(n, 280);
    const cloud = createStormCloud({ makeCanvas: (w, h) => loose(w, h) });
    const g = loose(VIEW.w, VIEW.h).getContext("2d");
    const flash = []; let prev = 0, up = false, hi = 0, hiT = 0, lo = 0, perWindow = 0, aliveSince = null, lastEnd = null, minGap = Infinity, keys = new Map();
    for (let t = 0; t < 600000; t += 5) {
      const r = cloud.strike(g, { t, storms: list, width: VIEW.w, height: VIEW.h, skin: "thumper", reduced: false, lightning: true });
      const lg = lightningAt(t, STRIKE_SEED);
      assert.equal(Boolean(r), Boolean(lg) && Boolean(strikeSite(lg.slot, list, VIEW.w, VIEW.h)), "a strike is drawn exactly while the view's clock says one is alive");
      if (r) { if (!keys.has(r.slot)) keys.set(r.slot, r.key + "@" + r.x.toFixed(2) + "," + r.y.toFixed(2)); else assert.equal(keys.get(r.slot), r.key + "@" + r.x.toFixed(2) + "," + r.y.toFixed(2), "one site for the whole strike"); }
      const v = lg ? Math.max(lg.ch, lg.glow) : 0;
      if (r) { if (aliveSince === null) { aliveSince = t; if (lastEnd !== null) minGap = Math.min(minGap, t - lastEnd); } } else if (aliveSince !== null) { aliveSince = null; lastEnd = t; }
      const add = (at) => { flash.push(at); while (flash[0] <= at - 1000) flash.shift(); perWindow = Math.max(perWindow, flash.length); };
      if (up) { if (v > hi) { hi = v; hiT = t; } else if (hi - v >= 0.15) { add(hiT); up = false; lo = v; } } else if (v < lo) lo = v; else if (v - lo >= 0.15) { up = true; hi = v; hiT = t; }
      prev = v;
    }
    assert.ok(perWindow >= 2 && perWindow <= LIGHTNING.maxFlashesPerSecond, `${n} storms: ${perWindow} flashes in one second`);
    assert.ok(minGap >= LIGHTNING.minGapMs - 5, `${n} storms: ${minGap} ms between two strikes`);
    void prev;
  }
});

test("lightning and static: only in Thumper, none under reduced motion or with the Storm lightning switch off (its default); the bolt stays small and the burst stays inside its disc and faint", () => {
  let t = 0; while (!lightningAt(t, STRIKE_SEED) || lightningAt(t, STRIKE_SEED).ch < 0.6) t += 5;
  const list = [{ key: "s1", sx: 700, sy: 450, R: 2000 }];
  const drawn = (opts) => {
    const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h) });
    const main = fakeCanvas(1440, 900); const g = main.getContext("2d");
    const r = cloud.strike(g, { t, storms: list, width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true, ...opts });
    return { r, strokes: g.calls.filter((c) => c[0] === "stroke").length, far: r ? Math.max(0, ...g.calls.filter((c) => c[0] === "lineTo").map((c) => Math.hypot(c[1] - r.x, c[2] - r.y))) : 0, glow: g.calls.filter((c) => c[0] === "fillRect").length };
  };
  const on = drawn({}), off = drawn({ lightning: false });
  assert.equal(off.strokes, 0); assert.equal(off.r, null);
  assert.ok(on.strokes > 0 && on.glow > 0, "a strike is drawn: lines, haze and burst");
  for (const o of [{ reduced: true }, { lightning: undefined }, { skin: "survey" }]) assert.equal(drawn(o).r, null, JSON.stringify(o));
  assert.ok(on.far <= 1.5 * LIGHTNING.boltMaxR, `zoomed right in the bolt reaches ${on.far} px at the most`);
  const lastCalls = (() => { const cl = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h) }); const m = fakeCanvas(1440, 900).getContext("2d"); const r = cl.strike(m, { t, storms: list, width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true }); return { r, calls: m.calls }; })();
  const clipAt = lastCalls.calls.findIndex((c) => c[0] === "clip"), arc = lastCalls.calls[clipAt - 1];
  assert.ok(clipAt > 0 && arc[0] === "arc", "the burst is clipped to a disc");
  assert.ok(arc[3] <= 1.4 * LIGHTNING.patchMaxPx + 1e-6 && Math.hypot(arc[1] - lastCalls.r.x, arc[2] - lastCalls.r.y) < 1e-6, `the clip disc is round the site and ${arc[3]} px at the most`);
  assert.ok(lastCalls.calls.slice(clipAt).some((c) => c[0] === "fillRect"), "and the burst rows are drawn after the clip");
  assert.ok(BURST.alpha <= 0.12 && BURST.endMs <= LIGHTNING.endMs && BURST.reach <= 1.5, "the burst is faint, short and inside a small disc round the strike");
});

test("lightning: extreme sizes, positions and clocks never throw, on a context that rejects what a real browser rejects", () => {
  const radii = [0, 1e-9, 0.01, 0.5, 1, 5, 100, 5000, 1e6, -5, NaN, Infinity, -Infinity];
  const spots = [[700, 450], [0, 0], [-1e6, 1e6], [NaN, 5], [1e308, 1e308]];
  let tS = 0; while (!lightningAt(tS, STRIKE_SEED) || lightningAt(tS, STRIKE_SEED).ch < 0.6) tS += 5;
  const clocks = [tS, tS + 60, tS + 300, NaN, Infinity, -1e9, 1e15, 0];
  assert.equal(lightningAt(NaN, STRIKE_SEED), null); assert.equal(lightningAt(Infinity, STRIKE_SEED), null);
  for (const R of radii) {
    const cloud = createStormCloud({ makeCanvas: (w, h) => strictCanvas(w, h), storm: spyBase() });
    const g = strictCanvas(1440, 900).getContext("2d");
    for (const [sx, sy] of spots) for (const t of clocks) {
      assert.doesNotThrow(() => cloud.draw(g, { key: "s1", sx, sy, R, Ruu: 424000, t, skin: "thumper", reduced: false, width: 1440, height: 900 }), `draw R ${R} at (${sx}, ${sy}), clock ${t}`);
      assert.doesNotThrow(() => cloud.strike(g, { t, storms: [{ key: "s1", sx, sy, R }], width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true }), `strike R ${R} at (${sx}, ${sy}), clock ${t}`);
    }
  }
  for (const R of [0, 1e-9, 0.01, 1, 130, 1e6, 1e12]) for (const glow of [0, 0.3, 1]) {
    const patch = hazePatch(boltShape(2, 5), R, glow);
    assert.ok(Number.isFinite(patch.r) && patch.r >= 0 && patch.r <= LIGHTNING.patchMaxPx, `patch radius at R ${R}`);
    for (const s of patch.spots) assert.ok([s.x, s.y, s.r, s.a].every(Number.isFinite) && s.r >= 0 && s.a >= 0, `blob at R ${R}`);
  }
});

test("storm sheets: a sheet that does not load is left out; none loaded means the cloud keeps its own layers; only paths under /storm/ are fetched", async () => {
  let given = null; const real = stormBase.setSheets; stormBase.setSheets = (s) => { given = s; };
  try {
    const mk = (w, h) => ({ width: w, height: h, getContext: () => ({ drawImage() {}, getImageData: (x, y, a, b) => ({ data: new Uint8ClampedArray(a * b * 4) }) }) });
    const asked = []; const ok = async (u) => { asked.push(u); return {}; };
    assert.equal(await loadStormSheets({ makeImage: ok, makeCanvas: mk, urls: {} }), false); assert.equal(given, null);
    assert.equal(await loadStormSheets({ makeImage: ok, makeCanvas: mk, urls: { roll: "/storm/stormroll.webp", wall: "https://elsewhere.example/x.webp" } }), true);
    assert.deepEqual(asked, ["/storm/stormroll.webp"], "nothing outside /storm/ is ever fetched");
    assert.deepEqual(Object.keys(given), ["roll"]);
    assert.equal(given.roll.cols, 6); assert.equal(given.roll.w, 768); assert.equal(given.roll.density, "a");
    given = null;
    assert.equal(await loadStormSheets({ makeImage: async () => { throw new Error("404"); }, makeCanvas: mk }), false); assert.equal(given, null);
    assert.deepEqual(STORM_SHEETS, { roll: "/storm/stormroll.webp", wall: "/storm/stormwall.webp" });
  } finally { stormBase.setSheets = real; }
});

test("storm sheets: the two files in src/map/web/storm/ are exactly the ones the manifest lists, small, the right size, and named in NOTICE", () => {
  const dir = new URL("../src/map/web/storm/", import.meta.url);
  const man = JSON.parse(readFileSync(new URL("MANIFEST.json", dir), "utf8"));
  assert.match(man.notice, /removed on request/);
  assert.deepEqual(man.files.map((f) => f.file).sort(), ["stormroll.webp", "stormwall.webp"]);
  const want = { "stormroll.webp": [768, 768], "stormwall.webp": [800, 400] };
  let total = 0;
  for (const f of man.files) {
    const b = readFileSync(new URL(f.file, dir)); total += b.length;
    assert.equal(createHash("sha256").update(b).digest("hex"), f.sha256, f.file + " matches its manifest entry"); assert.equal(b.length, f.bytes);
    assert.equal(b.subarray(0, 4).toString(), "RIFF"); assert.equal(b.subarray(8, 12).toString(), "WEBP");
    // the canvas size of a WebP: VP8X holds it at bytes 24..29, a plain lossy VP8 at 26..29 (14 bits each)
    const fmt = b.subarray(12, 16).toString();
    const [w, h] = fmt === "VP8X" ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    assert.deepEqual([w, h], want[f.file], f.file + " is the size the cloud expects");
  }
  assert.ok(total < 600 * 1024 && man.total_bytes === total, "small: " + total + " bytes");
  assert.match(text("NOTICE"), /src\/map\/web\/storm\//);
});

test("static: Thumper lays specks and an amber wash over the cloud; Survey does not", () => {
  const src = text("src/map/web/js/stormCloud.js");
  assert.match(src, /frame % SNOW_VARIANTS/, "the specks change with the rebuild");
  assert.match(src, /source-atop/, "and sit only where there is dust");
  const calls = (skin) => { const log = []; const c = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log), storm: spyBase() }); const m = fakeCanvas(800, 600).getContext("2d"); c.draw(m, { key: "k", sx: 400, sy: 300, R: 100, Ruu: 1000, t: 5, skin, reduced: false, width: 800, height: 600 }); return log.reduce((n, g) => n + g.calls.filter((x) => x[0] === "drawImage").length, 0) + m.calls.filter((x) => x[0] === "drawImage").length; };
  assert.ok(calls("thumper") > calls("survey"), "Thumper draws more: the specks and the torn rows");
});

test("strike site: a thin sliver of a small storm on screen is struck inside the storm; a huge storm is struck all over its visible part; the storm of a strike does not change mid-strike", () => {
  // finding: the margin must never push the point out of the disc
  for (const R of [30, 60, 100, 120]) for (const f of [0.5, 0.8, 0.89]) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const sx = ox === 0 ? 700 : ox < 0 ? -f * R : VIEW.w + f * R, sy = oy === 0 ? 450 : oy < 0 ? -f * R : VIEW.h + f * R;
    for (let slot = 0; slot < 40; slot++) {
      const a = strikeSite(slot, [{ key: "t", sx, sy, R }], VIEW.w, VIEW.h);
      assert.ok(Math.hypot(a.x - sx, a.y - sy) <= R + 1e-6, `R ${R}, ${f} R off the edge: (${a.x}, ${a.y}) is outside the storm`);
      assert.ok(a.x >= 0 && a.x <= VIEW.w && a.y >= 0 && a.y <= VIEW.h, "and inside the view");
    }
  }
  const outer = strikeSite(3, [{ key: "o", sx: -95, sy: 450, R: 100 }], VIEW.w, VIEW.h); // only the outer 5 px of the storm is on screen
  assert.ok(outer && Math.hypot(outer.x + 95, outer.y - 450) <= 100 + 1e-6 && outer.x >= 0, "a storm showing only its rim is still struck, inside the storm");
  // finding: zoomed right in, the strikes are not all on one pixel
  const huge = [{ key: "h", sx: 700, sy: 450, R: 50000 }]; const spots = new Set();
  for (let slot = 0; slot < 200; slot++) { const a = strikeSite(slot, huge, VIEW.w, VIEW.h); spots.add(Math.round(a.x / 100) + ":" + Math.round(a.y / 100)); }
  assert.ok(spots.size >= 40, `a storm much bigger than the view is struck at ${spots.size} different places in 200 strikes`);
  // finding: the strike stays in its storm while the list of storms in view changes
  const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h) });
  let t = 0; while (!lightningAt(t, STRIKE_SEED) || lightningAt(t, STRIKE_SEED).ch < 0.6) t += 5;
  const g = fakeCanvas(1440, 900).getContext("2d"), five = storms(5, 250);
  const first = cloud.strike(g, { t, storms: five, width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true });
  const more = cloud.strike(g, { t: t + 20, storms: [...five.filter((x) => x.key !== first.key).reverse(), { key: "zz-new", sx: 300, sy: 300, R: 250 }, five.find((x) => x.key === first.key)], width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true });
  assert.equal(more.key, first.key, "the same storm, though others came and went");
  const gone = cloud.strike(g, { t: t + 40, storms: five.filter((x) => x.key !== first.key), width: 1440, height: 900, skin: "thumper", reduced: false, lightning: true });
  assert.equal(gone, null, "its storm left the view: the strike ends there, it does not jump to another storm");
});

test("sheets: a picture made before the sheets arrived is made again; storms that are not drawn as Thumper keep no canvas", () => {
  const log = []; const cloud = createStormCloud({ makeCanvas: (w, h) => fakeCanvas(w, h, log), storm: spyBase() });
  const m = fakeCanvas(800, 600).getContext("2d"), o = { key: "k", sx: 400, sy: 300, R: 100, Ruu: 1000, t: 5, skin: "thumper", reduced: true, width: 800, height: 600 };
  cloud.draw(m, o); const n1 = m.calls.length; cloud.draw(m, o); const n2 = m.calls.length;
  assert.equal(cloud.size(), 1);
  cloud.forget(new Set()); assert.equal(cloud.size(), 0, "forget with nothing kept frees every canvas");
  assert.ok(n2 > n1, "drawn again from the cache");
  const src = text("src/map/web/js/stormCloud.js");
  assert.match(src, /o\.reduced \? 1 : 0, sheetEpoch, frame/, "the picture's signature holds the sheets' epoch");
  const rsrc = text("src/map/web/js/render.js");
  assert.match(rsrc, /if \(ok\) onNeedFrame\?\.\(\)/, "a redraw is asked for when the sheets arrive");
  assert.match(rsrc, /stormSkin\(\) === "thumper" \|\| look === "polar" \? keep : new Set\(\)/, "Survey keeps no per-storm canvas, except the Polar Sink's white-out, which is drawn from one");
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


test("storm cloud: with measured zones the size on the screen is the farthest zone, not the radius setting (the cutoff and the scan lines go by it)", async () => {
  const { stormZones } = await import("../src/map/web/js/stormZones.js");
  const zones = stormZones("DeepDesert");
  const sp = spyBase();
  const cloud = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: sp });
  const g = loose(1440, 900).getContext("2d");
  // zoom 0.0002 with the smallest radius setting: R is a fraction of a pixel, the zones are hundreds of pixels
  const R = 1000 * 0.0002;
  cloud.draw(g, { key: "z", sx: 700, sy: 450, R, Ruu: 1000, zones, heading: 90, t: 1000, skin: "survey", reduced: false, width: 1440, height: 900 });
  assert.equal(sp.asked.length, 1, "measured zones are drawn although the radius setting would hide the cloud");
  const none = spyBase(); const c2 = createStormCloud({ makeCanvas: (w, h) => loose(w, h), storm: none });
  c2.draw(g, { key: "z", sx: 700, sy: 450, R, Ruu: 1000, zones: null, heading: undefined, t: 1000, skin: "survey", reduced: false, width: 1440, height: 900 });
  assert.equal(none.asked.length, 0, "with no heading the circle of the radius setting is what is drawn, and it is under half a pixel");
  const src = text("src/map/web/js/stormCloud.js");
  assert.match(src, /ctx\.arc\(o\.sx, o\.sy, Rs \* 1\.15/);
  assert.doesNotMatch(src, /o\.R \* 1\.15/);
});

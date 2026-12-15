// The Polar Sink's storm is a blizzard (a white-out): its name and its skin change, nothing else does. Hagga Basin and the Deep Desert keep the desert storm.
import test from "node:test";
import assert from "node:assert/strict";
import { classifyLive } from "../src/map/web/js/names.js";
import { describeMark } from "../src/map/web/js/describe.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { createStormCloud } from "../src/map/web/js/stormCloud.js";
import * as zonesModule from "../src/map/web/js/stormZones.js";
import { stormLook, stormWords, stormZones } from "../src/map/web/js/stormZones.js";
import { createChronicle } from "../src/map/chronicle.js";
import { MAPS } from "../src/map/catalog.js";

const strings = (item, mapKey) => {
  const d = describeMark({ item }, "around sector E4");
  const tree = buildTree({ mapKey, live: [item] });
  const row = tree.live.flatMap((l) => l.rows).find((r) => r.key === "live-storm");
  return [item.title, item.kind, item.kindLabel, item.note, item.hay, d.title, d.detail, d.spoken, row.label, row.title].join(" | ");
};
const stormOn = (mapKey, k) => classifyLive({ i: "s1", k, c: "" }, mapKey);

test("blizzard: on the Polar Sink the storm is a Blizzard everywhere it is named, and never Coriolis or sand", () => {
  for (const k of ["storm", "coriolis"]) {
    const it = stormOn("PolarCap", k);
    assert.equal(it.title, "Blizzard", k);
    assert.equal(it.kindLabel, "Blizzard (white-out)", "the card's subtitle says the game's word once");
    const all = strings(it, "PolarCap");
    assert.ok(!/coriolis|sand/i.test(all), `${k}: no Coriolis or sand in ${all}`);
    assert.match(all, /Blizzards/, "the legend row");
    assert.doesNotMatch(strings(it, "PolarCap"), /estimat/i, "#113: the storm itself is the indicator: no words about its size on the Polar Sink");
    assert.equal(it.note, "");
    // a search finds it by its own words
    for (const q of ["blizzard", "white-out", "storm"]) assert.ok(it.hay.includes(q), q);
  }
});

test("blizzard: Hagga Basin and the Deep Desert keep the desert storm's words, and never say Blizzard", () => {
  for (const map of ["HaggaBasin", "DeepDesert", null]) {
    const s = stormOn(map, "storm"), c = stormOn(map, "coriolis");
    assert.equal(s.title, "Sandstorm"); assert.equal(c.title, "Coriolis storm");
    assert.equal(s.kindLabel, "Sandstorms"); assert.equal(c.kindLabel, "Coriolis Storm");
    for (const it of [s, c]) {
      const all = strings(it, map);
      assert.ok(!/blizzard|white-out/i.test(all), `${map}: no Blizzard in ${all}`);
      assert.ok(!/estimat/i.test(all), `${map}: no size status words`);
    }
    assert.match(strings(s, map), /Sandstorms \| The Coriolis and sandstorms the server reports now/);
  }
});

test("blizzard: only the Polar Sink has the words and the skin; it keeps the Hagga Basin's estimated sizes and every storm code path", () => {
  assert.equal(stormLook("PolarCap"), "polar"); assert.equal(stormLook("HaggaBasin"), "desert"); assert.equal(stormLook("DeepDesert"), "desert"); assert.equal(stormLook(undefined), "desert");
  assert.equal(stormWords("HaggaBasin"), null); assert.equal(stormWords("DeepDesert"), null);
  assert.equal(zonesModule.stormSizeFlag, undefined, "the Polar-only 'size estimated' hover note is gone");
  const p = stormZones("PolarCap"), h = stormZones("HaggaBasin");
  assert.deepEqual(p.zones, h.zones, "the Hagga Basin factors"); assert.equal(p.estimate, true); assert.equal(h.estimate, false);
});

test("blizzard: the chronicle tells the Polar Sink's storm as a blizzard and the deserts' as before", () => {
  const polar = createChronicle(), desert = createChronicle();
  const at = (m) => ({ i: 1, k: "storm", x: 0, y: 0, ...m });
  for (const [c, map] of [[polar, MAPS.PolarCap], [desert, MAPS.DeepDesert]]) { c.observeLive(map, [], 1); c.observeLive(map, [at()], 2); }
  const pt = polar.recent(5, { map: "PolarCap" }).map((e) => e.text).join(" "), dt = desert.recent(5, { map: "DeepDesert" }).map((e) => e.text).join(" ");
  assert.match(pt, /blizzard gathers/i); assert.ok(!/coriolis|sand/i.test(pt), pt);
  assert.match(dt, /sandstorm gathers/i); assert.ok(!/blizzard/i.test(dt), dt);
});

// A context that records every colour it is given and every picture it lays down.
function recorder(log) {
  return (w, h) => {
    const store = { canvas: { width: w, height: h } };
    const g = new Proxy(store, {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (x, y, a, b) => ({ data: new Uint8ClampedArray(Math.max(0, a * b * 4)), width: a, height: b });
        if (k === "createImageData") return (a, b) => ({ data: new Uint8ClampedArray(a * b * 4), width: a, height: b });
        if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
        if (k === "createPattern") return () => "pattern";
        if (k === "drawImage") return () => log.draws.push({ alpha: t.globalAlpha, op: t.globalCompositeOperation });
        return () => {};
      },
      set(t, k, v) { if (k === "fillStyle" || k === "strokeStyle") log.colours.push(String(v)); t[k] = v; return true; }
    });
    return { width: w, height: h, getContext: () => g };
  };
}
const drawOn = (look, skin) => {
  const log = { colours: [], draws: [], asked: [] };
  const spy = { LOOK: { spy: true }, drawCloud(ctx, sh, e, o) { log.asked.push({ dark: o.dark, look: o.look }); return {}; }, setSheets() {} };
  const mk = recorder(log);
  const cloud = createStormCloud({ makeCanvas: mk, storm: spy });
  const ctx = mk(800, 600).getContext("2d");
  cloud.draw(ctx, { key: "s", sx: 400, sy: 300, R: 120, Ruu: 424000, zones: stormZones("PolarCap"), heading: 30, t: 1000, skin, look, reduced: false, width: 800, height: 600 });
  return log;
};

test("blizzard: the Polar Sink's storm is washed snow-white (Survey) or ice-blue (Thumper), with none of the desert's amber or tan, and laid softly over the map", () => {
  const survey = drawOn("polar", "survey");
  assert.ok(survey.colours.some((c) => c === "rgba(236,244,252,0.920)"), `snow-white wash: ${survey.colours}`);
  assert.ok(!survey.colours.some((c) => /rgba\(236,128,8/.test(c)), "no amber");
  assert.deepEqual(survey.asked.map((a) => a.dark), [false], "the cloud is drawn on the light map, not as the Thumper phosphor");
  assert.equal(survey.draws.length, 1); assert.equal(survey.draws[0].alpha, 0.5, "laid softly: the marks under it stay readable");
  const thumper = drawOn("polar", "thumper");
  assert.ok(thumper.colours.some((c) => c === "rgba(150,214,255,0.920)"), `ice-blue phosphor: ${thumper.colours}`);
  assert.ok(!thumper.colours.some((c) => /rgba\(236,128,8/.test(c)), "no amber");
  // the desert storm is unchanged: amber in Thumper, and Survey draws the base cloud straight onto the map with no wash
  const desertThumper = drawOn("desert", "thumper");
  assert.ok(desertThumper.colours.some((c) => /rgba\(236,128,8/.test(c)), "amber wash");
  const desertSurvey = drawOn("desert", "survey");
  assert.ok(!desertSurvey.colours.some((c) => c === "rgba(236,244,252,0.920)"), "no snow wash on the desert");
});

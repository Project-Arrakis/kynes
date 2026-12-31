// The Polar Sink's storm is a blizzard everywhere it is named or drawn (#234): the marker, the Prescience row and every word built from the storm window say so, on the type key
// ("PolarCap") and on a sietch key ("PolarCap-37"); the Deep Desert and Hagga Basin keep the desert storm. (The cloud, the card heading and the legend row came with 0.1.2: test/map-polar-blizzard.test.js.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyLive } from "../src/map/web/js/names.js";
import { describeMark } from "../src/map/web/js/describe.js";
import { buildTree } from "../src/map/web/js/filters.js";
import { prescienceRows } from "../src/map/web/js/prescience.js";
import { stormLook, stormWords } from "../src/map/web/js/stormZones.js";
import { ICE_PAINT, PAINT, paintPlan } from "../src/map/web/js/icons.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const POLAR = ["PolarCap", "PolarCap-37", "PolarCap-1"];
const DESERT = ["DeepDesert", "HaggaBasin", "HaggaBasin-37", null];

function luminance(hex) {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test("#234 a sietch key of the Polar Sink is the Polar Sink: the words and the look follow the type", () => {
  for (const key of POLAR) {
    assert.ok(stormWords(key), key);
    assert.equal(stormWords(key), stormWords("PolarCap"), key);
    assert.equal(stormLook(key), "polar", key);
  }
  for (const key of DESERT) { assert.equal(stormWords(key), null, String(key)); assert.equal(stormLook(key), "desert", String(key)); }
  assert.equal(stormWords("PolarCapital-2"), null, "only the exact type, then -digits");
});

test("#234 no storm text of the Polar Sink says sandstorm, on the type key or a sietch key; the other maps keep it", () => {
  for (const key of POLAR) {
    for (const k of ["storm", "coriolis"]) {
      const it = classifyLive({ i: "s1", k, c: "" }, key);
      const d = describeMark({ item: it }, "around sector E4");
      const row = buildTree({ mapKey: key, live: [it] }).live.flatMap((l) => l.rows).find((r) => r.key === "live-storm");
      const all = [it.title, it.kind, it.kindLabel, it.hay, d.title, d.detail, d.spoken, row.label, row.title].join(" | ");
      assert.doesNotMatch(all, /sand/i, `${key} ${k}: ${all}`);
      assert.match(all, /blizzard/i);
    }
  }
  for (const key of DESERT) assert.equal(classifyLive({ i: "s1", k: "storm", c: "" }, key).title, "Sandstorm", String(key));
});

test("#234 the Prescience row for the next storm says blizzard on the Polar Sink, and sandstorm elsewhere", () => {
  const args = { nextCycleAt: null, items: [], now: 1_000_000, connected: true, stormSpawnAt: 1_000_000 - 5 * 60_000, feedLive: true };
  for (const key of POLAR) {
    const row = prescienceRows({ ...args, coriolis: false, mapKey: key }).find((r) => r.kind === "storm");
    assert.ok(row, key);
    assert.equal(row.name, "Blizzard", key);
    assert.match(row.title, /^The next blizzard on this map\./, key);
    assert.doesNotMatch(`${row.name} ${row.title} ${row.text}`, /sand/i, key);
  }
  for (const key of DESERT) {
    const row = prescienceRows({ ...args, mapKey: key }).find((r) => r.kind === "storm");
    assert.equal(row.name, "Sandstorm", String(key));
    assert.match(row.title, /^The next sandstorm on this map\./, String(key));
  }
  assert.equal(prescienceRows({ ...args }).find((r) => r.kind === "storm").name, "Sandstorm", "no map named: as before");
});

test("#234 the storm's marker is snow-white and ice-blue on the Polar Sink, in every skin; nothing else changes", () => {
  for (const skin of Object.keys(PAINT)) {
    const ice = ICE_PAINT[skin];
    assert.ok(ice, skin);
    const polar = paintPlan("live-storm", skin, "polar");
    assert.deepEqual([polar.backing, polar.hi, polar.ring, polar.file, polar.style], [ice.backing, ice.ink, ice.ring, "mapsandstorm.png", "glyph"], skin);
    assert.ok(contrast(ice.ink, ice.backing) >= 4.5, `${skin}: the glyph reads on its disc (${contrast(ice.ink, ice.backing).toFixed(2)}:1)`);
    assert.ok(contrast(ice.ring, ice.backing) >= 3 || contrast(ice.ring, ice.ink) >= 3, `${skin}: the rim shows`);
    assert.ok(polar.ringW >= 7, `${skin}: a storm keeps the thick ring of a danger (a shape cue, not colour alone)`);
    // the desert look, and every other kind, are as they were
    assert.deepEqual(paintPlan("live-storm", skin, "desert"), paintPlan("live-storm", skin));
    assert.deepEqual(paintPlan("live-worm", skin, "polar"), paintPlan("live-worm", skin));
    assert.deepEqual(paintPlan("poi-cave", skin, "polar"), paintPlan("poi-cave", skin));
    assert.notEqual(polar.backing, paintPlan("live-storm", skin).backing, `${skin}: it is not the desert storm's disc`);
  }
  // blue and white: the glyph's blue channel is the largest in the light skins' ice ink, and no ice colour is a warm (sand or amber) colour
  for (const ice of Object.values(ICE_PAINT)) for (const hex of [ice.backing, ice.ink, ice.ring]) {
    const n = Number.parseInt(hex.slice(1), 16); const [r, , b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    assert.ok(b >= r, `${hex} is not warmer than it is blue`);
  }
});

test("#234 the page tells the icon painter which look the map has, when a map opens", () => {
  const paint = read("src/map/web/js/iconPaint.js");
  assert.match(paint, /setLook\(next\)/, "the painter takes a look and repaints every picture");
  assert.match(paint, /paintPlan\(kk, forSkin, look, areas\.has\(kk\)\)/, "and paints the plan for it");
  const main = read("src/map/web/js/main.js");
  assert.match(main, /icons\(\)\.setLook\(stormLook\(def\.key\)\)/, "set when a map is opened, before its first draw");
  assert.match(main, /import \{[^}]*stormLook[^}]*\} from "\.\/js\/stormZones\.js"|import \{[^}]*stormLook[^}]*\} from "\.\/stormZones\.js"/, "main.js has the helper");
  const panels = read("src/map/web/js/panels.js");
  assert.match(panels, /prescienceRows\(\{[^}]*mapKey: mapKey\(\)/, "the Prescience asks for the map's words");
});

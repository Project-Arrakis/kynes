// #124: the size of a cave (small, medium, large), kept only when the game's exploration marker class was matched to the place by an operator-side sidecar
// (scripts/places-from-export.js --sizes). The service passes only those three words, the page offers a "Cave size" group of switches only when some cave has one,
// and a cave with no size is never hidden by them. The chip is called "Cave size", never "loot".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync, readFileSync as read } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sanitizeRow } from "../src/map/staticStore.js";
import { STATIC_TYPES } from "../src/map/config.js";
import { classifyStatic } from "../src/map/web/js/names.js";
import { buildTree, itemShown, offKeys, allKinds } from "../src/map/web/js/filters.js";
import { CAVE_SIZES, caveSizeKey } from "../src/map/web/js/kinds.js";
import { convertExport, convertRow, ExportError, run } from "../scripts/places-from-export.js";

const TYPES = new Set(STATIC_TYPES);
const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cave = (id, extra = {}) => ({ id, type: "poi", subtype: "Cave", name: `Cave ${id}`, x: 1000, y: 2000, ...extra });

test("the service keeps caveSize only when it is exactly small, medium or large", () => {
  for (const s of ["small", "medium", "large"]) assert.equal(sanitizeRow(cave("a", { caveSize: s }), TYPES).caveSize, s);
  for (const bad of ["Large", "huge", "", " large", "large ", null, 3, true, ["large"], { toString: () => "large" }, "__proto__", "constructor"]) {
    assert.equal("caveSize" in sanitizeRow(cave("a", { caveSize: bad }), TYPES), false, JSON.stringify(bad));
  }
  assert.equal("caveSize" in sanitizeRow(cave("a"), TYPES), false, "no size: no field");
});

test("page: an item carries its size row key; an unsized cave carries none; only caves", () => {
  assert.deepEqual(CAVE_SIZES.map(([k]) => k), ["cave-small", "cave-medium", "cave-large"]);
  assert.equal(caveSizeKey("medium"), "cave-medium");
  assert.equal(caveSizeKey("big"), "");
  assert.equal(caveSizeKey(undefined), "");
  assert.equal(classifyStatic(cave("a", { caveSize: "large" })).cs, "cave-large");
  assert.equal(classifyStatic(cave("b")).cs, "");
  assert.equal(classifyStatic({ id: "w", type: "poi", subtype: "Shipwreck", x: 1, y: 2, caveSize: "large" }).cs, "", "a size on something that is not a cave is ignored");
});

const items = () => [
  classifyStatic(cave("1", { caveSize: "large" })), classifyStatic(cave("2", { caveSize: "small" })), classifyStatic(cave("3", { caveSize: "small" })),
  classifyStatic(cave("4")), classifyStatic({ id: "w", type: "poi", subtype: "Shipwreck", x: 3, y: 4 })
];
const poiRows = (tree) => tree.groups.find((g) => g.key === "poi").rows;

test("the tree: no size anywhere, no Cave size rows; with sizes, one option row for each size that exists, and the Caves total is unchanged", () => {
  const plain = buildTree({ items: [classifyStatic(cave("4")), classifyStatic(cave("5"))] });
  assert.ok(!poiRows(plain).some((r) => /^cave-/.test(r.key)), "no sizes, no rows");
  const tree = buildTree({ items: items() });
  const rows = poiRows(tree);
  const caves = rows.find((r) => r.key === "poi-cave");
  assert.equal(caves.n, 4, "all four caves are in the Caves row, sized or not");
  const small = rows.find((r) => r.key === "cave-small");
  const large = rows.find((r) => r.key === "cave-large");
  assert.equal(small.n, 2); assert.equal(large.n, 1);
  assert.ok(!rows.some((r) => r.key === "cave-medium"), "a size nobody has has no row");
  assert.equal(small.label, "Cave size: small");
  assert.ok(small.option && large.option, "an option row: it is not counted into the group total");
  assert.equal(tree.groups.find((g) => g.key === "poi").n, 5, "group total: four caves and one wreck, each once");
  assert.ok(allKinds(tree).includes("cave-small"), "Show all and the page link know the rows");
  assert.ok(rows.at(-1).option, "option rows sit last");
});

test("switching a size off hides those caves only; an unsized cave and the other kinds stay", () => {
  const all = items();
  const off = new Set(["cave-small"]);
  const shown = all.filter((i) => itemShown(i, off, []));
  assert.deepEqual(shown.map((i) => i.raw.id).sort(), ["1", "4", "w"]);
  assert.deepEqual(offKeys(all[1], off), ["cave-small"]);
  assert.deepEqual(offKeys(all[3], off), []);
  const tree = buildTree({ items: all, off });
  assert.equal(poiRows(tree).find((r) => r.key === "cave-small").v, 0);
  assert.equal(poiRows(tree).find((r) => r.key === "poi-cave").v, 2, "the Caves row counts the caves still shown");
  // the Caves row itself off hides every cave, sized or not
  assert.deepEqual(all.filter((i) => itemShown(i, new Set(["poi-cave"]), [])).map((i) => i.raw.id), ["w"]);
});

test("no 'loot' in the chip or its words", () => {
  for (const [, label] of CAVE_SIZES) assert.doesNotMatch(label, /loot/i);
  const src = text("src/map/web/js/kinds.js") + text("src/map/web/js/filters.js");
  assert.doesNotMatch(src.match(/CAVE_SIZES[^\n]*/g).join("\n"), /loot/i);
});

// ---- the converter -------------------------------------------------------------------------------------------------------------------------------------
const sidecar = (sizes) => ({ source: "x", sizes });

test("converter: the sidecar sets caveSize on the caves it names, by place id, and nothing else changes", () => {
  const places = { HaggaBasin: [cave("hb-a"), cave("hb-b"), { id: "hb-w", type: "poi", subtype: "Shipwreck", x: 1, y: 2 }] };
  const plain = convertExport({ places });
  assert.ok(plain.result.HaggaBasin.every((r) => !("caveSize" in r)), "without a sidecar the output has no size");
  const withSizes = convertExport({ places, sizes: sidecar({ "hb-a": "large", "hb-w": "small", "hb-nope": "medium" }) });
  const [a, b, w] = withSizes.result.HaggaBasin;
  assert.equal(a.caveSize, "large");
  assert.equal("caveSize" in b, false, "a cave the sidecar does not name has no size");
  assert.equal("caveSize" in w, false, "a size for something that is not a cave is not carried");
  assert.deepEqual({ ...a, caveSize: undefined }, { ...plain.result.HaggaBasin[0], caveSize: undefined });
  assert.deepEqual(withSizes.sizeReport, { applied: 1, notCave: 1, unknownId: 1 });
});

test("converter: a bad sidecar refuses the whole input", () => {
  const places = { HaggaBasin: [cave("hb-a")] };
  for (const bad of [null, [], "x", { sizes: [] }, { sizes: null }, {}, { sizes: { "hb-a": "huge" } }, { sizes: { "hb-a": "Large" } }, { sizes: { "hb-a": 3 } }, { sizes: { "hb-a": null } }]) {
    assert.throws(() => convertExport({ places, sizes: bad }), ExportError, JSON.stringify(bad));
  }
});

test("converter: ids like __proto__ in the sidecar do nothing", () => {
  const sizes = JSON.parse('{"sizes":{"__proto__":"large","constructor":"small","hb-a":"medium"}}');
  const { result, sizeReport } = convertExport({ places: { HaggaBasin: [cave("hb-a"), cave("constructor")] }, sizes });
  assert.equal(result.HaggaBasin[0].caveSize, "medium");
  assert.equal(result.HaggaBasin[1].caveSize, "small", "an own key named constructor is an ordinary id");
  assert.equal(sizeReport.unknownId, 1);
  assert.equal(({}).caveSize, undefined);
});

test("converter: convertRow takes the size as an argument and is unchanged without it", () => {
  assert.equal("caveSize" in convertRow(cave("a"), "x"), false);
  assert.equal(convertRow(cave("a"), "x", "large").caveSize, "large");
  assert.throws(() => convertRow(cave("a"), "x", "huge"), ExportError);
});

test("converter command: --sizes FILE writes caveSize, says how many, and a missing file or bad JSON refuses before anything is written", () => {
  const dir = mkdtempSync(join(tmpdir(), "caves-"));
  const out = join(dir, "out");
  try {
    writeFileSync(join(dir, "p.json"), JSON.stringify({ HaggaBasin: [cave("hb-a"), cave("hb-b")] }));
    writeFileSync(join(dir, "s.json"), JSON.stringify(sidecar({ "hb-a": "small", "hb-zz": "large" })));
    const lines = [];
    run(["--places", join(dir, "p.json"), "--sizes", join(dir, "s.json"), "--out", out], { out: (l) => lines.push(l) });
    const written = JSON.parse(read(join(out, "places.json"), "utf8"));
    assert.equal(written.HaggaBasin[0].caveSize, "small");
    assert.equal("caveSize" in written.HaggaBasin[1], false);
    assert.ok(lines.some((l) => /cave sizes: 1 applied/.test(l) && /1 .*no place/.test(l)), lines.join("|"));
    const out2 = join(dir, "out2");
    assert.throws(() => run(["--places", join(dir, "p.json"), "--sizes", join(dir, "missing.json"), "--out", out2]), ExportError);
    writeFileSync(join(dir, "bad.json"), "{nope");
    assert.throws(() => run(["--places", join(dir, "p.json"), "--sizes", join(dir, "bad.json"), "--out", out2]), ExportError);
    assert.throws(() => run(["--places", join(dir, "p.json"), "--sizes"]), ExportError);
    assert.equal(existsOut(out2), false, "nothing written on refusal");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
function existsOut(p) { try { read(join(p, "places.json")); return true; } catch { return false; } }

test("docs: the setting, the sidecar, the caveat and the name", () => {
  const map = text("docs/map.md");
  assert.match(map, /Cave size/);
  assert.match(map, /caveSize/);
  assert.match(map, /--sizes/);
  assert.match(map, /exploration marker/i);
  assert.match(map, /matched by (place )?name/i);
  assert.match(map, /Deep Desert[^\n]*(no|none)[^\n]*size|no size[^\n]*Deep Desert/i);
  assert.match(text("scripts/README.md"), /--sizes/);
  assert.match(text("CHANGELOG.md").split("\n## [0.3.8]")[0], /#124/);
});

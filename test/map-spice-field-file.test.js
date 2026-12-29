// #372: the per-layout spice field file (read and refused whole), the matching rules, and the script that makes the file.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseSpiceFieldsFile, createSpiceFieldsLoader, fieldsForLayout, storedAxis, applyFieldList } from "../src/map/spiceFields.js";
import { convertFields, run, ExportError } from "../scripts/spice-fields-from-export.js";

// Everything here is invented: made-up places, never a real field.
const file = (rows, key = "03") => JSON.stringify({ DeepDesert: { [key]: rows } });
const one = { size: "Small", x: 10_000, y: 20_000 };

test("a good file is read, with only the three fields of a row", () => {
  const { byLayout } = parseSpiceFieldsFile(file([{ ...one, name: "secret", z: 5 }, { size: "Large", x: 1.4, y: -1.6 }]));
  assert.deepEqual(byLayout, { "03": [one, { size: "Large", x: 1, y: -2 }] });
});

test("a file that is not what it says it is is refused whole, with a reason and nothing else", () => {
  const cases = [
    ["{", "not_json"], ["[]", "not_an_object"], ["{}", "no_layouts"], [JSON.stringify({ DeepDesert: [one] }), "no_layouts"],
    [file([one], "12"), "bad_layout_list"], [file([one], "3"), "bad_layout_list"], [JSON.stringify({ DeepDesert: { "03": {} } }), "bad_layout_list"],
    [file([one, null]), "bad_field"], [file([{ ...one, size: "small" }]), "bad_field"], [file([{ ...one, x: "1" }]), "bad_field"],
    [file([{ ...one, y: null }]), "bad_field"], [file([{ ...one, x: 2e7 }]), "bad_field"],
    [file(Array.from({ length: 2001 }, () => one)), "too_many_fields"]
  ];
  for (const [text, reason] of cases) assert.deepEqual(parseSpiceFieldsFile(text), { reason }, `${reason}: ${text.slice(0, 60)}`);
});

test("the loader reads again when the file changes, keeps the last good copy of a bad one, and never throws", () => {
  let text = file([one]);
  let mtimeMs = 1;
  let size = 100;
  const logged = [];
  const load = createSpiceFieldsLoader("f.json", { readFile: () => text, stat: () => ({ mtimeMs, size }), log: (event, fields) => logged.push([event, fields.reason]) });
  assert.deepEqual(load(), { "03": [one] });
  text = "{"; mtimeMs = 2;
  assert.deepEqual(load(), { "03": [one] });
  text = file([one], "04"); mtimeMs = 3; size = 2_000_001;
  assert.deepEqual(load(), { "03": [one] });
  mtimeMs = 4; size = 100;
  assert.deepEqual(load(), { "04": [one] });
  assert.deepEqual(logged, [["map.spice_fields.refused", "not_json"], ["map.spice_fields.refused", "too_big"]]);

  assert.deepEqual(createSpiceFieldsLoader("")(), {});
  const gone = [];
  assert.deepEqual(createSpiceFieldsLoader("x", { stat: () => { throw Object.assign(new Error("no"), { code: "ENOENT" }); }, log: (e, f) => gone.push([e, f.reason]) })(), {});
  assert.deepEqual(gone, [["map.spice_fields.unreadable", "ENOENT"]]);
});

test("the list of a layout: by two-digit number; none for an unknown or unlisted layout, or an empty list", () => {
  const byLayout = { "03": [one], "04": [] };
  assert.deepEqual(fieldsForLayout(byLayout, 3), [one]);
  for (const layout of [4, 5, null, undefined, 12, -1, 3.5]) assert.equal(fieldsForLayout(byLayout, layout), null, String(layout));
});

test("what a field id keeps of a coordinate: unchanged in range, 2^20 away past it", () => {
  for (const v of [0, 1, -1, 1_048_575, -1_048_575]) assert.equal(storedAxis(v), v);
  assert.equal(storedAxis(1_200_000), 1_200_000 - 1_048_576);
  assert.equal(storedAxis(-1_200_000), -1_200_000 + 1_048_576);
});

test("a row at a field's true place wins over one that only stands where another field would be stored", () => {
  const near = { size: "Small", x: 151_424, y: 0 };
  const far = { size: "Medium", x: 1_200_000, y: 0 };
  const out = applyFieldList([{ id: "a", type: "spice_active", subtype: "Small", x: 151_424, y: 0 }], [far, near], { layout: 3 });
  assert.deepEqual(out.map((r) => [r.type, r.x]), [["spice", 1_200_000], ["spice_active", 151_424]]);
});

test("a row near a field matches it, and one 6 metres off does not", () => {
  const rows = [{ id: "a", type: "spice_active", subtype: "Small", x: 10_499, y: 20_000 }, { id: "b", type: "spice_active", subtype: "Small", x: 10_000, y: 20_600 }];
  const out = applyFieldList(rows, [one], { layout: 3 });
  assert.deepEqual(out.map((r) => [r.id, r.x, r.y, r.confidence]), [["a", 10_000, 20_000, undefined], ["b", 10_000, 20_600, "unsure, not listed"]]);
});

// ---- the script -------------------------------------------------------------------------------------------------
const instance = (type, x, y) => [type, x, y, 0];
const layouts = {
  layouts: [
    { id: "03", instances: [instance("SpiceSand_Small", 10_000, 20_000), instance("SpiceSand_Medium", 110_000.4, 20_000), instance("FlourSand_Small", 1, 1), instance("SmallShipwreck_120m", 2, 2)] },
    { id: "04", instances: [instance("SpiceSand_Small", -400_000, 400_000)] },
    { id: "12", instances: [instance("SpiceSand_Small", 5, 5)] },
    { id: "16", instances: [] }
  ]
};
// fields seen in game: metres; only the sizes the layout lists do not hold are taken, the others are compared
const seen = { maps: { DeepDesert: { "03": [{ s: "Large", x: 3100, y: 200 }, { s: "Small", x: 100, y: 200 }, { s: "Medium", x: 9000, y: 9000 }] } } };

test("the script: small and medium from the layout lists, large from the fields seen, only layouts 00 to 11", () => {
  const { result, report, skipped } = convertFields({ layouts, seen });
  assert.deepEqual(result, {
    DeepDesert: {
      "03": [{ size: "Large", x: 310_000, y: 20_000 }, { size: "Medium", x: 110_000, y: 20_000 }, { size: "Small", x: 10_000, y: 20_000 }],
      "04": [{ size: "Small", x: -400_000, y: 400_000 }]
    }
  });
  assert.deepEqual(report["03"], { total: 3, Large: 1, Medium: 1, Small: 1, seen: { agree: 1, differ: 1 } });
  assert.deepEqual(report["04"], { total: 1, Large: 0, Medium: 0, Small: 1, seen: null });
  assert.deepEqual(skipped, ["12", "16"]);
  assert.deepEqual(parseSpiceFieldsFile(JSON.stringify(result)).byLayout, result.DeepDesert, "the service reads what the script writes");
});

test("the script: a malformed input, two fields at one place, or nothing to write refuses the whole input", () => {
  const withRows = (instances) => ({ layouts: [{ id: "03", instances }] });
  for (const bad of [null, {}, { layouts: {} }, { layouts: [null] }, withRows(null), withRows([["SpiceSand_Small", "a", 1, 0]]), withRows([null]),
    withRows([instance("SpiceSand_Small", 1, 1), instance("SpiceSand_Medium", 2, 2)]), withRows([])]) {
    assert.throws(() => convertFields({ layouts: bad }), ExportError, JSON.stringify(bad));
  }
  assert.throws(() => convertFields({ layouts, seen: {} }), ExportError);
  assert.throws(() => convertFields({ layouts, seen: { maps: { DeepDesert: { "03": [{ s: "Huge", x: 1, y: 1 }] } } } }), ExportError);
});

test("the script writes one file outside the repository, says the counts and no place, and refuses the repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "spice-fields-"));
  writeFileSync(join(dir, "layouts.json"), JSON.stringify(layouts));
  writeFileSync(join(dir, "seen.json"), JSON.stringify(seen));
  const said = [];
  run(["--layouts", join(dir, "layouts.json"), "--seen", join(dir, "seen.json"), "--out", join(dir, "out")], { out: (s) => said.push(s) });
  assert.equal(JSON.parse(readFileSync(join(dir, "out", "spice-fields.json"), "utf8")).DeepDesert["03"].length, 3);
  const text = said.join("\n");
  assert.match(text, /layout 03: 3 fields \(Large 1, Medium 1, Small 1\)/);
  assert.match(text, /layout 04: 1 fields \(Large 0, Medium 0, Small 1\); no Large or Medium field: such a field shows only while it is active/);
  assert.match(text, /not written \(the service knows layouts 00 to 11\): 12, 16/);
  assert.doesNotMatch(text, /10000|20000|310000/, "no place is printed");

  const inside = join(fileURLToPath(new URL("..", import.meta.url)), "spice-out-test");
  assert.throws(() => run(["--layouts", join(dir, "layouts.json"), "--out", inside], { out: () => {} }), /inside this repository/);
  assert.equal(existsSync(inside), false);
  assert.throws(() => run(["--out", dir], { out: () => {} }), ExportError);
  assert.throws(() => run(["--layouts", join(dir, "none.json"), "--out", dir], { out: () => {} }), ExportError);
});

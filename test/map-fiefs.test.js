// Members' sub-fiefs (#449, KYNES_FIEFS_DIR; version 2 of the list: #475). The list and the pictures were written by members of a community: untrusted input. Here: every refusal of the
// list, what the folder reader serves and never serves, that the last good list outlives a broken one and a removed one goes, the routes, and which map and
// sietch the page draws them on. browser/fiefs.spec.js looks at the page itself. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fiefsWarning, loadMapConfig, MapConfigError, parseFiefsDir } from "../src/map/config.js";
import { SETTING_NAMES } from "../src/map/env.js";
import { CHECK_MS, createFiefs, isWebp, MAX_LIST_BYTES, MAX_PICTURE_BYTES, MAX_READS } from "../src/map/fiefs.js";
import { createMapApp, renderIndex } from "../src/map/server.js";
import { fiefItem, fiefOwner, fiefsBelong, FIEF_KIND, MAX_AXIS, MAX_FIEFS, picturePath, readFiefs } from "../src/map/web/js/fiefs.js";
import { fiefCard } from "../src/map/web/js/panels.js";
import { describeMark } from "../src/map/web/js/describe.js";
import { buildTree, linkedPlace, rankResults } from "../src/map/web/js/filters.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { dotColor, hasIcon, hexRgb, iconFile, isHostile, isLandmark, markLift, PAINT, paintPlan, PLATES } from "../src/map/web/js/icons.js";
import { countWords, tokensOf } from "../src/map/web/js/names.js";
import { createStore } from "../src/map/web/js/store.js";
import { FAKE_PICTURE, FAKE_PICTURE_NAME, fakeFiefs, writeFakeFiefs } from "../scripts/fake-fiefs.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const KEYS = ["HaggaBasin", "DeepDesert"];
const one = (over = {}) => ({ id: "1", name: "Example Hold", member: "example", x: 10, y: -20, picture: FAKE_PICTURE_NAME, ...over });
const listOf = (over = {}, fief = {}) => ({ v: 1, map: "HaggaBasin", sietch: "Sietch Example", fiefs: [one(fief)], ...over });
const reasonOf = (raw) => readFiefs(raw, KEYS).reason;
const tmp = (t) => { const d = mkdtempSync(join(tmpdir(), "map-fiefs-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

// ---- the list -----------------------------------------------------------------------------------------------------------------------

test("list: a good one is taken, with the listed fields only", () => {
  const { list, reason } = readFiefs({ ...listOf(), extra: 1, fiefs: [{ ...one(), phone: "x" }, { id: "2", name: "No picture", x: 0, y: 0 }] }, KEYS);
  assert.equal(reason, undefined);
  assert.deepEqual(list, { v: 1, map: "HaggaBasin", sietch: "Sietch Example", fiefs: [one(), { id: "2", name: "No picture", x: 0, y: 0 }] });
  assert.deepEqual(readFiefs({ v: 1, map: "HaggaBasin", fiefs: [] }, KEYS).list, { v: 1, map: "HaggaBasin", fiefs: [] }, "an empty list is a list: nobody is on it");
});

test("list: each thing that is wrong refuses all of it, with a fixed word", () => {
  for (const raw of [null, undefined, 1, "x", [], {}, listOf({ v: 3 }), listOf({ v: 0 }), listOf({ v: "1" }), listOf({ v: "2" })]) assert.equal(reasonOf(raw), "version", JSON.stringify(raw));
  for (const map of [undefined, "Nowhere", "constructor", "__proto__", 1, ["HaggaBasin"]]) assert.equal(reasonOf(listOf({ map })), "map", String(map));
  for (const sietch of ["", "  ", "\u202e\u0000", 5, {}, false]) assert.equal(reasonOf(listOf({ sietch })), "sietch", "an unreadable sietch must not become every sietch");
  for (const fiefs of [undefined, null, {}, "x"]) assert.equal(reasonOf(listOf({ fiefs })), "fiefs");
  assert.equal(reasonOf(listOf({ fiefs: Array.from({ length: MAX_FIEFS + 1 }, (_, i) => one({ id: `${i}` })) })), "too-many");
  assert.ok(readFiefs(listOf({ fiefs: Array.from({ length: MAX_FIEFS }, (_, i) => one({ id: `${i}` })) }), KEYS).list);
  for (const f of [null, 1, "x", []]) assert.equal(reasonOf(listOf({ fiefs: [f] })), "fief");
  for (const id of [undefined, 1, "", "a b", "../x", "x".repeat(41), "<b>", "é"]) assert.equal(reasonOf(listOf({}, { id })), "id", String(id));
  assert.equal(reasonOf(listOf({ fiefs: [one(), one()] })), "repeated-id");
  for (const name of [undefined, null, 1, {}]) assert.equal(reasonOf(listOf({}, { name })), "name");
  for (const member of [null, 1, {}]) assert.equal(reasonOf(listOf({}, { member })), "member");
  for (const x of [undefined, null, "1", NaN, Infinity, MAX_AXIS + 1, -MAX_AXIS - 1]) assert.equal(reasonOf(listOf({}, { x })), "position", String(x));
  assert.equal(reasonOf(listOf({}, { y: MAX_AXIS + 1 })), "position");
  for (const picture of [null, "", "a.webp", `../${FAKE_PICTURE_NAME}`, FAKE_PICTURE_NAME.toUpperCase(), FAKE_PICTURE_NAME.replace("webp", "svg"), `${FAKE_PICTURE_NAME}\n`, `https://example.org/${FAKE_PICTURE_NAME}`, 1]) {
    assert.equal(reasonOf(listOf({}, { picture })), "picture", String(picture));
  }
});

test("list: names lose control, direction and invisible characters and are cut; markup stays plain text; an empty name gets a word", () => {
  const f = readFiefs(listOf({}, { name: "\u202eEvil\u0000 <img src=x onerror=1>\u200b", member: "x".repeat(500) }), KEYS).list.fiefs[0];
  assert.equal(f.name, "Evil <img src=x onerror=1>");
  assert.equal(f.member.length, 64);
  const g = readFiefs(listOf({}, { name: "\u200b", member: "\u200b" }), KEYS).list.fiefs[0];
  assert.equal(g.name, "Unnamed sub-fief");
  assert.equal("member" in g, false);
});

test("where: only the list's map, and its sietch by name in any letter case; a sietch without a known name gets none", () => {
  const list = readFiefs(listOf(), KEYS).list;
  assert.equal(fiefsBelong(list, "HaggaBasin", "sietch EXAMPLE"), true);
  for (const [map, name] of [["DeepDesert", "Sietch Example"], ["HaggaBasin", "Sietch Other"], ["HaggaBasin", null], ["HaggaBasin", undefined]]) assert.equal(fiefsBelong(list, map, name), false, `${map} ${name}`);
  assert.equal(fiefsBelong(readFiefs(listOf({ sietch: undefined }), KEYS).list, "HaggaBasin", null), true, "a list with no sietch is for all of them");
  assert.equal(fiefsBelong(null, "HaggaBasin", "x"), false);
});

// ---- version 2 (#475): each sub-fief names its map, and may name its sietch and its character --------------------------------------------

const V2 = JSON.parse(read("test/fixtures/fiefs-v2.json"));
const V2_KEYS = ["HaggaBasin", "DeepDesert", "PolarCap"];
const two = (over = {}) => ({ ...one(), map: "HaggaBasin", sietch: "Sietch Example", character: "Example Pilot", ...over });
const list2 = (...fiefs) => ({ v: 2, fiefs });
const read2 = (...fiefs) => readFiefs(list2(...fiefs), V2_KEYS);
const without = (f, ...names) => Object.fromEntries(Object.entries(f).filter(([k]) => !names.includes(k)));

test("version 1: what comes out is, to the letter, what came out before version 2; the new fields mean nothing in it", () => {
  const raw = { ...listOf(), fiefs: [{ ...one(), map: "DeepDesert", sietch: "Sietch Other", character: "Example Pilot" }, { id: "2", name: "No picture", x: 0, y: 0 }] };
  const { list } = readFiefs(raw, KEYS);
  assert.equal(JSON.stringify(list), `{"v":1,"map":"HaggaBasin","sietch":"Sietch Example","fiefs":[{"id":"1","name":"Example Hold","member":"example","x":10,"y":-20,"picture":"${FAKE_PICTURE_NAME}"},{"id":"2","name":"No picture","x":0,"y":0}]}`);
  assert.deepEqual(fiefItem(list.fiefs[0]), {
    uid: "m:1", kk: FIEF_KIND, sz: "", cs: "", ul: false, group: "fief", kindLabel: "Member sub-fief", live: false, cat: "fief",
    title: "Example Hold", kind: "Sub-fief", x: 10, y: -20, z: 0, sector: null, subtype: "", sub: "", confidence: "", name: "Example Hold", step: 0, spent: false,
    member: "example", picture: FAKE_PICTURE_NAME, hay: "example hold example member sub-fief subfief fief base", raw: {}
  });
});

test("version 2: a good list is taken with the listed fields only; one for a map that is not here is passed over and counted", () => {
  const { list, skipped, reason } = readFiefs({ ...V2, map: 5, sietch: 5, extra: 1 }, V2_KEYS);
  assert.equal(reason, undefined, "a map or a sietch beside the list is an unknown field");
  assert.deepEqual(list, { v: 2, fiefs: V2.fiefs.slice(0, 4) });
  assert.equal(skipped, 1);
  assert.deepEqual(read2({ ...two(), owner: "x", phone: "x" }).list.fiefs, [two()]);
  assert.deepEqual(read2().list, { v: 2, fiefs: [] });
  assert.equal(read2(two()).skipped, 0);
  assert.deepEqual(readFiefs(JSON.parse(JSON.stringify(list)), V2_KEYS).list, list, "the page reads what the service sends as the service read it");
});

test("version 2: a page that has no maps yet refuses it, as it does version 1, and does not take it for an empty list", () => {
  assert.equal(readFiefs(V2, []).reason, "map");
  assert.equal(readFiefs(listOf(), []).reason, "map");
});

test("version 2: each thing that is wrong refuses all of it, with the same words as version 1", () => {
  const why = (over) => read2(two({ id: "good" }), two(over)).reason;
  for (const fiefs of [undefined, null, {}, "x"]) assert.equal(readFiefs({ v: 2, fiefs }, V2_KEYS).reason, "fiefs");
  for (const f of [null, 1, "x", []]) assert.equal(read2(f).reason, "fief");
  for (const id of [undefined, null, 1, "", "a b", "../x", "x".repeat(41), "x\n"]) assert.equal(why({ id }), "id", String(id));
  for (const map of [undefined, null, 1, "", "Hagga Basin", "Hagga-1", "__proto__", "é", "x".repeat(41), "HaggaBasin\n", ["HaggaBasin"]]) assert.equal(why({ map }), "map", String(map));
  for (const sietch of ["", "  ", "\u202e\u0000", 5, {}, false]) assert.equal(why({ sietch }), "sietch", "an unreadable sietch must not become every sietch");
  for (const name of [undefined, null, 1, {}]) assert.equal(why({ name }), "name");
  for (const member of [null, 1, {}]) assert.equal(why({ member }), "member");
  for (const character of [null, 1, {}, ["x"]]) assert.equal(why({ character }), "character");
  for (const v of [undefined, null, "1", NaN, Infinity, MAX_AXIS + 1, -MAX_AXIS - 1]) for (const axis of ["x", "y"]) assert.equal(why({ [axis]: v }), "position", `${axis} ${v}`);
  for (const picture of [null, "", "a.webp", `../${FAKE_PICTURE_NAME}`, FAKE_PICTURE_NAME.toUpperCase(), `${FAKE_PICTURE_NAME}\n`, `a${FAKE_PICTURE_NAME}`]) assert.equal(why({ picture }), "picture", String(picture));
  assert.equal(read2(two(), two({ map: "PolarCap" })).reason, "repeated-id", "once in the file, not once on a map");
});

test("version 2: an entry for a map that is not here is still checked: its faults and its id count", () => {
  const far = two({ id: "far", map: "SomeOtherMap" });
  assert.equal(read2(two(), far).list.fiefs.length, 1);
  assert.equal(read2(two(), { ...far, x: "0" }).reason, "position");
  assert.equal(read2(two(), { ...far, id: "1" }).reason, "repeated-id");
  for (const map of ["constructor", "toString", "haggabasin"]) assert.equal(read2(two({ map })).skipped, 1, map);
});

test("version 2: every limit, at it and over it", () => {
  const at = two({ id: "x".repeat(40), name: "n".repeat(64), member: "m".repeat(64), character: "c".repeat(64), x: MAX_AXIS, y: -MAX_AXIS });
  assert.deepEqual(read2(at).list.fiefs, [at]);
  const over = read2(two({ name: "n".repeat(65), member: "m".repeat(65), character: "c".repeat(65) })).list.fiefs[0];
  assert.deepEqual([over.name.length, over.member.length, over.character.length], [64, 64, 64], "cut, as in version 1");
  assert.equal(read2(two({ map: "M".repeat(40) })).skipped, 1);
  const many = (n) => Array.from({ length: n }, (_, i) => two({ id: `${i}`, map: i % 2 ? "HaggaBasin" : "SomeOtherMap" }));
  assert.equal(readFiefs(list2(...many(MAX_FIEFS)), V2_KEYS).list.fiefs.length, MAX_FIEFS / 2);
  assert.equal(readFiefs(list2(...many(MAX_FIEFS + 1)), V2_KEYS).reason, "too-many", "the ones passed over count too");
});

test("version 2: what may be left out is left out, and text is cleaned as in version 1", () => {
  const bare = without(two(), "sietch", "member", "character", "picture");
  assert.deepEqual(read2(bare).list.fiefs, [bare]);
  assert.deepEqual(read2({ ...bare, sietch: null, member: "\u200b", character: " \u202e " }).list.fiefs, [bare]);
  const f = read2(two({ name: "\u200b", character: "\u202eEvil\u0000 <img src=x onerror=1>" })).list.fiefs[0];
  assert.deepEqual([f.name, f.character], ["Unnamed sub-fief", "Evil <img src=x onerror=1>"]);
});

// ---- the folder ----------------------------------------------------------------------------------------------------------------------

function reader(t, dir, mapKeys = KEYS) {
  const said = [];
  const clock = { t: 0 };
  const fiefs = createFiefs(dir, { mapKeys, now: () => clock.t, log: (event, fields) => said.push([event, fields]) });
  const later = async () => { clock.t += CHECK_MS; return await fiefs.current(); };
  return { fiefs, said, later };
}

test("folder: the list and its pictures are served; a new list is seen without a restart, and a picture no longer named is gone", async (t) => {
  const dir = writeFakeFiefs(tmp(t));
  const { fiefs, later } = reader(t, dir);
  const first = await fiefs.current();
  assert.equal(JSON.parse(first.json).fiefs.length, 2);
  assert.deepEqual((await fiefs.picture(FAKE_PICTURE_NAME)).bytes, FAKE_PICTURE);
  writeFileSync(join(dir, "new"), JSON.stringify(fakeFiefs({ fiefs: [{ id: "2", name: "Left", x: 0, y: 0 }] })));
  renameSync(join(dir, "new"), join(dir, "fiefs.json"));
  assert.equal((await fiefs.current()).etag, first.etag, "not looked at again before its time");
  const next = await later();
  assert.notEqual(next.etag, first.etag);
  assert.equal(JSON.parse(next.json).fiefs.length, 1);
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null, "still on the disk, no longer in the list: not served");
});

test("folder: a broken list keeps the last good one and is logged once, by a word that holds nothing of it; a removed list clears", async (t) => {
  const dir = writeFakeFiefs(tmp(t));
  const { fiefs, said, later } = reader(t, dir);
  const good = await fiefs.current();
  const file = join(dir, "fiefs.json");
  const broken = [
    ["not-json", '{"v":1,'], ["not-json", Buffer.from([0x7b, 0xff, 0xfe])], ["too-large", " ".repeat(MAX_LIST_BYTES + 1)],
    ["position", JSON.stringify(fakeFiefs({ fiefs: [{ id: "9", name: "Secret Person Hold", x: "0", y: 0 }] }))]
  ];
  for (const [why, body] of broken) {
    writeFileSync(file, body);
    assert.equal(await later(), good, why);
    assert.equal(await later(), good);
    const lines = said.filter(([e, f]) => e === "map.fiefs_refused" && f.why === why);
    assert.equal(lines.length > 0, true, why);
  }
  assert.equal(said.filter(([, f]) => f.why === "position").length, 1, "said once, not every 30 seconds");
  assert.doesNotMatch(JSON.stringify(said), /Secret|Sandstone|example|map-fiefs-/);
  rmSync(file);
  assert.equal(await later(), null, "a list taken away is not shown from memory");
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null);
  writeFakeFiefs(dir);
  assert.equal((await later()).etag, good.etag, "and it comes back");
});

test("folder: a version 2 list is served as version 2, with its pictures; the log counts what was passed over and names nothing", async (t) => {
  const dir = writeFakeFiefs(tmp(t), V2);
  const { fiefs, said } = reader(t, dir, V2_KEYS);
  assert.deepEqual(JSON.parse((await fiefs.current()).json), { v: 2, fiefs: V2.fiefs.slice(0, 4) });
  assert.deepEqual((await fiefs.picture(FAKE_PICTURE_NAME)).bytes, FAKE_PICTURE);
  assert.deepEqual(said, [["map.fiefs_read", { fiefs: 4, skipped: 1 }]]);
  const old = reader(t, writeFakeFiefs(tmp(t)), V2_KEYS);
  await old.fiefs.current();
  assert.deepEqual(old.said, [["map.fiefs_read", { fiefs: 2 }]], "version 1 logs what it did");
});

test("folder: a picture that only an entry for another map names is not served", async (t) => {
  const { fiefs } = reader(t, writeFakeFiefs(tmp(t), list2(two({ map: "SomeOtherMap" }))), V2_KEYS);
  assert.ok(await fiefs.current());
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null);
});

test("folder: a good version 2 list outlives a broken one and a slow drive, in both directions between the versions; a removed one clears", async (t) => {
  const dir = writeFakeFiefs(tmp(t), V2);
  const { fiefs, said, later } = reader(t, dir, V2_KEYS);
  const good = await fiefs.current();
  const put = (list) => writeFileSync(join(dir, "fiefs.json"), typeof list === "string" ? list : JSON.stringify(list));
  for (const [why, body] of [["not-json", '{"v":2,'], ["position", list2(two({ x: "0" }))], ["version", { ...V2, v: 3 }], ["too-large", " ".repeat(MAX_LIST_BYTES + 1)]]) {
    put(body);
    assert.equal(await later(), good, why);
    assert.equal(said.at(-1)[1].why, why);
  }
  put(fakeFiefs());
  assert.equal(JSON.parse((await later()).json).v, 1, "back to version 1");
  put(V2);
  assert.equal((await later()).etag, good.etag);
  rmSync(join(dir, "fiefs.json"));
  assert.equal(await later(), null);
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null);

  let hang = false;
  const slow = slowReader(t, () => (hang ? new Promise(() => {}) : Promise.resolve(Buffer.from(JSON.stringify(list2(two()))))));
  const first = await slow.fiefs.current();
  hang = true;
  slow.clock.t += CHECK_MS;
  assert.equal(await slow.fiefs.current(), first);
  assert.equal(slow.said.at(-1)[1].why, "slow");
});

test("folder: a picture is read from the disk once while the list stays the same", async (t) => {
  const dir = writeFakeFiefs(tmp(t));
  const { fiefs } = reader(t, dir);
  const first = await fiefs.picture(FAKE_PICTURE_NAME);
  assert.ok(first);
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), first, "the same bytes, not read again");
});

test("folder: not there (a drive that is not mounted), or a folder in the file's place: no list, no crash", async (t) => {
  const dir = tmp(t);
  assert.equal(await reader(t, join(dir, "gone")).fiefs.current(), null);
  mkdirSync(join(dir, "fiefs.json"));
  assert.equal(await reader(t, dir).fiefs.current(), null);
});

test("folder: a picture is a named, regular, small WebP file inside the folder, and nothing else", async (t) => {
  const dir = writeFakeFiefs(tmp(t));
  const file = join(dir, "pictures", FAKE_PICTURE_NAME);
  const { fiefs } = reader(t, dir);
  for (const name of [undefined, "", "fiefs.json", "../fiefs.json", `..%2f${FAKE_PICTURE_NAME}`, `x/${FAKE_PICTURE_NAME}`, `${"f".repeat(32)}.webp`, [FAKE_PICTURE_NAME]]) assert.equal(await fiefs.picture(name), null, String(name));
  for (const [what, bytes] of [["html", "<html><script>1</script></html>"], ["svg", "<svg xmlns='x'/>"], ["a wave file", Buffer.from("RIFF\0\0\0\0WAVEfmt ")], ["nothing", ""], ["too large", Buffer.concat([FAKE_PICTURE, Buffer.alloc(MAX_PICTURE_BYTES)])]]) {
    writeFileSync(file, bytes);
    assert.equal(await reader(t, dir).fiefs.picture(FAKE_PICTURE_NAME), null, what);
  }
  rmSync(file);
  assert.equal(await reader(t, dir).fiefs.picture(FAKE_PICTURE_NAME), null, "missing");
  mkdirSync(file);
  assert.equal(await reader(t, dir).fiefs.picture(FAKE_PICTURE_NAME), null, "a folder");
  assert.equal(isWebp(FAKE_PICTURE), true);
});

test("folder: links are not followed, for the list, a picture, or the pictures folder", { skip: process.platform === "win32" }, async (t) => {
  const outside = writeFakeFiefs(tmp(t));
  const picture = join("pictures", FAKE_PICTURE_NAME);
  const a = tmp(t);
  symlinkSync(join(outside, "fiefs.json"), join(a, "fiefs.json"));
  const list = reader(t, a);
  assert.equal(await list.fiefs.current(), null, "the list");
  assert.equal(list.said[0][0], "map.fiefs_refused");
  assert.equal(list.said[0][1].why, "link");
  assert.match(list.said[0][1].fix, /not links/);
  const b = writeFakeFiefs(tmp(t));
  rmSync(join(b, picture)); symlinkSync(join(outside, picture), join(b, picture));
  assert.equal(await reader(t, b).fiefs.picture(FAKE_PICTURE_NAME), null, "a picture");
  const c = writeFakeFiefs(tmp(t));
  rmSync(join(c, "pictures"), { recursive: true }); symlinkSync(join(outside, "pictures"), join(c, "pictures"));
  const pictures = reader(t, c);
  for (let i = 0; i < 3; i++) { assert.equal(await pictures.fiefs.picture(FAKE_PICTURE_NAME), null, "the folder of the pictures"); await pictures.later(); }
  const lines = pictures.said.filter(([e]) => e === "map.fiefs_picture_refused");
  assert.equal(lines.length, 1, "said once for a list");
  assert.equal(lines[0][1].why, "link");
  assert.match(lines[0][1].fix, /not links/);
  const inside = writeFakeFiefs(tmp(t));
  renameSync(join(inside, picture), join(inside, "other.webp")); symlinkSync(join(inside, "other.webp"), join(inside, picture));
  const own = reader(t, inside);
  assert.equal(await own.fiefs.picture(FAKE_PICTURE_NAME), null, "a link that stays inside the folder");
  assert.equal(own.said.at(-1)[1].why, "link");
  assert.ok(![...list.said, ...pictures.said, ...own.said].some((line) => /\/|webp|json/.test(JSON.stringify(line).replaceAll("fiefs.json", ""))), "no path and no picture's name");
});

// A folder whose reads the test answers: `reads` holds what was asked, in order.
function slowReader(t, answer, readMs = 20) {
  const reads = [];
  const clock = { t: 0 };
  const said = [];
  const read = (_root, path) => { const name = path.split(/[\\/]/).at(-1); reads.push(name); return answer(name, reads.length); };
  return { reads, clock, said, fiefs: createFiefs("anywhere", { mapKeys: KEYS, now: () => clock.t, log: (event, fields) => said.push([event, fields]), read, readMs }) };
}
const listBytes = () => Buffer.from(JSON.stringify(fakeFiefs()));

test("folder: a drive that hangs is given up, keeps the last good list, and never holds more than two of Node's four file threads", async (t) => {
  let hang = false;
  const { fiefs, reads, clock, said } = slowReader(t, (name) => (hang ? new Promise(() => {}) : Promise.resolve(name === "fiefs.json" ? listBytes() : FAKE_PICTURE)));
  const good = await fiefs.current();
  hang = true;
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null, "the picture is given up, the request is answered");
  for (let i = 0; i < MAX_READS + 3; i++) { clock.t += CHECK_MS; assert.equal(await fiefs.current(), good, "the last good list stays"); }
  assert.equal(reads.length, 1 + MAX_READS, "no read is started while that many hang");
  assert.ok(MAX_READS < 4, "threads are left for the page's own files");
  assert.deepEqual([...new Set(said.filter(([e]) => e === "map.fiefs_refused").map(([, f]) => f.why))], ["slow"]);
});

test("folder: a read that was given up does not count against the picture: the next ask reads it", async (t) => {
  const { fiefs } = slowReader(t, (name, n) => (name === "fiefs.json" ? Promise.resolve(listBytes()) : n === 2 ? new Promise((yes) => { setTimeout(() => yes(FAKE_PICTURE), 60); }) : Promise.resolve(FAKE_PICTURE)));
  assert.equal(await fiefs.picture(FAKE_PICTURE_NAME), null);
  assert.deepEqual((await fiefs.picture(FAKE_PICTURE_NAME)).bytes, FAKE_PICTURE);
});

test("folder: more pictures asked for at once than are read at once all come, each after its turn", async (t) => {
  const names = Array.from({ length: 9 }, (_, i) => `${String(i).repeat(32)}.webp`);
  const list = Buffer.from(JSON.stringify(fakeFiefs({ fiefs: names.map((picture, i) => ({ id: `n${i}`, name: "Example Hold", x: 0, y: 0, picture })) })));
  let now = 0;
  let most = 0;
  const { fiefs } = slowReader(t, async (name) => {
    if (name === "fiefs.json") return list;
    most = Math.max(most, ++now);
    await new Promise((yes) => { setTimeout(yes, 2); });
    now -= 1;
    return FAKE_PICTURE;
  }, 5000);
  const got = await Promise.all(names.map((n) => fiefs.picture(n)));
  assert.equal(got.filter(Boolean).length, 9);
  assert.equal(most, MAX_READS);
});

test("folder: many asks for a picture at once are one read, and a picture that is not usable is not read again until the next look", async (t) => {
  let body = Buffer.from("<html>");
  const list = listBytes();
  const { fiefs, reads, clock } = slowReader(t, (name) => Promise.resolve(name === "fiefs.json" ? list : body));
  assert.deepEqual(await Promise.all(Array.from({ length: 20 }, () => fiefs.picture(FAKE_PICTURE_NAME))), Array(20).fill(null));
  await fiefs.picture(FAKE_PICTURE_NAME);
  assert.equal(reads.filter((n) => n === FAKE_PICTURE_NAME).length, 1);
  body = FAKE_PICTURE; // put right under the same list
  clock.t += CHECK_MS;
  assert.deepEqual((await fiefs.picture(FAKE_PICTURE_NAME)).bytes, FAKE_PICTURE);
});

test("folder: the tag of a picture is made from its bytes, so another picture under the same name is fetched anew once the list changes", async (t) => {
  let body = FAKE_PICTURE;
  let list = listBytes();
  const { fiefs, clock } = slowReader(t, (name) => Promise.resolve(name === "fiefs.json" ? list : body));
  const first = (await fiefs.picture(FAKE_PICTURE_NAME)).etag;
  body = Buffer.concat([FAKE_PICTURE, Buffer.from("x")]);
  list = Buffer.concat([list, Buffer.from(" ")]);
  clock.t += CHECK_MS;
  assert.notEqual((await fiefs.picture(FAKE_PICTURE_NAME)).etag, first);
});

// ---- the setting ----------------------------------------------------------------------------------------------------------------------

test("setting: off when unset; an absolute folder of its own; the message names the setting, never the path", (t) => {
  assert.ok(SETTING_NAMES.includes("FIEFS_DIR"));
  for (const v of [undefined, "", "   "]) assert.equal(parseFiefsDir(v), "");
  const refusal = (v, o) => { try { parseFiefsDir(v, o); } catch (e) { assert.ok(e instanceof MapConfigError); return e.message; } return null; };
  for (const v of ["fiefs", "./fiefs", "../x", "~/fiefs", "/srv/a\u0000b"]) assert.match(refusal(v), /KYNES_FIEFS_DIR must be an absolute path/, v);
  const dir = tmp(t);
  assert.equal(parseFiefsDir(dir), dir);
  assert.equal(parseFiefsDir(join(dir, "not-mounted-yet")), join(dir, "not-mounted-yet"), "a drive that is not there does not stop the map");
  const env = { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: join(dir, "key") };
  writeFileSync(env.KYNES_API_KEY_FILE, "dak_00000000_fake");
  assert.equal(loadMapConfig(env).fiefsDir, "");
  assert.equal(loadMapConfig({ ...env, KYNES_FIEFS_DIR: dir }).fiefsDir, dir);
  assert.equal(fiefsWarning({ fiefsDir: "" }), null);
  assert.match(fiefsWarning({ fiefsDir: dir }), /everybody who can open this map.*names, characters, positions and pictures/);
  assert.ok(!fiefsWarning({ fiefsDir: dir }).includes(dir));
});

test("setting: a whole disk and the system's folders are refused, also behind a link or dots", { skip: process.platform === "win32" }, (t) => {
  for (const v of ["/", "//", "/etc", "/etc/", "/etc/kynes", "/proc/1", "/root", "/usr/share", "/srv/../etc", "/dev/shm"]) assert.throws(() => parseFiefsDir(v), /not a whole disk or a system folder/, v);
  for (const v of ["/srv/fiefs", "/mnt/disk/fiefs/", "/var/lib/kynes/fiefs", "/etcetera/fiefs"]) assert.equal(parseFiefsDir(v), v.replace(/\/$/, ""), v);
  // Where a link leads is not looked up at start: on a drive that hangs that would hold the whole service up before it listens. The first read judges it.
  for (const target of ["/etc", "/"]) {
    const link = join(tmp(t), "fiefs");
    symlinkSync(target, link);
    assert.equal(parseFiefsDir(link), link, "judged by its name only");
  }
});

test("folder: a folder that is a link to a system folder or a whole disk is refused at the first read, and the log says what to do", { skip: process.platform === "win32" }, async (t) => {
  for (const target of ["/etc", "/"]) {
    const link = join(tmp(t), "fiefs");
    symlinkSync(target, link);
    const { fiefs, said } = reader(t, link);
    assert.equal(await fiefs.current(), null);
    const [[event, fields]] = said;
    assert.deepEqual([event, fields.why], ["map.fiefs_refused", "system-folder"]);
    assert.match(fields.fix, /KYNES_FIEFS_DIR/);
    assert.ok(!JSON.stringify(said).includes(link));
  }
  const real = writeFakeFiefs(tmp(t));
  const link = join(tmp(t), "fiefs");
  symlinkSync(real, link);
  assert.ok(await reader(t, link).fiefs.current(), "a link to a folder of its own is fine");
});

// ---- the routes -----------------------------------------------------------------------------------------------------------------------

async function service(t, fiefs, basePath = "") {
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "", basePath };
  const hub = { status: () => ({}), subscribe: () => () => {}, history: () => [], historySpan: () => 0 };
  const server = await new Promise((ok) => { const s = createMapApp({ config, hub, store: {}, fiefs }).listen(0, "127.0.0.1", () => ok(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}${basePath}`;
}

test("routes: the list and a picture, with the right type and no shared cache; writes and unknown names are refused", async (t) => {
  const { fiefs } = reader(t, writeFakeFiefs(tmp(t)));
  for (const base of ["", "/kynes"]) {
    const url = await service(t, fiefs, base);
    const list = await fetch(`${url}/api/map/fiefs`);
    assert.equal(list.status, 200);
    assert.match(list.headers.get("content-type"), /^application\/json/);
    assert.equal(list.headers.get("cache-control"), "private, no-cache");
    assert.equal((await list.json()).fiefs[0].name, "Sandstone Hold");
    assert.equal((await fetch(`${url}/api/map/fiefs`, { headers: { "if-none-match": list.headers.get("etag") } })).status, 304);
    const picture = await fetch(`${url}/api/map/fiefs/${FAKE_PICTURE_NAME}`);
    assert.equal(picture.headers.get("content-type"), "image/webp");
    assert.equal(picture.headers.get("x-content-type-options"), "nosniff");
    assert.equal(picture.headers.get("cache-control"), "private, no-cache", "asked for again each time, so one that was taken away is not shown from a copy");
    assert.equal((await fetch(`${url}/api/map/fiefs/${FAKE_PICTURE_NAME}`, { headers: { "if-none-match": picture.headers.get("etag") } })).status, 304);
    assert.match(picture.headers.get("content-security-policy"), /script-src 'self'/);
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), FAKE_PICTURE);
    for (const name of ["fiefs.json", `${"f".repeat(32)}.webp`, "..%2ffiefs.json", "%00"]) assert.ok([400, 404].includes((await fetch(`${url}/api/map/fiefs/${name}`)).status), name);
    assert.equal((await fetch(`${url}/api/map/fiefs`, { method: "POST" })).status, 405);
    assert.match(await (await fetch(`${url}/`)).text(), base ? /<html lang="en" data-fiefs="1" data-base="\/kynes">/ : /<html lang="en" data-fiefs="1">/);
  }
});

test("routes: a browser that holds a picture is told it is gone once the list no longer names it", async (t) => {
  const dir = writeFakeFiefs(tmp(t));
  const { fiefs, later } = reader(t, dir);
  const url = `${await service(t, fiefs)}/api/map/fiefs/${FAKE_PICTURE_NAME}`;
  const etag = (await fetch(url)).headers.get("etag");
  writeFileSync(join(dir, "fiefs.json"), JSON.stringify(fakeFiefs({ fiefs: [] })));
  later();
  const gone = await fetch(url, { headers: { "if-none-match": etag } });
  assert.equal(gone.status, 404);
  assert.match(gone.headers.get("cache-control"), /no-store/, "no cache in between keeps the 404 for when it is back");
});

test("routes: with the setting off there is no route and the page is the file as it ships", async (t) => {
  const url = await service(t, null);
  assert.equal((await fetch(`${url}/api/map/fiefs`)).status, 404);
  assert.equal((await fetch(`${url}/api/map/fiefs/${FAKE_PICTURE_NAME}`)).status, 404);
  assert.equal((await (await fetch(`${url}/`)).text()).replaceAll("\r\n", "\n"), read("src/map/web/index.html"));
  assert.throws(() => renderIndex("<html>", "", { fiefs: true }), /sub-fiefs/);
  assert.match(read("src/map/main.js"), /config\.fiefsDir \? createFiefs\(config\.fiefsDir/);
});

test("routes: a list that is not there is a 404 that says nothing of why", async (t) => {
  const { fiefs } = reader(t, tmp(t));
  const r = await fetch(`${await service(t, fiefs)}/api/map/fiefs`);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: "no sub-fiefs" });
});

// ---- the page -------------------------------------------------------------------------------------------------------------------------

const COPIES = [{ key: "HaggaBasin-1", partition: 1, name: "Sietch Example", default: true }, { key: "HaggaBasin-37", partition: 37, name: "Sietch Other", default: false }];
const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });

async function page(t, { fiefs = true, readFiefList, list = () => json(listOf(), { etag: "f1" }), data = () => json({ rows: [], instance: 1 }, { etag: "d" }), copies = COPIES, maps = ["HaggaBasin", "DeepDesert"], now } = {}) {
  const asked = [];
  const sources = [];
  const fetchImpl = async (url, o) => {
    asked.push([String(url), o?.headers]);
    if (String(url).endsWith("/config")) return json({ maps: maps.map((key) => ({ key, bounds: { minX: 0, maxX: 1, minY: 0, maxY: 1 } })), kinds: [], instances: { HaggaBasin: copies } });
    if (/\/fiefs$/.test(url)) return list(o);
    if (/\/data/.test(url)) return data(url);
    return json({ frames: [] });
  };
  class Source { constructor() { this.on = {}; sources.push(this); this.close = () => {}; } addEventListener(n, fn) { this.on[n] = fn; } }
  const store = createStore({ fetchImpl, EventSourceImpl: Source, fiefs, readFiefList, now });
  t.after(() => { clearInterval(store.s.poll); clearInterval(store.s.framer); });
  await store.loadConfig();
  const mine = () => store.s.items.filter((i) => i.cat === "fief").map((i) => i.title);
  return { store, asked, sources, mine, snap: (p) => sources.at(-1).on.snap({ data: JSON.stringify({ objects: [], ...p }) }) };
}

test("page: it asks for the list only when the page is marked for it, and main.js reads the mark", async (t) => {
  const off = await page(t, { fiefs: false });
  off.store.startFiefs();
  await off.store.openMap("HaggaBasin");
  assert.ok(!off.asked.some(([u]) => /fiefs/.test(u)));
  assert.match(read("src/map/web/js/main.js"), /fiefs: hasRegister \|\| document\.documentElement\.dataset\.fiefs === "1"/);
  assert.match(read("src/map/web/index.html"), /<html lang="en">/, "the page ships unmarked");
});

test("page: drawn on the sietch the list names and on no other sietch or map, whichever comes first, the list or the places", async (t) => {
  for (const early of [true, false]) {
    const p = await page(t);
    if (early) await p.store.loadFiefs();
    await p.store.openMap("HaggaBasin");
    if (!early) { assert.deepEqual(p.mine(), []); await p.store.loadFiefs(); }
    assert.deepEqual(p.mine(), ["Example Hold"], `list first: ${early}`);
    assert.ok(p.store.s.byUid.get("m:1"));
    await p.store.openMap("HaggaBasin", 37);
    assert.deepEqual(p.mine(), [], "the other sietch");
    await p.store.openMap("DeepDesert");
    assert.deepEqual(p.mine(), [], "another map");
    await p.store.openMap("HaggaBasin", 1);
    assert.deepEqual(p.mine(), ["Example Hold"]);
  }
});

test("page: a sietch that gets its name later, or loses it, is followed", async (t) => {
  const p = await page(t, { copies: [{ ...COPIES[0], name: "Hagga Basin 1" }] });
  await p.store.loadFiefs();
  await p.store.openMap("HaggaBasin");
  assert.deepEqual(p.mine(), []);
  p.snap({ instance: 1, instances: [COPIES[0]] });
  assert.deepEqual(p.mine(), ["Example Hold"]);
  p.snap({ instance: 1, instances: [{ ...COPIES[0], name: "Sietch Renamed" }] });
  assert.deepEqual(p.mine(), []);
});

const names2 = { hagga: "Example Hold", named: "Example Tower", other: "Example Cellar", polar: "<b>Example</b> Ice Hold" };

test("page: version 2: each map shows its own sub-fiefs, and a named sietch only its own, whichever comes first, the list or the places", async (t) => {
  for (const early of [true, false]) {
    const p = await page(t, { maps: V2_KEYS, list: () => json(V2, { etag: "v2" }) });
    if (early) await p.store.loadFiefs();
    await p.store.openMap("HaggaBasin");
    if (!early) await p.store.loadFiefs();
    assert.deepEqual(p.mine(), [names2.hagga, names2.named], `list first: ${early}`);
    await p.store.openMap("HaggaBasin", 37);
    assert.deepEqual(p.mine(), [names2.hagga, names2.other]);
    await p.store.openMap("PolarCap");
    assert.deepEqual(p.mine(), [names2.polar]);
    assert.equal(p.store.s.byUid.has("m:7"), false);
    await p.store.openMap("DeepDesert");
    assert.deepEqual(p.mine(), []);
    await p.store.openMap("HaggaBasin", 1);
    assert.deepEqual(p.mine(), [names2.hagga, names2.named]);
  }
});

test("page: version 2: while the sietch has no known name only the sub-fiefs of every sietch are drawn; its name brings the rest", async (t) => {
  const p = await page(t, { maps: V2_KEYS, list: () => json(V2), copies: [] });
  await p.store.loadFiefs();
  await p.store.openMap("HaggaBasin");
  assert.deepEqual(p.mine(), [names2.hagga]);
  p.snap({ instance: 1, instances: COPIES });
  assert.deepEqual(p.mine(), [names2.hagga, names2.named]);
  p.snap({ instance: 1, instances: [{ ...COPIES[0], name: "Sietch Renamed" }] });
  assert.deepEqual(p.mine(), [names2.hagga]);
});

test("page: what is drawn is put together again only when other sub-fiefs are to be shown, and a place stays the same object", async (t) => {
  for (const [list, renamed] of [[V2, 1], [listOf({ sietch: undefined }), 0]]) {
    const p = await page(t, { maps: V2_KEYS, list: () => json(list) });
    await p.store.loadFiefs();
    await p.store.openMap("HaggaBasin");
    p.snap({ instance: 1, instances: COPIES });
    let drawn = 0;
    p.store.on("static", () => { drawn += 1; });
    const before = p.store.s.fiefItems;
    for (let i = 0; i < 3; i++) p.snap({ instance: 1, instances: COPIES });
    assert.equal(drawn, 0, `version ${list.v}: a snapshot that changes nothing`);
    assert.equal(p.store.s.fiefItems, before);
    p.snap({ instance: 1, instances: [{ ...COPIES[0], name: "Sietch Renamed" }] });
    assert.equal(drawn, renamed, `version ${list.v}: another name for the sietch`);
    assert.equal(p.store.s.fiefItems[0], before[0], "an open card of it is not drawn again");
  }
});

test("page: version 2: a later list that is broken, or a busy service, changes nothing; the next good one, of either version, is taken; a list that is gone clears", async (t) => {
  let answer = () => json(V2, { etag: "a" });
  const p = await page(t, { maps: V2_KEYS, list: () => answer() });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  const shown = [names2.hagga, names2.named];
  for (const bad of [() => json(list2(two({ character: 5 }))), () => json({ ...V2, v: 3 }), () => new Response("no", { status: 503 }), () => new Response("<html>"), () => { throw new Error("offline"); }]) { answer = bad; await p.store.loadFiefs(); assert.deepEqual(p.mine(), shown); }
  answer = () => json(listOf());
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Hold"]);
  assert.equal(p.store.s.byUid.has("m:7"), false);
  answer = () => json(list2(two({ id: "9", name: "Second Hold" })));
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Second Hold"]);
  answer = () => new Response("{}", { status: 404 });
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), []);
});

test("page: version 2 comes to a service that reads version 1 only: an open page keeps what it shows until the service is restarted, then shows none", async (t) => {
  let answer = () => json(listOf(), { etag: "old" });
  const p = await page(t, { list: () => answer() });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  answer = () => new Response(null, { status: 304 }); // it refused the new file and still answers with its last good list
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Hold"]);
  answer = () => new Response(JSON.stringify({ error: "no sub-fiefs" }), { status: 404 }); // restarted: it has no good list any more
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), []);
  assert.equal(p.store.s.byUid.has("m:1"), false);
});

// ---- a member's own change (#479) -----------------------------------------------------------------------------------------------------

const OWN = { id: "own1", map: "HaggaBasin", sietch: "Sietch Example", name: "Example Camp", member: "example", character: "Example Pilot", x: 500, y: 600, picture: FAKE_PICTURE_NAME };
const OTHER_PICTURE = `${"f".repeat(32)}.webp`;
const settled = async () => { for (let i = 0; i < 5; i++) await new Promise((ok) => setImmediate(ok)); };

test("own change: a new sub-fief shows at once on its map and sietch, beside a list of either version or none, and without a picture until the list names it", async (t) => {
  for (const [what, list] of [["version 1", () => json(listOf())], ["version 2", () => json({ v: 2, fiefs: [] })], ["none", () => new Response("{}", { status: 404 })]]) {
    const p = await page(t, { maps: V2_KEYS, list });
    await p.store.openMap("HaggaBasin");
    await p.store.loadFiefs();
    let drawn = 0;
    p.store.on("static", () => { drawn += 1; });
    p.store.showFief(OWN);
    assert.ok(p.mine().includes("Example Camp"), what);
    assert.equal(drawn, 1);
    const place = p.store.s.byUid.get("m:own1");
    assert.deepEqual([place.character, place.x, place.y, place.picture, picturePath(place)], ["Example Pilot", 500, 600, "", null]);
    await p.store.openMap("HaggaBasin", 37);
    assert.ok(!p.mine().includes("Example Camp"), "another sietch");
    await p.store.openMap("PolarCap");
    assert.deepEqual(p.mine(), [], "another map");
  }
});

test("own change: an older list read after it does not take it away; the list that has it takes over", async (t) => {
  let list = { v: 2, fiefs: [] };
  const p = await page(t, { maps: V2_KEYS, list: () => json(list) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  p.store.showFief(OWN);
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Camp"]);
  list = { v: 2, fiefs: [OWN] };
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Camp"], "once, not twice");
  assert.equal(p.store.s.byUid.get("m:own1").picture, FAKE_PICTURE_NAME);
  p.store.showFief({ ...OWN, picture: OTHER_PICTURE }); // a new picture
  assert.deepEqual([p.mine(), p.store.s.byUid.get("m:own1").picture], [["Example Camp"], ""]);
  await p.store.loadFiefs();
  assert.equal(p.store.s.byUid.get("m:own1").picture, "", "the list still has the old one");
  list = { v: 2, fiefs: [{ ...OWN, picture: OTHER_PICTURE }] };
  await p.store.loadFiefs();
  assert.equal(p.store.s.byUid.get("m:own1").picture, OTHER_PICTURE);
  list = { v: 2, fiefs: [] };
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), [], "the list has taken over: one that is taken out of it goes");
});

test("own change: a picture that waits for approval is not on the map; the old one stays, and the list takes over when it is approved (#509)", async (t) => {
  let list = { v: 2, fiefs: [OWN] };
  const p = await page(t, { maps: V2_KEYS, list: () => json(list) });
  const shown = () => p.store.s.byUid.get("m:own1").picture;
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  p.store.showFief({ ...OWN, waiting: OTHER_PICTURE });
  assert.equal(shown(), FAKE_PICTURE_NAME, "the old one, at once");
  p.store.hideFief("own1");
  list = { v: 2, fiefs: [] };
  await p.store.loadFiefs();
  const { picture, ...none } = OWN;
  assert.ok(picture);
  p.store.showFief({ ...none, id: "own2", waiting: OTHER_PICTURE });
  assert.equal(p.store.s.byUid.get("m:own2").picture, "", "a first one waits");
  list = { v: 2, fiefs: [{ ...none, id: "own2", picture: OTHER_PICTURE }] }; // approved before any list had the sub-fief
  await p.store.loadFiefs();
  assert.equal(p.store.s.byUid.get("m:own2").picture, OTHER_PICTURE);
});

test("the list: what a service says there of a waiting or refused picture by mistake goes nowhere (#509)", async (t) => {
  const p = await page(t, { maps: V2_KEYS, list: () => json({ v: 2, fiefs: [{ ...OWN, picture: undefined, waiting: OTHER_PICTURE, refused: true }] }) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  assert.doesNotMatch(JSON.stringify([p.store.s.fiefs, p.store.s.byUid.get("m:own1")]), /waiting|refused|ffff/);
});

test("own change: a removed one goes at once and does not come back with an older list; the others stay", async (t) => {
  let list = { v: 2, fiefs: [OWN, { ...OWN, id: "own2", name: "Example Hold" }] };
  const p = await page(t, { maps: V2_KEYS, list: () => json(list) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  p.store.hideFief("own1");
  assert.deepEqual(p.mine(), ["Example Hold"]);
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Hold"]);
  p.store.showFief({ ...OWN, id: "own3" }); // put up and removed before any list had it
  p.store.hideFief("own3");
  list = { v: 2, fiefs: [{ ...OWN, id: "own3" }] }; // written in between
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), []);
});

test("own change: the list is asked for sooner until it has the change, and after a quarter of an hour the list is right", async (t) => {
  let list = { v: 2, fiefs: [] };
  const p = await page(t, { maps: V2_KEYS, list: () => json(list) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  const reads = () => p.asked.filter(([u]) => /\/fiefs$/.test(u)).length;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const after = async (ms) => { t.mock.timers.tick(ms); await settled(); return reads(); };
  p.store.showFief(OWN);
  assert.deepEqual([reads(), await after(1_999), await after(1), await after(34_999), await after(1), await after(60_000), await after(600_000)], [1, 1, 2, 2, 3, 4, 4], "three times, then as always");
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Camp"]);
  await after(300_000);
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), [], "it is not in the list after all");
  const before = reads();
  list = { v: 2, fiefs: [OWN] };
  p.store.showFief(OWN);
  assert.equal(await after(2_000), before + 1);
  assert.equal(await after(200_000), before + 1, "the list has it: no more");
});

test("own change: a second change while the list is being asked for after the first does not double the asking", async (t) => {
  let hold = null;
  const p = await page(t, { maps: V2_KEYS, list: () => (hold ? new Promise((ok) => hold.push(ok)) : json({ v: 2, fiefs: [] })) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  const reads = () => p.asked.filter(([u]) => /\/fiefs$/.test(u)).length;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  hold = [];
  p.store.showFief(OWN);
  t.mock.timers.tick(2_000);
  await settled();
  p.store.showFief({ ...OWN, id: "own2" }); // the first read is still out
  hold[0](json({ v: 2, fiefs: [] }));
  hold = null;
  await settled();
  const before = reads();
  for (const ms of [2_000, 35_000, 60_000, 600_000]) { t.mock.timers.tick(ms); await settled(); }
  assert.equal(reads() - before, 3, "the three of the second change, and none of the first");
});

test("own change: the member's own list, asked for afterwards, settles it; one asked for before does not", async (t) => {
  let time = 1_000_000;
  const list = { v: 2, fiefs: [OWN] };
  const p = await page(t, { maps: V2_KEYS, now: () => time, list: () => json(list) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  p.store.showFief({ ...OWN, id: "own2", name: "Example Hold" });
  p.store.hideFief("own1");
  p.store.settleFiefs([OWN], time - 1); // read before the two changes
  p.store.settleFiefs([OWN], time); // and in the same moment
  assert.deepEqual(p.mine(), ["Example Hold"]);
  time += 1000;
  p.store.settleFiefs([{ ...OWN, id: "own2", name: "Example Tower" }], time); // changed on another device
  assert.deepEqual(p.mine(), ["Example Tower"]);
  p.store.settleFiefs([], time); // removed there
  assert.deepEqual(p.mine(), []);
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), [], "the older list still has the first one");
  p.store.settleFiefs([OWN], time); // it was not removed after all
  assert.deepEqual(p.mine(), ["Example Camp"]);
  p.store.hideFief("own1");
  time += 1000;
  p.store.settleFiefs([], time, true); // another member signs in: their list says nothing of this one
  assert.deepEqual(p.mine(), ["Example Camp"]);
});

test("page: the answer of an earlier read that comes after a later one is not used", async (t) => {
  const waiting = [];
  const p = await page(t, { maps: V2_KEYS, list: () => new Promise((ok) => waiting.push(ok)) });
  await p.store.openMap("HaggaBasin");
  const first = p.store.loadFiefs();
  const second = p.store.loadFiefs();
  await settled();
  waiting[1](json({ v: 2, fiefs: [OWN] }));
  await second;
  waiting[0](json({ v: 2, fiefs: [] }));
  await first;
  assert.deepEqual(p.mine(), ["Example Camp"]);
});

test("register: the list is read by it alone; the open address is never asked, at the start and after a change of the member's own", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const tags = [];
  const answers = [{ list: { v: 2, fiefs: [OWN] }, etag: 'W/"1"' }, { notModified: true }];
  const p = await page(t, { maps: V2_KEYS, readFiefList: async (tag) => { tags.push(tag); return answers.shift() ?? { notModified: true }; } });
  p.store.startFiefs();
  await p.store.openMap("HaggaBasin");
  t.mock.timers.tick(300_000);
  await settled();
  assert.deepEqual(tags, [], "when to read is for the page to say");
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Camp"]);
  await p.store.loadFiefs();
  p.store.hideFief("own1");
  t.mock.timers.tick(2_000);
  await settled();
  assert.deepEqual(tags, [null, 'W/"1"', 'W/"1"']);
  assert.ok(!p.asked.some(([u]) => /fiefs/.test(u)));
});

test("register: an error of the page itself while it puts a good list together is in the console; what is shown stays, and the next list counts (#503)", async (t) => {
  const told = t.mock.method(console, "error", () => {});
  const tags = [];
  const answers = [{ list: { v: 2, fiefs: [OWN] }, etag: "1" }, { list: { v: 2, fiefs: [OWN, null] }, etag: "2" }, { list: { v: 2, fiefs: [{ ...OWN, name: "Example Hold" }] }, etag: "3" }];
  const p = await page(t, { maps: V2_KEYS, readFiefList: async (tag) => { tags.push(tag); return answers.shift(); } });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  await p.store.loadFiefs();
  assert.equal(told.mock.callCount(), 1);
  assert.ok(told.mock.calls[0].arguments[0] instanceof TypeError);
  assert.deepEqual(p.mine(), ["Example Camp"]);
  await p.store.loadFiefs();
  assert.deepEqual([tags, p.mine()], [[null, "1", "1"], ["Example Hold"]], "the one that failed is not taken for read");
});

test("register: an error while the list is read is in the console when it is the page's own, and not when a call failed (#503)", async (t) => {
  const told = t.mock.method(console, "error", () => {});
  let error = Object.assign(new Error("x"), { code: "down" });
  const p = await page(t, { maps: V2_KEYS, readFiefList: async () => { throw error; } });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  assert.equal(told.mock.callCount(), 0);
  error = new TypeError("example fault");
  await p.store.loadFiefs();
  assert.deepEqual(told.mock.calls.map((c) => c.arguments[0]), [error]);
});

test("register: signed out, everything goes at once: the list, the member's own changes, and a list that is still on its way", async (t) => {
  let late = null;
  const p = await page(t, { maps: V2_KEYS, readFiefList: () => (late === null ? Promise.resolve({ list: { v: 2, fiefs: [OWN] }, etag: "1" }) : new Promise((done) => { late = done; })) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  p.store.showFief({ ...OWN, id: "own2", name: "Example Hold" });
  assert.deepEqual(p.mine(), ["Example Camp", "Example Hold"]);
  let drawn = 0;
  p.store.on("static", () => { drawn += 1; });
  late = undefined;
  const reading = p.store.loadFiefs();
  p.store.dropFiefs();
  assert.deepEqual([p.mine(), p.store.s.byUid.has("m:own1"), p.store.s.fiefs, drawn], [[], false, null, 1]);
  late({ list: { v: 2, fiefs: [OWN] }, etag: "2" });
  await reading;
  assert.deepEqual(p.mine(), [], "an answer from before");
  late = null;
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Camp"], "the next one counts, and the change of the member before is gone");
});

test("register: a link to a sub-fief waits for the list, and is given up when nobody is signed in", async (t) => {
  const p = await page(t, { maps: V2_KEYS, readFiefList: async () => { throw Object.assign(new Error("x"), { code: "down" }); } });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  assert.equal(p.store.s.fiefsAwaited, true);
  let told = 0;
  p.store.on("static", () => { told += 1; });
  p.store.dropFiefs();
  assert.deepEqual([p.store.s.fiefsAwaited, told], [false, 1]);
  p.store.dropFiefs();
  assert.equal(told, 1, "said once");
});

test("register: the filter panel has a row that says why none is shown, and no such row without a reason", () => {
  const note = "To see members' sub-fiefs, sign in on the website this map belongs to.";
  const group = (more) => buildTree({ items: [], mapKey: "HaggaBasin", ...more }).groups.find((g) => g.key === "fief");
  assert.deepEqual([group({ fiefNote: note }).note, group({ fiefNote: note }).rows.length, group({ fiefNote: note }).n, group({ fiefNote: note }).emptyWords], [note, 1, 0, "not shown"]);
  assert.equal(group({ fiefNote: "" }), undefined);
  assert.equal(group({ items: [fiefItem(OWN)] }).note, "");
});

test("page: an entry taken out goes; a failed read or a list it cannot read changes nothing; a list that is gone clears", async (t) => {
  let answer = () => json(listOf({ fiefs: [one(), one({ id: "2", name: "Second Hold" })] }), { etag: "f1" });
  const p = await page(t, { list: (o) => answer(o) });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  assert.equal(p.mine().length, 2);
  let sent;
  answer = (o) => { sent = o.headers; return new Response(null, { status: 304 }); };
  await p.store.loadFiefs();
  assert.deepEqual(sent, { "if-none-match": "f1" });
  for (const bad of [() => new Response("no", { status: 500 }), () => new Response("<html>"), () => json({ v: 1 }), () => { throw new Error("offline"); }]) { answer = bad; await p.store.loadFiefs(); assert.equal(p.mine().length, 2); }
  answer = () => json(listOf(), { etag: "f2" });
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), ["Example Hold"]);
  assert.equal(p.store.s.byUid.has("m:2"), false);
  answer = () => new Response("{}", { status: 404 });
  await p.store.loadFiefs();
  assert.deepEqual(p.mine(), []);
});

test("page: a first read that fails keeps a link waiting; a few failures, or an answer, end the wait", async (t) => {
  let answer = () => new Response("no", { status: 503 });
  const p = await page(t, { list: () => answer() });
  await p.store.openMap("HaggaBasin");
  await p.store.loadFiefs();
  assert.equal(p.store.s.fiefsAwaited, true, "the network failed once: the link still waits");
  answer = () => json(listOf());
  await p.store.loadFiefs();
  assert.equal(p.store.s.fiefsAwaited, false);
  const q = await page(t, { list: () => new Response("no", { status: 503 }) });
  for (let i = 0; i < 3; i++) await q.store.loadFiefs();
  assert.equal(q.store.s.fiefsAwaited, false, "not for ever");
  const gone = await page(t, { list: () => new Response("{}", { status: 404 }) });
  await gone.store.loadFiefs();
  assert.equal(gone.store.s.fiefsAwaited, false);
});

test("page: they are drawn although the Console does not answer", async (t) => {
  const p = await page(t, { data: () => new Response("{}", { status: 503 }) });
  await p.store.loadFiefs();
  await p.store.openMap("HaggaBasin");
  assert.deepEqual(p.mine(), ["Example Hold"]);
});

test("page: a link to a sub-fief waits for the list, and is given up when the list is in without it", () => {
  const whole = { byUid: new Map(), loadedStaticOnce: true, nodes: null };
  assert.equal(linkedPlace("m:1", { ...whole, fiefsAwaited: true }).sel, "m:1");
  assert.equal(linkedPlace("m:1", { ...whole, fiefsAwaited: false }).sel, null);
  assert.equal(linkedPlace("s:poi:1", { ...whole, fiefsAwaited: true }).sel, null, "other links are as before");
});

test("page: a row of its own, found by either name, described with its member; the link holds the id and no name", () => {
  const item = fiefItem(one({ name: "Example Hold", member: "Somebody" }));
  assert.equal(item.uid, "m:1");
  const tree = buildTree({ items: [item], mapKey: "HaggaBasin" });
  const group = tree.groups.find((g) => g.key === "fief");
  assert.deepEqual([group.label, group.n, group.rows.map((r) => r.key)], ["Member sub-fiefs", 1, [FIEF_KIND]]);
  assert.equal(buildTree({ items: [], mapKey: "HaggaBasin" }).groups.some((g) => g.key === "fief"), false, "no row without a list");
  const find = (q, off = new Set()) => rankResults({ cands: [{ item, x: 0, y: 0 }], ref: { x: 0, y: 0 }, tokens: tokensOf(q), off });
  for (const q of ["example hold", "SOMEBODY", "sub-fief"]) assert.equal(find(q).total, 1, q);
  assert.equal(find("nothing").total, 0);
  assert.equal(find("example", new Set([FIEF_KIND])).offCount, 1);
  assert.deepEqual(describeMark({ item }, ""), { title: "Example Hold", detail: "Sub-fief of Somebody", spoken: "Example Hold, Sub-fief of Somebody" });
  assert.equal(describeMark({ item: fiefItem(one({ member: undefined })) }, "").detail, "Sub-fief");
  assert.equal(countWords("fief", 2), "2 member sub-fiefs");
  assert.equal(picturePath(item), `/api/map/fiefs/${FAKE_PICTURE_NAME}`);
  assert.equal(picturePath({ picture: "javascript:1" }), null);
  assert.equal(picturePath({}), null);
});

test("page: the character is found by the search and said with the member; the link still holds no name", () => {
  const item = fiefItem(two({ character: "Example Pilot", member: "Somebody" }));
  assert.equal(item.uid, "m:1");
  const find = (q) => rankResults({ cands: [{ item, x: 0, y: 0 }], ref: { x: 0, y: 0 }, tokens: tokensOf(q), off: new Set() }).total;
  for (const q of ["EXAMPLE pilot", "pilot", "somebody", "pilot somebody", "example hold", "sub-fief"]) assert.equal(find(q), 1, q);
  assert.equal(find("nothing"), 0);
  for (const [over, owner] of [[{}, "Example Pilot (example)"], [{ member: undefined }, "Example Pilot"], [{ character: undefined }, "example"], [{ member: undefined, character: undefined }, ""]]) {
    const one = fiefItem(two(over));
    assert.equal(fiefOwner(one), owner);
    assert.equal(describeMark({ item: one }, "").detail, owner ? `Sub-fief of ${owner}` : "Sub-fief");
  }
  assert.equal(fiefOwner({}), "", "any other place has none");
});

test("page: the card under the pointer says the name, whose it is and what it is, as text; version 1's is as it was", (t) => {
  const before = globalThis.document;
  t.after(() => { globalThis.document = before; });
  const node = (tag) => ({ nodeType: 1, tag, kids: [], setAttribute() {}, addEventListener() {}, append(k) { this.kids.push(k); } });
  globalThis.document = { createElement: node, createTextNode: (text) => ({ nodeType: 3, text }) };
  const words = (n) => (n.nodeType === 3 ? [n.text] : n.kids.flatMap(words));
  const card = (over) => words(fiefCard(fiefItem(two(over)), node("i")));
  assert.deepEqual(card({ character: undefined }), ["Example Hold", "example", "Member sub-fief"]);
  assert.deepEqual(card({ character: undefined, member: undefined }), ["Example Hold", "Member sub-fief"]);
  assert.deepEqual(card({ character: "<i>Example</i> Pilot" }), ["Example Hold", "<i>Example</i> Pilot (example)", "Member sub-fief"]);
  // #533: the player's own base on the same spot has a line of its own in the card
  assert.deepEqual(words(fiefCard(fiefItem(two({ character: undefined, member: undefined })), node("i"), "Your base (co-owner)")), ["Example Hold", "Member sub-fief", "Your base (co-owner)"]);
});

test("icon: a claim plate in every look, in its own colours, readable, never a danger; its source is on record", () => {
  assert.equal(hasIcon(FIEF_KIND), true);
  assert.equal(iconFile(FIEF_KIND), null, "drawn, not a file");
  assert.equal(isLandmark(FIEF_KIND), true);
  assert.equal(isHostile(FIEF_KIND), false);
  assert.equal(dotColor(FIEF_KIND), "#eaa540");
  const lum = (hex) => hexRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const frames = new Set();
  for (const skin of Object.keys(PAINT)) {
    const plan = paintPlan(FIEF_KIND, skin);
    assert.equal(plan.style, "plate");
    assert.equal(plan.recolour, false, "nothing re-colours it");
    for (const ink of plan.ink) assert.ok(contrast(ink, plan.fill) >= 7, `${skin}: the glyph on the plate`);
    assert.ok(contrast(plan.frame, plan.fill) >= 4.5, `${skin}: the frame on the plate`);
    frames.add(plan.frame);
  }
  assert.equal(frames.size, 4, "each look has its own");
  assert.equal(JSON.parse(read("src/map/web/icons/MANIFEST.json")).traced.find((t) => t.kind === FIEF_KIND).texture, "T_UI_IconMapMarkerBase_D");
  assert.match(read("NOTICE"), /T_UI_IconMapMarkerBase_D/);
});

test("marker: the TIP of the pointer is on the place, at every zoom; it is picked where it is seen; pointed at and selected it stays on the place", (t) => {
  const before = { document: globalThis.document, Path2D: globalThis.Path2D };
  t.after(() => Object.assign(globalThis, before));
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => (name in props ? props[name] : name === "measureText" ? (x) => ({ width: String(x).length * 7 }) : name === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /^create/.test(String(name)) ? () => ({ addColorStop() {} }) : (...args) => { calls.push([String(name), ...args]); }),
    set: (_, name, value) => { props[name] = value; return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: makeCanvas, querySelectorAll: () => [] };
  globalThis.Path2D = class { constructor(d) { this.d = d; } };
  const bounds = { minX: -400000, maxX: 400000, minY: -400000, maxY: 400000 };
  const item = fiefItem(one({ x: 1000, y: -2000 }));
  const cam = createCamera();
  cam.setBounds(bounds);
  const store = {
    s: { config: {}, mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds, grid: false, image: null }, items: [item], byUid: new Map([[item.uid, item]]), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => 0
  };
  const view = { skin: "survey", reduced: true, layers: { counts: true, labels: false, grid: false, picture: false, trails: false, rings: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  const { fit, tip } = PLATES[FIEF_KIND];
  const share = (fit[1] + tip * fit[2]) / 64; // where the tip is in the square, from the top
  assert.ok(share > 0.8 && share < 1);
  const sizes = [];
  for (const [zoom, state] of [[2, {}], [6, {}], [20, {}], [6, { hoverUid: item.uid }], [6, { selectedUid: item.uid }]]) {
    cam.zoom = cam.fitZoom * zoom; cam.fitted = false; [cam.cx, cam.cy] = [0, 0];
    Object.assign(view, { hoverUid: null, selectedUid: null }, state);
    calls.length = 0;
    renderer.draw(0, 0);
    const [x, y] = cam.toScreen(item.x, item.y);
    const draws = calls.filter((c) => c[0] === "drawImage" && c.length === 6 && c[4] === c[5]);
    assert.equal(draws.length, 1, `zoom ${zoom}`);
    const [, , left, top, size] = draws[0];
    assert.ok(Math.abs(left + size / 2 - x) < 0.01 && Math.abs(top + size * share - y) < 0.01, `zoom ${zoom}: the tip is at ${top + size * share}, the place at ${y}`);
    assert.equal(renderer.pick(x, top + size / 2, 0)?.item, item, "the plate itself is under the pointer");
    sizes.push(size);
  }
  assert.ok(sizes[3] > sizes[1] && sizes[4] > sizes[1], "a little larger while pointed at or selected");
  assert.equal(markLift("poi-cave"), 0, "every other mark stays centred on its place");
});

test("the page shows their words as text only", () => {
  for (const f of ["fiefs.js", "panels.js", "main.js"]) assert.doesNotMatch(read(`src/map/web/js/${f}`), /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, f);
});

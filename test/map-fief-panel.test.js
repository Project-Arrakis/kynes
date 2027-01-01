// "My sub-fiefs" (#482), the parts that need no page: pointing at the exact place with taps and keys, what is kept of the entries, the step an error belongs to,
// and the rules of a base name. browser/fief-panel.spec.js has the panel itself. All names and places are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createCamera } from "../src/map/web/js/camera.js";
import { createPointPicker } from "../src/map/web/js/pointPicker.js";
import { findClaimed, hasNewPicture, pictureState, readEntry, resumeStep, shrinkPicture, stepOf, waitWords } from "../src/map/web/js/fiefPanel.js";
import { PAINT } from "../src/map/web/js/icons.js";
import { keepPicture } from "../src/map/web/js/panels.js";
import { readName, REGISTER_CODES } from "../src/map/web/js/fiefRegister.js";
import { cleanName, NAME_FAULTS } from "../scripts/fake-register.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const BOUNDS = { minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 };
const SIZES = { desktop: [1440, 900, { l: 364, t: 64, r: 12, b: 40 }], phone: [375, 812, { l: 6, t: 106, r: 6, b: 160 }] };

function picking(size = "desktop", { reduced = true, from = null, keyboard = false } = {}) {
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  cam.resize(...SIZES[size]);
  let changes = 0;
  const picker = createPointPicker({ cam, reduced: () => reduced, onChange: () => { changes += 1; } });
  picker.start(BOUNDS, from, keyboard);
  return { cam, picker, changes: () => changes };
}
const metres = (cam) => 1 / cam.zoom / 100; // across one pixel

// ---- the pin --------------------------------------------------------------------------------------------------------------------------

for (const size of Object.keys(SIZES)) {
  test(`pin: a tap on the whole map (${size}) is not exact: the view goes in to 2 metres a pixel first, with the pin in the middle`, () => {
    const { cam, picker } = picking(size);
    assert.ok(metres(cam) > 8, "the whole map is too far out to be exact");
    assert.equal(picker.exact(), false);
    assert.equal(picker.tap(cam.ox + 40, cam.oy - 30), "flying");
    picker.tick();
    assert.ok(metres(cam) <= 2, `${metres(cam)} metres a pixel`);
    assert.equal(picker.exact(), true);
    const [sx, sy] = cam.toScreen(picker.pin().x, picker.pin().y);
    assert.ok(Math.hypot(sx - cam.ox, sy - cam.oy) < 0.01);
  });
}

test("pin: it is not exact while the view is still moving", () => {
  const { cam, picker, changes } = picking("desktop", { reduced: false });
  picker.tap(700, 400);
  assert.equal(picker.flying(), true);
  cam.step(cam.anim.t0 + cam.anim.ms * 0.98);
  picker.tick();
  assert.equal(picker.exact(), false, "almost there");
  const before = changes();
  cam.step(cam.anim.t0 + cam.anim.ms);
  picker.tick(); picker.tick();
  assert.deepEqual([picker.exact(), picker.flying(), changes() - before], [true, false, 1], "said once");
});

test("pin: a move that was stopped leaves it not exact, until the view is close and the pin is in it", () => {
  const { cam, picker } = picking("desktop", { reduced: false });
  picker.tap(700, 400);
  cam.step(cam.anim.t0 + 100);
  cam.panBy(3000, 0); // a drag ends the move
  picker.tick();
  assert.deepEqual([picker.exact(), picker.flying()], [false, false]);
  cam.zoomAt(1000, cam.ox, cam.oy); // close, but somewhere else
  picker.tick();
  assert.equal(picker.exact(), false, "the pin is not in sight");
  picker.goToPin();
  cam.step(cam.anim.t0 + cam.anim.ms);
  picker.tick();
  assert.equal(picker.exact(), true);
});

test("pin: one that lies behind the panel has not been seen: it is not exact, and it is shown again", () => {
  for (const [size, cover] of [["desktop", (cam) => cam.setSide(352)], ["phone", (cam) => cam.setSheet(300)]]) {
    const { cam, picker } = picking(size);
    picker.tap(cam.ox, cam.oy); picker.tick();
    const pin = picker.pin();
    cam.panBy(...(size === "desktop" ? [cam.w - 100 - cam.ox, 0] : [0, cam.h - 260 - cam.oy])); // where the panel will be
    cover(cam);
    picker.start(BOUNDS, pin);
    const [sx, sy] = cam.toScreen(pin.x, pin.y);
    assert.ok(Math.abs(sx - cam.ox) < 1 && Math.abs(sy - cam.oy) < 1, `${size}: in the middle of what is free`);
    picker.tick();
    assert.equal(picker.exact(), true, size);
  }
});

test("pin: close up, a tap is the place under it, a whole unit, and the next tap moves it", () => {
  const { cam, picker } = picking();
  picker.tap(700, 400); picker.tick();
  for (const [sx, sy] of [[500.25, 300.5], [901, 611], [640.75, 222]]) {
    const [wx, wy] = cam.toWorld(sx, sy);
    assert.equal(picker.tap(sx, sy), "set");
    assert.deepEqual(picker.pin(), { x: Math.round(wx), y: Math.round(wy) });
    assert.equal(picker.exact(), true);
  }
});

test("pin: outside the map's bounds nothing changes, and a place at the very edge stays inside", () => {
  const { cam, picker } = picking();
  const [sx, sy] = cam.toScreen(BOUNDS.maxX + 5000, 0);
  assert.equal(picker.tap(sx, sy), "outside");
  assert.equal(picker.pin(), null);
  const tight = { minX: -100.4, maxX: 100.4, minY: -0.4, maxY: 100.4 };
  picker.start(tight);
  cam.cx = 100.39; cam.cy = -0.39;
  picker.tap(cam.ox, cam.oy);
  assert.deepEqual(picker.pin(), { x: 100, y: 0 });
  assert.ok(!Object.is(picker.pin().y, -0), "never -0");
});

test("pin: the keyboard alone: arrows move the map under the mark, Enter and Space set the pin there", () => {
  const { cam, picker } = picking();
  assert.equal(picker.drawable().mark, false);
  const x0 = cam.cx;
  assert.equal(picker.key({ key: "ArrowRight" }), "moved");
  assert.equal(picker.drawable().mark, true);
  const far = (cam.cx - x0) * cam.zoom;
  assert.equal(picker.key({ key: "Enter" }), "flying");
  picker.tick();
  const at = { ...picker.pin() };
  const step = (key, shiftKey) => { const from = [cam.cx, cam.cy]; picker.key({ key, shiftKey }); return [(cam.cx - from[0]) * cam.zoom, (cam.cy - from[1]) * cam.zoom].map(Math.round); };
  assert.ok(Math.round(far) > 16);
  assert.deepEqual([step("ArrowRight"), step("ArrowDown"), step("ArrowLeft", true), step("ArrowUp", true)], [[16, 0], [0, 16], [-4, 0], [0, -4]]);
  assert.equal(picker.key({ key: " " }), "set");
  assert.deepEqual(picker.pin(), { x: Math.round(cam.cx), y: Math.round(cam.cy) });
  assert.notDeepEqual(picker.pin(), at);
  assert.equal(picker.key({ key: "s" }), null, "the page's own keys are not taken");
  picker.tap(600, 300);
  assert.equal(picker.drawable().mark, false, "a pointer puts the mark away");
});

test("pin: one that was set before is shown again close up; held it is only shown; stopped it is gone", () => {
  const from = { x: -120000, y: 60000 };
  const { cam, picker } = picking("phone", { from });
  picker.tick();
  assert.deepEqual([picker.pin(), picker.exact()], [from, true]);
  assert.ok(metres(cam) <= 2);
  picker.hold();
  assert.deepEqual([picker.active(), picker.drawable()], [false, { pin: from, mark: false, asks: false }]);
  picker.stop();
  assert.deepEqual([picker.active(), picker.drawable(), picker.pin()], [false, null, null]);
});

test("pin: a panel that grows over it does not hide it, and leaves it alone otherwise", () => {
  const { cam, picker } = picking("phone");
  const offset = () => { const [sx, sy] = cam.toScreen(picker.pin().x, picker.pin().y); return [Math.round(sx - cam.ox), Math.round(sy - cam.oy)]; };
  picker.cover(() => cam.setSheet(260));
  assert.equal(picker.pin(), null);
  picker.tap(cam.ox, cam.oy); picker.tick();
  cam.panBy(0, 100);
  const where = offset();
  picker.cover(() => cam.setSheet(280));
  assert.notDeepEqual(offset(), [0, 22], "still in sight: the view is left alone");
  assert.ok(Math.abs(offset()[1] - where[1] - 10) <= 1);
  picker.cover(() => cam.setSheet(470));
  assert.deepEqual(offset(), [0, 22], "it would be hidden: back into the middle, the drawn pin around it");
  cam.panBy(0, 2000);
  const away = offset();
  picker.cover(() => cam.setSheet(300));
  assert.deepEqual(offset(), [0, away[1] - 85], "the member moved it out of sight: that is left alone");
  picker.goToPin(); picker.tick(); picker.hold();
  picker.cover(() => cam.setSheet(420));
  assert.deepEqual(offset(), [0, 22], "at the preview it is always in the middle");
  cam.panBy(30, 0);
  picker.cover(() => cam.setSheet(420));
  assert.deepEqual(offset(), [30, 22], "nothing grew");
});

test("pin: a place that is no number is no place", () => {
  const { cam, picker } = picking();
  picker.tap(cam.ox, cam.oy); picker.tick();
  const pin = picker.pin();
  assert.equal(picker.tap(NaN, 3), "outside");
  assert.deepEqual(picker.pin(), pin);
});

test("camera: a panel at the right moves the middle the view aims at, and the picture stays where it is", () => {
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  cam.resize(...SIZES.desktop);
  const fit = cam.fitZoom;
  cam.zoomAt(4, 700, 400);
  const before = cam.toScreen(1000, 2000); const ox = cam.ox;
  cam.setSide(340);
  assert.equal(cam.ox, ox - 170);
  const after = cam.toScreen(1000, 2000);
  assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < 1e-6);
  assert.equal(cam.fitZoom, fit, "a shared link's zoom means the same");
  cam.setSide(0);
  assert.equal(cam.ox, ox);
  cam.fit();
  cam.setSide(700);
  assert.ok(cam.toScreen(BOUNDS.maxX, 0)[0] <= cam.w - cam.inset.r - 700 + 1, "a fitted map stays in sight beside the panel");
});

// ---- what is kept ---------------------------------------------------------------------------------------------------------------------

const ENTRY = { step: "pin", character: "Example Pilot", name: "Example Camp", pin: { map: "HaggaBasin", x: -95000, y: -70000 } };

test("entries: they come back as they were, and only these fields", () => {
  assert.deepEqual(readEntry(JSON.stringify({ ...ENTRY, draft: "x", token: "y" }), ["Example Pilot"]), ENTRY);
  assert.deepEqual(readEntry(JSON.stringify({ ...ENTRY, pin: null }), ["Example Pilot"]).pin, null);
});

test("entries: a claim that may have been saved is remembered, without the draft; a damaged one is not", () => {
  const asked = { character: "Example Pilot", name: "Example Camp", map: "HaggaBasin", x: 1, y: 2 };
  const back = (sent) => readEntry(JSON.stringify({ ...ENTRY, sent }), ["Example Pilot"]);
  assert.deepEqual(back({ before: ["a1"], asked: { ...asked, draft: "d" } }), { ...ENTRY, sent: { before: ["a1"], asked } });
  for (const sent of [null, 3, {}, { before: "a1", asked }, { before: [1], asked }, { before: [], asked: null }, { before: [], asked: { ...asked, x: "1" } }, { before: [], asked: { ...asked, name: 2 } }, { before: [], asked: { ...asked, character: undefined } }]) assert.deepEqual(back(sent), ENTRY);
});

test("entries: another member's, and anything that is not entries, are not used", () => {
  assert.equal(readEntry(JSON.stringify(ENTRY), ["Example Trader"]), null);
  for (const text of [null, "", "{", "null", "[]", "3", JSON.stringify({ ...ENTRY, step: "saved" }), JSON.stringify({ ...ENTRY, name: 4 }), JSON.stringify({ ...ENTRY, name: "x".repeat(1001) }), JSON.stringify({ ...ENTRY, character: null })]) assert.equal(readEntry(text, ["Example Pilot"]), null, String(text).slice(0, 40));
  for (const pin of [{ map: "DeepDesert", x: 1, y: 1 }, { map: "HaggaBasin", x: 1.5, y: 1 }, { map: "HaggaBasin", x: "1", y: 1 }, 7]) assert.equal(readEntry(JSON.stringify({ ...ENTRY, pin }), ["Example Pilot"]).pin, null);
});

test("entries: without the picture they go on at the step that asks for it", () => {
  assert.deepEqual(["character", "details", "pin", "check"].map((step) => resumeStep({ ...ENTRY, step }, false)), ["character", "details", "details", "details"]);
  assert.deepEqual(["character", "details", "pin", "check"].map((step) => resumeStep({ ...ENTRY, step }, true)), ["character", "details", "pin", "pin"], "the pin is seen again before the preview");
});

test("every refusal belongs to the step where it can be put right", () => {
  const at = Object.groupBy([...REGISTER_CODES.refused, ...REGISTER_CODES.found], stepOf);
  assert.deepEqual(at.character, ["character"]);
  assert.deepEqual([...at.details].sort(), ["draft", "name", "picture-damaged", "picture-size", "picture-slow", "picture-type", "too-large"]);
  assert.deepEqual(at.pin, ["map", "place"]);
  assert.ok(at.check.includes("busy") && at.check.includes("session"));
});

test("a claim whose answer was lost is found in the list by what was asked, never one that was there before", () => {
  const asked = { character: "Example Pilot", name: "Example Camp", map: "HaggaBasin", x: 1, y: 2, draft: "d" };
  const fief = (id, over) => ({ id, name: "Example Camp", map: "HaggaBasin", x: 1, y: 2, ...over });
  assert.equal(findClaimed([fief("old"), fief("new")], ["old"], asked).id, "new");
  assert.equal(findClaimed([fief("old")], ["old"], asked), null);
  // the name or the place alone is not enough: the member may have added that one from another device
  for (const over of [{ name: "Example Hold" }, { x: 2 }, { y: 3 }, { map: "PolarCap" }, { name: "Example Hold", x: 2 }]) assert.equal(findClaimed([fief("new", over)], [], asked), null);
});

test("a small picture is sent as it is, and so is a large one that cannot be made smaller", async () => {
  const small = new Blob([new Uint8Array(10)]); const large = new Blob([new Uint8Array(3 * 1024 * 1024 + 1)]);
  assert.equal(await shrinkPicture(small), small);
  assert.equal(await shrinkPicture(large), large); // here there is nothing that could draw it
});

test("a member's own picture that is replaced again lets go of the one before", (t) => {
  const gone = [];
  t.mock.method(URL, "revokeObjectURL", (url) => gone.push(url));
  keepPicture("m:a1", "one.webp", "blob:one");
  keepPicture("m:a2", "other.webp", "blob:other");
  assert.deepEqual(gone, []);
  keepPicture("m:a1", "two.webp", "blob:two");
  assert.deepEqual(gone, ["blob:one"]);
});

// ---- the name -------------------------------------------------------------------------------------------------------------------------

test("a base name is judged as the service judges it", () => {
  const names = ["", " ", "a", "ab", "Ex", "x".repeat(40), "x".repeat(41), "Example  Camp ", "Zo\u00eb's Camp", "Zoe\u0308\u2019s Camp", "\u0410\u0431\u0432 1", "!!", "- -", "a_b", "<b>", "Camp \u{1F3E0}", "Camp\u200b", "Camp\n1", "Ex\"ample", "Ex\u201cample\u201d", "a\u0301\u0302\u0303b", "Camp (2) & Sons!", "\u{20000}\u{20001}"];
  const seen = new Set();
  for (const raw of names) {
    let theirs;
    try { theirs = { name: cleanName(raw) }; } catch (error) { theirs = { why: error.more.why }; }
    assert.deepEqual(readName(raw), theirs, JSON.stringify(raw));
    seen.add(theirs.why);
  }
  assert.deepEqual([...seen].filter(Boolean).sort(), [...NAME_FAULTS].sort(), "every fault is in the table");
});

// ---- the looks ------------------------------------------------------------------------------------------------------------------------

test("the colour of Remove is the one each look has for a danger", () => {
  const css = read("src/map/web/map.css");
  const own = (rule) => css.slice(css.indexOf(`${rule} { --danger: `)).match(/--danger: (#[0-9a-f]{6})/)[1];
  for (const [rule, skin] of [[".skin-survey", "survey"], [".skin-survey.lk-dark", "survey-dark"], [".skin-thumper", "thumper"], [".skin-thumper.lk-light", "thumper-light"]]) assert.equal(own(rule), PAINT[skin].hostile, skin);
});

// ---- the page -------------------------------------------------------------------------------------------------------------------------

test("an unmarked page loads neither the panel nor the pin's part, and its html does not know them", () => {
  const main = read("src/map/web/js/main.js");
  assert.doesNotMatch(main, /^import .*(fiefPanel|pointPicker)\.js/m);
  assert.doesNotMatch(read("src/map/web/index.html"), /sub-fief/i);
});

test("the panel writes text only, and keeps nothing but the entries", () => {
  const panel = read("src/map/web/js/fiefPanel.js");
  assert.doesNotMatch(panel, /innerHTML|insertAdjacentHTML|outerHTML|localStorage|document\.cookie|console\./);
  assert.equal(panel.match(/setItem\(/g).length, 1);
});

// ---- a picture that is approved first (#509) -------------------------------------------------------------------------------------------

test("how long a picture has waited, in words: never less than nothing, whatever the clock of the page says", () => {
  const MINUTE = 60_000; const HOUR = 60 * MINUTE;
  for (const [ms, words] of [[-HOUR, "less than a minute"], [0, "less than a minute"], [59_999, "less than a minute"], [MINUTE, "1 minute"], [59 * MINUTE, "59 minutes"], [HOUR, "1 hour"], [47 * HOUR, "47 hours"], [48 * HOUR, "2 days"], [100 * 24 * HOUR, "100 days"]]) {
    assert.equal(waitWords(ms), `Waiting for ${words}`, String(ms));
  }
});

test("what the owner reads of their picture: that it waits or was not approved, and what is on the map meanwhile", () => {
  assert.equal(pictureState({}), null);
  assert.equal(pictureState({ picture: "a" }), null);
  assert.deepEqual(pictureState({ waiting: "b" }), ["Picture waiting for approval", "Other members will see it when it's approved."]);
  assert.deepEqual(pictureState({ picture: "a", waiting: "b" }), ["New picture waiting for approval", "The old one stays on the map until then."]);
  assert.deepEqual(pictureState({ refused: true }), ["Picture not approved", "You can add another one."]);
  assert.deepEqual(pictureState({ picture: "a", refused: true }), ["New picture not approved", "The old one is still on the map. You can choose another one."]);
});

test("a new picture after a lost answer: one that waits counts, one that was there before does not, also when it was approved meanwhile", () => {
  for (const [now, before, has] of [
    [{ waiting: "b" }, {}, true], [{ picture: "a", waiting: "b" }, { picture: "a" }, true], [{ waiting: "c" }, { waiting: "b" }, true], [{ picture: "b" }, { picture: "a" }, true],
    [{}, {}, false], [{ picture: "a" }, { picture: "a" }, false], [{ waiting: "b" }, { waiting: "b" }, false], [{ picture: "b" }, { picture: "a", waiting: "b" }, false],
    [{ picture: "a", refused: true }, { picture: "a" }, false], [{ refused: true }, {}, false]
  ]) assert.equal(hasNewPicture(now, before), has, JSON.stringify([now, before]));
});

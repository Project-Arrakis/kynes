// A signed-in player's bases by access (#467) and on their own copy of a map (#337), as Console's /api/map/owned?access=all sends them. All data invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import vm from "node:vm";
import * as ownedSource from "../src/map/ownedSource.js";
import { startFakeConsole, sha256Hex } from "../scripts/map-fake-console.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { describeMark } from "../src/map/web/js/describe.js";
import * as icons from "../src/map/web/js/icons.js";
import { createRenderer } from "../src/map/web/js/render.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { fiefItem } from "../src/map/web/js/fiefs.js";
import { createStore } from "../src/map/web/js/store.js";

const { createOwnedSource, sanitizeOwned } = ownedSource;
const ownedOnly = (answer) => ownedSource.ownedOnly(answer);
const { hasIcon, paintPlan, SHARED_KIND } = icons;
const mine = await import("../src/map/web/js/mine.js").catch(() => ({}));
const row = (more) => ({ kind: "base", id: "1", name: "Invented Hold", map: "HaggaBasin", x: 10, y: 20, z: 30, ...more });

test("the service keeps access, the copy and a cut list; an unknown access is dropped and null is not the same as missing", () => {
  const out = sanitizeOwned({ found: true, truncated: true, points: [row({ access: "owner", partition_id: 7 }), row({ access: "co-owner", partition_id: null }), row({ access: "shared" }), row({ access: "guild" }), row({ access: null }), row({})] });
  assert.deepEqual(out.points.map((p) => [p.access, p.partition_id]), [["owner", 7], ["co-owner", null], ["shared", undefined], [undefined, undefined]]);
  assert.equal(Object.hasOwn(out.points[2], "partition_id"), false);
  assert.equal(out.truncated, true);
  assert.equal(sanitizeOwned({ points: [row({})] }).truncated, false);
  assert.equal(sanitizeOwned({ points: [row({ partition_id: "7" })] }).points[0].partition_id, null, "a copy that cannot be read is a copy not known");
});

test("200 bases and 200 vehicles all get through", () => {
  const points = [...Array.from({ length: 200 }, (_, i) => row({ id: `b${i}` })), ...Array.from({ length: 200 }, (_, i) => row({ kind: "vehicle", id: `v${i}` }))];
  assert.equal(sanitizeOwned({ points }).points.length, 400);
  assert.equal(sanitizeOwned({ points: [...points, row({})] }).truncated, true, "what this service cuts is said too");
});

test("a page that does not ask with access=all gets today's answer: own things only, none of the new fields", () => {
  const all = sanitizeOwned({ found: true, truncated: true, points: [row({ access: "owner", partition_id: 1 }), row({ id: "2", access: "co-owner" }), row({ id: "3", access: "shared" }), row({ id: "4", partition_id: null })] });
  assert.deepEqual(ownedOnly(all), { found: true, points: [row({ access: undefined }), row({ id: "4" })].map(({ access, ...p }) => p) });
});

test("the service asks the Console with access=all; an older Console's answer comes through as owned", async (t) => {
  const fake = await startFakeConsole({ port: 0 });
  t.after(() => fake.close());
  const source = createOwnedSource({ client: createConsoleClient({ baseUrl: fake.url, apiKey: fake.ownedKey }), cacheMs: 0 });
  const got = await source.get(sha256Hex("76561190000000001"));
  assert.deepEqual(fake.state.ownedUrls, ["/api/map/owned?access=all"]);
  assert.deepEqual([...new Set(got.points.map((p) => p.access))].sort(), ["co-owner", "owner", "shared"]);
});

test("the words say which it is, and an unknown access is never a player's own", () => {
  assert.equal(mine.mineWords(row({})), "Your base");
  assert.equal(mine.mineWords(row({ access: "owner" })), "Your base");
  assert.equal(mine.mineWords(row({ access: "co-owner" })), "Your base (co-owner)");
  assert.equal(mine.mineWords(row({ access: "shared" })), "Shared with you");
  assert.equal(mine.mineWords(row({ kind: "vehicle" })), "Your vehicle");
  assert.deepEqual(mine.minePlaces([row({ access: "guild" })], "HaggaBasin", { partition: 1, count: 1 }), []);
});

test("#337 a thing is drawn on its own copy of the map only", () => {
  const two = { partition: 7, count: 2 };
  assert.equal(mine.onCopy(row({ partition_id: 7 }), two), true);
  assert.equal(mine.onCopy(row({ partition_id: 8 }), two), false);
  assert.equal(mine.onCopy(row({ partition_id: null }), two), false, "no copy known, several copies: on none");
  assert.equal(mine.onCopy(row({ partition_id: null }), { partition: 7, count: 1 }), true);
  assert.equal(mine.onCopy(row({ partition_id: 7 }), { partition: null, count: 1 }), true, "one copy, whose number the page does not know: as today");
  assert.equal(mine.onCopy(row({ partition_id: 7 }), { partition: null, count: 2 }), false);
  assert.equal(mine.onCopy(row({}), two), true, "an older Console: as today");
  const places = mine.minePlaces([row({ id: "a", partition_id: 7 }), row({ id: "b", partition_id: 8 }), row({ id: "c", map: "DeepDesert" })], "HaggaBasin", two);
  assert.deepEqual(places.map((p) => p.uid), ["o:base:a"]);
});

test("the tooltip and the screen reader get the name and which it is", () => {
  const [named, unnamed] = mine.minePlaces([row({ access: "shared" }), row({ id: "2", name: "" })], "HaggaBasin", { partition: null, count: 1 });
  assert.equal(describeMark({ mine: true, item: named }, "").spoken, "Invented Hold, Shared with you");
  assert.equal(describeMark({ mine: true, item: unnamed }, "").spoken, "Your base");
});

test("a shared base has the game's marker as this project draws it: a diamond with a roof line and the base glyph, in every look", () => {
  assert.equal(hasIcon(SHARED_KIND), true);
  for (const skin of ["survey", "survey-dark", "thumper", "thumper-light"]) {
    const plan = paintPlan(SHARED_KIND, skin);
    assert.equal(plan.style, "plate", skin);
    assert.ok(plan.shape.roof && plan.shape.glyph && plan.shape.plate, skin);
  }
  const manifest = JSON.parse(readFileSync(new URL("../src/map/web/icons/MANIFEST.json", import.meta.url), "utf8"));
  assert.equal(manifest.traced.find((x) => x.kind === SHARED_KIND)?.texture, "T_UI_IconMapMarkerBase_D");
});

function chart(points, copy, items = []) {
  const BOUNDS = { minX: -100000, maxX: 100000, minY: -100000, maxY: 100000 };
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return noop;
    },
    set: () => true
  });
  const canvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => canvas(), querySelectorAll: () => [] };
  globalThis.Image = class { set src(_) {} };
  globalThis.Path2D = class {};
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  const store = { s: { config: {}, mapKey: "HaggaBasin", mapDef: { key: "HaggaBasin", label: "Hagga Basin", bounds: BOUNDS, grid: false, image: null }, items, byUid: new Map(items.map((i) => [i.uid, i])), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() }, drawable: () => [], serverNow: () => Date.now(), copyShown: () => copy };
  const view = { skin: "survey", reduced: true, layers: { counts: true, labels: false, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: points, origin: null, focus: null };
  const renderer = createRenderer({ canvas: canvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1200, 900, 1, { l: 0, t: 0, r: 0, b: 0 });
  renderer.draw(0, Date.now());
  renderer.view = view;
  renderer.cam = cam;
  return renderer;
}

test("a player's places can be picked and stepped to, and those of another copy cannot", () => {
  const points = [row({ id: "a", x: 0, y: 0, access: "owner", partition_id: 7 }), row({ id: "b", x: 30000, y: 0, access: "shared", partition_id: 7 }), row({ id: "c", x: -30000, y: 0, partition_id: 8 }), row({ id: "d", x: 0, y: 30000, access: "guild" })];
  const renderer = chart(points, { partition: 7, count: 2 });
  assert.deepEqual(renderer.stops().map((s) => s.item.uid).sort(), ["o:base:a", "o:base:b"]);
  assert.deepEqual(renderer.stops().map((s) => s.item.kindLabel).sort(), ["Shared with you", "Your base"]);
});

test("stepping to a player's place says its name and which it is, once", () => {
  const renderer = chart([row({ id: "a", name: "", x: 0, y: 0, access: "shared" })], { partition: null, count: 1 });
  assert.equal(describeMark(renderer.stops()[0], "around sector E4").spoken, "Shared with you");
});

test("the chosen place of a player's own is ringed like any other, a switch of copy closes its card, and a vehicle that is not owned is not drawn", () => {
  const BOUNDS_POINT = row({ id: "a", x: 500, y: 600, access: "shared" });
  const renderer = chart([BOUNDS_POINT], { partition: null, count: 1 });
  renderer.view.selectedUid = "o:base:a";
  renderer.draw(0, Date.now());
  assert.deepEqual(renderer.view.selectedWorld, { x: 500, y: 600 });
  assert.equal(mine.mineWords(row({ kind: "vehicle", access: "shared" })), null);
  assert.match(readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8"), /store\.on\("instances", \(\) => \{ refreshSietch\(\); mineChanged\(\);/);
});

test("the fake Console puts each owned thing on the copy of its own map", async (t) => {
  const fake = await startFakeConsole({ port: 0 });
  t.after(() => fake.close());
  const source = createOwnedSource({ client: createConsoleClient({ baseUrl: fake.url, apiKey: fake.ownedKey }), cacheMs: 0 });
  assert.deepEqual((await source.get(sha256Hex("76561190000000002"))).points.map((p) => [p.map, p.partition_id]), [["DeepDesert", 2]]);
});

test("own and co-owned bases are the claim plate, standing with its pointer on the place; vehicles keep their mark", () => {
  const renderer = chart([row({ id: "a", x: 0, y: 0, access: "owner" }), row({ id: "b", x: 30000, y: 0, access: "co-owner" }), row({ kind: "vehicle", id: "v", x: -30000, y: 0 })], { partition: null, count: 1 });
  const lifted = renderer.stops().map((s) => [s.item.uid, Math.round(renderer.cam.toScreen(s.item.x, s.item.y)[1] - s.sy)]).sort();
  assert.ok(lifted[0][1] > 5 && lifted[1][1] === lifted[0][1], `the plates stand above their places: ${lifted}`);
  assert.equal(lifted[2][1], 0, "a vehicle stays on its place");
});

test("where members' sub-fiefs are on the map, a player's own plate has a pip; without them it is the plate itself", () => {
  assert.equal(mine.ownKind(false), "fief-member");
  assert.equal(mine.ownKind(true), "mine-claim");
  for (const skin of ["survey", "survey-dark", "thumper", "thumper-light"]) {
    const own = paintPlan("mine-claim", skin);
    const member = paintPlan("fief-member", skin);
    assert.ok(own.shape.pip, skin);
    assert.deepEqual([own.fill, own.frame, own.shape.plate, own.shape.glyph], [member.fill, member.frame, member.shape.plate, member.shape.glyph], skin);
  }
  const manifest = JSON.parse(readFileSync(new URL("../src/map/web/icons/MANIFEST.json", import.meta.url), "utf8"));
  assert.equal(manifest.traced.find((x) => x.kind === "mine-claim")?.texture, "T_UI_IconMapMarkerBase_D");
});

const mainJs = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8").replace(/\r/g, "");
const between = (from, to) => mainJs.slice(mainJs.indexOf(from), mainJs.indexOf(to, mainJs.indexOf(from)));

// The page's own flyTo and writeHash (slices of main.js) on the real camera.
function linkPage() {
  const cam = createCamera();
  cam.setBounds({ minX: -100000, maxX: 100000, minY: -100000, maxY: 100000 });
  cam.resize(1200, 900, { l: 0, t: 0, r: 0, b: 0 });
  cam.fit();
  const written = [];
  const context = vm.createContext({
    URLSearchParams, cam, view: { reduced: true, skin: "survey", off: new Set(), layers: {}, selectedUid: null, host: null },
    store: { s: { mapKey: "HaggaBasin", loadedStaticOnce: false } }, hasRegister: false, linkMapKey: () => "HaggaBasin", sietchList: () => [],
    encodeFilters: () => ({}), history: { replaceState: (a, b, hash) => written.push(new URLSearchParams(hash.slice(1))) }
  });
  const app = vm.runInContext(`let dirty = false;\n${between("function writeHash()", "// After the view stops changing")}\n({ writeHash, ${between("  flyTo(x, y, item,", "\n  follow(item)").trim()} })`, context);
  return { cam, app, link: () => { app.writeHash(); const p = written.at(-1); return [Number(p.get("x")), Number(p.get("y")), p.get("z")]; } };
}

test("after a fly to a private place no zoom puts it into the link: the buttons, the keys, the wheel, a double click, a pinch, the whole map", () => {
  const { cam, app, link } = linkPage();
  const before = link();
  app.flyTo(30000, -20000, { mine: true });
  assert.deepEqual([cam.cx, cam.cy], [30000, -20000]);
  assert.deepEqual(link(), before);
  app.flyTo(-40000, 10000, { mine: true });
  assert.deepEqual(link(), before, "from one private place to the next, the view before the first stays");
  app.flyTo(30000, -20000, { mine: true });
  for (const zoom of [
    () => cam.zoomAt(1.4, cam.ox, cam.oy), () => cam.zoomAt(1 / 1.4, cam.ox, cam.oy), // the + and - buttons and keys
    () => cam.zoomAt(Math.exp(0.16), 610, 455), // the wheel, at the pointer
    () => cam.zoomAt(2, 900, 700), // a double click away from the middle
    () => { for (const d of [1.05, 1.1, 0.9]) cam.zoomAt(d, 500, 400); }, // a pinch
    () => cam.fit()
  ]) {
    zoom();
    assert.deepEqual(link(), before);
  }
});

test("the link holds the middle of the view again only when the visitor has moved the private place out of view", () => {
  const { cam, app, link } = linkPage();
  const before = link();
  app.flyTo(30000, -20000, { mine: true });
  cam.panBy(100, 50);
  assert.deepEqual(link(), before, "the place is still in view");
  cam.panBy(-2000, 0);
  assert.deepEqual(link().slice(0, 2), [Math.round(cam.cx), Math.round(cam.cy)]);
  // zooming far in does not make a small move count: the distance is measured at the zoom the fly arrived at, or a wider one
  app.flyTo(30000, -20000, { mine: true });
  const held = link();
  for (let i = 0; i < 4; i += 1) cam.zoomAt(1.4, cam.ox, cam.oy);
  cam.panBy(700, 0);
  assert.deepEqual(link(), held);
});

test("a fly to a public place keeps the earlier view only while the private place is still in view", () => {
  const { cam, app, link } = linkPage();
  const before = link();
  app.flyTo(30000, -20000, { mine: true });
  app.flyTo(30100, -20000, null);
  assert.deepEqual(link(), before, "right beside it");
  app.flyTo(-60000, 60000, null);
  assert.deepEqual(link().slice(0, 2), [Math.round(cam.cx), Math.round(cam.cy)], "far from it");
});

test("a switch of map ends the hold; following does not", () => {
  const { cam, app, link } = linkPage();
  app.flyTo(30000, -20000, { mine: true });
  cam.forget();
  assert.deepEqual(link().slice(0, 2), [30000, -20000]);
  assert.match(between("async function switchMap(", "cam.setBounds("), /if \(openedMap !== def\.key\) cam\.forget\(\);/);
  assert.doesNotMatch(between("  follow(item)", "\n"), /forget|held/);
});

test("where an own base and a member's sub-fief are on one spot, a click opens the sub-fief, which has the picture", () => {
  const fief = fiefItem({ id: "f1", name: "Invented Fief", x: 40, y: 0, member: "example-one" });
  const renderer = chart([row({ id: "a", x: 0, y: 0, access: "owner" })], { partition: null, count: 1 }, [fief]);
  const own = renderer.stops().find((s) => s.item.mine);
  assert.equal(renderer.pick(own.sx, own.sy).item.uid, "m:f1");
});

test("the marks follow the copy the real store shows", async () => {
  const instances = { HaggaBasin: [{ partition: 1, name: "One", default: true }, { partition: 7, name: "Seven" }] };
  const store = createStore({ fetchImpl: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ maps: [{ key: "HaggaBasin", label: "Hagga Basin" }], instances }) }), EventSourceImpl: class { addEventListener() {} close() {} } });
  await store.loadConfig();
  store.openMap("HaggaBasin");
  const points = [row({ id: "a", partition_id: 1 }), row({ id: "b", partition_id: 7 }), row({ id: "c", partition_id: null })];
  assert.deepEqual(mine.minePlaces(points, "HaggaBasin", store.copyShown()).map((p) => p.uid), ["o:base:a"]);
});

test("the roof line's rim is inside the mark's square", () => {
  for (const skin of ["survey", "survey-dark", "thumper", "thumper-light"]) {
    const { shape, rims } = paintPlan(SHARED_KIND, skin);
    assert.ok(shape.fit[1] + shape.fit[2] * 1 - (Math.max(...rims.map((r) => r[1])) * shape.fit[2]) / 2 >= 0, skin);
  }
});

test("#533 the sub-fief's tooltip says that the player's own base is there too", () => {
  const fief = fiefItem({ id: "f1", name: "Invented Fief", x: 40, y: 0, member: "example-one" });
  const renderer = chart([row({ id: "a", x: 0, y: 0, access: "co-owner" })], { partition: null, count: 1 }, [fief]);
  const own = renderer.stops().find((s) => s.item.mine);
  const hit = renderer.pick(own.sx, own.sy);
  assert.equal(hit.item.uid, "m:f1");
  assert.match(describeMark(hit, "").detail, / · Your base \(co-owner\)$/);
  assert.match(describeMark(hit, "").spoken, /Your base \(co-owner\)$/);
});

test("#533 a change of copy through the real store changes the marks, and closes the card of one that went", async () => {
  const instances = { HaggaBasin: [{ partition: 1, name: "One", default: true }, { partition: 7, name: "Seven" }] };
  const store = createStore({ fetchImpl: () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ maps: [{ key: "HaggaBasin", label: "Hagga Basin" }], instances }) }), EventSourceImpl: class { addEventListener() {} close() {} } });
  await store.loadConfig();
  const points = [row({ id: "a", partition_id: 1 }), row({ id: "b", partition_id: 7 })];
  const selected = [];
  const view = { mine: points, selectedUid: "o:base:a" };
  const context = vm.createContext({ view, store, minePlaces: mine.minePlaces, app: { select: (uid) => selected.push(uid) }, tipOf: null, hideTip() {}, panels: { refreshMine() {} }, dirty: false });
  const changed = vm.runInContext(`${between("function mineChanged()", "async function loadMine()")}\nmineChanged`, context);
  store.openMap("HaggaBasin", 1);
  changed();
  assert.deepEqual(selected, []);
  store.openMap("HaggaBasin", 7);
  assert.deepEqual(mine.minePlaces(points, "HaggaBasin", store.copyShown()).map((p) => p.uid), ["o:base:b"]);
  changed();
  assert.deepEqual(selected, [null]);
});

test("#533 the card under the pointer is built anew when the own base on the spot comes or goes", () => {
  const fief = fiefItem({ id: "f1", name: "Invented Fief", x: 40, y: 0, member: "example-one" });
  let hit = { item: fief };
  const built = [];
  const noop = () => {};
  const context = vm.createContext({
    cam: { toWorld: () => [0, 0] }, store: { s: { mapDef: null } }, $: () => ({}), cursorText: () => "", sectorText: () => "", sectorTable: noop,
    view: { hoverUid: null, selectedUid: null }, renderer: { pick: () => ({ ...hit }) }, canvas: { classList: { toggle: noop, remove: noop } },
    describeMark: () => ({ spoken: "" }), panels: {}, icons: () => ({ node: noop }), markIconKind: noop, h: noop,
    fiefCard: (item, icon, also) => { built.push(also ?? ""); return "card"; },
    tip: { replaceChildren: noop, classList: { toggle: noop } }, say: noop, placeTip: noop, hideTip: noop, dirty: false
  });
  const hover = vm.runInContext(`let tipOf = null; let tipAlso = "";\n${between("function hover(x, y, e)", "} else if (area) {")}}\n}\nhover`, context);
  const move = () => hover(0, 0, { pointerType: "mouse" });
  move(); move();
  assert.deepEqual(built, [""], "once for one place");
  hit = { item: fief, also: "Your base (owner)" }; move(); move();
  assert.deepEqual(built, ["", "Your base (owner)"]);
  hit = { item: fief }; move();
  assert.deepEqual(built, ["", "Your base (owner)", ""]);
});

// ---- #540: what the address says after a sign-in is not taken at its word -------------------------------------------------------
async function cameBack(search, { signIn, me }) {
  const said = []; const kept = []; const asked = [];
  const el = () => ({ hidden: true, textContent: "" });
  const els = {};
  const context = vm.createContext({
    URLSearchParams, location: { search, pathname: "/", hash: "#map=HaggaBasin" }, history: { replaceState: (a, b, url) => kept.push(url) },
    setTimeout: (run) => run(), setInterval: () => 1, app: { toast: (words) => said.push(words) }, store: { s: { config: { signIn } } },
    fetch: async (url) => { asked.push(url); return { json: async () => me }; }, at: (p) => p, $: (id) => (els[id] ||= el()), setSignedOut() {}, loadMine: async () => {}
  });
  await vm.runInContext(`let csrf = ""; let mineTimer = null;\n${between("async function initSignIn()", '$("signout").addEventListener')}\ninitSignIn`, context)();
  return { said, kept, asked };
}
const IN = { enabled: true, signedIn: true, csrf: "invented" };
const OUT = { enabled: true, signedIn: false };

test("#540 \"Signed in\" is said only when the service says so, and nothing where there is no sign-in", async () => {
  const yes = await cameBack("?signin=ok", { signIn: true, me: IN });
  assert.deepEqual(yes.said, ["Signed in. Your bases and vehicles are marked."]);
  for (const me of [OUT, { enabled: false }]) assert.deepEqual((await cameBack("?signin=ok", { signIn: true, me })).said, []);
  for (const came of ["?signin=ok", "?signin=failed"]) {
    const off = await cameBack(came, { signIn: false, me: IN });
    assert.deepEqual(off.said, []);
    assert.deepEqual(off.asked, []);
    assert.deepEqual(off.kept, ["/#map=HaggaBasin"], "taken out of the address all the same");
  }
  const failed = await cameBack("?signin=failed", { signIn: true, me: OUT });
  assert.deepEqual(failed.said, ["Steam sign-in did not complete. Nothing was saved."]);
  assert.deepEqual(failed.kept, ["/#map=HaggaBasin"]);
  assert.deepEqual((await cameBack("", { signIn: true, me: IN })).said, [], "a plain visit says nothing");
});

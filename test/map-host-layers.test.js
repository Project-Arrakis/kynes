// KYNES_HOST_LAYERS (#445): the page that frames the map may add marker layers. Its messages are untrusted input: who may send them, every refusal,
// how long layers last, on which copy they are drawn, and that nothing of them is kept. browser/host.spec.js runs the same in a real frame.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { hostLayersWarning, loadMapConfig, MapConfigError } from "../src/map/config.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { createRealtimeHub } from "../src/map/realtimeHub.js";
import { createStaticStore } from "../src/map/staticStore.js";
import { createMapApp } from "../src/map/server.js";
import { SETTING_NAMES } from "../src/map/env.js";
import { startFakeConsole } from "../scripts/map-fake-console.js";
import { AHEAD_MS, cleanText, connectHost, FRESH_MS, HOST_ICONS, MAX_LAYERS, MAX_POINTS } from "../src/map/web/js/hostLayers.js";
import { MAX_MARKERS } from "../src/map/web/js/cluster.js";
import { createCamera } from "../src/map/web/js/camera.js";
import { createRenderer } from "../src/map/web/js/render.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const NOW = 1_800_000_000_000;
const ORIGIN = "https://example.org";
const BOUNDS = { minX: -1000, maxX: 1000, minY: -2000, maxY: 2000 };
const MAPS = [{ key: "HaggaBasin", bounds: BOUNDS }, { key: "PolarCap", bounds: { minX: -10, maxX: 10, minY: -10, maxY: 10 } }];

const point = (over = {}) => ({ id: "p1", x: 0, y: 0, name: "One", note: "", ...over });
const layer = (over = {}) => ({ id: "l1", group: "People", label: "Players", color: "#12ab9F", icon: "player", points: [point()], ...over });
const message = (over = {}) => ({ kynes: 1, type: "layers", map: "HaggaBasin", partition: 3, readAt: NOW, paused: false, layers: [layer()], ...over });

// A page in a frame: what it posts to its parent, and a way to send it an event as a browser would.
function framed({ on = true, top = false, partition = 3, map = "HaggaBasin" } = {}) {
  const sent = [];
  const listeners = [];
  const parent = { postMessage: (data, target) => sent.push({ data, target }) };
  const win = { location: { origin: ORIGIN }, addEventListener: (type, fn) => listeners.push([type, fn]) };
  win.parent = top ? win : parent;
  win.postMessage = parent.postMessage;
  const world = { now: NOW, map, partition, changes: 0 };
  const host = connectHost({ win, on, maps: () => MAPS, shown: () => ({ map: world.map, partition: world.partition }), onChange: () => { world.changes += 1; }, now: () => world.now });
  const send = (data, over = {}) => { for (const [type, fn] of listeners) if (type === "message") fn({ source: parent, origin: ORIGIN, data, ...over }); };
  const refusals = () => sent.filter((m) => m.data.type === "refused").map((m) => m.data.reason);
  return { host, send, sent, refusals, listeners, world, parent, win };
}

// ---- the setting ------------------------------------------------------------------------------------------------------------------

function env(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-host-"));
  const file = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  return { file, vars: { KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: file("key", "dak_00000000_fake"), ...extra } };
}
const refusal = (vars) => { try { loadMapConfig(vars); } catch (e) { assert.ok(e instanceof MapConfigError, String(e)); return e.message; } return null; };

test("setting: off when unset or 0, on for 1 with KYNES_FRAME_SELF, and any other value stops the service", () => {
  assert.ok(SETTING_NAMES.includes("HOST_LAYERS"));
  assert.equal(loadMapConfig(env().vars).hostLayers, false);
  assert.equal(loadMapConfig(env({ KYNES_HOST_LAYERS: "0" }).vars).hostLayers, false);
  assert.equal(loadMapConfig(env({ KYNES_HOST_LAYERS: "1", KYNES_FRAME_SELF: "1" }).vars).hostLayers, true);
  assert.match(refusal(env({ KYNES_HOST_LAYERS: "on", KYNES_FRAME_SELF: "1" }).vars), /KYNES_HOST_LAYERS/);
});

test("start: refused without KYNES_FRAME_SELF, and refused together with the player sign-in", () => {
  for (const frame of [undefined, "", "0"]) assert.match(refusal(env({ KYNES_HOST_LAYERS: "1", KYNES_FRAME_SELF: frame }).vars), /needs KYNES_FRAME_SELF=1/);
  const e = env({ KYNES_FRAME_SELF: "1" });
  const signIn = { KYNES_PUBLIC_URL: "https://example.org", KYNES_SESSION_SECRET_FILE: e.file("secret", "s".repeat(64)), KYNES_OWNED_KEY_FILE: e.file("owned", "dak_11111111_fakeowned") };
  assert.ok(loadMapConfig({ ...e.vars, ...signIn }).signIn, "the sign-in alone starts");
  assert.match(refusal({ ...e.vars, ...signIn, KYNES_HOST_LAYERS: "1" }), /sign-in/);
});

test("start: a warning says the install belongs behind the host's login, only with the switch on", () => {
  assert.equal(hostLayersWarning({ hostLayers: false }), null);
  assert.match(hostLayersWarning({ hostLayers: true }), /behind the login/);
  assert.match(read("src/map/main.js"), /hostLayersWarning\(config\); if \(note\) logWarn\("map\.host_layers_on"/);
});

test("the page is told only with the switch on, and the answer is otherwise what it was", async (t) => {
  const fake = await startFakeConsole({ port: 0, tickMs: 50 });
  t.after(() => fake.close());
  const configOf = async (hostLayers) => {
    const client = createConsoleClient({ baseUrl: fake.url, apiKey: fake.key });
    const hub = createRealtimeHub({ client, allowedKinds: ["worm"], feedKinds: [], pushHz: 2 });
    const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: "", maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "", hostLayers };
    const server = await new Promise((ok) => { const s = createMapApp({ config, hub, store: createStaticStore({ client, publicTypes: new Set(["ore"]) }) }).listen(0, "127.0.0.1", () => ok(s)); });
    const body = await (await fetch(`http://127.0.0.1:${server.address().port}/api/map/config`)).json();
    server.closeAllConnections(); server.close();
    return body;
  };
  const off = await configOf(false);
  const on = await configOf(true);
  assert.equal("hostLayers" in off, false);
  assert.deepEqual(on, { ...off, hostLayers: true });
});

// ---- who may speak -------------------------------------------------------------------------------------------------------------------

test("switch off, or not in a frame: no listener at all and nothing is sent", () => {
  for (const o of [{ on: false }, { on: null }, { on: 1 }, { on: "1" }, { top: true }]) {
    const f = framed(o);
    assert.equal(f.host, null, JSON.stringify(o));
    assert.equal(f.listeners.length, 0);
    assert.equal(f.sent.length, 0);
  }
  assert.equal(framed().listeners.length, 1);
});

test("the page's script has one message listener, and the switch it reads is the service's", () => {
  const main = read("src/map/web/js/main.js");
  assert.doesNotMatch(main, /addEventListener\("message"|onmessage/);
  assert.match(main, /on: cfg\.hostLayers/);
});

test("a message from another window, another origin, or without the protocol number is ignored without an answer", () => {
  const f = framed();
  const before = f.sent.length;
  f.send(message(), { source: f.win });
  f.send(message(), { source: null });
  f.send(message(), { source: { postMessage() {} } });
  for (const origin of ["https://example.com", "http://example.org", "https://example.org:8443", "https://example.org.example.com", "null", ""]) f.send(message(), { origin });
  for (const kynes of [undefined, 0, 2, "1", true, null]) f.send(message({ kynes }));
  for (const data of [null, undefined, "layers", 1, [], [message()]]) f.send(data);
  assert.equal(f.sent.length, before, "no answer");
  assert.equal(f.host.drawable(), null);
  f.send(message());
  assert.equal(f.host.drawable().items.length, 1, "the same message from the parent is taken");
});

test("the map posts to its own origin only, never to *, and every message carries the protocol number", () => {
  const f = framed();
  f.host.sync();
  f.send(message({ map: "x" }));
  assert.deepEqual(f.sent.map((m) => m.data), [{ kynes: 1, type: "ready" }, { kynes: 1, type: "view", map: "HaggaBasin", partition: 3 }, { kynes: 1, type: "refused", reason: "map" }]);
  assert.ok(f.sent.every((m) => m.target === ORIGIN));
});

test("view: sent when the map or the copy changes, once each, with null for a copy that is not a positive whole number", () => {
  const f = framed({ map: null, partition: null });
  const views = () => f.sent.filter((m) => m.data.type === "view").map((m) => [m.data.map, m.data.partition]);
  f.host.sync();
  assert.deepEqual(views(), [], "nothing to say before a map is shown");
  f.world.map = "HaggaBasin"; f.host.sync(); f.host.sync();
  f.world.partition = 3; f.host.sync(); f.host.tick();
  f.world.partition = 0; f.host.sync();
  f.world.map = "PolarCap"; f.world.partition = 4; f.host.tick();
  assert.deepEqual(views(), [["HaggaBasin", null], ["HaggaBasin", 3], ["HaggaBasin", null], ["PolarCap", 4]]);
});

// ---- what is refused -----------------------------------------------------------------------------------------------------------------

const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const points = (n) => many(n, (i) => point({ id: `p${i}` }));
const inLayer = (over) => message({ layers: [layer(over)] });
const inPoint = (over) => inLayer({ points: [point(over)] });
const REFUSED = [
  ["type", { kynes: 1, type: "pick", on: true }], ["type", { kynes: 1, type: "focus", layer: "l1", id: "p1" }], ["type", { kynes: 1 }],
  ...[undefined, null, 5, "Nowhere", "PolarCap_1", "__proto__"].map((map) => ["map", message({ map })]),
  ...["3", 0, -1, 1.5, NaN, Infinity, 2 ** 53, true, [3]].map((partition) => ["partition", message({ partition })]),
  ...[undefined, null, String(NOW), NaN, Infinity, 0, -1, NOW + AHEAD_MS + 1].map((readAt) => ["readAt", message({ readAt })]),
  ...[undefined, null, 0, "false"].map((paused) => ["paused", message({ paused })]),
  ...[undefined, null, {}, "x", [null], [[]], [5], [layer({ points: undefined })], [layer({ points: {} })], new Array(2)].map((layers) => ["layers", message({ layers })]),
  ["too-many-layers", message({ layers: many(MAX_LAYERS + 1, (i) => layer({ id: `l${i}`, points: [] })) })],
  ["too-many-points", inLayer({ points: points(MAX_POINTS + 1) })],
  ["too-many-points", message({ layers: [layer({ points: points(MAX_POINTS) }), layer({ id: "l2" })] })],
  ...[undefined, null, 7, "", "i".repeat(65)].flatMap((id) => [["id", inLayer({ id })], ["id", inPoint({ id })]]),
  ["repeated-id", message({ layers: [layer(), layer()] })],
  ["repeated-id", inLayer({ points: [point(), point({ x: 5 })] })],
  ...[undefined, null, 5, "", " \u0000\u202e "].map((label) => ["label", inLayer({ label })]),
  ...[undefined, null, 5].map((group) => ["label", inLayer({ group })]),
  ...[undefined, 5, "red", "#fff", "#12345g", "#1234567", "url(x)", "#123456\n", ["#123456"]].map((color) => ["color", inLayer({ color })]),
  ...[undefined, 5, "", "poi-cave", "https://example.org/a.png", "/icons/cave.webp", "constructor", ["player"]].map((icon) => ["icon", inLayer({ icon })]),
  ...[null, 5, "p", []].map((p) => ["point", inLayer({ points: [p] })]),
  ["point", inLayer({ points: new Array(1) })],
  ...[undefined, null, "0", NaN, Infinity, -Infinity].flatMap((v) => [["point", inPoint({ x: v })], ["point", inPoint({ y: v })]]),
  ...[undefined, null, 5, {}].map((name) => ["point", inPoint({ name })]),
  ...[null, 5, {}].map((note) => ["point", inPoint({ note })]),
  ...[{ x: 1000.1 }, { x: -1000.1 }, { y: 2000.1 }, { y: -2000.1 }, { x: 1e300 }].map((p) => ["outside", inPoint(p)]),
  ["outside", message({ map: "PolarCap", layers: [layer({ points: [point({ x: 11 })] })] })] // inside the other map's bounds only
];

test("every message of the wrong shape or over a limit is dropped whole, answered with its fixed word, and leaves the last layers as they were", () => {
  for (const [reason, bad] of REFUSED) {
    const f = framed();
    f.send(message({ layers: [layer({ id: "kept" })] }));
    const before = f.host.drawable();
    f.send(bad);
    assert.deepEqual(f.refusals(), [reason], JSON.stringify(bad)?.slice(0, 200));
    assert.equal(f.host.drawable(), before);
    assert.equal(before.items[0].layer.id, "kept");
  }
});

test("one bad point among good ones refuses the whole message, and the answer repeats nothing of it", () => {
  const f = framed();
  f.send(inLayer({ label: "SECRET-LABEL", points: [...points(50), point({ id: "SECRET-ID", x: 9e9 })] }));
  assert.equal(f.host.drawable(), null);
  assert.deepEqual(f.sent.at(-1).data, { kynes: 1, type: "refused", reason: "outside" });
});

test("the limits themselves are taken: 32 layers, 10,000 points, an id of 64, the edges of the map, a read time just ahead, no note", () => {
  const f = framed();
  const layers = many(MAX_LAYERS, (i) => layer({ id: `l${i}`, points: i ? [] : points(MAX_POINTS) }));
  f.send(message({ layers }));
  assert.equal(f.host.drawable().items.length, MAX_POINTS);
  assert.equal(f.host.rows().layers.length, MAX_LAYERS);
  f.send(message({ readAt: NOW + AHEAD_MS, layers: [layer({ id: "i".repeat(64), points: [point({ x: -1000, y: 2000, note: undefined }), point({ id: "p2", x: 1000, y: -2000 })] })] }));
  assert.equal(f.host.drawable().items.length, 2);
  for (const icon of HOST_ICONS) f.send(inLayer({ icon }));
  f.send(message({ layers: [layer(), layer({ id: "l2" })] })); // the same point id in two layers is two points
  assert.equal(f.host.drawable().items.length, 2);
  assert.deepEqual(f.refusals(), []);
});

test("only the listed fields are kept: no note, no point id, no unknown field", () => {
  const f = framed();
  f.send({ ...message({ layers: [layer({ steam: "LEAK", points: [point({ note: "LEAK", id: "LEAK-ID", hp: "LEAK" })] })] }), token: "LEAK" });
  assert.equal(f.refusals().length, 0);
  assert.doesNotMatch(JSON.stringify([f.host.drawable(), f.host.rows()]), /LEAK/);
});

test("text: control, direction and invisible characters go, 64 characters stay, a pair is never split, a point with no name takes its layer's", () => {
  assert.equal(cleanText("a\u0000b\nc\u202ed\u2066e\u200bf\u061cg\u2028h"), "abcdefgh");
  assert.equal(cleanText("x".repeat(100)).length, 64);
  const emoji = "\u{1f41b}";
  assert.equal(cleanText(emoji.repeat(100)), emoji.repeat(64));
  assert.equal(cleanText(`${"x".repeat(1023)}${emoji}`), "x".repeat(64));
  const f = framed();
  f.send(inLayer({ label: "\u202ePlay\u0007ers", group: "\u202dG", points: [point({ name: "\u200f" }), point({ id: "p2", name: "<b>\u0000x</b>" })] }));
  assert.deepEqual(f.host.drawable().items.map((p) => p.name), ["Players", "<b>x</b>"]);
  assert.equal(f.host.rows().layers[0].group, "G");
});

// ---- which copy, and how long ----------------------------------------------------------------------------------------------------------

test("drawn only while both sides hold the same map and the same copy number; no number on either side is never a match", () => {
  const drawn = (theirs, ours) => { const f = framed(ours); f.send(message(theirs)); assert.deepEqual(f.refusals(), []); return f.host.drawable() !== null && f.host.rows() !== null; };
  assert.equal(drawn({ partition: 3 }, { partition: 3 }), true);
  assert.equal(drawn({ partition: 3 }, { partition: 4 }), false);
  for (const ours of [null, undefined, 0, "3"]) assert.equal(drawn({ partition: 3 }, { partition: ours ?? null, map: "HaggaBasin" }), false, String(ours));
  for (const theirs of [null, undefined]) for (const ours of [null, 3]) assert.equal(drawn({ partition: theirs }, { partition: ours }), false, `${theirs} and ${ours}`);
  assert.equal(drawn({ map: "PolarCap" }, { map: "HaggaBasin" }), false, "the same number on another map");
  const f = framed();
  f.send(message());
  f.world.partition = 4;
  assert.equal(f.host.drawable(), null, "the copy moved: gone at the next frame, before any message");
  f.world.partition = 3;
  assert.equal(f.host.drawable().items.length, 1);
});

test("layers go 30 seconds after the host read them, whenever the message came", () => {
  const f = framed();
  f.send(message({ readAt: NOW - 20_000 }));
  f.world.now = NOW + FRESH_MS - 20_000 - 1;
  assert.equal(f.host.drawable().items.length, 1);
  f.world.now += 1;
  assert.equal(f.host.drawable(), null, "checked when drawing");
  assert.deepEqual(f.host.rows(), { layers: [], readAt: null, paused: false, lapsed: true });
  f.send(message({ readAt: NOW - FRESH_MS }));
  assert.equal(f.host.drawable(), null, "a message with old data draws nothing");
});

test("the timer drops them too, with nothing drawn in between, and asks for a new frame", () => {
  const f = framed();
  f.host.sync();
  f.send(message());
  const before = f.world.changes;
  f.world.now = NOW + FRESH_MS - 1; f.host.tick();
  assert.equal(f.world.changes, before);
  f.world.now = NOW + FRESH_MS; f.host.tick();
  assert.equal(f.world.changes, before + 1);
  f.world.now = NOW; // gone for good, not only hidden
  assert.equal(f.host.drawable(), null);
});

test("a read time a little ahead adds no time, and a clock set back does not make them last", () => {
  const f = framed();
  f.send(message({ readAt: NOW + AHEAD_MS }));
  f.world.now = NOW + FRESH_MS;
  assert.equal(f.host.drawable(), null);
  f.world.now = NOW;
  f.send(message());
  f.world.now = NOW - 3_600_000;
  assert.equal(f.host.drawable(), null);
});

test("paused: they stay and carry the read time; the next message without it starts the clock again, and an empty one clears at once", () => {
  const f = framed();
  f.send(message({ paused: true, readAt: NOW - 90_000 }));
  f.world.now = NOW + 3_600_000; f.host.tick();
  assert.equal(f.host.drawable().paused, true);
  assert.equal(f.host.drawable().readAt, NOW - 90_000);
  assert.equal(f.host.rows().paused, true);
  f.send(message({ readAt: NOW }));
  assert.equal(f.host.drawable(), null, "an hour old and not paused");
  f.send(message({ readAt: f.world.now }));
  assert.equal(f.host.drawable().items.length, 1);
  f.send(message({ readAt: f.world.now, layers: [] }));
  assert.equal(f.host.drawable()?.items.length ?? 0, 0);
  assert.equal(f.host.rows(), null, "nothing to list, and not called out of date");
});

test("paused: an empty message always clears, whatever its read time, map, copy or paused say, and is not refused (review M1)", () => {
  for (const over of [{ readAt: undefined }, { readAt: NOW + AHEAD_MS + 1 }, { readAt: 0 }, { map: "Nowhere" }, { map: undefined }, { partition: "3" }, { partition: null }, { partition: 9 }, { paused: undefined }]) {
    const f = framed();
    f.send(message({ paused: true }));
    f.send(message({ layers: [], ...over }));
    assert.equal(f.host.drawable()?.items.length ?? 0, 0, JSON.stringify(over));
    assert.equal(f.host.rows(), null, JSON.stringify(over));
    assert.deepEqual(f.refusals(), [], JSON.stringify(over));
  }
});

test("paused: once a later layers message is refused, the old positions have 30 seconds left, and more refusals add none (review M1)", () => {
  const f = framed();
  f.send(message({ paused: true, readAt: NOW - 90_000 }));
  f.world.now = NOW + 3_600_000;
  f.send({ kynes: 1, type: "pick", on: true });
  f.world.now += FRESH_MS; f.host.tick();
  assert.equal(f.host.drawable().items.length, 1, "a message of another type starts nothing");
  const refusedAt = f.world.now;
  f.send(inLayer({ icon: "poi-cave" }));
  assert.equal(f.host.drawable().paused, true, "still drawn, still with its read time");
  f.world.now = refusedAt + FRESH_MS - 1;
  f.send(inLayer({ icon: "poi-cave" }));
  assert.equal(f.host.drawable().items.length, 1);
  f.world.now = refusedAt + FRESH_MS;
  assert.equal(f.host.drawable(), null);
  assert.equal(f.host.rows().lapsed, true);
  f.send(message({ paused: true }));
  f.world.now += 3_600_000;
  assert.equal(f.host.drawable().items.length, 1, "an accepted message starts again without a limit");
});

test("Hide all holds for layers that come back after a lapse and for ids not in the message at the time, until Show all or a row is switched on (review M2)", () => {
  const f = framed();
  const ids = () => (f.host.drawable()?.items || []).map((p) => p.layer.id);
  const three = () => message({ readAt: f.world.now, layers: [layer(), layer({ id: "l2" }), layer({ id: "l3" })] });
  f.send(three());
  f.host.setLayer("l1", false);
  f.send(message({ layers: [layer({ id: "l2" })] }));
  f.host.setAll(false); // l1 was switched off by hand and is not in this message; l3 is not either
  f.send(three());
  assert.deepEqual(ids(), [], "neither the row switched off before nor an id not in the message");
  f.world.now += FRESH_MS; f.host.tick();
  f.host.setAll(true);
  f.host.setAll(false); // with nothing there at all
  f.send(three());
  assert.deepEqual(ids(), [], "after a lapse");
  assert.ok(f.host.rows().layers.every((l) => !l.on), "and the rows say so");
  f.host.setLayer("l2", true);
  assert.deepEqual(ids(), ["l2"], "one row on: the others stay off");
  f.send(message({ readAt: f.world.now, layers: [layer(), layer({ id: "l2" }), layer({ id: "new" })] }));
  assert.deepEqual(ids(), ["l2", "new"], "Hide all is over: a layer never seen is shown");
  f.host.setAll(false);
  f.host.setAll(true);
  f.send(message({ readAt: f.world.now, layers: [layer(), layer({ id: "newer" })] }));
  assert.deepEqual(ids(), ["l1", "newer"]);
});

test("rows: the same layers read again are the same rows, so the list is not made again; only paused carries the read time (review L1)", () => {
  const f = framed();
  f.send(message());
  const before = JSON.stringify(f.host.rows());
  f.world.now += 5000;
  f.send(message({ readAt: f.world.now }));
  assert.equal(JSON.stringify(f.host.rows()), before);
  f.send(message({ readAt: f.world.now, paused: true }));
  assert.equal(f.host.rows().readAt, f.world.now);
});

test("the page looks for layers that ran out in every frame, before it may skip drawing, and when the tab is shown or hidden (review L2)", () => {
  const main = read("src/map/web/js/main.js");
  const loop = main.slice(main.indexOf("function frame(perf) {"));
  assert.ok(loop.indexOf("view.host?.tick()") > 0 && loop.indexOf("view.host?.tick()") < loop.indexOf("if (view.reduced && !dirty"));
  assert.match(main, /addEventListener\("visibilitychange", \(\) => view\.host\.tick\(\)\)/);
});

test("a new message replaces all layers; a layer switched off stays off by its id; Show all and Hide all reach them", () => {
  const f = framed();
  f.send(message({ layers: [layer(), layer({ id: "l2", points: [] }), layer({ id: "l3" })] }));
  f.host.setLayer("l1", false);
  assert.deepEqual(f.host.drawable().items.map((p) => p.layer.id), ["l3"]);
  f.send(message({ layers: [layer({ label: "Renamed" }), layer({ id: "l4" })] }));
  assert.deepEqual(f.host.rows().layers.map((l) => [l.id, l.on]), [["l1", false], ["l4", true]]);
  assert.deepEqual(f.host.drawable().items.map((p) => p.layer.id), ["l4"]);
  f.host.setAll(false);
  assert.equal(f.host.drawable().items.length, 0);
  f.host.setAll(true);
  assert.equal(f.host.drawable().items.length, 2);
});

// ---- nothing is kept ------------------------------------------------------------------------------------------------------------------

test("the module and its list touch no storage, link, network or filter state; the page writes no link and offers none with a host", () => {
  for (const f of ["hostLayers.js", "hostPanel.js", "hostShapes.js"]) {
    assert.doesNotMatch(read(`src/map/web/js/${f}`), /localStorage|sessionStorage|indexedDB|cookie|fetch\(|XMLHttpRequest|sendBeacon|EventSource|history\.|location\.(?!origin)|innerHTML|insertAdjacent|view\.(off|open|layers)|postMessage\([^)]*"\*"/, f);
  }
  const main = read("src/map/web/js/main.js");
  assert.match(main, /function writeHash\(\) \{\n {2}const p = new URLSearchParams\(\);\n {2}if \(!store\.s\.mapKey \|\| view\.host\) return;/);
  assert.match(read("src/map/web/js/panels.js"), /!view\.host && h\("button", [^\n]*"Copy link"\)/);
});

// ---- drawing --------------------------------------------------------------------------------------------------------------------------

// The chart with a recording canvas: each shape begins by setting its layer's colour, so the marks are counted by it.
function chart(host, { z = 1, labels = false, counts = false, partitionMap = "HaggaBasin", inset = { l: 0, t: 0, r: 0, b: 0 }, centre = null } = {}) {
  const calls = [];
  const props = {};
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name in props) return props[name];
      if (name === "measureText") return (s) => ({ width: String(s).length * 7 });
      if (name === "getImageData" || name === "createImageData") return (...a) => ({ data: new Uint8ClampedArray((a.length >= 4 ? a[2] * a[3] : a[0] * a[1]) * 4) });
      if (/^create.*Gradient$/.test(String(name)) || name === "createPattern") return () => ({ addColorStop() {} });
      return (...args) => { calls.push([String(name), ...args]); };
    },
    set: (_, name, value) => { props[name] = value; calls.push(["set", name, value]); return true; }
  });
  const makeCanvas = () => ({ width: 0, height: 0, style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, classList: { add() {}, toggle() {} } });
  globalThis.document = { createElement: () => makeCanvas(), querySelectorAll: () => [] };
  globalThis.Image = class { set src(_) {} };
  const cam = createCamera();
  cam.setBounds(BOUNDS);
  const store = {
    s: { config: {}, mapKey: partitionMap, mapDef: { key: partitionMap, label: "Hagga Basin", bounds: BOUNDS, grid: false, image: "x" }, items: [], byUid: new Map(), live: new Map(), loadedStaticOnce: true, noStatic: false, followTrails: new Map() },
    drawable: () => [], serverNow: () => NOW, trail: () => [], trailTimed: () => []
  };
  const view = { skin: "survey", reduced: true, layers: { counts, labels, grid: false, picture: false, trails: false, rings: false, stormArea: false, iceShelf: false }, off: new Set(), tokens: [], hoverKind: null, hoverUid: null, selectedUid: null, mine: [], origin: null, focus: null, host };
  const renderer = createRenderer({ canvas: makeCanvas(), cam, store, view, onNeedFrame() {} });
  renderer.resize(1000, 1000, 1, inset);
  cam.zoom = cam.fitZoom * z; cam.fitted = false;
  if (centre) [cam.cx, cam.cy] = centre;
  const frame = () => { calls.length = 0; renderer.draw(0, 0); return calls; };
  frame(); // one frame warms the shared painter and the grain
  return { frame, renderer, cam };
}
const marksOf = (calls, color) => calls.filter((c) => c[0] === "set" && c[1] === "fillStyle" && c[2] === color).length;
const textsOf = (calls) => calls.filter((c) => c[0] === "fillText").map((c) => c[1]);

test("chart: marks of one layer that lie close are one mark, two layers never merge, and close up each is at its exact place", () => {
  const f = framed();
  const near = many(20, (i) => point({ id: `p${i}`, x: 100 + i, y: 100, name: `Name ${i}` }));
  f.send(message({ layers: [layer({ color: "#ff0001", points: near }), layer({ id: "l2", color: "#ff0002", icon: "base", points: [point({ x: 105, y: 100 })] })] }));
  const wide = chart(f.host, { counts: true }).frame();
  assert.equal(marksOf(wide, "#ff0001"), 1);
  assert.equal(marksOf(wide, "#ff0002"), 1);
  const close = chart(f.host, { z: 8 });
  const calls = close.frame();
  assert.equal(marksOf(calls, "#ff0001"), 20);
  const [x, y] = close.cam.toScreen(100, 100);
  assert.ok(calls.some((c) => c[0] === "arc" && Math.abs(c[1] - x) < 0.01 && Math.abs(c[2] - y) < 0.01), "the first point's disc is centred on its place");
});

test("chart: a lone mark keeps its exact place beside a group of another layer in the same cell", () => {
  const f = framed();
  f.send(message({ layers: [layer({ color: "#ff0001", points: [point({ x: 100, y: 100 })] }), layer({ id: "l2", icon: "vehicle", color: "#ff0002", points: points(5).map((p) => ({ ...p, x: 101, y: 101 })) })] }));
  const c = chart(f.host);
  const [x, y] = c.cam.toScreen(100, 100);
  assert.ok(c.frame().some((k) => k[0] === "arc" && Math.abs(k[1] - x) < 0.01 && Math.abs(k[2] - y) < 0.01));
});

test("chart: nothing is drawn once the layers ran out, on another copy, or with the row off, at the very next frame", () => {
  const f = framed();
  f.send(inLayer({ color: "#ff0001" }));
  const { frame } = chart(f.host);
  assert.equal(marksOf(frame(), "#ff0001"), 1);
  f.world.partition = 9;
  assert.equal(marksOf(frame(), "#ff0001"), 0, "another copy");
  f.world.partition = 3;
  f.host.setLayer("l1", false);
  assert.equal(marksOf(frame(), "#ff0001"), 0, "switched off");
  f.host.setLayer("l1", true);
  assert.equal(marksOf(frame(), "#ff0001"), 1);
  f.world.now = NOW + FRESH_MS;
  assert.equal(marksOf(frame(), "#ff0001"), 0, "out of date, with no timer in between");
});

test("chart: the read time is on the chart while the host is paused, and only then; names only with Labels, close up", () => {
  const f = framed();
  f.send(message());
  assert.ok(!textsOf(chart(f.host, { z: 8 }).frame()).includes("One"));
  assert.ok(textsOf(chart(f.host, { z: 8, labels: true }).frame()).includes("One"));
  const said = () => textsOf(chart(f.host).frame()).filter((s) => /layers were read at/.test(s));
  assert.equal(said().length, 0);
  f.send(message({ paused: true }));
  assert.equal(said().length, 1);
});

test("chart: the read time stays in the visible free area, wherever the view is panned (review M3)", () => {
  const f = framed();
  f.send(message({ paused: true }));
  const inset = { l: 300, t: 60, r: 12, b: 90 };
  for (const [z, centre] of [[1, null], [8, [0, 0]], [8, [-1000, -2000]], [8, [1000, 2000]], [8, [1000, -2000]], [20, [-1000, 2000]]]) {
    const calls = chart(f.host, { z, centre, inset }).frame();
    const at = calls.findIndex((c) => c[0] === "fillText" && /layers were read at/.test(c[1]));
    assert.ok(at > 0);
    const [, x, y, w, h] = calls.slice(0, at).findLast((c) => c[0] === "fillRect"); // the notice's own box
    const said = `z${z} ${centre}: ${x},${y} ${w}x${h}`;
    assert.ok(x >= inset.l && x + w <= 1000 - inset.r, said);
    assert.ok(y >= inset.t && y + h <= 1000 - inset.b, said);
  }
});

test("chart: 10,000 points in 32 layers stay within a bounded number of marks at every zoom, and no zoom loses a layer", () => {
  const f = framed();
  const per = Math.floor(MAX_POINTS / MAX_LAYERS);
  const color = (i) => `#ff00${(16 + i).toString(16)}`;
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  f.send(message({ layers: many(MAX_LAYERS, (i) => layer({ id: `l${i}`, icon: HOST_ICONS[i % 4], color: color(i), points: many(per, (j) => point({ id: `p${j}`, x: rand() * 1900 - 950, y: rand() * 3900 - 1950 })) })) }));
  assert.deepEqual(f.refusals(), []);
  for (const z of [0.5, 1, 2, 3]) {
    const calls = chart(f.host, { z }).frame();
    const marks = many(MAX_LAYERS, (i) => marksOf(calls, color(i)));
    assert.ok(marks.reduce((a, b) => a + b, 0) <= MAX_MARKERS, `z${z}: ${marks.reduce((a, b) => a + b, 0)} marks`);
    if (z <= 1) assert.ok(marks.every((n) => n > 0), `z${z}: every layer is there`);
  }
  assert.ok(marksOf(chart(f.host, { z: 5 }).frame(), color(0)) > 0);
});

test("chart: close up, 10,000 points in one spot are grouped again, and up to 2,500 are drawn one by one (review L5)", () => {
  const f = framed();
  const spot = (n) => inLayer({ color: "#ff0001", points: many(n, (i) => point({ id: `p${i}`, x: (i % 100) - 50, y: Math.floor(i / 100) - 50 })) });
  f.send(spot(MAX_POINTS));
  const crowded = marksOf(chart(f.host, { z: 8 }).frame(), "#ff0001");
  assert.ok(crowded > 0 && crowded <= MAX_MARKERS, `${crowded} marks`);
  f.send(spot(2500));
  assert.equal(marksOf(chart(f.host, { z: 8 }).frame(), "#ff0001"), 2500);
});

test("chart: the host's marks are not picked or stepped to yet, so they are never described as places", () => {
  const f = framed();
  f.send(message());
  const { frame, renderer, cam } = chart(f.host);
  frame();
  assert.equal(renderer.pick(...cam.toScreen(0, 0)), null);
  assert.deepEqual(renderer.stops(), []);
});

test("docs: the guide and the contract say what the switch is for and what it refuses", () => {
  const guide = read("docs/map.md");
  assert.match(guide, /## Layers of the page around the map/);
  assert.match(guide, /behind the login/);
  assert.match(read(".env.example"), /^# KYNES_HOST_LAYERS=0$/m);
  const reasons = new Set([...read("src/map/web/js/hostLayers.js").matchAll(/no\("([\w-]+)"\)/g)].map((m) => m[1]));
  const doc = read("docs/embedding.md");
  for (const r of [...reasons, "type"]) assert.ok(doc.split("\n").find((l) => l.startsWith("- `refused`")).includes(`\`${r}\``), `the reason ${r} is listed`);
});

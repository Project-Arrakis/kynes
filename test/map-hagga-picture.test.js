// #447: a map's picture and its rectangle go together. Console v1.4.73 and older ship hagga-basin.png; v1.4.75 and newer ship hagga-basin.webp, drawn to another
// rectangle, and say which on GET /api/map/markers (`maps.<map>`). The picture drawn is one the install has, always with its own rectangle: the catalog's. The
// Console's numbers are never drawn with, since it changed them for a picture that did not change (deep-desert.png, v1.4.7 and v1.4.47); its answer only chooses
// between files. Every map takes its picture as .webp or .png; where both lie on the same rectangle the .webp is drawn, and a .png alone keeps working.
// NOT CHECKED against a live Console: the answers are shaped as the Console's own code writes them.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer, request } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as catalog from "../src/map/catalog.js";
import { createMapApp } from "../src/map/server.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { createCamera } from "../src/map/web/js/camera.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const idle = { setInterval: () => 0, clearInterval() {} };

// The two rectangles, from the Console's own LIVE_MAP_CONFIGS (console/api/src/duneDb.js).
const OLD = Object.freeze({ minX: -456752.21, maxX: 354547.46, minY: -450630.14, maxY: 353821.95 });
const NEW = Object.freeze({ minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 });
const DEEP = Object.freeze({ minX: -1268450, maxX: 1158400, minY: -1261434, maxY: 1165416 });
// What older Consoles said of the same deep-desert.png: v1.3.16 to v1.4.6, and v1.4.7 to v1.4.46.
const DEEP_SAID_BEFORE = [{ minX: -1268624.82, maxX: 1163312.83, minY: -1266548.17, maxY: 1162416.13 }, { minX: -1177656, maxX: 1072344, minY: -1177066, maxY: 1072934 }];
const POLAR = Object.freeze({ minX: -203200, maxX: 203200, minY: -203200, maxY: 203200 });
const says = (file, frame) => ({ file, ...frame });
const answer = (image, frame) => ({ coriolisLayout: null, rows: [], maps: { HaggaBasin: { key: "HaggaBasin", image, width: 4096, height: 4096, ...frame }, DeepDesert: {} } });

async function served(files, { picture, said, layout, asks = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-picture-"));
  for (const name of files) writeFileSync(join(dir, name), "x");
  const logs = [];
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 100000, ddLayout: null };
  const server = createServer(createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, log: (event, fields) => logs.push([event, fields]), ...(layout === undefined ? {} : { layout: () => layout }), ...(picture || said ? { picture: said ? (key) => said[key] ?? null : (key) => (key === "HaggaBasin" ? picture() : null) } : {}) }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const get = () => new Promise((resolve, reject) => { const r = request({ host: "127.0.0.1", port, path: "/api/map/config" }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => resolve(JSON.parse(Buffer.concat(c).toString()))); }); r.on("error", reject); r.end(); });
  try {
    let body;
    for (let n = 0; n < asks; n += 1) body = await get();
    const of = (key) => body.maps.find((m) => m.key === key);
    return { hagga: of("HaggaBasin"), deep: of("DeepDesert"), polar: of("PolarCap"), over: of("Overmap"), body, logs };
  } finally { server.closeAllConnections?.(); server.close(); rmSync(dir, { recursive: true, force: true }); }
}
const mismatches = (logs) => logs.filter(([e]) => e === "map.picture_mismatch");

test("a current Console: the .webp is drawn, on the rectangle the Console gives for it", async () => {
  const { hagga, logs } = await served(["hagga-basin.webp", "deep-desert.png"], { picture: () => says("hagga-basin.webp", NEW) });
  assert.equal(hagga.image, "/assets/hagga-basin.webp");
  assert.deepEqual(hagga.bounds, NEW);
  assert.equal(mismatches(logs).length, 0);
});

test("before the Console has answered, the .webp is drawn on the rectangle it was made for", async () => {
  const { hagga } = await served(["hagga-basin.webp"]);
  assert.equal(hagga.image, "/assets/hagga-basin.webp");
  assert.deepEqual(hagga.bounds, NEW);
});

test("an existing install with the old .png is unchanged, whatever the Console says, and the newer picture it lacks is reported once", async () => {
  const before = await served(["hagga-basin.png"]);
  assert.equal(before.hagga.image, "/assets/hagga-basin.png");
  assert.deepEqual(before.hagga.bounds, OLD);
  assert.equal(mismatches(before.logs).length, 0, "nothing is known of the Console yet, so nothing is reported");
  const { hagga, logs } = await served(["hagga-basin.png"], { picture: () => says("hagga-basin.webp", NEW), asks: 3 });
  assert.equal(hagga.image, "/assets/hagga-basin.png");
  assert.deepEqual(hagga.bounds, OLD, "the Console's newer rectangle is never put under the older picture");
  assert.equal(mismatches(logs).length, 1, "one line, however often the page asks");
  assert.equal(mismatches(logs)[0][1].drawn, "hagga-basin.png");
  assert.equal(mismatches(logs)[0][1].console, "hagga-basin.webp");
});

test("with both pictures in the folder the Console's choice is drawn; unknown, the newer one", async () => {
  const both = ["hagga-basin.png", "hagga-basin.webp"];
  const current = await served(both, { picture: () => says("hagga-basin.webp", NEW) });
  assert.equal(current.hagga.image, "/assets/hagga-basin.webp");
  assert.deepEqual(current.hagga.bounds, NEW);
  const older = await served(both, { picture: () => says("hagga-basin.png", OLD) });
  assert.equal(older.hagga.image, "/assets/hagga-basin.png");
  assert.deepEqual(older.hagga.bounds, OLD);
  const unknown = await served(both);
  assert.equal(unknown.hagga.image, "/assets/hagga-basin.webp");
  assert.deepEqual(unknown.hagga.bounds, NEW);
});

test("the Console's rectangle for a known picture is never drawn with: the picture keeps its own, and the difference is reported", async () => {
  for (const other of [{ minX: -500000, maxX: 400000, minY: -500000, maxY: 400000 }, { minX: 0, maxX: 1, minY: 0, maxY: 1 }]) {
    const { hagga, logs } = await served(["hagga-basin.webp"], { picture: () => says("hagga-basin.webp", other), asks: 2 });
    assert.equal(hagga.image, "/assets/hagga-basin.webp");
    assert.deepEqual(hagga.bounds, NEW);
    assert.equal(mismatches(logs).length, 1);
  }
});

test("a picture with no known rectangle is not drawn, and it is reported", async () => {
  const { hagga, logs } = await served(["hagga-basin.jpg"], { asks: 2 });
  assert.equal(hagga.image, null);
  assert.equal(mismatches(logs).length, 1);
  const none = await served(["deep-desert.png"]);
  assert.equal(none.hagga.image, null);
  assert.equal(mismatches(none.logs).length, 0, "no Hagga Basin picture at all is not a mismatch");
});

test("one map's answer from the Console never moves another map", async () => {
  const { deep, polar } = await served(["deep-desert.png", "polar-sink.webp"], { picture: () => says("hagga-basin.webp", NEW) });
  assert.deepEqual(deep.bounds, DEEP);
  assert.equal(deep.image, "/assets/deep-desert.png");
  assert.deepEqual(polar.bounds, POLAR);
});

test("Deep Desert: a .png alone keeps working, a .webp alone works, and with both the .webp is drawn", async () => {
  const today = { DeepDesert: says("deep-desert.png", DEEP) };
  const webpConsole = { DeepDesert: says("deep-desert.webp", DEEP) };
  for (const said of [undefined, today, webpConsole]) {
    const png = await served(["deep-desert.png"], { said });
    assert.equal(png.deep.image, "/assets/deep-desert.png");
    assert.deepEqual(png.deep.bounds, DEEP);
    assert.equal(mismatches(png.logs).length, 0, "the same rectangle: nothing that cannot match");
    for (const files of [["deep-desert.webp"], ["deep-desert.png", "deep-desert.webp"]]) {
      const webp = await served(files, { said });
      assert.equal(webp.deep.image, "/assets/deep-desert.webp", `${files} ${JSON.stringify(said)}`);
      assert.deepEqual(webp.deep.bounds, DEEP);
      assert.equal(mismatches(webp.logs).length, 0);
    }
  }
});

test("Deep Desert: an older Console's other numbers for the same picture move nothing, with a .png alone as before", async () => {
  for (const before of DEEP_SAID_BEFORE) {
    const said = { DeepDesert: says("deep-desert.png", before) };
    for (const [files, drawn] of [[["deep-desert.png"], "deep-desert.png"], [["deep-desert.png", "deep-desert.webp"], "deep-desert.webp"]]) {
      const { deep, logs } = await served(files, { said, asks: 2 });
      assert.equal(deep.image, `/assets/${drawn}`);
      assert.deepEqual(deep.bounds, DEEP, JSON.stringify(before));
      assert.equal(mismatches(logs).length, 1);
      assert.equal(mismatches(logs)[0][1].map, "DeepDesert");
    }
  }
});

test("Deep Desert: while a layout's picture is drawn, nothing is said of the flat one", async () => {
  const said = { DeepDesert: says("deep-desert.png", DEEP_SAID_BEFORE[1]) };
  const { deep, logs } = await served(["deep-desert.png", "deep-desert-L06.webp"], { said, layout: 6 });
  assert.equal(deep.image, "/assets/deep-desert-L06.webp");
  assert.equal(mismatches(logs).length, 0);
  const other = await served(["deep-desert.png", "deep-desert-L06.webp"], { said, layout: 7 });
  assert.equal(mismatches(other.logs).length, 1, "that layout has no picture, so the flat one is drawn");
});

test("page: a picture list read again refits an unmoved view only when the rectangle changed", () => {
  const cam = createCamera();
  cam.resize(400, 800);
  cam.setBounds({ ...OLD });
  cam.fit();
  cam.setSheet(600); // a tall sheet on a phone: the picture stays as it is on screen
  const seen = { cx: cam.cx, cy: cam.cy, zoom: cam.zoom };
  assert.equal(cam.followBounds({ ...OLD }), false, "the same rectangle, read again");
  assert.deepEqual({ cx: cam.cx, cy: cam.cy, zoom: cam.zoom }, seen);
  assert.equal(cam.followBounds({ ...NEW }), true);
  assert.deepEqual(cam.bounds, NEW);
  assert.equal(cam.cx, (NEW.minX + NEW.maxX) / 2, "an unmoved view is fitted to the new rectangle");
});

test("page: a view the visitor moved keeps its place when the rectangle changes", () => {
  const cam = createCamera();
  cam.setBounds({ ...OLD });
  cam.fit();
  cam.panBy(50, 0);
  const cx = cam.cx;
  assert.equal(cam.followBounds({ ...NEW }), true);
  assert.equal(cam.cx, cx);
});

test("page: the list read again hands the rectangle to the camera", () => {
  const main = text("src/map/web/js/main.js");
  const reload = main.slice(main.indexOf("async function reloadChoices"), main.indexOf("function refreshSietch"));
  assert.match(reload, /cam\.followBounds\(store\.s\.mapDef\.bounds\)/);
  assert.doesNotMatch(reload, /cam\.(fit|setBounds)\(/);
});

test("Polar Sink: picture and ice shelf are taken as .webp or .png, the .webp first", async () => {
  for (const ext of ["webp", "png"]) {
    const one = await served([`polar-sink.${ext}`, `polar-sink-ice-shelf.${ext}`]);
    assert.equal(one.polar.image, `/assets/polar-sink.${ext}`);
    assert.equal(one.polar.overlays.iceShelf, `/assets/polar-sink-ice-shelf.${ext}`);
    assert.deepEqual(one.polar.bounds, POLAR);
    assert.ok(!Object.keys(one.body.icons).some((k) => k.startsWith("polar-sink")));
  }
  const both = await served(["polar-sink.png", "polar-sink.webp", "polar-sink-ice-shelf.png", "polar-sink-ice-shelf.webp"], { said: { PolarCap: says("polar-sink.png", POLAR) } });
  assert.equal(both.polar.image, "/assets/polar-sink.webp");
  assert.equal(both.polar.overlays.iceShelf, "/assets/polar-sink-ice-shelf.webp");
});

test("Overmap: its picture is taken as .webp or .png, the .webp first, and either one offers the chart", async () => {
  for (const [files, drawn] of [[["overmap.png"], "overmap.png"], [["overmap.webp"], "overmap.webp"], [["overmap.png", "overmap.webp"], "overmap.webp"]]) {
    const { over } = await served(files);
    assert.equal(over?.image, `/assets/${drawn}`, String(files));
  }
  assert.equal((await served([])).over, undefined, "nothing of it installed: not offered, as before");
});

test("the Console's answer: only that map's picture file and a sane rectangle are taken", () => {
  assert.deepEqual(catalog.consolePicture("HaggaBasin", answer("/images/maps/hagga-basin.webp", NEW).maps.HaggaBasin), says("hagga-basin.webp", NEW));
  assert.deepEqual(catalog.consolePicture("HaggaBasin", answer("/images/maps/hagga-basin.png", OLD).maps.HaggaBasin), says("hagga-basin.png", OLD));
  assert.deepEqual(catalog.consolePicture("DeepDesert", { image: "/images/maps/deep-desert.webp", ...DEEP }), says("deep-desert.webp", DEEP));
  assert.deepEqual(catalog.consolePicture("PolarCap", { image: "/images/maps/polar-sink.webp", ...POLAR }), says("polar-sink.webp", POLAR));
  assert.equal(catalog.consolePicture("PolarCap", { image: "/images/maps/polar-sink-ice-shelf.webp", ...POLAR }), null, "the overlay is not the map's picture");
  assert.equal(catalog.consolePicture("DeepDesert", { image: "/images/maps/hagga-basin.webp", ...DEEP }), null, "another map's picture");
  assert.equal(catalog.consolePicture("__proto__", { image: "/images/maps/hagga-basin.webp", ...NEW }), null);
  const good = answer("/images/maps/hagga-basin.webp", NEW).maps.HaggaBasin;
  const bad = [null, undefined, "x", [], { ...good, image: undefined }, { ...good, image: 7 }, { ...good, image: "/images/maps/sietch.webp" }, { ...good, image: "/images/maps/hagga-basin.svg" }, { ...good, image: "/images/maps/hagga-basin.jpg" },
    { ...good, image: "/images/maps/hagga-basin.webp/.." }, { ...good, minX: "-469392" }, { ...good, maxX: good.minX }, { ...good, maxY: Infinity }, { ...good, minY: NaN }, { ...good, maxX: 1e12 }];
  for (const entry of bad) assert.equal(catalog.consolePicture("HaggaBasin", entry), null, JSON.stringify(entry));
});

function fake(answers) {
  const calls = [];
  const client = {
    async getJsonConditional(path, query, opts) {
      calls.push({ path, query, etag: opts?.etag || "", maxBytes: opts?.maxBytes });
      const a = answers.shift();
      if (a instanceof Error) throw a;
      if (a === "304") return { notModified: true };
      return { body: a, etag: "e1" };
    }
  };
  return { client, calls };
}

test("the picture source reads /api/map/markers, keeps the last good answer through a failure, and drops it when the Console stops saying", async () => {
  const { createPictureSource } = await import("../src/map/pictureSource.js");
  const logs = [];
  const down = () => Object.assign(new Error("secret body"), { status: 503 });
  const { client, calls } = fake([answer("/images/maps/hagga-basin.webp", NEW), "304", down(), down(), { rows: [] }]);
  const src = createPictureSource({ client, log: (event, fields) => logs.push([event, fields]), timers: idle });
  assert.equal(src.current("HaggaBasin"), null, "unknown until the first answer");
  await src.refresh();
  assert.deepEqual(src.current("HaggaBasin"), says("hagga-basin.webp", NEW));
  assert.equal(src.current("DeepDesert"), null, "an entry with no picture says nothing");
  assert.equal(src.current("__proto__"), null);
  assert.equal(calls[0].path, "/api/map/markers");
  assert.equal(calls[0].query.static, "0", "without the fixed places");
  assert.ok(calls[0].maxBytes > 0 && calls[0].maxBytes <= 16_000_000);
  await src.refresh();
  assert.equal(calls[1].etag, "e1");
  await src.refresh(); await src.refresh();
  assert.deepEqual(src.current("HaggaBasin"), says("hagga-basin.webp", NEW), "a Console hiccup does not move the picture");
  await src.refresh();
  assert.equal(src.current("HaggaBasin"), null);
  assert.equal(logs.filter(([e]) => e === "map.picture_unreadable").length, 1, "one line for a run of failures");
  assert.ok(!JSON.stringify(logs).includes("secret"));
});

test("the picture source against a Console over HTTP, and its timer", async () => {
  const { createPictureSource, PICTURE_POLL_MS } = await import("../src/map/pictureSource.js");
  const console_ = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(answer("/images/maps/hagga-basin.webp", NEW)));
  });
  await new Promise((resolve) => console_.listen(0, "127.0.0.1", resolve));
  try {
    const set = [], cleared = [];
    const client = createConsoleClient({ baseUrl: `http://127.0.0.1:${console_.address().port}`, apiKey: "test-key" });
    const src = createPictureSource({ client, timers: { setInterval: (_fn, ms) => { set.push(ms); return 7; }, clearInterval: (id) => cleared.push(id) } });
    src.start(); src.start();
    assert.deepEqual(set, [PICTURE_POLL_MS], "started once");
    await src.refresh();
    assert.deepEqual(src.current("HaggaBasin"), says("hagga-basin.webp", NEW));
    src.stop();
    assert.deepEqual(cleared, [7]);
  } finally { console_.closeAllConnections?.(); console_.close(); }
});

test("wiring: main.js builds the picture source on the Console client, hands it to the app, starts and stops it", () => {
  const main = text("src/map/main.js");
  assert.match(main, /createPictureSource\(\{ client, log \}\)/);
  assert.match(main, /picture: \(key\) => pictureSource\.current\(key\)/);
  assert.match(main, /pictureSource\.start\(\)/);
  assert.match(main, /pictureSource\.stop\(\)/);
});

// scripts/sync-map-assets.sh, run as an operator runs it.
const SYNC = fileURLToPath(new URL("../scripts/sync-map-assets.sh", import.meta.url));
function sync(from, already = []) {
  const src = mkdtempSync(join(tmpdir(), "map-sync-src-"));
  const dst = mkdtempSync(join(tmpdir(), "map-sync-dst-"));
  try {
    for (const name of from) writeFileSync(join(src, name), "x");
    for (const name of already) writeFileSync(join(dst, name), "old");
    const run = spawnSync("bash", [SYNC, src, dst], { encoding: "utf8" });
    return { status: run.status, err: run.stderr, left: readdirSync(dst) };
  } finally { rmSync(src, { recursive: true, force: true }); rmSync(dst, { recursive: true, force: true }); }
}
const posix = process.platform === "win32" ? { skip: "bash script: run on Linux" } : {};

const CURRENT = ["hagga-basin.webp", "deep-desert.png", "polar-sink.webp", "polar-sink-ice-shelf.webp"];

test("sync-map-assets: a current Console's pictures copy without a warning", posix, () => {
  execFileSync("bash", ["-n", SYNC]);
  const run = sync(CURRENT);
  assert.equal(run.status, 0, run.err);
  assert.equal(run.err, "");
});

test("sync-map-assets: an older picture left beside a new one is said, and kept", posix, () => {
  const run = sync([...CURRENT.filter((f) => f !== "deep-desert.png"), "deep-desert.webp"], ["hagga-basin.png", "deep-desert.png"]);
  assert.equal(run.status, 0, run.err);
  assert.match(run.err, /note: .*hagga-basin\.png/);
  assert.match(run.err, /note: .*deep-desert\.webp is drawn/);
  assert.ok(run.left.includes("hagga-basin.png") && run.left.includes("deep-desert.png"), "nothing is deleted");
});

test("sync-map-assets: a map with a .png only or a .webp only is not warned about", posix, () => {
  const run = sync(["hagga-basin.png", "deep-desert.webp", "polar-sink.png"]);
  assert.equal(run.status, 0, run.err);
  assert.equal(run.err, "");
});

test("sync-map-assets: a picture of a type the map does not draw is not counted", posix, () => {
  const run = sync(["deep-desert.png", "polar-sink.webp"], ["hagga-basin.jpg"]);
  assert.equal(run.status, 0, run.err);
  assert.match(run.err, /warning: no hagga-basin\.webp or hagga-basin\.png/);
});

test("#453 the service judges nodes by the rectangle of the picture it draws", () => {
  assert.match(text("src/map/main.js"), /frame: \(key\) => app\?\.locals\.drawnFrame\(key\)/);
  const dir = mkdtempSync(join(tmpdir(), "map-picture-"));
  try {
    writeFileSync(join(dir, "hagga-basin.webp"), "x");
    const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 100000, ddLayout: null };
    const app = createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {} });
    assert.deepEqual(app.locals.drawnFrame("HaggaBasin"), NEW);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

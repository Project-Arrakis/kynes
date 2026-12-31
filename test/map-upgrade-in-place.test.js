// #447: a real in-place upgrade from the release v0.7.9 to this tree, and back. One install folder is a checkout of the tag with its own `npm ci --omit=dev`,
// run as `node src/map/main.js`, as docs/RELEASING.md installs one; the checkout then moves to this commit, the pictures are copied again with the new
// sync script, and it moves back. The key and the assets folder lie outside the checkout, as an operator keeps them.
// The Console is the repository's fake one, with the picture entry of GET /api/map/markers added, and the pictures are made-up bytes: no game art, no real server.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, request } from "node:http";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeConsole } from "../scripts/map-fake-console.js";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const TAG = "v0.7.9";
const TAG_COMMIT = "94dcd24db664482efa3e67c01845d60114e0c36d";
const OLD = { minX: -456752.21, maxX: 354547.46, minY: -450630.14, maxY: 353821.95 };
const NEW = { minX: -469392, maxX: 367792, minY: -469392, maxY: 367792 };
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }).trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// CI checks out one commit without tags: the release is then fetched from origin. Without it (and outside CI) the run is skipped.
function haveRelease() {
  try { run("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${TAG}^{commit}`], REPO); return true; } catch { /* fetched below */ }
  try { run("git", ["fetch", "--quiet", "--depth=1", "origin", `refs/tags/${TAG}:refs/tags/${TAG}`], REPO); return true; } catch (error) {
    if (process.env.CI) throw error;
    return false;
  }
}

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
async function freePort() { const s = createServer(); const port = await listen(s); await new Promise((resolve) => s.close(resolve)); return port; }

function get(port, path, { first = false } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => {
      const chunks = [];
      const done = () => resolve({ status: res.statusCode, type: String(res.headers["content-type"]), body: Buffer.concat(chunks).toString("utf8") });
      res.on("data", (d) => { chunks.push(d); if (first) { done(); req.destroy(); } }); // a stream never ends: its first bytes are enough
      res.on("end", done);
    });
    req.on("error", reject);
    req.setTimeout(10_000, () => req.destroy(new Error(`no answer: ${path}`)));
    req.end();
  });
}

// The fake Console, plus what a current Console says of its pictures.
async function currentConsole() {
  const fake = await startFakeConsole({ port: 0 });
  const markers = JSON.stringify({ coriolisLayout: null, rows: [], maps: { HaggaBasin: { key: "HaggaBasin", image: "/images/maps/hagga-basin.webp", ...NEW } } });
  const server = createServer((req, res) => {
    if (new URL(req.url, "http://x").pathname === "/api/map/markers" && req.headers.authorization === `Bearer ${fake.key}`) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(markers);
    }
    const up = request(`${fake.url}${req.url}`, { method: req.method, headers: req.headers }, (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
    up.on("error", () => res.destroy());
    res.on("close", () => up.destroy());
    return up.end();
  });
  const port = await listen(server);
  return { url: `http://127.0.0.1:${port}`, key: fake.key, async close() { server.closeAllConnections(); server.close(); await fake.close(); } };
}

async function start(install, env) {
  const port = await freePort();
  const out = [];
  const child = spawn(process.execPath, ["src/map/main.js"], { cwd: install, env: { PATH: process.env.PATH, ...env, KYNES_HOST: "127.0.0.1", KYNES_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => out.push(d));
  child.stderr.on("data", (d) => out.push(d));
  const log = () => Buffer.concat(out).toString("utf8");
  const exited = new Promise((resolve) => child.on("exit", resolve));
  const stop = async () => { if (child.exitCode === null) child.kill("SIGTERM"); await exited; };
  for (let n = 0; n < 100; n += 1) {
    try { if ((await get(port, "/healthz")).status === 200) return { port, log, stop }; } catch { /* not listening yet */ }
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  await stop();
  throw new Error(`the service did not come up:\n${log()}`);
}

// What a visitor gets: the page, the places, the live stream and each map's picture with its rectangle and bytes.
async function look(service) {
  const { port } = service;
  assert.equal((await get(port, "/")).status, 200);
  assert.equal((await get(port, "/js/main.js")).status, 200);
  const data = await get(port, "/api/map/data?map=HaggaBasin");
  assert.equal(data.status, 200);
  assert.ok(data.body.length > 1000, "the places are there");
  const stream = await get(port, "/api/map/stream?map=HaggaBasin", { first: true });
  assert.equal(stream.status, 200);
  assert.match(stream.type, /text\/event-stream/);
  const config = await get(port, "/api/map/config");
  assert.equal(config.status, 200);
  const maps = {};
  for (const map of JSON.parse(config.body).maps) {
    if (!["HaggaBasin", "DeepDesert", "PolarCap"].includes(map.key)) continue;
    const picture = map.image ? await get(port, map.image) : null;
    if (picture) assert.equal(picture.status, 200, map.image);
    maps[map.key] = { image: map.image, bytes: picture?.body ?? null, bounds: map.bounds };
  }
  return maps;
}

const hashes = (dir) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash("sha256").update(readFileSync(join(dir, f))).digest("hex")]));

test(`in place: ${TAG} to this tree, the pictures copied again, and back`, { skip: process.platform === "win32" && "runs on Linux, as the service does", timeout: 420_000 }, async (t) => {
  if (!haveRelease()) return t.skip(`${TAG} is not in this clone and origin cannot be reached`);
  const root = mkdtempSync(join(tmpdir(), "map-upgrade-"));
  const install = join(root, "kynes");
  const assets = join(root, "assets");
  const keyFile = join(root, "api.key");
  const oldPictures = join(root, "console-old");
  const newPictures = join(root, "console-new");
  let service = null;
  let fakeConsole = null;
  try {
    for (const [dir, hagga] of [[oldPictures, "hagga-basin.png"], [newPictures, "hagga-basin.webp"]]) {
      mkdirSync(dir);
      for (const name of [hagga, "deep-desert.png", "polar-sink.webp", "polar-sink-ice-shelf.webp"]) writeFileSync(join(dir, name), `made up: ${name}`);
    }
    fakeConsole = await currentConsole();
    writeFileSync(keyFile, `${fakeConsole.key}\n`, { mode: 0o400 });
    mkdirSync(install);
    run("git", ["init", "--quiet"], install);
    const fetch = (ref) => { run("git", ["fetch", "--quiet", "--update-shallow", REPO, ref], install); return run("git", ["rev-parse", "FETCH_HEAD^{commit}"], install); };
    const released = fetch(`refs/tags/${TAG}`);
    const next = fetch("HEAD");
    assert.equal(released, TAG_COMMIT, `${TAG} is the released commit`);
    const env = { KYNES_CONSOLE_URL: fakeConsole.url, KYNES_API_KEY_FILE: keyFile, KYNES_ASSETS_DIR: assets };
    const move = (commit) => {
      run("git", ["checkout", "--quiet", "--detach", commit], install);
      run("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"], install);
      assert.equal(run("git", ["status", "--porcelain", "--untracked-files=no"], install), "", "the checkout is clean");
    };
    const sync = (from) => {
      const done = spawnSync("bash", ["scripts/sync-map-assets.sh", from, assets], { cwd: install, encoding: "utf8" });
      assert.equal(done.status, 0, done.stderr);
      t.diagnostic(`sync: ${done.stdout.trim().replaceAll(root, "<tmp>")} ${done.stderr.trim().replaceAll(root, "<tmp>")}`);
    };
    const phase = async (name) => {
      service = await start(install, env);
      const maps = await look(service);
      const commit = run("git", ["rev-parse", "--short", "HEAD"], install);
      const { version } = JSON.parse(readFileSync(join(install, "package.json"), "utf8"));
      t.diagnostic(`${name}: ${commit} version ${version}; ${Object.entries(maps).map(([key, m]) => `${key} ${m.image} [${Object.values(m.bounds).join(" ")}]`).join("; ")}`);
      return maps;
    };

    move(released);
    sync(oldPictures);
    const before = await phase(`1 ${TAG} installed`);
    assert.equal(before.HaggaBasin.image, "/assets/hagga-basin.png");
    assert.deepEqual(before.HaggaBasin.bounds, OLD);
    const kept = hashes(assets);
    await service.stop();

    move(next);
    assert.deepEqual(hashes(assets), kept, "the upgrade touches no asset");
    const upgraded = await phase("2 upgraded, restarted, assets untouched");
    assert.deepEqual(upgraded, before, "the same pictures on the same rectangles");
    // the Console is already newer than the folder: said once the service has its answer and a page asks
    for (let n = 0; n < 100 && !service.log().includes("map.picture_mismatch"); n += 1) { await sleep(100); await get(service.port, "/api/map/config"); }
    assert.equal(service.log().split("map.picture_mismatch").length - 1, 1, service.log());
    await service.stop();

    sync(newPictures);
    for (const [name, hash] of Object.entries(kept)) assert.equal(hashes(assets)[name], hash, `${name} is as it was`);
    const synced = await phase("3 pictures copied again, restarted");
    assert.equal(synced.HaggaBasin.image, "/assets/hagga-basin.webp");
    assert.deepEqual(synced.HaggaBasin.bounds, NEW);
    assert.equal(synced.HaggaBasin.bytes, "made up: hagga-basin.webp");
    assert.deepEqual([synced.DeepDesert, synced.PolarCap], [before.DeepDesert, before.PolarCap], "the other maps are as before");
    await service.stop();

    move(released);
    const reverted = await phase(`4 back to ${TAG}`);
    assert.deepEqual(reverted, before, "the old version draws the old picture, which is still there");
    await service.stop();
  } finally {
    await service?.stop();
    await fakeConsole?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

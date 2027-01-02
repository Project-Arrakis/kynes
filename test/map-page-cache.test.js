// The page's own files are revalidated (#153): index.html, the style sheet and every script answer `Cache-Control: no-cache` with an entity tag made from
// their bytes, and an unchanged file answers 304. So after an update a browser or a proxy never runs an old page with new scripts (or the reverse).
// Pictures keep their cache; the API stays uncached.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, statSync, utimesSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { createMapApp, pageTag, renderIndex } from "../src/map/server.js";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "map", "web");
const tagOf = (buf) => `"${createHash("sha256").update(buf).digest("hex").slice(0, 32)}"`;

async function service(t, { basePath = "" } = {}) {
  const assetsDir = mkdtempSync(join(tmpdir(), "map-cache-assets-"));
  writeFileSync(join(assetsDir, "hagga-basin.png"), "png-bytes");
  const config = { publicKinds: ["worm"], feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir, maxViewers: 4, maxViewersPerIp: 4, clientIpHeader: "", basePath };
  const app = createMapApp({ config, hub: {}, store: {} });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// A conditional request as a browser revalidating sends it. Not fetch: by the Fetch standard a request with If-None-Match or If-Modified-Since also gets
// "Cache-Control: no-cache", which asks the server for a full answer and would hide whether a 304 is given.
const rawGet = (origin, path, headers) => new Promise((resolve, reject) => {
  http.get({ host: "127.0.0.1", port: new URL(origin).port, path, headers }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on("error", reject);
});

const PAGE_FILES = [
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/map.css", "map.css"],
  ["/js/main.js", "js/main.js"],
  ["/js/store.js", "js/store.js"]
];

test("page files: no-cache and a strong entity tag made from the file's bytes", async (t) => {
  const origin = await service(t);
  for (const [path, file] of PAGE_FILES) {
    const r = await fetch(`${origin}${path}`);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("cache-control"), "no-cache", `${path} is asked again every time`);
    assert.equal(r.headers.get("etag"), tagOf(readFileSync(join(WEB, file))), `${path} carries the tag of its own bytes`);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(readFileSync(join(WEB, file))), `${path} is the file`);
  }
});

test("page files: an unchanged file answers 304 with no body; another tag gets the file", async (t) => {
  const origin = await service(t);
  for (const [path, file] of PAGE_FILES) {
    const tag = tagOf(readFileSync(join(WEB, file)));
    const same = await rawGet(origin, path, { "if-none-match": tag });
    assert.equal(same.status, 304, `${path} unchanged`);
    assert.equal(same.body.length, 0);
    assert.equal(same.headers["cache-control"], "no-cache");
    assert.equal(same.headers.etag, tag);
    const weak = await rawGet(origin, path, { "if-none-match": `W/${tag}` });
    assert.equal(weak.status, 304, `${path}: a proxy that weakened the tag still revalidates`);
    const other = await rawGet(origin, path, { "if-none-match": '"an-older-release"' });
    assert.equal(other.status, 200, `${path}: an old tag gets the new file`);
    assert.ok(other.body.equals(readFileSync(join(WEB, file))));
    // a date alone (no tag) must not keep an old copy: the page files have no Last-Modified to compare it with
    assert.equal(other.headers["last-modified"], undefined, `${path} has no Last-Modified`);
    const dated = await rawGet(origin, path, { "if-modified-since": new Date(Date.now() + 86_400_000).toUTCString() });
    assert.equal(dated.status, 200, `${path}: If-Modified-Since alone is not enough`);
  }
});

test("prefix: the rewritten page is no-cache with the tag of the page as served, and answers 304", async (t) => {
  const origin = await service(t, { basePath: "/map" });
  const page = renderIndex(readFileSync(join(WEB, "index.html"), "utf8"), "/map");
  for (const path of ["/map/", "/map/index.html"]) {
    const r = await fetch(`${origin}${path}`);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("cache-control"), "no-cache", path);
    assert.equal(r.headers.get("etag"), tagOf(Buffer.from(page)), `${path}: the tag is of the rewritten page, not the raw file`);
    assert.equal(await r.text(), page);
    const same = await rawGet(origin, path, { "if-none-match": tagOf(Buffer.from(page)) });
    assert.equal(same.status, 304, path);
    assert.equal(same.body.length, 0);
  }
  const js = await fetch(`${origin}/map/js/main.js`);
  assert.equal(js.headers.get("cache-control"), "no-cache");
  assert.equal(js.headers.get("etag"), tagOf(readFileSync(join(WEB, "js", "main.js"))));
});

test("pictures keep their cache: icons and storm sheets five minutes, the map pictures are asked about each time (#452)", async (t) => {
  const origin = await service(t);
  for (const path of ["/icons/Hazard_Quicksand.png", "/storm/stormroll.webp"]) {
    const r = await fetch(`${origin}${path}`);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("cache-control"), "public, max-age=300", path);
    assert.ok(r.headers.get("etag"), `${path} still has a tag`);
    assert.equal(r.headers.get("last-modified"), null, `${path}: no Last-Modified on any file of the page folder, pictures included (the tag is the validator)`);
  }
  const map = await fetch(`${origin}/assets/hagga-basin.png`);
  assert.equal(map.status, 200);
  assert.equal(map.headers.get("cache-control"), "public, no-cache", "a redrawn picture must not be drawn on a new rectangle from an old copy");
  const same = await rawGet(origin, "/assets/hagga-basin.png", { "if-none-match": map.headers.get("etag") });
  assert.equal(same.status, 304, "an unchanged one is not sent again");
});

test("a refused or missing static file is never cacheable: no-store and no tag on every 404 (review M1)", async (t) => {
  const origin = await service(t);
  const cases = [
    ["/icons/Hazard_Quicksand.png", { "if-match": '"x"' }, "a picture whose If-Match fails"],
    ["/storm/stormroll.webp", { "if-unmodified-since": new Date().toUTCString() }, "a picture whose If-Unmodified-Since fails"],
    ["/js/main.js", { "if-unmodified-since": new Date().toUTCString() }, "a script whose If-Unmodified-Since fails"],
    ["/js/main.js", { "if-match": '"x"' }, "a script whose If-Match fails"],
    ["/js/nope.js", {}, "a script that does not exist"],
    ["/icons/nope.png", {}, "a picture that does not exist"]
  ];
  for (const [path, headers, what] of cases) {
    const r = await rawGet(origin, path, headers);
    assert.ok(r.status >= 400, `${what}: ${r.status}`);
    assert.equal(r.headers["cache-control"], "no-store", `${what}: no-store`);
    assert.equal(r.headers.etag, undefined, `${what}: no tag`);
    assert.equal(r.headers["last-modified"], undefined, `${what}: no date`);
  }
});

test("the API stays uncached: no-store and no tag on the page's own start route", async (t) => {
  const origin = await service(t);
  const r = await fetch(`${origin}/api/map/config`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("etag"), null);
  assert.equal((await fetch(`${origin}/healthz`)).headers.get("cache-control"), "no-store");
});

test("pageTag: the tag follows the bytes, even when an update keeps the size and the modification time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "map-cache-tag-"));
  const f = join(dir, "main.js");
  const T = 1_700_000_000; // whole seconds, so the restored time is exactly the old one on every file system
  writeFileSync(f, "export const a = 1;\n");
  utimesSync(f, T, T);
  const first = pageTag(f, statSync(f));
  assert.equal(first, tagOf(Buffer.from("export const a = 1;\n")));
  assert.equal(pageTag(f, statSync(f)), first, "an unchanged file keeps its tag");
  const old = statSync(f);
  // The only part of the key that can tell this rewrite apart is the change time (same inode, same size, same mtime). On an older kernel it comes from a coarse
  // clock (one value per tick), so wait until it has moved: what is tested is the code's use of it, not the kernel's clock (review M2).
  let next = old;
  for (let i = 0; i < 100 && next.ctimeMs === old.ctimeMs; i++) {
    await new Promise((r) => setTimeout(r, 5));
    writeFileSync(f, "export const b = 2;\n"); // same length
    utimesSync(f, T, T); // and the old modification time, as a copy that keeps times would leave it
    next = statSync(f);
  }
  assert.notEqual(next.ctimeMs, old.ctimeMs, "the change time moved");
  assert.equal(next.size, old.size);
  assert.equal(next.mtimeMs, old.mtimeMs);
  assert.equal(next.ino, old.ino);
  assert.equal(pageTag(f, next), tagOf(Buffer.from("export const b = 2;\n")), "the new bytes get a new tag");
});

test("pageTag: a file that cannot be read gives no tag, never throws, and forgets its old tag", () => {
  const dir = mkdtempSync(join(tmpdir(), "map-cache-gone-"));
  const f = join(dir, "gone.js");
  writeFileSync(f, "x");
  const st = statSync(f);
  assert.equal(pageTag(join(dir, "missing.js"), st), null);
  assert.equal(pageTag(f, st), tagOf(Buffer.from("x")));
  rmSync(f);
  assert.equal(pageTag(f, { ...st, ctimeMs: st.ctimeMs + 1 }), null, "a changed stat of a file that is gone: no tag");
  writeFileSync(f, "y");
  assert.equal(pageTag(f, statSync(f)), tagOf(Buffer.from("y")), "the file made again gets the tag of its new bytes");
});

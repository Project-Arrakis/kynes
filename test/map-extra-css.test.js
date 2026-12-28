// #137 (part 1): KYNES_EXTRA_CSS_FILE names one local stylesheet. The service serves it from the page's own origin (so the policy stays style-src 'self') and the page links it
// after map.css. With the setting unset the page, the routes and the policy are exactly what they were.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PUBLIC_KINDS, loadMapConfig, MapConfigError } from "../src/map/config.js";
import { createMapApp } from "../src/map/server.js";
import { SETTING_NAMES } from "../src/map/env.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const text = (p) => readFileSync(join(ROOT, p), "utf8");
const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "map-extra-")); dirs.push(d); return d; };
const keyFile = () => { const f = join(tmp(), "key"); writeFileSync(f, "dak_00000000_fake"); return f; };
const ENV = (extra = {}) => ({ KYNES_CONSOLE_URL: "http://127.0.0.1:8088", KYNES_API_KEY_FILE: keyFile(), ...extra });
const cssFile = (body) => { const f = join(tmp(), "theme.css"); writeFileSync(f, body); return f; };
const CSS = ":root { --map-fill-dark: #101010; }\n";

async function serve(extra = {}) {
  const assetsDir = tmp();
  writeFileSync(join(assetsDir, "a.png"), "x");
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 100000, ...extra };
  const server = createServer(createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => 100_000 }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(c).toString("utf8") })); });
    req.on("error", reject); req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

test("setting: KYNES_EXTRA_CSS_FILE is a known setting, off by default; set, its text is read once at start", () => {
  assert.ok(SETTING_NAMES.includes("EXTRA_CSS_FILE"));
  for (const v of [undefined, "", "   "]) assert.equal(loadMapConfig(ENV(v === undefined ? {} : { KYNES_EXTRA_CSS_FILE: v })).extraCss, null, JSON.stringify(v));
  const cfg = loadMapConfig(ENV({ KYNES_EXTRA_CSS_FILE: cssFile(CSS) }));
  assert.equal(cfg.extraCss.text, CSS);
  assert.match(cfg.extraCss.tag, /^"[0-9a-f]{16,}"$/, "a tag of its bytes, for caching");
});

test("setting: a file that is missing, too large, empty of text, binary or not UTF-8 stops the service at start with one clear message (failure injection)", () => {
  const cases = {
    missing: join(tmp(), "nothing.css"),
    tooLarge: cssFile("a{}".repeat(30_000)), // 90,000 bytes: over the 64 KiB limit
    binary: cssFile("a{color:red}\u0000b"),
    notUtf8: (() => { const f = join(tmp(), "x.css"); writeFileSync(f, Buffer.from([0x61, 0xff, 0xfe, 0x7b, 0x7d])); return f; })(),
    directory: tmp()
  };
  for (const [name, file] of Object.entries(cases)) {
    let error = null;
    try { loadMapConfig(ENV({ KYNES_EXTRA_CSS_FILE: file })); } catch (e) { error = e; }
    assert.ok(error instanceof MapConfigError, `${name} is refused`);
    assert.match(error.message, /KYNES_EXTRA_CSS_FILE/);
    assert.ok(!error.message.includes(file), `${name}: the message does not echo the path`);
  }
  assert.equal(loadMapConfig(ENV({ KYNES_EXTRA_CSS_FILE: cssFile("a{}".repeat(21_000)) })).extraCss.text.length, 63_000, "just under the limit is fine");
});

test("unset: the page is the file byte for byte, /extra.css does not exist, and the policy is unchanged", async () => {
  const s = await serve();
  try {
    const page = await s.get("/");
    assert.equal(page.status, 200);
    assert.equal(page.text, text("src/map/web/index.html"));
    assert.ok(!page.text.includes("extra.css"));
    assert.equal((await s.get("/extra.css")).status, 404);
    assert.match(page.headers["content-security-policy"], /style-src 'self';/);
  } finally { s.stop(); }
});

test("set: /extra.css is served from the page's own origin as text/css with the page files' cache rules, and the page links it right after map.css; the policy is the same string", async () => {
  const plain = await serve();
  let baseline;
  try { baseline = (await plain.get("/")).headers["content-security-policy"]; } finally { plain.stop(); }
  const cfg = loadMapConfig(ENV({ KYNES_EXTRA_CSS_FILE: cssFile(CSS) }));
  const s = await serve({ extraCss: cfg.extraCss });
  try {
    const css = await s.get("/extra.css");
    assert.equal(css.status, 200);
    assert.equal(css.text, CSS);
    assert.match(css.headers["content-type"], /^text\/css/);
    assert.equal(css.headers["cache-control"], "no-cache");
    assert.equal(css.headers.etag, cfg.extraCss.tag);
    assert.equal(css.headers["x-content-type-options"], "nosniff");
    assert.equal((await s.get("/extra.css", { "if-none-match": cfg.extraCss.tag })).status, 304);
    const page = await s.get("/");
    assert.equal(page.status, 200);
    const a = page.text.indexOf('<link rel="stylesheet" href="/map.css">');
    const b = page.text.indexOf('<link rel="stylesheet" href="/extra.css">');
    assert.ok(a !== -1 && b === a + '<link rel="stylesheet" href="/map.css">'.length + 1, "the extra link is on the line after map.css");
    assert.equal(page.text.replace('<link rel="stylesheet" href="/extra.css">\n', ""), text("src/map/web/index.html"), "nothing else in the page changed");
    assert.equal(page.headers["content-security-policy"], baseline, "the policy is not loosened");
    assert.match(page.headers["content-security-policy"], /style-src 'self';/);
    assert.equal((await s.get("/index.html")).text, page.text);
  } finally { s.stop(); }
});

test("set under a base path: the link and the route follow the prefix", async () => {
  const cfg = loadMapConfig(ENV({ KYNES_EXTRA_CSS_FILE: cssFile(CSS) }));
  const s = await serve({ extraCss: cfg.extraCss, basePath: "/kynes" });
  try {
    const page = await s.get("/kynes/");
    assert.match(page.text, /<link rel="stylesheet" href="\/kynes\/map\.css">\n<link rel="stylesheet" href="\/kynes\/extra\.css">/);
    assert.equal((await s.get("/kynes/extra.css")).text, CSS);
    assert.equal((await s.get("/extra.css")).status, 404, "outside the prefix there is nothing");
  } finally { s.stop(); }
});

test("docs and example file: the setting is described, listed for embedders and in the example environment file", () => {
  assert.match(text("docs/map.md"), /`KYNES_EXTRA_CSS_FILE`/);
  assert.match(text("docs/embedding.md"), /^- `KYNES_EXTRA_CSS_FILE` - /m);
  assert.match(text(".env.example"), /^# KYNES_EXTRA_CSS_FILE=/m);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#137\b/);
});

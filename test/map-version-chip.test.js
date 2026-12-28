// #106: the running version as a small chip in the header. The number is the build's own (package.json), reported by /api/map/status and /api/map/config; the chip shows exactly
// that number, as a link to the release page and nothing else (no host, no build detail).
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { createMapApp } from "../src/map/server.js";
import { VERSION } from "../src/map/version.js";
import { versionChip } from "../src/map/web/js/versionChip.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const pkg = JSON.parse(text("package.json"));
const tempDirs = [];
after(() => { for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true }); });

async function app() {
  const dir = mkdtempSync(join(tmpdir(), "map-assets-"));
  tempDirs.push(dir);
  writeFileSync(join(dir, "a.png"), "x");
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 1000 };
  const handler = createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => 100_000 });
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const get = (path) => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(c).toString("utf8") })); });
    req.on("error", reject); req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

test("the version is the build's own: package.json, and status and config report the same value", async () => {
  assert.equal(VERSION, pkg.version);
  const s = await app();
  try {
    const status = JSON.parse((await s.get("/api/map/status")).text);
    const config = JSON.parse((await s.get("/api/map/config")).text);
    assert.equal(status.version, pkg.version);
    assert.equal(config.version, pkg.version);
  } finally { s.stop(); }
});

test("the chip shows exactly the version the build reports, as v<version>, linked to that release's page", async () => {
  const s = await app();
  try {
    const reported = JSON.parse((await s.get("/api/map/status")).text).version;
    const chip = versionChip(reported);
    assert.equal(chip.text, `v${reported}`);
    assert.equal(chip.href, `https://github.com/Project-Arrakis/kynes/releases/tag/v${reported}`);
    assert.ok(!/localhost|127\.|internal|build|sha/i.test(JSON.stringify(chip)), "nothing internal in it");
  } finally { s.stop(); }
});

test("a value that is not a plain version shows no chip (nothing is guessed, nothing odd is put in a link)", () => {
  for (const v of [undefined, null, "", 3, "latest", "1.2", "v1.2.3", "1.2.3 ", "1.2.3\"><x", "javascript:alert(1)", "1.2.3/../x", "x".repeat(80)]) assert.equal(versionChip(v), null, String(v));
  assert.equal(versionChip("0.4.0").text, "v0.4.0");
  assert.equal(versionChip("0.4.0-rc.1").text, "v0.4.0-rc.1");
});

test("the markup and the page: an unlisted-by-default link chip in the bar's end, filled from the config, opening safely", () => {
  const html = text("src/map/web/index.html");
  const bar = html.slice(html.indexOf('<div class="bar-end">'), html.indexOf("</header>"));
  assert.match(bar, /<a class="ver" id="ver"[^>]*\bhidden\b[^>]*target="_blank"[^>]*rel="noopener noreferrer"|<a class="ver" id="ver"[^>]*rel="noopener noreferrer"[^>]*target="_blank"[^>]*\bhidden\b|<a class="ver" id="ver"[^>]*\bhidden\b[^>]*rel="noopener noreferrer"/, "a hidden link that opens safely");
  const main = text("src/map/web/js/main.js");
  assert.match(main, /versionChip\(cfg\.version\)/);
  assert.match(main, /import \{ versionChip \} from "\.\/versionChip\.js"/);
});

test("the style: the chip has a look in the base style and a place on the phone's grid, in every skin through the shared variables", () => {
  const css = text("src/map/web/map.css");
  assert.match(css, /^\.ver \{/m);
  assert.match(css, /#ver \{ grid-area: 1 \/ 2;/);
  const ver = css.split("\n").filter((l) => /^\.ver\b|#ver\b/.test(l)).join("\n");
  assert.match(ver, /var\(--chip\)/);
  assert.ok(!/#[0-9a-f]{3,6}\b/i.test(ver.replace(/\/\*.*?\*\//g, "")), "colours come from the look's variables, so all four looks are covered");
});

test("docs: the chip, the version on status and config, the embedding id, and the changelog", () => {
  assert.match(text("docs/embedding.md"), /^- `#ver` - /m);
  assert.match(text("docs/map.md"), /version chip/i);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#106\b/);
});

// The embedding contract (#136): docs/embedding.md lists what a site that runs the map inside a larger page of its own may depend on. This suite keeps the list true:
// a listed variable, id, class, route or setting that disappears fails here until the list and the release notes say so, and a patch release may not carry a change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contractItems, contractMissing, removedItems, SECTIONS } from "../scripts/embedding-contract.js";
import { contractProblems, contractRemoved } from "../scripts/release-check.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const doc = read("docs/embedding.md");
const files = { css: read("src/map/web/map.css"), html: read("src/map/web/index.html"), server: read("src/map/server.js"), config: read("src/map/config.js"), env: read(".env.example"), mapDoc: read("docs/map.md") };

test("the page lists its five parts, each with items, in plain bullets", () => {
  const items = contractItems(doc);
  for (const part of SECTIONS) assert.ok(items[part].length >= 3, `${part}: at least three items`);
  assert.ok(items.variables.includes("--accent") && items.variables.includes("--dock-h"));
  assert.ok(items.parts.includes("#dock") && items.parts.includes("#atlas") && items.parts.includes(".skin-survey"));
  assert.ok(items.routes.includes("GET /api/map/data") && items.routes.includes("GET /healthz"));
  // the Prescience card replaced the Chronicle, and the status bar and the zoom group replaced the time bar and the readout
  for (const id of ["#prescience", "#maptools", "#strip", "#cursor", "#sector-read", "#zoom-read", "#scale", ".sg-cur", "#zoom-in", "#zoom-out", "#zoom-fit"]) assert.ok(items.parts.includes(id), `${id} is listed`);
  for (const gone of ["#chron", "#live-btn", ".hud", ".zoomctl", ".readout", "#hud", "#readout", "#future", "#scrub"]) assert.ok(!items.parts.includes(gone), `${gone} is no longer listed`);
  assert.ok(!items.routes.includes("GET /api/map/chronicle"), "the Chronicle route is gone");
  assert.ok(!/time controls|time bar|replay|live button/i.test(doc), "the page no longer describes a time bar");
  assert.ok(items.settings.includes("KYNES_BASE_PATH") && items.settings.includes("KYNES_FRAME_SELF"));
  assert.ok(items.internal.length >= 1, "what is NOT part of the contract is named too");
});

test("everything the page lists exists today", () => {
  assert.deepEqual(contractMissing(contractItems(doc), files), []);
});

test("a removed variable, id, class, route or setting is found by name", () => {
  const items = contractItems(doc);
  const bad = (change) => contractMissing(items, { ...files, ...change });
  assert.deepEqual(bad({ css: files.css.replaceAll("--accent-ink", "--accent-text") }), ["variable --accent-ink is not defined in map.css"]);
  assert.deepEqual(bad({ html: files.html.replace('id="dock"', 'id="bottom"') }), ["part #dock is not in index.html"]);
  assert.deepEqual(bad({ css: files.css.replaceAll(".skin-thumper", ".skin-radar") }), ["part .skin-thumper is not in map.css"]);
  assert.deepEqual(bad({ server: files.server.replace('api.get("/history"', 'api.get("/log"') }), ["route GET /api/map/history is not registered"]);
  assert.deepEqual(bad({ html: files.html.replace('id="strip"', 'id="bar-bottom"') }), ["part #strip is not in index.html"]);
  assert.deepEqual(bad({ html: files.html.replace('id="sector-read"', 'id="sector"') }), ["part #sector-read is not in index.html"]);
  assert.deepEqual(bad({ html: files.html.replace('id="prescience"', 'id="forecast"') }), ["part #prescience is not in index.html"]);
  assert.deepEqual(bad({ css: files.css.replaceAll(".sg-cur", ".sg-now") }), ["part .sg-cur is not in map.css"]);
  assert.deepEqual(bad({ env: files.env.replaceAll("KYNES_FRAME_SELF", "KYNES_FRAME_OWN") }), ["setting KYNES_FRAME_SELF is not in .env.example"]);
  assert.deepEqual(bad({ mapDoc: files.mapDoc.replaceAll("KYNES_BASE_PATH", "KYNES_PREFIX") }), ["setting KYNES_BASE_PATH is not in docs/map.md"]);
});

test("the page states the rule, and the readers find it: README, map guide, pull request template and release guide", () => {
  assert.match(doc, /only in a minor release/i);
  assert.match(doc, /\*\*Embedding contract:\*\*/);
  assert.match(read("README.md"), /docs\/embedding\.md/);
  assert.match(files.mapDoc, /embedding\.md/);
  assert.match(read(".github/PULL_REQUEST_TEMPLATE.md"), /embedding contract/i);
  assert.match(read("docs/RELEASING.md"), /Embedding contract/);
});

test("release check: the labelled line, in any of its spellings, and a removed item both count as a change; a patch may not carry one", () => {
  const section = (line) => ["### Changed", "", line, ""].join("\n");
  const change = "- **Embedding contract:** the dock id is now `#bottom`. (#999)";
  assert.deepEqual(contractProblems("0.1.5", section("- Nothing here.")), []);
  assert.deepEqual(contractProblems("0.2.0", section(change)), []);
  assert.deepEqual(contractProblems("1.0.0", section(change)), []);
  assert.deepEqual(contractProblems("2.0.0", section(change)), []);
  const patch = contractProblems("0.1.5", section(change));
  assert.equal(patch.length, 1);
  assert.match(patch[0], /patch release/);
  assert.match(patch[0], /minor release/);
  assert.equal(contractProblems("0.1.5", section("A line that talks about the embedding contract in words.")).length, 0, "only a label counts");
  assert.equal(contractProblems("2.0.1", section(change)).length, 1);
  assert.deepEqual(contractProblems("1.4.0", section(change)), [], "no stricter rule after 1.0 than the one the page states: only a patch is refused");
  // the spellings the first version did not see
  for (const line of [
    "- **Embedding contract**: the dock id changed.",
    "- **Embedding Contract:** the dock id changed.",
    "- **Embedding contract: the dock id changed.**",
    "1. **Embedding contract:** the dock id changed.",
    "> **Embedding contract:** the dock id changed.",
    "- __Embedding contract:__ the dock id changed.",
    "- **The dock (#12).** Renamed. **Embedding contract:** the dock id changed.",
    "Embedding contract: the dock id changed.",
    "- Embedding contract: the dock id changed.",
    "  - **Embedding contract:** nested.",
    "- *Embedding contract*: the dock id changed.",
    "- **The embedding contract:** the dock id changed.",
    "- **Embedding-contract:** the dock id changed.",
  ]) assert.equal(contractProblems("0.1.5", section(line)).length, 1, line);
  assert.equal(contractProblems("0.1.5", ["## Unreleased", "", change].join("\n")).length, 1, "wherever it sits in the section");
  // a removed item is a change by itself
  const gone = ["`#dock`"];
  assert.equal(contractProblems("0.1.5", section("- Nothing here."), gone).length, 1, "patch with a removed item");
  assert.match(contractProblems("0.1.5", section("- Nothing here."), gone)[0], /#dock/);
  assert.equal(contractProblems("0.2.0", section("- Nothing here."), gone).length, 1, "a minor release with a removed item and no label: the notes must name it");
  assert.match(contractProblems("0.2.0", section("- Nothing here."), gone)[0], /no line|names no/);
  assert.deepEqual(contractProblems("0.2.0", section(change), gone), [], "a minor release that names it");
  assert.deepEqual(contractProblems("0.1.5", section("- Nothing here."), []), []);
});

test("removed items: what the previous release listed and this one no longer does (not the section 'Not part of the contract')", () => {
  const prev = contractItems(["## CSS custom properties", "- `--a` - x", "- `--b` - x", "## Parts of the page", "- `#dock` - x", "- `.panel` - x", "## Not part of the contract", "- `Whatever` - x"].join("\n"));
  const now = contractItems(["## CSS custom properties", "- `--a` - x", "## Parts of the page", "- `#dock` - x", "- `.panel` - x", "- `.new` - x"].join("\n"));
  assert.deepEqual(removedItems(prev, now), ["--b"]);
  assert.deepEqual(removedItems(prev, prev), []);
  assert.deepEqual(removedItems(contractItems(["## CSS custom properties", "- `--a` - x"].join("\n")), now), [], "an added item is not a removal");
  assert.deepEqual(removedItems(null, now), [], "no earlier page: nothing to compare");
});

test("removed items from git: the page at the release's commit against the page at the previous final tag", () => {
  const dir = mkdtempSync(join(tmpdir(), "contract-"));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t" };
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env }).trim();
  const page = (...bullets) => ["# Embedding contract", "", "## Parts of the page", "", ...bullets.map((b) => `- \`${b}\` - x`), ""].join("\n");
  try {
    git("init", "-q", "-b", "main");
    mkdirSync(join(dir, "docs"));
    const commit = (m) => { git("add", "-A"); git("-c", "commit.gpgsign=false", "commit", "-q", "-m", m); return git("rev-parse", "HEAD"); };
    writeFileSync(join(dir, "README.md"), "x");
    const before = commit("before the page");
    assert.deepEqual(contractRemoved(dir, "0.1.5", before), [], "no earlier final tag: nothing to compare");
    writeFileSync(join(dir, "docs/embedding.md"), page("#dock", "#help"));
    commit("the page");
    git("-c", "commit.gpgsign=false", "tag", "-a", "v0.1.4", "-m", "v0.1.4");
    writeFileSync(join(dir, "docs/embedding.md"), page("#dock"));
    const after = commit("help gone");
    assert.deepEqual(contractRemoved(dir, "0.1.5", after), ["#help"]);
    writeFileSync(join(dir, "docs/embedding.md"), page("#dock", "#help", "#more"));
    const same = commit("more");
    assert.deepEqual(contractRemoved(dir, "0.1.5", same), []);
    git("rm", "-q", "docs/embedding.md");
    const gonePage = commit("page deleted");
    assert.deepEqual(contractRemoved(dir, "0.1.5", gonePage), ["#dock", "#help"], "a deleted page removes everything it listed");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the gate asks for the removed items: check() hands them to the contract rule", () => {
  const src = read("scripts/release-check.js");
  assert.match(src, /contractProblems\(core, section, contractRemoved\(repo, core, sha\)\)/);
});

test("matching ignores comments and look-alikes: a commented definition, a commented route, data-id for id, a longer attribute", () => {
  const items = (o) => ({ variables: [], parts: [], routes: [], settings: [], internal: [], ...o });
  const base = { css: "", html: "", server: "", env: "", mapDoc: "" };
  assert.deepEqual(contractMissing(items({ variables: ["--accent"] }), { ...base, css: "/* --accent: old; */ .x { color: red; }" }), ["variable --accent is not defined in map.css"]);
  assert.deepEqual(contractMissing(items({ variables: ["--accent"] }), { ...base, css: "/* note */ .x { --accent: red; }" }), []);
  assert.deepEqual(contractMissing(items({ parts: [".foo"] }), { ...base, css: "/* .foo */ .bar { }" }), ["part .foo is not in map.css"]);
  assert.deepEqual(contractMissing(items({ parts: ["#dock"] }), { ...base, html: '<div data-id="dock"></div>' }), ["part #dock is not in index.html"]);
  assert.deepEqual(contractMissing(items({ parts: ["#dock"] }), { ...base, html: '<footer class="dock" id="dock">' }), []);
  assert.deepEqual(contractMissing(items({ parts: ["#dock"] }), { ...base, html: "<footer id='dock'>" }), [], "single quotes are an id too");
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: '  // api.get("/chronicle", h);\n' }), ["route GET /api/map/chronicle is not registered"]);
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: '  api.get("/chronicle", h);\n' }), []);
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: "  api.get('/chronicle', h);\n" }), [], "single quotes are a route too");
});

test("the page tells only what is true: no private issue numbers, no icon on /assets, no style sheet of the embedder's own, .link is a button", () => {
  assert.doesNotMatch(doc, /#\d{2,}/, "the page is bundled into a public release: no issue numbers");
  assert.doesNotMatch(doc, /a map picture or an icon/);
  assert.doesNotMatch(doc, /puts its own style sheet on it/);
  assert.doesNotMatch(doc, /`\.link` - a link/);
  assert.doesNotMatch(doc, /1\.0|major/i, "the page states no rule the gate does not enforce");
});

test("the search is by whole names: a longer name does not stand in for a listed one, a commented default counts, a mention inside prose does not", () => {
  const items = (o) => ({ variables: [], parts: [], routes: [], settings: [], internal: [], ...o });
  const base = { css: "", html: "", server: "", env: "", mapDoc: "" };
  // variables: --accent is not defined by --accent-ink alone, nor by a use of it; spaces before the colon are fine
  assert.deepEqual(contractMissing(items({ variables: ["--accent"] }), { ...base, css: ".x { --accent-ink: #fff; color: var(--accent); }" }), ["variable --accent is not defined in map.css"]);
  assert.deepEqual(contractMissing(items({ variables: ["--accent"] }), { ...base, css: ".x { --accent : #fff; }" }), []);
  assert.deepEqual(contractMissing(items({ variables: ["--accent"] }), { ...base, css: ".x{--accent:#fff}" }), []);
  assert.deepEqual(contractMissing(items({ variables: ["--bg"] }), { ...base, css: ".x { ---bg: 1; }" }), ["variable --bg is not defined in map.css"], "a longer run of dashes is another name");
  // classes: .foo is not .foo-bar or .foo_bar or .foo2, but it is .a.foo, .foo, and .foo:hover
  const part = (css) => contractMissing(items({ parts: [".foo"] }), { ...base, css });
  assert.deepEqual(part(".foo-bar { }"), ["part .foo is not in map.css"]);
  assert.deepEqual(part(".foo_bar { }"), ["part .foo is not in map.css"]);
  assert.deepEqual(part(".foo2 { }"), ["part .foo is not in map.css"]);
  assert.deepEqual(part(".a.foo { }"), []);
  assert.deepEqual(part(".a .foo:hover { }"), []);
  assert.deepEqual(part(".foo-bar { } .foo { }"), [], "the whole name is found even when a longer one comes first");
  assert.deepEqual(part("/* .foo */ .bar { }"), ["part .foo is not in map.css"], "a class that is only in a comment is gone");
  // settings: a line that starts with the name and "=", set or commented out; not a longer name, not a mention in the middle of a line
  const env = (text) => contractMissing(items({ settings: ["KYNES_X"] }), { ...base, env: text, mapDoc: "`KYNES_X`", config: "process.env.KYNES_X" });
  assert.deepEqual(env("# KYNES_X=\n"), []);
  assert.deepEqual(env("KYNES_X=1\n"), []);
  assert.deepEqual(env("#KYNES_X=1\r\n"), []);
  assert.deepEqual(env("  #   KYNES_X=\n"), []);
  assert.deepEqual(env("# KYNES_X_Y=\n"), ["setting KYNES_X is not in .env.example"]);
  assert.deepEqual(env("# set KYNES_X=1 to ...\n"), ["setting KYNES_X is not in .env.example"]);
  assert.deepEqual(env("# KYNES_X is described here\n"), ["setting KYNES_X is not in .env.example"]);
});

test("the checker holds no pattern built from a name (a security scan reads this file): no RegExp constructor and no escape helper", () => {
  const src = read("scripts/embedding-contract.js");
  assert.doesNotMatch(src, /new RegExp|RegExp\(/);
  assert.doesNotMatch(src, /escapeRe/);
});

test("a setting that the code no longer reads is a missing item, even when the example file and the guide still name it", () => {
  const items = { variables: [], parts: [], routes: [], settings: ["KYNES_X"], internal: [] };
  const base = { css: "", html: "", server: "", env: "# KYNES_X=\n", mapDoc: "`KYNES_X`" };
  assert.deepEqual(contractMissing(items, { ...base, config: "const v = process.env.KYNES_X;" }), []);
  assert.deepEqual(contractMissing(items, { ...base, config: "// KYNES_X is gone\nconst v = 1;" }), ["setting KYNES_X is not read by the code"]);
  assert.deepEqual(contractMissing(items, { ...base, config: "const v = process.env.KYNES_X_OTHER;" }), ["setting KYNES_X is not read by the code"], "a longer name is another name");
});

test("the project's own Unreleased notes: the entry that introduces the contract does not use the label as a line start, and the labelled lines of the changes planned for a minor release are only fit for a minor release", () => {
  const log = read("CHANGELOG.md");
  const at = log.indexOf("## Unreleased");
  const end = log.indexOf("\n## [", at);
  assert.ok(at >= 0 && end > at);
  const unreleased = log.slice(at, end);
  const entry = unreleased.split("\n").filter((line) => line.startsWith("- **An embedding contract (`docs/embedding.md`"));
  assert.equal(entry.length, 1, "the entry that introduces the contract is there");
  assert.deepEqual(contractProblems("0.1.5", entry.join("\n")), []);
  assert.deepEqual(contractProblems("0.2.0", unreleased), [], "a minor release may carry the labelled lines");
  assert.equal(contractProblems("0.1.5", unreleased).length, 1, "a patch release may not: the Chronicle and the bottom bar changes are named with the label");
});

test("matching: HTML comments, block comments in the server file and a longer router name do not count", () => {
  const items = (o) => ({ variables: [], parts: [], routes: [], settings: [], internal: [], ...o });
  const base = { css: "", html: "", server: "", config: "", env: "", mapDoc: "" };
  assert.deepEqual(contractMissing(items({ parts: ["#dock"] }), { ...base, html: '<!-- <div id="dock"> -->' }), ["part #dock is not in index.html"]);
  assert.deepEqual(contractMissing(items({ parts: ["#dock"] }), { ...base, html: '<!-- note --><div id="dock">' }), []);
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: '/*\n api.get("/chronicle", h);\n*/' }), ["route GET /api/map/chronicle is not registered"]);
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: 'oldapi.get("/chronicle", h);' }), ["route GET /api/map/chronicle is not registered"]);
  assert.deepEqual(contractMissing(items({ routes: ["GET /api/map/chronicle"] }), { ...base, server: 'x; api.get("/chronicle", h);' }), []);
});

test("an earlier page that parses to no items is refused, not read as 'nothing was promised'", () => {
  const dir = mkdtempSync(join(tmpdir(), "contract-"));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t" };
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env }).trim();
  try {
    git("init", "-q", "-b", "main");
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/embedding.md"), "# Embedding contract\n\n## Something else\n\n- `#dock` - x\n");
    git("add", "-A"); git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "page");
    git("-c", "commit.gpgsign=false", "tag", "-a", "v0.1.4", "-m", "v0.1.4");
    writeFileSync(join(dir, "README.md"), "x");
    git("add", "-A"); git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "next");
    assert.throws(() => contractRemoved(dir, "0.1.5", git("rev-parse", "HEAD")), /no items/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

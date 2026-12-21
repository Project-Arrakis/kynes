// The embedding contract (#136): docs/embedding.md lists what a site that runs the map inside a larger page of its own may depend on. This suite keeps the list true:
// a listed variable, id, class, route or setting that disappears fails here until the list and the release notes say so, and a patch release may not carry a change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contractItems, contractMissing, SECTIONS } from "../scripts/embedding-contract.js";
import { contractProblems, formatProblems } from "../scripts/release-check.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const doc = read("docs/embedding.md");
const files = { css: read("src/map/web/map.css"), html: read("src/map/web/index.html"), server: read("src/map/server.js"), env: read(".env.example"), mapDoc: read("docs/map.md") };

test("the page lists its five parts, each with items, in plain bullets", () => {
  const items = contractItems(doc);
  for (const part of SECTIONS) assert.ok(items[part].length >= 3, `${part}: at least three items`);
  assert.ok(items.variables.includes("--accent") && items.variables.includes("--dock-h"));
  assert.ok(items.parts.includes("#dock") && items.parts.includes("#atlas") && items.parts.includes(".skin-survey"));
  assert.ok(items.routes.includes("GET /api/map/data") && items.routes.includes("GET /healthz"));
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
  assert.deepEqual(bad({ server: files.server.replace('api.get("/chronicle"', 'api.get("/log"') }), ["route GET /api/map/chronicle is not registered"]);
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

test("release check: a patch release may not carry a contract change; a minor release may, and so may notes with none", () => {
  const section = (line) => ["### Changed", "", line, ""].join("\n");
  const change = "- **Embedding contract:** the dock id is now `#bottom`. (#999)";
  assert.deepEqual(contractProblems("0.1.5", section("- Nothing here.")), []);
  assert.deepEqual(contractProblems("0.2.0", section(change)), []);
  assert.deepEqual(contractProblems("1.4.0", section(change)), []);
  const patch = contractProblems("0.1.5", section(change));
  assert.equal(patch.length, 1);
  assert.match(patch[0], /patch release/);
  assert.match(patch[0], /minor release/);
  assert.equal(contractProblems("0.1.5", section("A line that talks about the embedding contract in words.")).length, 0, "only the labelled line counts");
  assert.equal(contractProblems("2.0.1", section(change)).length, 1);
  assert.ok(Array.isArray(formatProblems("")), "the format check still runs");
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
  assert.deepEqual(part("/* .foo */ .bar { }"), [], "a rule is not told from a comment: the list is checked against the file's text");
  // settings: a line that starts with the name and "=", set or commented out; not a longer name, not a mention in the middle of a line
  const env = (text) => contractMissing(items({ settings: ["KYNES_X"] }), { ...base, env: text, mapDoc: "`KYNES_X`" });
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

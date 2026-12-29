// The 0.5.0 release notes (#344). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.5.0]` section of CHANGELOG.md and docs/discord/0.5.0.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
// those move on, and the version fields are checked at tag time by scripts/release-check.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { namesPrivateTool } from "../scripts/release-check.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.5.0] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const upgrade = () => { const at = section.indexOf("**Upgrading from 0.4.4"); return section.slice(at, section.indexOf("\n", at)); };

test("0.5.0 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.5\.0\] - 2026-12-\d\d\n\n### Changed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.5.0 notes: Changed, Fixed, Known issues and the pull request table, in that order", () => {
  assert.deepEqual(section.split("\n").filter((l) => /^### /.test(l)), ["### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.5.0 notes: both embedding contract changes carry the label: the picker in #tabs and the dark class on the body", () => {
  const labelled = section.split("\n").filter((l) => /^\s*(- )?\*\*Embedding contract:\*\*/.test(l));
  assert.equal(labelled.length, 2);
  assert.match(labelled.join("\n"), /`#sietch-btn`/);
  assert.match(labelled.join("\n"), /`lk-dark`/);
});

test("0.5.0 notes: the upgrade entry says the restart, the four visible changes, the default sietch setting, the pinned page, the pin and the rollback", () => {
  const entry = upgrade();
  assert.ok(entry.length > 0, "the upgrade entry is there");
  for (const name of ["`KYNES_DEFAULT_INSTANCE`", "Survey, dark", "a pinned 0.4.4 keeps working against a 0.5.0 service", "bumps its pin to 0.5.0"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes/);
});

test("0.5.0 notes: each of the four changes is there under its issue", () => {
  for (const re of [/One Map list replaces the row of map tabs and the sietch button \(#321, #330\)/, /Trails are smooth curves \(#327\)/, /A map switch no longer shows a half-loaded map \(#328\)/, /The map opens in "Survey, dark" \(#333\)/]) assert.match(section, re);
});

test("0.5.0 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => Number(l.split("|")[1])).slice(0, -1), [325, 331, 332, 334], "the four carried, the release pull request apart");
  assert.match(table, /\| \d+ \| Release 0\.5\.0: [^|]* \(#344\) \|/, "the release row cites its tracking issue");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.5.0 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.5.0.md")), false);
});

test("0.5.0 Discord text: plain, 20 to 1,500 characters, no link and no bold; it says what looks different and that pinned embeds keep working", () => {
  const text = read("docs/discord/0.5.0.md").trim();
  assert.match(text, /one Map list/);
  assert.match(text, /Survey dark/);
  assert.match(text, /keep working/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

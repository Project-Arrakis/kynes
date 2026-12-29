// The 0.5.1 release notes (#346). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.5.1]` section of CHANGELOG.md and docs/discord/0.5.1.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { namesPrivateTool } from "../scripts/release-check.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.5.1] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.5.1 notes: a patch release: Fixed, Known issues and the pull request table, and no embedding contract line", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.5\.1\] - 2026-12-\d\d\n\n### Fixed\n/);
  assert.deepEqual(section.split("\n").filter((l) => /^### /.test(l)), ["### Fixed", "### Known issues", "### Pull requests in this release"]);
  assert.equal(section.split("\n").some((l) => /^\s*(- )?\*\*Embedding contract:\*\*/.test(l)), false);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.5.1 notes: the upgrade entry says the restart, the new values of the data route, the pinned pages, the proxy and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.5.0");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["`nodes=apart`", "`nodes=only`", "`nodesApart`", "a pinned 0.4.4 or 0.5.0 page gets everything it got", "query string", "Rollback is the previous release: nothing stored changes"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
});

test("0.5.1 notes: the one pull request row is short and cites its issue", () => {
  const rows = section.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /\| Release 0\.5\.1: [^|]* \(#346\) \|/);
  assert.ok(rows[0].split("|")[2].trim().length <= 160);
});

test("0.5.1 notes and Discord text: no private tool is named; the Discord text is plain, short and honest about slow lines", () => {
  assert.equal(namesPrivateTool(section), false);
  const text = read("docs/discord/0.5.1.md").trim();
  assert.equal(namesPrivateTool(text), false);
  assert.match(text, /keep working/);
  assert.match(text, /still take several seconds/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

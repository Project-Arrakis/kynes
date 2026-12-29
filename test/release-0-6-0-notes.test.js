// The 0.6.0 release notes (#362). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.6.0]` section of CHANGELOG.md and docs/discord/0.6.0.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { namesPrivateTool } from "../scripts/release-check.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.6.0] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.6.0 notes: a minor release: Added, Fixed, Known issues and the pull request table, with its embedding contract lines", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.6\.0\] - 2026-12-\d\d\n\n### Added\n/);
  assert.deepEqual(section.split("\n").filter((l) => /^### /.test(l)), ["### Added", "### Fixed", "### Known issues", "### Pull requests in this release"]);
  assert.ok(section.split("\n").some((l) => /^- \*\*Embedding contract:\*\*.*`Overmap`.*`chart: true`/.test(l)));
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.6.0 notes: the upgrade entry says the restart, the optional Overmap files, the new history field and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.5.1");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["`overmap.webp`", "`\"Overmap\"` list", "`instance`", "Rollback is the previous release: nothing stored changes"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  // an older page cannot show the chart: the order in which to add it, and what a proxy must pass, are part of the upgrade
  for (const name of ["only after every pinned page is 0.6.0", "`/api/map/data?map=Overmap&nodes=apart`", "`/assets/overmap.webp`"]) assert.ok(entry.includes(name), name);
});

test("0.6.0 notes: one short row for each pull request since 0.5.1, each with its issue", () => {
  const rows = section.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => Number(l.split("|")[1])).slice(0, 10), [352, 353, 354, 355, 356, 357, 358, 359, 360, 361]);
  assert.equal(rows.length, 11);
  for (const row of rows) {
    assert.match(row, /\(#\d+\) \|$/);
    assert.ok(row.split("|")[2].trim().length <= 160, row);
  }
});

test("0.6.0 notes and Discord text: no private tool is named; the Discord text is plain and short", () => {
  assert.equal(namesPrivateTool(section), false);
  const text = read("docs/discord/0.6.0.md").trim();
  assert.equal(namesPrivateTool(text), false);
  assert.match(text, /where the server owner has added it/);
  assert.match(text, /keep working/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

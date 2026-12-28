// The 0.4.0 release notes (#284). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.4.0]` section of CHANGELOG.md and docs/discord/0.4.0.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.4.0] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.4.0 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.4\.0\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.4.0 notes: Added, Changed, Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Added", "### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.4.0 notes: a minor release names its changes to the embedding contract with the label the release check looks for", () => {
  assert.match(section, /^- \*\*Embedding contract:\*\*/m);
  for (const name of ["/extra.css", "KYNES_EXTRA_CSS_FILE", "--map-treat-", "#ver"]) assert.ok(section.includes(name), name);
});

test("0.4.0 notes: the operators' upgrade entry names every new setting, what changes for a running site and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.3.8");
  assert.ok(at > 0, "the upgrade entry is there");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["KYNES_FEED_SPLIT", "KYNES_EXTRA_CSS_FILE", "KYNES_DD_LAYOUT", "KYNES_CLIENT_IP_HEADER", "KYNES_STATIC_RATE", "--sizes", "feedStale", "coriolisLayout"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes, and it ignores the new settings/);
  assert.match(entry, /set it again before rolling back/);
  assert.match(entry, /about a quarter narrower/);
  assert.match(entry, /the answers of `\/api\/map\/status` and `\/api\/map\/config` gain `version`/);
  assert.doesNotMatch(entry, /snapshot gains two/);
  for (const refusal of ["does not end in `.css`", "not a regular file", "larger than 64 KiB", "same file as any other", "cannot be read", "not valid UTF-8"]) assert.ok(entry.includes(refusal), refusal);
});

test("0.4.0 notes: the Deep Desert layout read says it was not checked against the live Console, in the entry and in the known issues", () => {
  assert.match(section, /\*\*Not checked against the live Console\*\*/);
  assert.match(section, /has not been checked against the live Console\*\* \(#20\)/);
});

test("0.4.0 notes: the storm sizes and the feed split say what they are and what they are not", () => {
  assert.match(section, /Storm zone sizes are the recorded ones on every map \(#113, #115\)/);
  assert.match(section, /Off by default: with it unset the request and the page are exactly what they were/);
  assert.match(section, /The feed's resource lists are not split yet/);
});

test("0.4.0 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  const numbers = rows.map((l) => Number(l.split("|")[1]));
  const others = numbers.slice(0, -1);
  assert.deepEqual(others, [...others].sort((a, b) => a - b), "in order, the release pull request apart");
  assert.equal(numbers[numbers.length - 1], 285, "the release pull request is the last row");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.4.0 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.4.0.md")), false);
});

test("0.4.0 Discord text: plain, 20 to 1,500 characters, no link and no bold", () => {
  const text = read("docs/discord/0.4.0.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

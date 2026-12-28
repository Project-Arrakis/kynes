// The 0.3.8 release notes (#256). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.8]` section of CHANGELOG.md and docs/discord/0.3.8.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.3.8] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.3.8 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.8\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.8 notes: Added, Changed, Fixed, Removed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Added", "### Changed", "### Fixed", "### Removed", "### Known issues", "### Pull requests in this release"]);
});

test("0.3.8 notes: a patch release, so no 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /^(\*\*)?Embedding contract:?/im, "no line starts with the label the release check looks for");
});

test("0.3.8 notes: the operators' upgrade entry names every new setting, the release order, the warning and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.3.7");
  assert.ok(at > 0, "the upgrade entry is there");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["KYNES_DYNAMIC_", "KYNES_MAX_OBJECTS", "KYNES_CLIENT_IP_HEADER"]) assert.ok(entry.includes(name), name);
  for (const name of ["KYNES_DYNAMIC_WORMS", "KYNES_DYNAMIC_STORMS", "KYNES_DYNAMIC_SHIPS", "KYNES_DYNAMIC_FIELDS"]) assert.ok(section.includes(`\`${name}\``), `${name} is described in the notes`);
  assert.match(entry, /Rollback is the previous release; the limit then goes back to one limit for each message across all maps/);
  assert.match(entry, /unsplit one, so the feed's objects carry no sietch and count as one group of 5,000 for each map/);
  assert.match(entry, /from 5,000 for all maps together to 5,000 for each map/);
  assert.match(entry, /share five Steam calls a minute \(before: all 60\)/);
  assert.doesNotMatch(entry, /feed server before the reader|before, or together with|before, or with/i, "no feed order that this service cannot back up");
  assert.doesNotMatch(section, /one combined (limit of )?5,000 for all sietches/);
  assert.match(section, /A value other than `1`\/`0`, `true`\/`false`, `yes`\/`no` or blank/);
  assert.match(section, /the storms from the Console's poll/, "the display-only known issue names where each dynamic comes from");
  assert.doesNotMatch(section, /KYNES_FEED_SNAPSHOT_MAX_AGE/, "the 60 seconds is a fixed value, not a setting");
});

test("0.3.8 pull requests: the table has a real row for each pull request since v0.3.7, and the release pull request (257) is listed after the others", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l)).map((l) => Number(l.split("|")[1]));
  assert.deepEqual(rows, [231, 235, 236, 237, 238, 239, 242, 243, 244, 245, 246, 248, 249, 250, 251, 253, 254, 257]);
});

test("0.3.8 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.8.md")), false);
});

test("0.3.8 Discord text: plain, 20 to 1,500 characters, no link and no bold", () => {
  const text = read("docs/discord/0.3.8.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

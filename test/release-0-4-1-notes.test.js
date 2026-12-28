// The 0.4.1 release notes (#294). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.4.1]` section of CHANGELOG.md and docs/discord/0.4.1.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.4.1] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.4.1 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.4\.1\] - 2026-12-\d\d\n\n### Changed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.4.1 notes: Changed, Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.4.1 notes: a patch release adds nothing to the embedding contract, so it carries no label line for it", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.4.1 notes: the upgrade entry says what changes for a running site, that nothing is required and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.4.0");
  assert.ok(at > 0, "the upgrade entry is there");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["--sizes", "#288", "#275", "KYNES_DD_LAYOUT", "Semgrep", "#297", "#293", "which said fixed shipwrecks are called Wreck sites", "what the 0.4.0 notes said is true from this release", "bump its pin to 0.4.1"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes/);
});

test("0.4.1 notes: the fixes name their issues, and the polled objects fix names its log event and never the entry's text", () => {
  assert.match(section, /The cave size of the places file now reaches the page \(#288, #124\)/);
  assert.match(section, /One unreadable value in the Console's polled storms no longer fails the whole poll \(#275\)/);
  assert.match(section, /`map\.polled\.object_unreadable`/);
  assert.match(section, /never the entry's text/);
  assert.match(section, /Fixed shipwrecks are now called Wreck sites in the left panel, as the 0\.4\.0 notes said \(#297, #13\)/);
  assert.match(section, /The filter list no longer shows a sideways scrollbar, and the dark looks draw dark scrollbars \(#293\)/);
  assert.match(section, /The Semgrep image is 1\.190\.0 \(#287\)/);
  assert.match(section, /The `semgrep\/ci` job now scans, and fails when it cannot \(#292\)/);
});

test("0.4.1 known issues: the cave size entry says the sizes now take effect, the layout entry says the live check found none, and #275 is gone", () => {
  const known = section.slice(section.indexOf("### Known issues"), section.indexOf("### Pull requests in this release"));
  assert.match(known, /now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind \(#288\)/);
  assert.match(known, /the first check against a live Console found none\*\* \(#20\)/);
  assert.match(known, /The Console answered `null` \(no layout\) on 2026-12-28/);
  assert.doesNotMatch(known, /\(#275\)/);
  assert.doesNotMatch(known, /has not been checked against the live Console/);
  assert.doesNotMatch(known, /so set it/, "the remedy is said once");
});

test("0.4.1 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  const numbers = rows.map((l) => Number(l.split("|")[1]));
  const others = numbers.slice(0, -1);
  assert.deepEqual(others, [289, 290, 291, 296, 299], "every pull request since v0.4.0, in order, the release pull request apart");
  assert.equal(numbers[numbers.length - 1], 295, "the release pull request is the last row");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.4.1 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.4.1.md")), false);
});

test("0.4.1 Discord text: plain, 20 to 1,500 characters, no link and no bold; the cave size says it is not yet checked live and the Semgrep line claims nothing of the old job", () => {
  const text = read("docs/discord/0.4.1.md").trim();
  assert.match(text, /not yet checked on a running page/);
  assert.match(text, /Semgrep security job now really scans/);
  assert.doesNotMatch(text, /newer Semgrep/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

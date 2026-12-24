// The 0.3.1 release notes (#183). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.1]` section of CHANGELOG.md and docs/discord/0.3.1.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
// Unreleased heading): those move on, and the version fields are checked at tag time by scripts/release-check.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { namesPrivateTool } from "../scripts/release-check.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.3.1] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.1 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};

test("0.3.1 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.1\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.1 notes: the two changes are listed in their parts, with their issue numbers", () => {
  assert.match(part("Added"), /fallen ship[^\n]*\(#174\)/i);
  assert.match(part("Added"), /Fallen ship/);
  assert.match(part("Fixed"), /flour sand[^\n]*\(#173\)/i);
  assert.match(part("Fixed"), /flour sand picture/);
});

test("0.3.1 notes: a patch release changes nothing in the feed or the service and nothing in the embedding contract, and the notes say so without an 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
  assert.doesNotMatch(section, /^### (Changed|Removed)$/m, "nothing is changed or removed in 0.3.1");
  assert.doesNotMatch(section, /^#### Service$/m, "no service change");
  assert.match(part("Added"), /Page only: nothing in the feed or the service changes/);
  assert.match(part("Fixed"), /Page only: nothing in the feed or the service changes/);
});

test("0.3.1 notes: the notes claim no landing time, no waiting ship and no countdown that the feed does not send", () => {
  const added = part("Added");
  assert.match(added, /No landing time[^.]*no waiting ship/i);
  assert.doesNotMatch(added + part("Fixed"), /\bwill land\b|lands in\b|erupts in\b|\bcountdown\b/i);
});

test("0.3.1 known issues: the section is there, says each live source needs the feed, and says the page shows no ship time and no countdown without a measured eruption time", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*Each live source shows only on a server whose feed has the matching source switched on\./m);
  assert.match(issues, /^- \*\*A fallen ship has a state in words and nothing more\.\*\*[^\n]*no landing time and no waiting state/m);
  assert.match(issues, /no countdown or time left/);
});

test("0.3.1 pull requests: the table has a real row for 177 and 182 and no row for any other number", () => {
  const rows = part("Pull requests in this release").split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["177", "182"]);
  assert.match(rows[0], /\(#173\)/);
  assert.match(rows[1], /\(#174\)/);
});

test("0.3.1 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.1.md")), false);
});

test("0.3.1 Discord text: plain, 20 to 1,500 characters, names both changes in player words and says the live items show only where the feed has them switched on", () => {
  const text = read("docs/discord/0.3.1.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /flour sand/i);
  assert.match(text, /fallen ship/i);
  assert.match(text, /only on a server whose feed has/i);
});

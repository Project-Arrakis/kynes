// The 0.3.2 release notes (#197). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.2]` section of CHANGELOG.md and docs/discord/0.3.2.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.2] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.2 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};

test("0.3.2 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.2\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.2 notes: every change is listed in its part, with its issue number", () => {
  assert.match(part("Added"), /Alerts strip[^\n]*\(#175\)/);
  assert.match(part("Changed"), /"Map style"[^\n]*\(#126\)/);
  assert.match(part("Changed"), /bubbling spice field's time[^\n]*\(#176\)/);
  assert.match(part("Fixed"), /session cookie no longer carries the account hash \(#184\)/);
  assert.match(part("Fixed"), /every refused sign-in is logged, with a reason code only \(#184\)/);
  assert.match(part("Fixed"), /failed poll of your own places clears their marks \(#184\)/);
  assert.match(part("Fixed"), /cached page that does not start \(#153\)/);
  assert.match(part("Fixed"), /status pill keeps its room[^\n]*\(#195\)/);
});

test("0.3.2 notes: no API, stream or embedding-contract item changes, and the notes carry no 'Embedding contract:' line (a patch release must not)", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
  assert.doesNotMatch(section, /^### Removed$/m, "nothing is removed in 0.3.2");
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.2 notes: the service changes are under Fixed (Service) only, with their upgrade effect stated", () => {
  assert.match(part("Fixed"), /^#### Service$/m);
  assert.doesNotMatch(part("Added"), /^#### Service$/m);
  assert.doesNotMatch(part("Changed"), /^#### Service$/m);
  assert.match(part("Fixed"), /everyone signed in is signed out once by the update/);
  assert.match(part("Fixed"), /Where it is off \(the default\) nothing changes/);
  assert.match(part("Fixed"), /Cache-Control: no-cache/);
  assert.match(part("Fixed"), /stop the service before the checkout and start it after/);
});

test("0.3.2 notes: the Alerts strip is stated as dormant until the feed sends times, and the page claims no time the feed does not send", () => {
  const added = part("Added");
  assert.match(added, /The feed sends no such time yet, so on a live server the strip does not show until it does/);
  assert.match(added, /never a guess/);
  assert.match(part("Changed"), /The page still shows a time only when the feed sends one/);
});

test("0.3.2 known issues: the section says the strip needs a feed time, that sign-in is off on the public map, that no real phone was used and that the layout check is not in CI", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*A spice field's eruption time is shown only when the feed measured it\.\*\*[^\n]*the Alerts strip[^\n]*does not show either/m);
  assert.match(issues, /^- \*\*Sign-in is still off on the public map[^\n]*\(#179\)/m);
  assert.match(issues, /^- \*\*The page has not been tried on a real phone\.\*\*/m);
  assert.match(issues, /^- \*\*The layout check is not part of CI\.\*\*[^\n]*run by hand/m);
});

test("0.3.2 pull requests: the table has a real row for each pull request since v0.3.1 and the release pull request, and no other", () => {
  const rows = part("Pull requests in this release").split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["185", "188", "191", "192", "187", "196", "198"]);
  assert.match(rows[0], /\(#176\)/);
  assert.match(rows[1], /\(#184\)/);
  assert.match(rows[2], /\(#126\)/);
  assert.match(rows[3], /\(#153\)/);
  assert.match(rows[4], /\(#175\)/);
  assert.match(rows[5], /\(#195\)/);
  assert.match(rows[6], /Release 0\.3\.2[^\n]*\(#197\)/);
});

test("0.3.2 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.2.md")), false);
});

test("0.3.2 Discord text: plain, 20 to 1,500 characters, names the changes in player words and says the Alerts button stays hidden until the feed sends times", () => {
  const text = read("docs/discord/0.3.2.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /Map style/);
  assert.match(text, /Alerts button/);
  assert.match(text, /until the feed sends eruption times/);
  assert.match(text, /Sign-in is still switched off on the public map/);
});

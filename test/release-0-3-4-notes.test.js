// The 0.3.4 release notes (#211). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.4]` section of CHANGELOG.md and docs/discord/0.3.4.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.4] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.4 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};
const entries = (text) => text.split("\n").filter((l) => l.startsWith("- **"));

test("0.3.4 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.4\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.4 notes: only Added, Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Added", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.3.4 Added: the ship picture, the fall ring, the waiting ring, the Ships row counts on every map, and the feed's waiting and p in the service", () => {
  const added = part("Added");
  assert.match(added, /^#### Map$/m);
  assert.match(added, /^#### Service$/m);
  assert.equal(entries(added).length, 2);
  assert.match(added, /small-shipwreck marker glyph[^\n]*\(it wore the Shipwrecks place picture\)/);
  assert.match(added, /ring fills with the feed's fall progress[^\n]*turning sweep[^\n]*plain ring under reduced motion/);
  assert.match(added, /not landed yet has a dashed ring/);
  assert.match(added, /"2 landed · 1 falling" \(and "· 1 waiting" when there are some\), "none right now" when there is none/);
  assert.match(added, /the row is listed on every map, also when there is no ship/);
  assert.match(added, /ship state `waiting` and a falling ship's fall progress `p` are accepted \(#207\)/);
  assert.match(added, /a switch for them is #208/);
  assert.match(added, /No configuration, schema or stored data changes\./);
  for (const e of entries(added)) assert.match(e, /\(#207\)/);
});

test("0.3.4 Fixed: the Polar Sink Heat Source picture and the test that every kind has a picture or a reason; page only", () => {
  const fixed = part("Fixed");
  assert.match(fixed, /^#### Map$/m);
  assert.doesNotMatch(fixed, /^#### Service$/m);
  const list = entries(fixed);
  assert.equal(list.length, 1);
  assert.match(list[0], /^- \*\*The Polar Sink's Heat Sources have the game's picture \(#207\)\.\*\*/);
  assert.match(list[0], /lists "Heat Source" rather than "Other"/);
  assert.match(list[0], /each must have a picture or a listed reason for a plain dot/);
  assert.match(list[0], /Page only: nothing in the feed or the service changes\.$/);
});

test("0.3.4 notes: a patch release, so no 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.4 known issues: the feed frame drop (#210), the ship words, the phone items (#201, #204), no real phone or other browser, and the older items", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*One bad object in a feed snapshot can drop the whole snapshot, and a snapshot without an object list clears the feed's marks\*\* \(#210\)/m);
  assert.match(issues, /^- \*\*A fallen ship has a state and nothing more\.\*\*[^\n]*"waiting" \(to crash\)/m);
  assert.doesNotMatch(issues, /no waiting state/, "the 0.3.3 wording said the feed sends no waiting state; 0.3.4 accepts it");
  assert.match(issues, /^- \*\*On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows\*\* \(#201\)/m);
  assert.match(issues, /^- \*\*On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*The page has not been tried on a real phone or in a browser other than Chromium\.\*\*/m);
  assert.match(issues, /^- \*\*The layout check and the bottom bar check are not part of CI\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*Sign-in is still off on the public map[^\n]*\(#179\)/m);
  assert.match(issues, /^- \*\*The Deep Desert layout is still set by hand\*\* \(#20\)/m);
  assert.equal(entries(issues).length, 18);
});

test("0.3.4 pull requests: the table has a real row for the pull request since v0.3.3 and the release pull request, and no other", () => {
  const table = part("Pull requests in this release");
  assert.match(table, /^\| PR \| What \|\n\| --- \| --- \|$/m);
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["209", "212"]);
  assert.match(rows[0], /\(#207\)/);
  assert.match(rows[1], /Release 0\.3\.4[^\n]*\(#211\)/);
});

test("0.3.4 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.4.md")), false);
});

test("0.3.4 Discord text: plain, 20 to 1,500 characters, names the changes in player words and says what is still open", () => {
  const text = read("docs/discord/0.3.4.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /shipwreck marker/);
  assert.match(text, /dashed ring/);
  assert.match(text, /Fallen ship row/);
  assert.match(text, /Heat Sources/);
  assert.match(text, /Still open:/);
  assert.match(text, /never says when a ship will land or leave/);
  assert.match(text, /not been tried on a real phone or in a browser other than Chromium/);
});

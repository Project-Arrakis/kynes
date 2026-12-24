// The 0.3.3 release notes (#205). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.3]` section of CHANGELOG.md and docs/discord/0.3.3.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.3] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.3 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};

test("0.3.3 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.3\] - 2026-12-\d\d\n\n### Fixed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.3 notes: only Fixed, Known issues and the pull request table; every change is listed with its issue number", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Fixed", "### Known issues", "### Pull requests in this release"]);
  const fixed = part("Fixed");
  assert.match(fixed, /^#### Map$/m);
  assert.doesNotMatch(fixed, /^#### Service$/m, "nothing in the service changes in 0.3.3");
  assert.match(fixed, /first-visit card no longer covers the Alerts strip[^\n]*\(#199\)/);
  assert.match(fixed, /notch held wide, the status bar and the zoom card keep clear of the notch \(#155\)/);
  assert.match(fixed, /zoom card and the status bar say the same thing to a screen reader as on screen \(#154\)/);
  assert.match(fixed, /scripts\/map-bar-check\.py/);
});

test("0.3.3 notes: every change is page only, and the notes carry no 'Embedding contract:' line (a patch release must not)", () => {
  const entries = part("Fixed").split("\n").filter((l) => l.startsWith("- **"));
  assert.equal(entries.length, 3);
  for (const e of entries) assert.match(e, /Page only: nothing in the feed or the service changes\.$/);
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.3 known issues: the card over the zoom card (#201), the notch gap and the checks outside CI (#204), no real phone or other browser, and the older items", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows\*\* \(#201\)[^\n]*First visit only/m);
  assert.match(issues, /^- \*\*On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*The page has not been tried on a real phone or in a browser other than Chromium\.\*\*[^\n]*simulated notch[^\n]*Safari, Firefox and a screen reader have not been tried/m);
  assert.match(issues, /^- \*\*The layout check and the bottom bar check are not part of CI\*\* \(#204\)[^\n]*map-layout-check\.py[^\n]*map-bar-check\.py[^\n]*run by hand/m);
  assert.match(issues, /^- \*\*Sign-in is still off on the public map[^\n]*\(#179\)/m);
  assert.match(issues, /^- \*\*The Deep Desert layout is still set by hand\*\* \(#20\)/m);
  assert.match(issues, /^- \*\*A spice field's eruption time is shown only when the feed measured it\.\*\*/m);
  assert.equal(issues.split("\n").filter((l) => l.startsWith("- **")).length, 17);
});

test("0.3.3 pull requests: the table has a real row for each pull request since v0.3.2 and the release pull request, and no other", () => {
  const table = part("Pull requests in this release");
  assert.match(table, /^\| PR \| What \|\n\| --- \| --- \|$/m);
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["200", "202", "203", "206"]);
  assert.match(rows[0], /\(#199\)/);
  assert.match(rows[1], /\(#155\)/);
  assert.match(rows[2], /\(#154\)/);
  assert.match(rows[3], /Release 0\.3\.3[^\n]*\(#205\)/);
});

test("0.3.3 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.3.md")), false);
});

test("0.3.3 Discord text: plain, 20 to 1,500 characters, names the changes in player words and says what is still open", () => {
  const text = read("docs/discord/0.3.3.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /first-visit card no longer covers the Alerts strip/);
  assert.match(text, /keep clear of the notch/);
  assert.match(text, /screen reader/);
  assert.match(text, /Still open:/);
  assert.match(text, /not been tried on a real phone or in a browser other than Chromium/);
});

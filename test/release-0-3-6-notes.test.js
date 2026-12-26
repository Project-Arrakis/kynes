// The 0.3.6 release notes (#220). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.6]` section of CHANGELOG.md and docs/discord/0.3.6.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.6] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.6 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};
const entries = (text) => text.split("\n").filter((l) => l.startsWith("- **"));

test("0.3.6 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.6\] - 2026-12-\d\d\n\n### Fixed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.6 notes: only Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.3.6 Fixed: the one change, the sietch button no longer crowds the map buttons (#218), and nothing else", () => {
  const fixed = part("Fixed");
  assert.match(fixed, /^#### Map$/m);
  assert.doesNotMatch(fixed, /^#### Service$/m);
  const list = entries(fixed);
  assert.equal(list.length, 1);
  assert.match(list[0], /^- \*\*The sietch button no longer crowds the map buttons \(#218\)\.\*\*/);
  assert.match(list[0], /at about 1,024 px the second map's label was cut/);
  assert.match(list[0], /the three map buttons now keep the width their labels need/i);
  assert.match(list[0], /a long sietch name is shortened with an ellipsis/);
  assert.match(list[0], /strapline under the name is left out on a bar narrower than 75 em \(1,200 px at the usual text size\), on every map, also one with a single sietch/);
  assert.match(list[0], /On a phone the sietch button keeps its own row under the maps and fills it \(#222/);
  assert.doesNotMatch(list[0], /is unchanged/);
  assert.match(list[0], /No request or route changes\.$/);
});

test("0.3.6 notes: a patch release, so no 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.6 known issues: the crowded button is gone, the stopped-sietch link (#217) is listed, the rest of 0.3.5's list stands, 24 lines", () => {
  const issues = part("Known issues");
  assert.doesNotMatch(issues, /sietch button crowds the map buttons/);
  assert.match(issues, /^- \*\*A link to a sietch that has just stopped can leave an empty map\*\* \(#217\)/m);
  assert.match(issues, /^- \*\*On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*On a map with two or more running sietches, the feed's live objects are shown on the default sietch only\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*Every copy of a map shares the same fixed places\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows\*\* \(#201\)/m);
  assert.match(issues, /^- \*\*On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*The page has not been tried on a real phone or in a browser other than Chromium\.\*\*/m);
  assert.match(issues, /^- \*\*The layout check and the bottom bar check are not part of CI\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*Sign-in is still off on the public map[^\n]*\(#179\)/m);
  assert.match(issues, /^- \*\*The Deep Desert layout is still set by hand\*\* \(#20\)/m);
  assert.equal(entries(issues).length, 24);
});

test("0.3.6 pull requests: the table has a real row for the two pull requests since v0.3.5 and the release pull request, and no other", () => {
  const table = part("Pull requests in this release");
  assert.match(table, /^\| PR \| What \|\n\| --- \| --- \|$/m);
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["219", "223", "221"]);
  assert.match(rows[0], /\(#218\)/);
  assert.match(rows[1], /\(#222\)/);
  assert.match(rows[2], /Release 0\.3\.6[^\n]*\(#220\)/);
});

test("0.3.6 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.6.md")), false);
});

test("0.3.6 Discord text: plain, 20 to 1,500 characters, says the one change in player words and what is still open", () => {
  const text = read("docs/discord/0.3.6.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /^Kynes 0\.3\.6 fixes the top bar\./);
  assert.match(text, /about 1,000 pixels wide/);
  assert.match(text, /keep their full names/);
  assert.match(text, /On any map, on a bar that is not wide, the line under the name Kynes is left out/);
  assert.match(text, /On a phone the sietch button still fills its own row/);
  assert.doesNotMatch(text, /Nothing else changes/);
  assert.match(text, /Still open:/);
});

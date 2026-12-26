// The 0.3.7 release notes (#228). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.7]` section of CHANGELOG.md and docs/discord/0.3.7.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.7] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.7 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};
const entries = (text) => text.split("\n").filter((l) => l.startsWith("- **"));

test("0.3.7 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.7\] - 2026-12-\d\d\n\n### Fixed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.7 notes: only Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.3.7 Fixed: the stopped-sietch link (#217) under Map and the feed ingest (#210) under Service, and nothing else", () => {
  const fixed = part("Fixed");
  assert.match(fixed, /^#### Map$/m);
  assert.match(fixed, /^#### Service$/m);
  assert.ok(fixed.indexOf("#### Map") < fixed.indexOf("#### Service"));
  const list = entries(fixed);
  assert.equal(list.length, 2);
  assert.match(list[0], /^- \*\*A link to a sietch that has just stopped no longer leaves an empty map \(#217\)\.\*\*/);
  assert.match(list[0], /That sietch is not running now\. Showing <the default sietch>\./);
  assert.match(list[0], /the page link then names the map only/);
  assert.match(list[0], /No request or route changes/);
  assert.match(list[1], /^- \*\*One odd object no longer drops a whole feed snapshot, and a message without a list no longer clears the map \(#210\)\.\*\*/);
  assert.match(list[1], /`map\.feed\.snapshot_refused`/);
  assert.match(list[1], /An explicit empty list still clears them/);
  assert.match(list[1], /read without being coerced and skipped alone/);
  assert.match(list[1], /A wrong type in the map name, the id, the size or class, the coordinates, the state, the kind or the partition tag skips that object; a wrong type in the height \(`z`\), the eruption time, the remaining share or the fall progress keeps the object and leaves that value out/);
  assert.match(list[1], /An object whose reading throws is logged as `map\.feed\.object_unreadable` \(at most once a minute\)\./);
  assert.match(list[1], /Release order: a feed reader built before the fix of 2026-12-26 can send `null` in one case \(it publishes an empty snapshot as `null` when every object had a bad partition\)/);
  assert.match(list[1], /until the reader is updated the last real marks stay/);
  assert.doesNotMatch(list[1], /0\.2\.5/);
  assert.match(list[1], /No setting, request or route changes\./);
});

test("0.3.7 notes: a patch release, so no 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.7 known issues: #217 and #210 are gone, the feed ingest limits are listed, the rest of 0.3.6's list stands, 25 lines", () => {
  const issues = part("Known issues");
  assert.doesNotMatch(issues, /\(#217\)/);
  assert.doesNotMatch(issues, /One bad object in a feed snapshot can drop the whole snapshot/);
  assert.match(issues, /^- \*\*A feed that stays connected but sends only refused snapshots keeps the old marks\*\* \(#226\)/m);
  assert.match(issues, /^- \*\*A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing \(release order\)\.\*\*/m);
  assert.match(issues, /^- \*\*The feed's values are read by their type, a little stricter than before\*\* \(#210\)/m);
  assert.match(issues, /A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size\/class \(c\) is not a text, is now skipped \(they used to read as 0 or 1, a word or a joined text\), and a field's remaining share \(f\) that is null, true or empty reads as unknown instead of 0 or 1\./);
  assert.doesNotMatch(issues, /or kind are/);
  // the three lines this release adds, by name
  for (const head of ["A feed that stays connected but sends only refused snapshots keeps the old marks", "A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list", "The feed's values are read by their type, a little stricter than before"]) assert.ok(issues.includes(`- **${head}`), head);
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
  assert.equal(entries(issues).length, 25);
});

test("0.3.7 pull requests: the table has a real row for each of the two pull requests since v0.3.6 and the release pull request, and no other", () => {
  const table = part("Pull requests in this release");
  assert.match(table, /^\| PR \| What \|\n\| --- \| --- \|$/m);
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["224", "225", "229"]);
  assert.match(rows[0], /\(#217\)/);
  assert.match(rows[1], /\(#210\)/);
  assert.match(rows[2], /Release 0\.3\.7[^\n]*\(#228\)/);
});

test("0.3.7 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.7.md")), false);
});

test("0.3.7 Discord text: plain, 20 to 1,500 characters, says both changes in player words and what is still open", () => {
  const text = read("docs/discord/0.3.7.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /^Kynes 0\.3\.7 fixes two things\./);
  assert.match(text, /link to a sietch that has just stopped/);
  assert.match(text, /shows the map's default sietch/);
  assert.match(text, /can no longer lose a whole update to one odd object/);
  assert.match(text, /an update with no list in it no longer clears the map/);
  assert.match(text, /Still open:/);
  assert.match(text, /not been tried on a real phone or in a browser other than Chromium/);
});

// The 0.3.5 release notes (#215). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.5]` section of CHANGELOG.md and docs/discord/0.3.5.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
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
const from = log.indexOf("## [0.3.5] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.5 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};
const entries = (text) => text.split("\n").filter((l) => l.startsWith("- **"));

test("0.3.5 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.5\] - 2026-12-\d\d\n\n### Changed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.5 notes: only Changed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Changed", "### Known issues", "### Pull requests in this release"]);
});

test("0.3.5 Changed: one map per running sietch, named by the Console, with the default sietch, the picker, the feed's objects and the proxy note", () => {
  const changed = part("Changed");
  assert.match(changed, /^#### Map$/m);
  assert.doesNotMatch(changed, /^#### Service$/m);
  const list = entries(changed);
  assert.equal(list.length, 1);
  assert.match(list[0], /^- \*\*One map per running sietch, named by the Console \(#213\)\.\*\*/);
  assert.match(list[0], /eighteen worms where each sietch has nine/);
  assert.match(list[0], /by the sietch name the Console reports \("Sietch Tabr"\)/);
  assert.match(list[0], /`KYNES_DEFAULT_INSTANCE` \(new, optional\) or the lowest running partition/);
  assert.match(list[0], /shown on the default sietch only, noted "from one sietch, not named yet"/);
  assert.match(list[0], /the feed's optional tag `pt` is used when it comes/);
  assert.match(list[0], /for up to 10 minutes while it is down/);
  assert.match(list[0], /`\/api\/map\/config` and the stream snapshot gain `instances`, `instance`, `untaggedHere` and `multi`/);
  assert.match(list[0], /every `\/data` entity tag changes once/);
  assert.match(list[0], /the service reads the Console's partition list \(`maps:read`\)/);
  assert.match(list[0], /must also let through `<map>-<partition>` before a server runs two copies of a map/);
  assert.match(list[0], /No schema or stored data changes; one service restart\.$/);
});

test("0.3.5 notes: a patch release, so no 'Embedding contract:' line", () => {
  assert.doesNotMatch(section, /Embedding contract:/);
});

test("0.3.5 known issues: the sietch items (#213), the older items carried forward, 24 lines", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*On a map with two or more running sietches, the feed's live objects are shown on the default sietch only\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*Every copy of a map shares the same fixed places\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*That the Console's stream and its sietch list use the same partition numbers is believed, not checked\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*On a window about 900 to 1,300 px wide the sietch button crowds the map buttons\*\* \(#213\)/m);
  assert.match(issues, /^- \*\*One bad object in a feed snapshot can drop the whole snapshot[^\n]*\(#210\)/m);
  assert.match(issues, /^- \*\*A fallen ship has a state and nothing more\.\*\*[^\n]*"waiting" \(to crash\)/m);
  assert.match(issues, /^- \*\*On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows\*\* \(#201\)/m);
  assert.match(issues, /^- \*\*On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*The page has not been tried on a real phone or in a browser other than Chromium\.\*\*/m);
  assert.match(issues, /^- \*\*The layout check and the bottom bar check are not part of CI\*\* \(#204\)/m);
  assert.match(issues, /^- \*\*Sign-in is still off on the public map[^\n]*\(#179\)/m);
  assert.match(issues, /^- \*\*The Deep Desert layout is still set by hand\*\* \(#20\)/m);
  assert.equal(entries(issues).length, 24);
});

test("0.3.5 pull requests: the table has a real row for the pull request since v0.3.4 and the release pull request, and no other", () => {
  const table = part("Pull requests in this release");
  assert.match(table, /^\| PR \| What \|\n\| --- \| --- \|$/m);
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => l.split("|")[1].trim()), ["214", "216"]);
  assert.match(rows[0], /\(#213\)/);
  assert.match(rows[1], /Release 0\.3\.5[^\n]*\(#215\)/);
});

test("0.3.5 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.3.5.md")), false);
});

test("0.3.5 Discord text: plain, 20 to 1,500 characters, names the changes in player words and says what is still open", () => {
  const text = read("docs/discord/0.3.5.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /gives each running sietch its own map/);
  assert.match(text, /Sietch Tabr/);
  assert.match(text, /sietch button/);
  assert.match(text, /default sietch/);
  assert.match(text, /Still open:/);
  assert.match(text, /does not say which sietch an object comes from yet/);
  assert.match(text, /up to 10 minutes/);
  assert.match(text, /900 to 1,300 pixels/);
  assert.match(text, /not been tried on a real phone or in a browser other than Chromium/);
});

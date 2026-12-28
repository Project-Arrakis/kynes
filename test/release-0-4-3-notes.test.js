// The 0.4.3 release notes (#318). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.4.3]` section of CHANGELOG.md and docs/discord/0.4.3.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.4.3] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const upgrade = () => { const at = section.indexOf("**Upgrading from 0.4.2"); return section.slice(at, section.indexOf("\n", at)); };

test("0.4.3 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.4\.3\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.4.3 notes: Added, Changed, Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Added", "### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.4.3 notes: a patch release adds nothing to the embedding contract, so it carries no label line for it", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.4.3 notes: the upgrade entry says the restart, that no setting is needed and KYNES_FEED_SPLIT stays off, that the lists need a feed that serves pt (not deployed), which page file changed, who needs the 0.4.3 pin and the rollback", () => {
  const entry = upgrade();
  assert.ok(entry.length > 0, "the upgrade entry is there");
  for (const name of ["#273", "#312", "#316", "#314", "`KYNES_FEED_SPLIT` stays off unless you turn it on", "which is not deployed yet", "(`panels.js`; no other page file changed since 0.4.2)", "bump its pin to 0.4.3", "(1) needs the restart", "Escape stops the key there, so while the field has focus it no longer reaches the page's own Escape handlers"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes/);
});

test("0.4.3 notes: each item names its issue", () => {
  assert.match(section, /`KYNES_FEED_SPLIT` also splits the resource lists: each sietch shows its own ore, scrap and plants \(#273, part 2\)/);
  assert.match(section, /Enter in the "Name this filter" field saves the filter, Escape closes it \(#314\)/);
  assert.match(section, /Escape stops the key there: while the field has focus it no longer reaches the page's own Escape handlers/);
  assert.match(section, /every answer is byte for byte what it was \(pinned by the recorded-answers test\)/);
  assert.match(section, /wait only for a first load and ask the Console once \(#312\)/);
  assert.match(section, /The plain resource list is refreshed after a sietch's places refresh \(`KYNES_FEED_SPLIT`, #316\)/);
});

test("0.4.3 known issues: the resource lists are said not to have run against a real feed, and the default-sietch entry says the lists are split with the setting on", () => {
  const known = section.slice(section.indexOf("### Known issues"), section.indexOf("### Pull requests in this release"));
  assert.match(known, /have not been run against a real feed that serves `pt`\*\* \(#320, from #273\)/);
  assert.match(known, /with `KYNES_FEED_SPLIT` on and a feed that serves `pt`/);
  assert.match(known, /withdrawn now and then for a minute or more, and the cause is not known\*\* \(#310, diagnostics in #306\)/);
});

test("0.4.3 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  const numbers = rows.map((l) => Number(l.split("|")[1]));
  assert.deepEqual(numbers.slice(0, -1), [311, 313, 315, 317], "every pull request since v0.4.2, in order, the release pull request apart");
  assert.match(table, /\| \d+ \| Release 0\.4\.3: [^|]* \(#318\) \|/, "the release row cites its tracking issue");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.4.3 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.4.3.md")), false);
});

test("0.4.3 Discord text: plain, 20 to 1,500 characters, no link and no bold; it says Enter saves and Escape closes, that the sietch lists are off by default, and that pinned embeds need the pin", () => {
  const text = read("docs/discord/0.4.3.md").trim();
  assert.match(text, /pressing Enter in the name field now saves the filter, and Escape closes the field/);
  assert.match(text, /it is off by default/);
  assert.match(text, /bump the pin/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

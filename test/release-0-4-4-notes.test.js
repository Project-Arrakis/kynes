// The 0.4.4 release notes (#341). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.4.4]` section of CHANGELOG.md and docs/discord/0.4.4.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.4.4] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const upgrade = () => { const at = section.indexOf("**Upgrading from 0.4.3"); return section.slice(at, section.indexOf("\n", at)); };

test("0.4.4 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.4\.4\] - 2026-12-\d\d\n\n### Changed\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.4.4 notes: Changed, Fixed, Known issues and the pull request table, in that order", () => {
  assert.deepEqual(section.split("\n").filter((l) => /^### /.test(l)), ["### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.4.4 notes: a patch release adds nothing to the embedding contract, so it carries no label line for it", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.4.4 notes: the upgrade entry says the restart, what a two-copy map loses and how to get it back, the hand-set layout, the page files, the pin and the rollback", () => {
  const entry = upgrade();
  assert.ok(entry.length > 0, "the upgrade entry is there");
  for (const name of ["remove that line before the restart", "`KYNES_DD_LAYOUT`", "`MENTAT_MAP_DD_LAYOUT`", "loses the feed's live layers on every copy until the feed tags them", "the feed's own partition switches on first and `KYNES_FEED_SPLIT=1` last", "`panels.js`, `sietch.js` and `store.js`", "bump its pin to 0.4.4", "#335", "#338"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes/);
});

test("0.4.4 notes: each item names its issue, and the layout fix says it has not been checked live", () => {
  assert.match(section, /A map with two or more copies lists only its own \(#335, PR 336\)/);
  assert.match(section, /The Deep Desert layout is read from the Console \(#338, PR 339\)/);
  assert.match(section, /Not checked against a live Console since the fix/);
  assert.match(section, /A map with one copy is unchanged/);
});

test("0.4.4 known issues: what the copy lists can still get wrong, the quiet copy, own bases and the layout not tried live", () => {
  const known = section.slice(section.indexOf("### Known issues"), section.indexOf("### Pull requests in this release"));
  assert.match(known, /What the copy lists can still get wrong\*\* \(#340\)/);
  assert.match(known, /A quiet copy can read as unavailable\*\* \(#340\)/);
  assert.match(known, /own bases and vehicles also show on every copy, though a base belongs to one \(#337\)/);
  assert.match(known, /has not been tried live since the fix\*\* \(#20, #338\)/);
});

test("0.4.4 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  assert.deepEqual(rows.map((l) => Number(l.split("|")[1])).slice(0, -1), [336, 339], "every pull request since v0.4.3, in order, the release pull request apart");
  assert.match(table, /\| \d+ \| Release 0\.4\.4: [^|]* \(#341\) \|/, "the release row cites its tracking issue");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.4.4 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.4.4.md")), false);
});

test("0.4.4 Discord text: plain, 20 to 1,500 characters, no link and no bold; it says each copy shows only its own, what is hidden and that pinned embeds need the pin", () => {
  const text = read("docs/discord/0.4.4.md").trim();
  assert.match(text, /each one now shows only its own live marks/);
  assert.match(text, /hidden on all of them/);
  assert.match(text, /bump the pin/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

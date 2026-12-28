// The 0.4.2 release notes (#309). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.4.2]` section of CHANGELOG.md and docs/discord/0.4.2.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json):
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
const from = log.indexOf("## [0.4.2] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));

test("0.4.2 notes: the section is there, starts with its first ### heading and has no TL;DR", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.4\.2\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.4.2 notes: Added, Changed, Fixed, Known issues and the pull request table, in that order", () => {
  const heads = section.split("\n").filter((l) => /^### /.test(l));
  assert.deepEqual(heads, ["### Added", "### Changed", "### Fixed", "### Known issues", "### Pull requests in this release"]);
});

test("0.4.2 notes: a patch release adds nothing to the embedding contract, so it carries no label line for it", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.4.2 notes: the upgrade entry says plainly that the Saved filters area was empty since 0.1.0, what needs a restart, who needs the new pin and the rollback", () => {
  const at = section.indexOf("**Upgrading from 0.4.1");
  assert.ok(at > 0, "the upgrade entry is there");
  const entry = section.slice(at, section.indexOf("\n", at));
  for (const name of ["The Saved filters area was empty in every release since 0.1.0 and now works", "#304", "#302", "#124", "#303", "#306", "#298", "bump its pin to 0.4.2", "(3) needs the restart"]) assert.ok(entry.includes(name), name);
  assert.match(entry, /There is no schema, stored-format or key change and no setting is required/);
  assert.match(entry, /Rollback is the previous release: nothing stored changes/);
});

test("0.4.2 notes: touch and screen readers are claimed as reachable, never as tried; kinds.js is not named as changed", () => {
  const entry = section.slice(section.indexOf("**Upgrading from 0.4.1"), section.indexOf("\n", section.indexOf("**Upgrading from 0.4.1")));
  const info = section.slice(section.indexOf("**Info buttons on the option rows"), section.indexOf("\n", section.indexOf("**Info buttons on the option rows")));
  for (const text of [entry, info]) {
    assert.match(text, /is also reachable by touch \(not tried on a real phone or with a screen reader\)/);
    assert.doesNotMatch(text, /also works by touch|now also for touch and screen readers/);
  }
  assert.doesNotMatch(entry, /kinds\.js/, "kinds.js did not change since 0.4.1");
  for (const file of ["panels.js", "filters.js", "cluster.js", "render.js", "map.css"]) assert.ok(entry.includes(file), file);
});

test("0.4.2 notes: each item names its issue", () => {
  assert.match(section, /Large caves are drawn larger \(#124\)/);
  assert.match(section, /Also use on\.\.\. for a saved filter \(#302\)/);
  assert.match(section, /Info buttons on the option rows \(#303\)/);
  assert.match(section, /The Saved filters area was empty \(#304\)/);
  assert.match(section, /The feed snapshot expiry says why, and a late tick skips it once \(#306\)/);
  assert.match(section, /`map\.feed\.snapshot_threw`/);
  assert.match(section, /`map\.feed\.late_tick`/);
  assert.match(section, /The Semgrep job no longer passes an empty or partial scan, keeps no checkout token and sends no metrics \(#298/);
});

test("0.4.2 known issues: the unexplained expiries are listed, and the notes never claim a cause", () => {
  const known = section.slice(section.indexOf("### Known issues"), section.indexOf("### Pull requests in this release"));
  assert.match(known, /withdrawn now and then for a minute or more, and the cause is not known\*\* \(#310, diagnostics in #306\)/);
  assert.match(known, /33 times in 12 hours with one disconnect/);
});

test("0.4.2 pull requests: each row is short, and the release pull request is listed last", () => {
  const table = section.slice(section.indexOf("### Pull requests in this release"));
  const rows = table.split("\n").filter((l) => /^\| \d+ \|/.test(l));
  const numbers = rows.map((l) => Number(l.split("|")[1]));
  assert.deepEqual(numbers.slice(0, -1), [301, 300, 305, 307], "every pull request since v0.4.1, in order, the release pull request apart");
  assert.match(table, /\| 308 \| Release 0\.4\.2: [^|]* \(#309\) \|/, "the release row cites its tracking issue");
  assert.equal(numbers[numbers.length - 1], 308, "the release pull request is the last row");
  for (const r of rows) assert.ok(r.split("|")[2].trim().length <= 160, r);
});

test("0.4.2 notes: no private tool is named in the notes or the Discord text (the same words the release check refuses)", () => {
  assert.equal(namesPrivateTool(section), false);
  assert.equal(namesPrivateTool(read("docs/discord/0.4.2.md")), false);
});

test("0.4.2 Discord text: plain, 20 to 1,500 characters, no link and no bold; it says the Saved filters were empty before, that large caves need cave sizes in the places file, claims nothing about phones, and that pinned embeds need the new pin", () => {
  const text = read("docs/discord/0.4.2.md").trim();
  assert.match(text, /Saved filters section of the left panel was empty in every earlier version/);
  assert.match(text, /bump the pin/);
  assert.match(text, /[Ww]here the server's places file carries cave sizes/);
  assert.match(text, /is also reachable by touch \(not tried on a real phone or with a screen reader\)/);
  assert.doesNotMatch(text, /on a phone\b/);
  assert.ok(text.length >= 20 && text.length <= 1500, `${text.length} characters`);
  assert.doesNotMatch(text, /https?:\/\/|www\.|\*\*|\]\(/);
});

// The 0.3.0 release notes (#171): the notes are the formal record, so each test keeps one thing about them honest: a removal is listed as a removal, no
// "Embedding contract:" line is claimed (no id, class or custom property of the page changed), the limits of what the map says about worms, ships and
// fields appear in the notes' own words, and the Discord text and the known issues match the notes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.3.0] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.3.0 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};

test("0.3.0 notes: the section is there, with an empty Unreleased above it, and starts with its first ### heading", () => {
  assert.ok(from > 0);
  assert.match(log.slice(0, from), /## Unreleased\n\n$/, "Unreleased is empty and right above");
  assert.match(section, /^## \[0\.3\.0\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.0 notes: the feed's ship state waiting and the end time of a bloom are listed under Removed, not Added or Changed", () => {
  const removed = part("Removed");
  assert.match(removed, /`waiting`/);
  assert.match(removed, /`e`[^\n]*`bloom`/);
  for (const name of ["Added", "Changed", "Fixed"]) assert.doesNotMatch(part(name), /state `waiting`/, `not under ${name}`);
});

test("0.3.0 notes: the dossier's 'Expires in' line is listed under Removed > Map", () => {
  const removed = part("Removed");
  const map = removed.slice(removed.indexOf("#### Map"), removed.indexOf("#### Service"));
  assert.match(map, /Expires in/);
});

test("0.3.0 notes: no 'Embedding contract:' line, because no id, class or custom property of the page changed (a minor release would be needed if one had)", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.3.0 notes: the limits of what the live map says are in the notes and nothing the map must never say is claimed", () => {
  const added = part("Added");
  assert.match(added, /roam/);
  assert.match(added, /storm-spawn/);
  assert.match(added, /Nothing about why a worm acts or where it goes is ever shown/);
  assert.match(added, /no time|never[^.]*time|without a time/i, "no guessed time");
  // words that would describe a worm's target or a chase, or put a player on the map
  assert.doesNotMatch(section, /\b(chases?|chasing|enraged|targets?)\b|player position|where the player/i);
});

test("0.3.0 known issues: the notes copy the living list for the live data", () => {
  const known = read("docs/KNOWN-ISSUES.md");
  assert.match(known, /As of 2026-12-2\d \(version 0\.3\.0\)/);
  const issues = part("Known issues");
  for (const head of ["The live data depends on the feed reader", "The next sandstorm is an estimate", "The Deep Desert layout is still set by hand", "A spice field's eruption time is shown only when the feed measured it"]) {
    assert.ok(issues.includes(head), `the notes carry: ${head}`);
    assert.ok(known.includes(head), `KNOWN-ISSUES.md carries: ${head}`);
  }
});

test("0.3.0 Discord text: plain, 20 to 1,500 characters, says the live data is off until the feed sends it and that no time is guessed", () => {
  const text = read("docs/discord/0.3.0.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /until the feed sends it/);
  assert.match(text, /guessed time/);
});

test("0.3.0: the version is the same in package.json, package-lock.json and the README", () => {
  assert.equal(JSON.parse(read("package.json")).version, "0.3.0");
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(lock.version, "0.3.0");
  assert.equal(lock.packages[""].version, "0.3.0");
  assert.match(read("README.md"), /Version 0\.3\.0\./);
});

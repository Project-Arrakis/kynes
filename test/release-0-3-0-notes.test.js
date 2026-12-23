// The 0.3.0 release notes (#171). The notes are the formal record of a release and are FROZEN once it is cut, so this file reads only the frozen text:
// the `## [0.3.0]` section of CHANGELOG.md and docs/discord/0.3.0.md. It never reads a living file (KNOWN-ISSUES.md, the README, package.json, the
// Unreleased heading): those move on, and the version fields are checked at tag time by scripts/release-check.js. The notes are worded so they stay
// true whenever the feed side is switched on: nothing in them is a snapshot of one day.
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
const area = (text, name) => {
  const at = text.indexOf(`#### ${name}`);
  assert.ok(at >= 0, `an '#### ${name}' heading`);
  const next = text.indexOf("\n#### ", at + 1);
  return text.slice(at, next < 0 ? undefined : next);
};

test("0.3.0 notes: the section is there and starts with its first ### heading", () => {
  assert.ok(from > 0);
  assert.match(section, /^## \[0\.3\.0\] - 2026-12-\d\d\n\n### Added\n/);
  assert.doesNotMatch(section, /TL;DR/i);
});

test("0.3.0 notes: every player-visible removal is listed under Removed (the 'Expires in' line, the waiting-ship words, the bloom end time, the waiting state), and none is hidden under Added or Changed", () => {
  const map = area(part("Removed"), "Map");
  assert.match(map, /Expires in/);
  assert.match(map, /Waiting for a traveller to come near/);
  assert.match(map, /end time/i);
  const service = area(part("Removed"), "Service");
  assert.match(service, /`waiting`/);
  assert.match(service, /`e`[^\n]*`bloom`/);
  for (const name of ["Added", "Changed"]) assert.doesNotMatch(part(name), /Expires in|state `waiting`|Waiting for a traveller/, `not under ${name}`);
});

test("0.3.0 notes: the 'about' wording of a bubbling field's eruption time is a change of existing wording and is listed under Changed", () => {
  assert.match(area(part("Changed"), "Map"), /eruption time[^\n]*about/i);
});

test("0.3.0 notes: the sandstorm words say 'about' only for the first phase", () => {
  const added = part("Added");
  assert.match(added, /"about 45 to 55 min"/);
  assert.match(added, /"within \d+ min"/);
  assert.match(added, /"due now"/);
  assert.match(added, /only the first[^.]*"about"|"about" is only|only the first phase/i, "the notes say that only the first phase has 'about'");
});

test("0.3.0 notes: the defaults of the two feed settings are the final lists, and the roaming worm's shape in the stream is stated", () => {
  const service = area(part("Added"), "Service");
  assert.doesNotMatch(section, /`field,ship,worm,storm-spawn`/, "the half-way default is not quoted anywhere");
  assert.match(service, /`KYNES_FEED_KINDS`[^\n]*`field,ship,worm,storm-spawn,roam`/);
  assert.match(service, /id `r:<id>`/);
  assert.match(service, /`moving` or `still`/);
});

test("0.3.0 notes: the limits of what the live map says are in the notes' own words, and nothing the map must never say is claimed", () => {
  const added = part("Added");
  assert.match(added, /Nothing about why a worm acts or where it goes is ever shown/);
  assert.match(added, /no time|never[^.]*time|without a time/i, "no guessed time");
  assert.doesNotMatch(section, /\b(chases?|chasing|enraged|targets?)\b|player position|where the player/i);
});

test("0.3.0 notes: no 'Embedding contract:' line, because no id, class or custom property of the page changed (a minor release would be needed if one had)", () => {
  assert.doesNotMatch(section, /^- \*\*Embedding contract:\*\*/m);
});

test("0.3.0 known issues: the first one says each live source shows only where the feed has it switched on, and no sentence is a snapshot of one day", () => {
  const issues = part("Known issues");
  assert.match(issues, /^- \*\*Each live source shows only on a server whose feed has the matching source switched on\./m);
  // the notes stay true whenever the feed side is deployed: nothing says what has or has not run, or what is so "today"
  assert.doesNotMatch(section, /stand-in|nothing here has run|\btoday\b|\bfor now\b|\bas of \d|not (?:fallen|run) yet/i);
});

test("0.3.0 Discord text: plain, 20 to 1,500 characters, says in player words that the live items show only on a server whose feed has them switched on and points to the first known issue, and that no time is guessed", () => {
  const text = read("docs/discord/0.3.0.md").trim();
  assert.ok(text.length >= 20 && text.length <= 1500, `length ${text.length}`);
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./);
  assert.match(text, /only on a server whose feed has/i);
  assert.match(text, /first known issue/i);
  assert.match(text, /guessed time/);
});

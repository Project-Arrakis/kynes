// The 0.2.0 release notes (#157): an independent review of the draft release found places where the notes said something the code or the rules do not
// bear out. Each test below failed on that draft and now keeps the notes honest: a removal is listed as a removal, a link resolves from the file it is in,
// the "Embedding contract:" lines name exactly the ids, classes and custom properties that changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const log = read("CHANGELOG.md");
const from = log.indexOf("## [0.2.0] - ");
const section = log.slice(from, log.indexOf("\n## [", from + 1));
const part = (name) => {
  const at = section.indexOf(`\n### ${name}\n`);
  assert.ok(at >= 0, `the 0.2.0 notes have a '### ${name}' section`);
  const next = section.indexOf("\n### ", at + 1);
  return section.slice(at, next < 0 ? undefined : next);
};

test("0.2.0 notes: the timeline (LIVE button, replay button, scrubber, key L) is listed under Removed, not under Changed", () => {
  const changed = part("Changed");
  const removed = part("Removed");
  assert.doesNotMatch(changed, /replay scrubber|LIVE button/, "a removal is never listed under Changed (docs/RELEASING.md)");
  assert.match(removed, /LIVE button/);
  assert.match(removed, /replay button/);
  assert.match(removed, /replay scrubber/);
  assert.match(removed, /key L|L key/);
  const map = removed.slice(removed.indexOf("#### Map"));
  assert.match(map, /timeline/i, "under Removed > Map");
  assert.match(part("Changed"), /bottom of the map follows the reference map \(#135\)/, "the bottom-bar change itself stays under Changed");
});

test("0.2.0 Discord text: says in one plain sentence that the replay and the timeline are gone", () => {
  const text = read("docs/discord/0.2.0.md");
  assert.match(text, /replay/i);
  assert.match(text, /timeline/i);
  assert.ok(text.trim().length >= 20 && text.trim().length <= 1500, "still 20 to 1,500 characters");
  assert.doesNotMatch(text, /\*\*|\]\(|https?:|www\./, "plain text: no bold, links or addresses");
});

test("0.2.0 notes: a relative link in the root changelog names its folder (it resolves from the repository root)", () => {
  // Only the frozen section is read, and no file of the living tree: a bare `map.md` would be a dead link beside the root CHANGELOG.md.
  const bare = [];
  for (const m of section.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1].split("#")[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    if (!target.includes("/")) bare.push(m[1]);
  }
  assert.deepEqual(bare, [], "a relative link from CHANGELOG.md must name its folder, such as docs/map.md");
  assert.doesNotMatch(section, /\]\(map\.md\)/);
});

// The ids, classes and custom properties of the map page that changed between v0.1.4 and 0.2.0, read from index.html and map.css of both (a frozen list: the live page is not read). A name that
// is not on this list is not part of the change; a name on it is in the two labelled lines, under the right heading.
const REMOVED = {
  ids: ["wind", "chron", "chron-body", "chron-empty", "chron-latest", "chron-list", "chron-toggle", "compass", "future", "hud", "live-btn", "play-btn", "readout", "scale-bar", "scale-label", "scrub", "scrub-from", "scrub-marks", "scrub-now"],
  classes: ["chev", "fresh", "north", "on", "pt", "chron", "chron-body", "chron-head", "chron-latest", "chron-list", "chron-title", "collapsed", "compass", "dock-time", "future", "hud", "hud-main", "live", "readout", "scale", "scrub", "scrub-marks", "scrub-ticks", "zoomctl"],
  bodyClasses: ["replaying", "sheet-chron"],
};
const ADDED = {
  ids: ["cursor", "maptools", "presc-body", "presc-empty", "presc-list", "presc-more", "prescience", "sector-read", "strip", "zoom-read"],
  classes: ["go", "grp-note", "maptools", "pleft", "pname", "pplace", "presc", "presc-body", "presc-go", "presc-head", "presc-list", "presc-sub", "scale-bar", "scale-label", "sg", "sg-cur", "sk", "strip"],
  bodyClasses: ["sheet-presc"],
  properties: ["--strip-h", "--tool", "--tools-h"],
};

// The labelled lines of the 0.2.0 notes, split into the "removed", "new" and "changed" parts, each into (kind, names) pairs read in the order written.
function labelled() {
  const lines = section.split("\n").filter((l) => l.startsWith("- **Embedding contract:**"));
  assert.ok(lines.length >= 2, "the notes carry the labelled lines");
  const found = { removed: [], added: [] };
  for (const line of lines) {
    let side = null;
    let kind = null;
    for (const m of line.matchAll(/(removed:|\bnew:|\bchanged:|\bids?\b|\bclasses\b|\bclass\b|custom propert(?:y|ies)|\bbody class(?:es)?\b|\b(?:key|route|event|setting)\b|`[^`]+`)/g)) {
      const t = m[1];
      if (t === "removed:") { side = "removed"; kind = null; continue; }
      if (t === "new:") { side = "added"; kind = null; continue; }
      if (t === "changed:") { side = null; kind = null; continue; }
      if (/^custom propert/.test(t)) { kind = "properties"; continue; }
      if (/^body class/.test(t)) { kind = "bodyClasses"; continue; }
      if (/^ids?$/.test(t)) { kind = "ids"; continue; }
      if (/^class(es)?$/.test(t)) { kind = "classes"; continue; }
      if (/^(key|route|event|setting)$/.test(t)) { kind = "other"; continue; }
      const name = t.slice(1, -1);
      if (side && kind && /^(--)?[A-Za-z][\w-]*$/.test(name)) found[side].push([kind, name]);
    }
  }
  return found;
}
const names = (pairs, kind) => pairs.filter(([k]) => k === kind).map(([, n]) => n);

test("0.2.0 embedding contract lines: every id, class and property that changed is named, under the right heading, and nothing else", () => {
  const { removed, added } = labelled();
  for (const kind of ["ids", "classes", "bodyClasses"]) {
    for (const n of REMOVED[kind]) assert.ok(names(removed, kind).includes(n), `removed ${kind}: '${n}' is not named in the notes`);
    for (const n of names(removed, kind)) assert.ok(REMOVED[kind].includes(n), `removed ${kind}: '${n}' is named but did not change`);
  }
  for (const kind of ["ids", "classes", "bodyClasses", "properties"]) {
    for (const n of ADDED[kind]) assert.ok(names(added, kind).includes(n), `new ${kind}: '${n}' is not named in the notes`);
    for (const n of names(added, kind)) assert.ok(ADDED[kind].includes(n), `new ${kind}: '${n}' is named as new but did not change (the id 'scale' was already there in 0.1.4)`);
  }
});

test("0.2.0 notes: the issue numbers of PR 147 and PR 151 are right, and the checklist has its issue", () => {
  const row = (n) => section.split("\n").find((l) => l.startsWith(`| ${n} |`));
  assert.match(row(147), /#146/, "PR 147 closes #146");
  assert.match(row(151), /#149/);
  const presc = section.split("\n").find((l) => l.startsWith("- **Prescience, "));
  assert.match(presc, /#127/);
  assert.match(presc, /#149/, "PR 151 closes #149");
  const checklist = section.split("\n").find((l) => l.startsWith("- **A checklist for an operator"));
  assert.match(checklist, /#146/);
});

test("0.2.0 embedding contract lines: they say, from the frozen text only, which new names the embedding page did not list", () => {
  const lines = section.split("\n").filter((l) => l.startsWith("- **Embedding contract:**")).join("\n");
  const at = lines.indexOf("not listed in `docs/embedding.md`");
  assert.ok(at >= 0, "the line says which new names docs/embedding.md does not list");
  const sentence = lines.slice(at, lines.indexOf(". ", at)); // from "not listed in docs/embedding.md" to the end of that sentence, so a name taken out of it fails
  assert.ok(sentence.length > 100 && !sentence.includes("new:"), "the slice is the one sentence, not the \"new:\" list");
  for (const n of ["--strip-h", "--tool", "--tools-h", "maptools", "strip", "sg", "sk", "scale-bar", "scale-label"]) assert.ok(sentence.includes(`\`${n}\``), `the sentence names ${n}`);
  assert.doesNotMatch(lines, /lists only/, "the old sentence ('lists only #maptools ...') was false");
  assert.match(lines, /no listed name yet/, "it repeats what the page says of the bottom classes");
});

test("0.2.0 notes: every removal a user or an embedder sees is also under Removed", () => {
  const removed = part("Removed");
  assert.match(removed, /overlay/i, "the bottom-right overlay of the earlier map");
  assert.match(removed, /block lines/i, "the heavier block lines of the grid");
  assert.match(removed, /Embedding contract/, "the page ids and classes named in the labelled lines");
  assert.match(removed, /For a site that embeds the map/);
});

test("0.2.0 notes: wording that the review asked for", () => {
  const all = section + "\n" + read("docs/discord/0.2.0.md");
  assert.doesNotMatch(all, /operator decision of 2026-12-21/, "no internal decision date in the public notes");
  assert.doesNotMatch(all, /under 760 px/, "'760 px or narrower': the bar changes at 760 px");
  assert.match(all, /760 px or narrower/);
  assert.doesNotMatch(read("docs/discord/0.2.0.md"), /from the same site/, "frame-ancestors 'self' means the same origin, the same address");
  assert.match(read("docs/discord/0.2.0.md"), /same address/);
  const frame = section.split("\n").find((l) => l.includes("`KYNES_FRAME_SELF=1`"));
  assert.doesNotMatch(frame, /shown in a frame of the same site/, "say same origin, the same address");
  assert.match(frame, /same origin/);
  const prefix = section.split("\n").find((l) => l.startsWith("- A new optional setting, `KYNES_BASE_PATH`"));
  assert.doesNotMatch(prefix, /signed out once \(the cookie names and path change\)/);
  assert.match(prefix, /https/, "the cookie name changes only over https");
  assert.match(prefix, /plain http/, "over plain http the old cookie stays until it expires");
});

test("0.2.0 notes: the Prescience row line (159) claims only what holds, and its table row repeats its words", () => {
  const line = part("Fixed").split("\n").find((l) => l.includes("(#159)"));
  assert.ok(line, "a Fixed line for #159");
  // The name keeps `overflow-wrap: break-word`, so at a large text size on a narrow phone it may wrap to a second line: the notes must not promise one line.
  assert.doesNotMatch(line, /on one line|one line/i, "no promise of one line");
  const lead = /^- \*\*(.+?)\*\*/.exec(line)?.[1] ?? "";
  assert.match(lead, /beside its place and time/);
  assert.match(lead, /not squeezed into a narrow column/);
  const title = lead.replace(/\.$/, "");
  const row = section.split("\n").find((l) => /^\| 160 \|/.test(l));
  assert.ok(row, "the table has the row of pull request 160");
  assert.ok(row.includes(title), `the table row says the same as the Fixed line: ${title}`);
});

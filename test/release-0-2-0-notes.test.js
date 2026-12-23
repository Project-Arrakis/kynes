// The 0.2.0 release notes (#157): an independent review of the draft release found places where the notes said something the code or the rules do not
// bear out. Each test below failed on that draft and now keeps the notes honest: a removal is listed as a removal, a link resolves from the file it is in,
// the two Known issues lists are the same list, the "Embedding contract:" lines name exactly the ids, classes and custom properties that changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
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

test("0.2.0 notes: a link in the root changelog resolves from the repository root", () => {
  const dead = [];
  for (const m of section.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1].split("#")[0];
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    if (!existsSync(join(root, target))) dead.push(m[1]);
  }
  assert.deepEqual(dead, [], "a relative link from CHANGELOG.md must name a file from the root, such as docs/map.md");
  assert.doesNotMatch(section, /\]\(map\.md\)/);
});

test("Known issues: the changelog list and docs/KNOWN-ISSUES.md are the same list, item by item", () => {
  const items = (text) => text.split("\n").filter((l) => l.startsWith("- **")).map((l) => l.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim());
  const a = items(part("Known issues").split("\n### Pull requests")[0]);
  const b = items(read("docs/KNOWN-ISSUES.md"));
  assert.ok(a.length >= 5);
  assert.deepEqual(a, b);
});

// The ids, classes and custom properties of the map page that changed between v0.1.4 and 0.2.0, read from index.html and map.css of both. A name that
// is not on this list is not part of the change; a name on it is in the two labelled lines, under the right heading.
const REMOVED = {
  ids: ["chron", "chron-body", "chron-empty", "chron-latest", "chron-list", "chron-toggle", "compass", "future", "hud", "live-btn", "play-btn", "readout", "scale-bar", "scale-label", "scrub", "scrub-from", "scrub-marks", "scrub-now"],
  classes: ["chev", "chron", "chron-body", "chron-head", "chron-latest", "chron-list", "chron-title", "collapsed", "compass", "dock-time", "future", "hud", "hud-main", "live", "readout", "scale", "scrub", "scrub-marks", "scrub-ticks", "zoomctl"],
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

test("0.2.0 embedding contract lines: what they call removed is gone from the page and what they call new is there", () => {
  const html = read("src/map/web/index.html");
  const css = read("src/map/web/map.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const js = ["main.js", "render.js", "store.js", "dock.js"].map((f) => (existsSync(join(root, "src/map/web/js", f)) ? read(`src/map/web/js/${f}`) : "")).join("\n");
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const classes = new Set([...html.matchAll(/\bclass="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
  const cssClasses = new Set([...css.replace(/\{[^}]*\}/g, "{}").matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]));
  const props = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const n of REMOVED.ids) assert.ok(!ids.has(n), `id '${n}' is still in index.html`);
  // `live` was the class of the LIVE button; the status pill still carries `.pill.live`, so only index.html must be free of it.
  for (const n of REMOVED.classes) assert.ok(!classes.has(n) && (n === "live" || !cssClasses.has(n)), `class '${n}' is still in the page or the style sheet`);
  for (const n of ADDED.ids) assert.ok(ids.has(n), `id '${n}' is not in index.html`);
  for (const n of ADDED.classes) assert.ok(classes.has(n) || cssClasses.has(n), `class '${n}' is in neither index.html nor map.css`);
  for (const n of ADDED.properties) assert.ok(props.has(n), `custom property '${n}' is not defined in map.css`);
  assert.ok(ids.has("scale"), "the id 'scale' was in 0.1.4 and still is: it is not a new item");
  assert.ok(/sheet-presc/.test(js) || /sheet-presc/.test(css), "the body class sheet-presc is set by the script or styled");
});

test("0.2.0 embedding contract lines: they say which new items docs/embedding.md does not list yet", () => {
  const doc = read("docs/embedding.md");
  const lines = section.split("\n").filter((l) => l.startsWith("- **Embedding contract:**")).join("\n");
  const unlisted = ["--strip-h", "--tool", "--tools-h", "maptools", "sg", "sk"].filter((n) => !doc.includes(`\`${n}\``) && !doc.includes(`\`.${n}\``) && !doc.includes(`\`#${n}\``));
  if (unlisted.length) assert.match(lines, /not (yet )?listed in `?docs\/embedding\.md`?/, `docs/embedding.md does not list ${unlisted.join(", ")}: the line must say so`);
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

test("0.2.0 notes: wording that the review asked for", () => {
  const all = section + "\n" + read("docs/discord/0.2.0.md") + "\n" + read("docs/KNOWN-ISSUES.md");
  assert.doesNotMatch(all, /operator decision of 2026-12-21/, "no internal decision date in the public notes");
  assert.doesNotMatch(all, /under 760 px/, "'760 px or narrower': the bar changes at 760 px");
  assert.match(all, /760 px or narrower/);
  assert.doesNotMatch(read("docs/discord/0.2.0.md"), /from the same site/, "frame-ancestors 'self' means the same origin, the same address");
  assert.match(read("docs/discord/0.2.0.md"), /same address/);
  const prefix = section.split("\n").find((l) => l.startsWith("- A new optional setting, `KYNES_BASE_PATH`"));
  assert.doesNotMatch(prefix, /signed out once \(the cookie names and path change\)/);
  assert.match(prefix, /https/, "the cookie name changes only over https");
  assert.match(prefix, /plain http/, "over plain http the old cookie stays until it expires");
});

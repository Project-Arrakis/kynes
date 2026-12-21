#!/usr/bin/env node
// The release checks of the organization's release requirement (Requirement 34), for this repository. Standard library only; it reads git and files and changes nothing.
//
//   node scripts/release-check.js check --tag vX.Y.Z[-stage.N] [--ref REF] [--pre-tag] [--default-branch origin/main]
//   node scripts/release-check.js notes --tag vX.Y.Z[-stage.N] [--ref REF]
//   node scripts/release-check.js checks --json FILE [--ignore NAME ...] [--require NAME ...]
//   node scripts/release-check.js rc-for --tag vX.Y.Z [--ref REF]
//   node scripts/release-check.js discord --tag vX.Y.Z[-stage.N] [--ref REF]
//
// `check` is the tag check (run in the release workflow, with the tag) and the pre-tag check (run by the maintainer on the commit before
// the tag exists: `--pre-tag`). The manifest holds the target version and never the stage, so the tag's vX.Y.Z is compared with
// package.json and with package-lock.json (both of its version fields) at the commit, and with the `## [X.Y.Z] - date` section of
// CHANGELOG.md at the commit. The commit must be on the default branch. With a tag that exists (no --pre-tag) the tag must be an annotated
// tag that points at that commit. A FINAL tag must point at the same commit as an existing -rc.N tag of the same X.Y.Z (final = the
// commit of the accepted candidate; it never rebuilds).
// `notes` prints the release notes: the changelog section, with a first line that says which candidate it is.
// `checks` reads the check runs of a commit (the output of `gh api repos/OWNER/REPO/commits/SHA/check-runs --paginate`) and fails unless every
// run, apart from the ignored names, finished and succeeded (skipped and neutral are fine) and every required name is there.
// `rc-for` prints the newest -rc.N tag of the same X.Y.Z that points at the commit (exit 1 when there is none).
// `discord` prints the Discord text of a release: the file docs/discord/X.Y.Z.md at the commit (the short text of the post; the release page is the full record).
// From 0.1.3 the changelog section is the formal record of the release (issue 109), and `check` also fails when: the section has a TL;DR (that is for Discord
// only) or any text before its first ### heading; it has no Added, Changed, Fixed or Removed section, no Known issues section or no table of every pull request;
// docs/discord/X.Y.Z.md is missing, under 20 or over 1,500 characters or not plain text; or a pull request merged since the previous final tag (the number in a
// squash commit's `(#N)`) is missing from the table. The release pull request itself ("Release X.Y.Z: ...") is not listed; a commit without a pull request
// number must carry its 7-character id in the table. With no earlier final tag, or in a shallow clone, the check fails and says to fetch the tags (it is never skipped in silence).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { contractItems, removedItems } from './embedding-contract.js';

const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.([1-9]\d*))?$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const OK_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);
const STAGE_NAMES = { alpha: 'Alpha', beta: 'Beta', rc: 'Release candidate' };

// {core, stage, number} for a tag like v0.1.0-rc.2; stage and number are null for a final. null when the shape is wrong.
export function parseTag(tag) {
  const m = TAG.exec(tag || '');
  if (!m) return null;
  return { core: `${m[1]}.${m[2]}.${m[3]}`, stage: m[4] || null, number: m[5] ? Number(m[5]) : null };
}

export function git(repo, ...args) {
  const done = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  return { code: done.status === null ? 1 : done.status, out: (done.stdout || '').trim(), err: (done.stderr || '').trim() };
}

export function commitOf(repo, ref) {
  const r = git(repo, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  return r.code === 0 ? r.out : null;
}

// The lines under `## [core] - date`, up to the next `## ` heading, or null when there is no such dated section.
export function changelogSection(text, core) {
  const lines = text.split(/\r?\n/);
  const prefix = `## [${core}] - `;
  const start = lines.findIndex((l) => l.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}\s*$/.test(l.slice(prefix.length)));
  if (start < 0) return null;
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    body.push(line);
  }
  return body.join('\n').replace(/^\n+|\n+$/g, '');
}

// {tag: commit} for every vCORE-rc.N tag
export function rcTags(repo, core) {
  const found = {};
  for (const name of git(repo, 'tag', '--list', `v${core}-rc.*`).out.split('\n').filter(Boolean)) {
    const p = parseTag(name);
    if (p && p.core === core && p.stage === 'rc' && git(repo, 'cat-file', '-t', `refs/tags/${name}`).out === 'tag') {
      const sha = commitOf(repo, `refs/tags/${name}`);
      if (sha) found[name] = sha;
    }
  }
  return found;
}

function jsonAt(repo, sha, path) {
  const r = git(repo, 'show', `${sha}:${path}`);
  if (r.code !== 0) return { missing: true };
  try { return { value: JSON.parse(r.out) }; } catch { return { bad: true }; }
}

// The notes are patch notes from this version on (issue 109); the older releases keep the format they went out in.
const PATCH_NOTES_FROM = [0, 1, 3];
const DISCORD_MAX = 1500; // characters; a Discord post takes 2,000 and carries a title and the link too
const DISCORD_MIN = 20;
const AREAS = /^### (Added|Changed|Fixed|Removed)\b/m;
// The only ### sections of the notes, in this order (each at most once); the page has nothing else, so no introduction can hide under a heading of its own.
const SECTIONS = ['Added', 'Changed', 'Fixed', 'Removed', 'Known issues', 'Pull requests in this release'];
// A TL;DR is a label: at the start of a line or heading, after a list mark or bold marks. A sentence that talks about the rule is not one.
const TLDR_LABEL = /^[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+|>[ \t]*|\d+[.)][ \t]+)?(?:\*\*|__|\*|_)?[ \t]*TL;?DR\b/im;

const coreParts = (core) => core.split('.').map(Number);
const compareCore = (a, b) => { const x = coreParts(a); const y = coreParts(b); for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
export const patchNotesRequired = (core) => compareCore(core, PATCH_NOTES_FROM.join('.')) >= 0;

// The embedding contract (docs/embedding.md, #136): a listed item changes only in a minor release, never in a patch release. A change is anything the notes name with the label
// "Embedding contract" (bold, or at the start of a line, in any case, anywhere in the section) and any item that the page listed at the previous final tag and no longer lists.
// A removed item with no labelled line is refused in every release: the notes must name it.
const CONTRACT_LABELS = [
  /(?:\*\*|__)[ \t]*(?:the[ \t]+)?embedding[ -]contract\b/i,
  /^[ \t]*(?:(?:#{1,6}|[-*+>]|\d+[.)])[ \t]+)*(?:\*{1,2}|_{1,2})?[ \t]*(?:the[ \t]+)?embedding[ -]contract(?:\*{1,2}|_{1,2})?[ \t]*:/im,
];
export function contractProblems(core, section, removed = []) {
  const patch = Number(coreParts(core)[2]) > 0;
  const labelled = CONTRACT_LABELS.some((re) => re.test(section || ''));
  if (!labelled && removed.length === 0) return [];
  const what = removed.length ? `docs/embedding.md lists fewer items than the previous release (${removed.map((n) => `\`${n}\``).join(', ')})` : 'the notes name a change to the embedding contract';
  if (patch) return [`${what}, and ${core} is a patch release: a listed item changes only in a minor release (docs/embedding.md); move the change to the next minor release or take it out if nothing listed changes`];
  if (!labelled) return [`${what}, and the notes have no line that starts with the bold label "Embedding contract:": every change to a listed item is named in the notes of the release that makes it`];
  return [];
}

// The listed items that the page at the previous final tag had and the page at the commit no longer has (nothing when there is no earlier tag or it had no page; everything when the page is gone).
export function contractRemoved(repo, core, sha) {
  const base = previousFinal(repo, core, sha);
  if (base === null) return [];
  const before = git(repo, 'show', `${base}:docs/embedding.md`);
  if (before.code !== 0) {
    if (/does not exist in|exists on disk, but not in/.test(before.err)) return [];
    throw new Error(`docs/embedding.md at ${base} cannot be read, so the listed items cannot be compared: ${before.err}`);
  }
  const was = contractItems(before.out);
  if (Object.values(was).every((list) => list.length === 0)) throw new Error(`docs/embedding.md at ${base} lists no items (a heading renamed?), so the listed items cannot be compared`);
  const now = git(repo, 'show', `${sha}:docs/embedding.md`);
  return removedItems(was, now.code === 0 ? contractItems(now.out) : null);
}

// The text under the "### Pull requests in this release" heading, up to the next ### heading ('' when there is none).
function everyChange(section) {
  const lines = (section || '').split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('### Pull requests in this release'));
  if (start < 0) return '';
  const body = [];
  for (const line of lines.slice(start + 1)) { if (line.startsWith('### ')) break; body.push(line); }
  return body.join('\n');
}

// The Pull requests table must be a table: a header row with a PR column, a separator row (| --- |) and at least one data row led by a pull request number
// (99, #99 or PR 99) or a 7-character commit id. Prose, a list or a table without its separator does not count.
const TABLE_ROW = (line) => (/^\|(.*)\|?\s*$/.exec(line.trim())?.[1] ?? null);
const cellsOf = (line) => { const m = TABLE_ROW(line); return m === null ? null : m.replace(/\|\s*$/, '').split('|').map((c) => c.trim()); };
export function tableProblems(body) {
  const lines = String(body || '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const bad = 'the ### Pull requests in this release section must be a markdown table: a header row with a PR column, a separator row (| --- | --- |) and one row per pull request, each starting with its number (99, #99 or PR 99) or, with no pull request, its 7-character commit id';
  const header = lines[0] ? cellsOf(lines[0]) : null;
  const separator = lines[1] ? cellsOf(lines[1]) : null;
  if (!header || !header.some((c) => /^(PR|Pull requests?)$/i.test(c))) return [bad];
  if (!separator || separator.length < 1 || !separator.every((c) => /^:?-+:?$/.test(c))) return [bad];
  const rows = lines.slice(2).map(cellsOf).filter((c) => c && c[0] !== undefined);
  if (!rows.some((c) => /^(?:PR\s*)?#?\d+$/i.test(c[0]) || /^[0-9a-f]{7}$/.test(c[0]))) return [bad];
  return [];
}

// The problems of a section as the formal record of a release: empty when it starts with its first ### section (no introduction, no TL;DR), has the changes by
// area, the known issues and the table of every pull request.
// Public text must not name the private tools the project was checked against (kynes#120): the word for the first one in the singular (the game's skill trainers, plural, are
// the NPCs and are fine), the name of the second as a word, and the names of the two private projects. The words are built from pieces so that this file does not hold them.
const PRIVATE_WORDS = ['train' + 'er', 'ta' + 'u'];
const PRIVATE_NAMES = new RegExp(`\\b(?:${PRIVATE_WORDS[0]}|${PRIVATE_WORDS[1]})\\b|\\bta` + `br[-_ ](?:${PRIVATE_WORDS[0]}|${PRIVATE_WORDS[1]})\\b`, 'i');
export const namesPrivateTool = (text) => PRIVATE_NAMES.test(String(text));
const PRIVATE_MESSAGE = (where) => `${where} names one of the private tools the project was checked against: say it neutrally (as in the game, calibrated sizes); the game's skill trainers (plural) are fine`;

export function formatProblems(section) {
  const problems = [];
  const text = section || '';
  if (namesPrivateTool(text)) problems.push(PRIVATE_MESSAGE('the release notes'));
  if (TLDR_LABEL.test(text)) problems.push('the release notes must not have a TL;DR: it is for Discord only, put it in docs/discord/X.Y.Z.md');
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.startsWith('### '));
  const before = (first < 0 ? lines : lines.slice(0, first)).filter((l) => l.trim() !== '');
  if (before.length > 0) problems.push('the release notes start with the first ### section: no introduction or other text before it');
  let last = -1;
  const seen = new Set();
  for (const line of lines) {
    const m = /^### (.*?)\s*$/.exec(line);
    if (!m) continue;
    const at = SECTIONS.indexOf(m[1]);
    if (at < 0) problems.push(`the section '### ${m[1]}' is not allowed: the only ### sections are Added, Changed, Fixed, Removed, Known issues and Pull requests in this release (the Discord text is its own file)`);
    else if (seen.has(at)) problems.push(`the section '### ${m[1]}' is there twice: each section once`);
    else if (at < last) problems.push(`the section '### ${m[1]}' is out of order: Added, Changed, Fixed, Removed, Known issues, Pull requests in this release`);
    if (at >= 0) { seen.add(at); last = Math.max(last, at); }
  }
  if (!AREAS.test(text)) problems.push('the notes need a ### section for Added, Changed, Fixed or Removed');
  if (!/^### Known issues/m.test(text)) problems.push('the notes need a ### Known issues section (write "None known." when there is none)');
  if (!/^### Pull requests in this release/m.test(text)) problems.push('the notes need a ### Pull requests in this release table listing every pull request of the release');
  else problems.push(...tableProblems(everyChange(text)));
  return problems;
}

// The Discord text of a release lives in its own file, never in the release notes.
export const discordFile = (core) => `docs/discord/${core}.md`;

// The text as the post will show it, before Discord's markup is escaped: Discord's <...> tokens dropped, controls (not the line breaks) and invisible or
// direction-changing characters removed. A link is looked for here as well as in the file's own text, because `http<x>://host` becomes `http://host` once
// the post has stripped the token. A bare domain without a scheme or `www.` is not detected (whether Discord links it in an embed was not verified).
export function visibleText(text) {
  return String(text)
    .replace(/<[^>\n]*>/g, '')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' ? c : ''));
}

// A link or address: an http(s) scheme or `www.`, in the text as written or as the post will show it.
export const holdsLink = (text) => /https?:\/\/|\bwww\./i.test(String(text)) || /https?:\/\/|\bwww\./i.test(visibleText(text));

// The problems of the Discord text (null when the file is missing): between 20 and 1,500 characters, plain text (no bold, no links).
export function discordProblems(text, core) {
  if (text === null || text === undefined) return [`${discordFile(core)} is missing: the short text of the Discord post is a file of its own`];
  const problems = [];
  const t = String(text).trim();
  if (t.length < DISCORD_MIN) problems.push(`${discordFile(core)} must be at least ${DISCORD_MIN} characters`);
  if (t.length > DISCORD_MAX) problems.push(`${discordFile(core)} is ${t.length} characters: at most ${DISCORD_MAX.toLocaleString('en-US')}, so the post can carry it`);
  if (namesPrivateTool(t)) problems.push(PRIVATE_MESSAGE(discordFile(core)));
  if (holdsLink(t)) problems.push(`${discordFile(core)} must not hold a link or address: the post adds the link to the release page itself, write plain text`);
  if (/\*\*|\]\(/.test(t)) problems.push(`${discordFile(core)} must be plain text (no bold, no links: the post adds the link to the release page itself)`);
  return problems;
}

export function discordText(repo, core, sha) {
  const r = git(repo, 'show', `${sha}:${discordFile(core)}`);
  return r.code === 0 ? r.out : null;
}

// The newest final tag below `core` that the commit descends from (null when there is none).
export function previousFinal(repo, core, sha) {
  let best = null;
  for (const name of git(repo, 'tag', '--list', 'v*').out.split('\n').filter(Boolean)) {
    const p = parseTag(name);
    if (!p || p.stage !== null || compareCore(p.core, core) >= 0) continue;
    if (git(repo, 'merge-base', '--is-ancestor', `refs/tags/${name}^{commit}`, sha).code !== 0) continue;
    if (best === null || compareCore(p.core, best.core) > 0) best = { name, core: p.core };
  }
  return best ? best.name : null;
}

// The pull requests of a release: the commits after the previous final tag, by the (#N) a squash merge puts at the end of the subject. The release pull
// request of this version (the newest commit "Release X.Y.Z: ...") is left out. `noPr` are commits with no number. base is the previous final tag, or null (nothing to compare).
export function releasePrs(repo, core, sha) {
  const base = previousFinal(repo, core, sha);
  if (!base) return { base: null, prs: [], noPr: [] };
  const prs = []; const noPr = [];
  let releasePrSeen = false;
  const listed = git(repo, 'log', '--first-parent', '--format=%H%x09%s', `refs/tags/${base}..${sha}`).out.split('\n').filter(Boolean);
  for (const row of listed) {
    const [full, ...rest] = row.split('\t');
    const subject = rest.join('\t');
    if (!releasePrSeen && subject.startsWith(`Release ${core}:`)) { releasePrSeen = true; continue; } // the release pull request of this version, the newest such commit
    const m = /\(#(\d+)\)\s*$/.exec(subject) || /^Merge pull request #(\d+)\b/.exec(subject);
    if (m) prs.push({ n: Number(m[1]), subject });
    else noPr.push({ sha: full.slice(0, 7), subject });
  }
  prs.sort((x, y) => x.n - y.n);
  return { base, prs, noPr };
}

// Every pull request of the release must be in the table of every pull request (as PR N or #N), every commit without a number by its short id.
export function crossCheckProblems(section, found) {
  const table = everyChange(section);
  const problems = [];
  // a pull request is listed by the FIRST cell of a table row (| 99 |, | #99 | or | PR 99 |); a number in the What column is a mention, not a row
  const cells = table.split(/\r?\n/).map((l) => /^\|\s*([^|]*?)\s*\|/.exec(l)?.[1]).filter((c) => c !== undefined);
  const listed = new Set(cells.map((c) => /^(?:PR\s*)?#?(\d+)$/i.exec(c)?.[1]).filter(Boolean).map(Number));
  for (const { n, subject } of found.prs) {
    if (!listed.has(n)) problems.push(`pull request ${n} (${subject}) is missing from the release notes: add it to the Pull requests in this release table (since ${found.base})`);
  }
  for (const { sha, subject } of found.noPr) {
    if (!cells.includes(sha)) problems.push(`the commit ${sha} (${subject}) has no pull request number and is missing from the release notes: put its short id in the Pull requests in this release table (since ${found.base})`);
  }
  return problems;
}

// A list of problems; empty when the tag (or, with preTag, the commit) may be released.
export function check(repo, tag, ref, preTag, defaultBranch) {
  const problems = [];
  const parsed = parseTag(tag);
  if (!parsed) return [`the tag '${tag}' is not vX.Y.Z or vX.Y.Z-alpha|beta|rc.N`];
  const { core, stage } = parsed;
  const sha = preTag ? commitOf(repo, ref || 'HEAD') : commitOf(repo, `refs/tags/${tag}`);
  if (!sha) return [`cannot resolve ${preTag ? (ref || 'HEAD') : `refs/tags/${tag}`}`];
  if (preTag) {
    // a tag is never moved: if the name is taken, locally or on the remote (after git fetch --tags), the version is gone
    if (git(repo, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`).code === 0) problems.push(`the tag ${tag} already exists: a tag is never moved, use the next number`);
  } else {
    const kind = git(repo, 'cat-file', '-t', `refs/tags/${tag}`);
    if (kind.code !== 0) problems.push(`the tag ${tag} does not exist`);
    else if (kind.out !== 'tag') problems.push(`the tag ${tag} is not an annotated tag (git tag -a)`);
    if (ref) {
      const want = commitOf(repo, ref);
      if (want && want !== sha) problems.push(`the tag ${tag} points at ${sha}, not at ${want}`);
    }
  }
  const pkg = jsonAt(repo, sha, 'package.json');
  if (pkg.missing || pkg.bad || typeof pkg.value?.version !== 'string') problems.push('package.json at the commit has no readable version');
  else if (!VERSION.test(pkg.value.version)) problems.push(`package.json holds '${pkg.value.version}': it must be exactly X.Y.Z, never a stage`);
  else if (pkg.value.version !== core) problems.push(`package.json is ${pkg.value.version} but the tag is for ${core}`);
  const lock = jsonAt(repo, sha, 'package-lock.json');
  if (lock.missing || lock.bad) problems.push('package-lock.json at the commit is missing or unreadable');
  else {
    const seen = [lock.value.version, lock.value.packages?.['']?.version];
    if (seen.some((v) => v !== core)) problems.push(`package-lock.json holds ${seen.map((v) => `'${v}'`).join(' and ')} but the tag is for ${core}`);
  }
  const log = git(repo, 'show', `${sha}:CHANGELOG.md`);
  const section = log.code === 0 ? changelogSection(log.out, core) : null;
  if (section === null) problems.push(`CHANGELOG.md has no '## [${core}] - YYYY-MM-DD' section at the commit`);
  else if (section.trim() === '') problems.push(`the CHANGELOG.md section for ${core} is empty`);
  else if (patchNotesRequired(core)) {
    try { problems.push(...contractProblems(core, section, contractRemoved(repo, core, sha))); } catch (e) { problems.push(e.message); }
    problems.push(...formatProblems(section));
    problems.push(...discordProblems(discordText(repo, core, sha), core));
    const found = releasePrs(repo, core, sha);
    if (git(repo, 'rev-parse', '--is-shallow-repository').out === 'true') problems.push('this is a shallow clone: the pull requests of the release cannot be listed from it, run git fetch --unshallow --tags and check again');
    else if (found.base === null) problems.push('no earlier final tag is reachable from the commit, so the pull requests of the release cannot be listed: run git fetch --tags and check again');
    else problems.push(...crossCheckProblems(section, found));
  }
  if (git(repo, 'merge-base', '--is-ancestor', sha, defaultBranch).code !== 0) problems.push(`the commit ${sha} is not on ${defaultBranch}`);
  if (stage === null) {
    const rcs = rcTags(repo, core);
    if (!Object.values(rcs).includes(sha)) {
      problems.push(`a final tag must be the commit of an existing v${core}-rc.N tag (found: ${Object.keys(rcs).sort().join(', ') || 'none'})`);
    }
  }
  return problems;
}

// The Discord text of the tag's version, from the file at the commit (throws when there is none).
export function discord(repo, tag, ref) {
  const parsed = parseTag(tag);
  if (!parsed) throw new Error(`the tag '${tag}' is not a release tag`);
  const sha = commitOf(repo, ref);
  if (!sha) throw new Error(`cannot resolve ${ref}`);
  const text = discordText(repo, parsed.core, sha);
  if (text === null) throw new Error(`${discordFile(parsed.core)} is missing at the commit`);
  return text.trim();
}

export function notes(repo, tag, ref) {
  const parsed = parseTag(tag);
  if (!parsed) throw new Error(`the tag '${tag}' is not a release tag`);
  const sha = commitOf(repo, ref);
  if (!sha) throw new Error(`cannot resolve ${ref}`);
  const log = git(repo, 'show', `${sha}:CHANGELOG.md`);
  const section = log.code === 0 ? changelogSection(log.out, parsed.core) : null;
  if (section === null) throw new Error(`CHANGELOG.md has no '## [${parsed.core}] - YYYY-MM-DD' section`);
  if (section.trim() === '') throw new Error(`the CHANGELOG.md section for ${parsed.core} is empty`);
  if (patchNotesRequired(parsed.core)) {
    // the release page is the formal record: no title, no introduction; the sections go one level up (### Added is ## Added on the page)
    const prefix = `## [${parsed.core}] - `;
    const date = log.out.split(/\r?\n/).find((l) => l.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}\s*$/.test(l.slice(prefix.length))).slice(prefix.length).trim(); // the dated line changelogSection reads
    const headline = parsed.stage === null ? `Released ${date}.` : `${STAGE_NAMES[parsed.stage]} ${parsed.number} of ${parsed.core}.`;
    return `${headline}\n\n${section.replace(/^#(#{2,5} )/gm, '$1')}\n`;
  }
  const head = parsed.stage === null ? `Version ${parsed.core}.` : `${STAGE_NAMES[parsed.stage]} ${parsed.number} of ${parsed.core}.`;
  return `${head}\n\n${section}\n`;
}

// The check runs from the output of `gh api ... --paginate`: one JSON object per page, written one after the other.
export function loadRuns(text) {
  const runs = [];
  let depth = 0; let start = -1; let inString = false; let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') { if (depth === 0) start = i; depth += 1; }
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) {
        const obj = JSON.parse(text.slice(start, i + 1));
        if (Array.isArray(obj.check_runs)) runs.push(...obj.check_runs);
      }
    }
  }
  return { check_runs: runs };
}

export function runsProblems(data, ignore, require) {
  const runs = Array.isArray(data?.check_runs) ? data.check_runs : [];
  const problems = [];
  const seen = new Set();
  for (const run of runs) {
    if (ignore.has(run.name)) continue;
    seen.add(run.name);
    if (run.status !== 'completed') problems.push(`check '${run.name}' has not finished (${run.status})`);
    else if (!OK_CONCLUSIONS.has(run.conclusion)) problems.push(`check '${run.name}' finished with ${run.conclusion}`);
  }
  for (const name of require) if (!seen.has(name)) problems.push(`the required check '${name}' is missing`);
  if (runs.length === 0) problems.push('the commit has no check runs');
  return problems;
}

function parseArgs(argv) {
  const args = { cmd: argv[0], ignore: [], require: [], repo: '.', defaultBranch: 'origin/main', preTag: false, tag: null, ref: null, json: null };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    const value = () => { i += 1; if (i >= argv.length) throw new Error(`${a} needs a value`); return argv[i]; };
    if (a === '--tag') args.tag = value();
    else if (a === '--ref') args.ref = value();
    else if (a === '--repo') args.repo = value();
    else if (a === '--json') args.json = value();
    else if (a === '--default-branch') args.defaultBranch = value();
    else if (a === '--ignore') args.ignore.push(value());
    else if (a === '--require') args.require.push(value());
    else if (a === '--pre-tag') args.preTag = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

export function main(argv) {
  let args;
  try { args = parseArgs(argv); } catch (e) { console.error(e.message); return 2; }
  if (args.cmd === 'checks') {
    if (!args.json) { console.error('checks needs --json FILE'); return 2; }
    const problems = runsProblems(loadRuns(readFileSync(args.json, 'utf8')), new Set(args.ignore), args.require);
    for (const p of problems) console.log(`FAIL ${p}`);
    if (problems.length === 0) console.log('ok: every check run succeeded');
    return problems.length ? 1 : 0;
  }
  if (!['check', 'notes', 'rc-for', 'discord'].includes(args.cmd) || !args.tag) { console.error('usage: release-check.js check|notes|rc-for|discord --tag TAG | checks --json FILE'); return 2; }
  if (args.cmd === 'check') {
    const problems = check(args.repo, args.tag, args.ref, args.preTag, args.defaultBranch);
    for (const p of problems) console.log(`FAIL ${p}`);
    if (problems.length === 0) {
      const sha = args.preTag ? commitOf(args.repo, args.ref || 'HEAD') : commitOf(args.repo, `refs/tags/${args.tag}`);
      console.log(`ok: ${args.tag} is releasable at ${sha}${args.preTag ? ' (pre-tag check; no tag was needed)' : ''}`);
    }
    return problems.length ? 1 : 0;
  }
  if (args.cmd === 'discord') {
    try { console.log(discord(args.repo, args.tag, args.ref || `refs/tags/${args.tag}`)); } catch (e) { console.error(e.message); return 1; }
    return 0;
  }
  if (args.cmd === 'notes') {
    try { process.stdout.write(notes(args.repo, args.tag, args.ref || `refs/tags/${args.tag}`)); } catch (e) { console.error(e.message); return 1; }
    return 0;
  }
  const parsed = parseTag(args.tag);
  if (!parsed || parsed.stage !== null) { console.error('rc-for takes a final tag vX.Y.Z'); return 2; }
  const sha = commitOf(args.repo, args.ref || `refs/tags/${args.tag}`);
  const mine = Object.entries(rcTags(args.repo, parsed.core)).filter(([, s]) => s === sha).map(([t]) => t);
  if (mine.length === 0) return 1;
  mine.sort((a, b) => parseTag(a).number - parseTag(b).number);
  console.log(mine[mine.length - 1]);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));

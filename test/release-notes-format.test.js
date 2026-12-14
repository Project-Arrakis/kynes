// The release notes are the formal record of a release (issue 109): the changes by area, the known problems and a table of every pull request of the
// release, with no TL;DR and no introduction. The short Discord text is a separate file, docs/discord/X.Y.Z.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatProblems, discordProblems, discordFile, releasePrs, previousFinal, patchNotesRequired, changelogSection, check, notes, main, crossCheckProblems } from '../scripts/release-check.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const GOOD = [
  '### Added', '', '#### Deep Desert grid', '', '- Rulers along the grid. (#50, PR 99)', '',
  '### Changed', '', '- Marks under a storm are steady. (#98, PR 104)', '',
  '### Fixed', '', '- Marks no longer flicker. (#98)', '',
  '### Removed', '', '- The small chip in every square. (#50)', '',
  '### Known issues', '', '- Sparse plants on Hagga Basin (#81).', '',
  '### Pull requests in this release', '', '| PR | What |', '|---|---|', '| 99 | rulers (#50) |', '| 104 | storm marks (#98) |'
].join('\n');
const DISCORD = 'The map is easier to read: a Look button, calmer storms and rulers for the Deep Desert grid.\n\n- One Look button\n- Rulers\n';

test('notes format (109): a complete section passes; each missing part is named', () => {
  assert.deepEqual(formatProblems(GOOD), []);
  const without = (re) => GOOD.split('\n').filter((l) => !re.test(l)).join('\n');
  assert.ok(formatProblems(GOOD.replace('### Known issues', '### Notes')).some((p) => /Known issues/.test(p)));
  assert.ok(formatProblems(without(/^### Pull requests in this release/)).some((p) => /Pull requests in this release/.test(p)));
  assert.ok(formatProblems(GOOD.replace(/### (Added|Changed|Fixed|Removed)/g, '### Stuff')).some((p) => /Added, Changed, Fixed or Removed/.test(p)));
});

test('notes format (109): the release notes carry no TL;DR (it is for Discord only), wherever it is written', () => {
  for (const bad of [
    '**TL;DR:** the map is easier to read, with a Look button and rulers.\n\n' + GOOD,
    GOOD.replace('- Rulers along the grid.', '- TL;DR: rulers along the grid.'),
    GOOD.replace('### Known issues', '### TLDR\n\n- x\n\n### Known issues'),
    GOOD.replace('### Fixed', '### tl;dr\n\n- x\n\n### Fixed'),
  ]) {
    const problems = formatProblems(bad);
    assert.ok(problems.some((p) => /TL;DR/.test(p) && /Discord/.test(p)), problems.join('\n'));
  }
});

test('notes format (109): the notes start with the first ### section: no introduction, no combined-page intro, no editorial text', () => {
  for (const intro of ['These notes cover both versions, 0.1.2 and 0.1.3.', 'Released 2026-12-13.', '# Kynes 0.1.3', '- a list before the first section']) {
    const problems = formatProblems(`${intro}\n\n${GOOD}`);
    assert.ok(problems.some((p) => /introduction|before the first/.test(p)), `${intro}: ${problems.join('\n')}`);
  }
  assert.deepEqual(formatProblems(`\n\n${GOOD}`), [], 'blank lines are fine');
});

test('notes format (109): the Discord text is a file per release, docs/discord/X.Y.Z.md, at most 1,500 characters of plain text', () => {
  assert.equal(discordFile('0.1.3'), 'docs/discord/0.1.3.md');
  assert.deepEqual(discordProblems(DISCORD, '0.1.3'), []);
  assert.ok(discordProblems(null, '0.1.3').some((p) => /docs\/discord\/0\.1\.3\.md/.test(p) && /missing|no such|not found/i.test(p)));
  assert.ok(discordProblems('short', '0.1.3').some((p) => /at least 20/.test(p)));
  assert.ok(discordProblems('x'.repeat(1501), '0.1.3').some((p) => /1,?500/.test(p)));
  assert.deepEqual(discordProblems('x'.repeat(1500), '0.1.3'), []);
  assert.ok(discordProblems('The **bold** map is easier to read today for everyone.', '0.1.3').some((p) => /plain text/.test(p)));
  assert.ok(discordProblems('See [the page](https://example.test/x) for more details today.', '0.1.3').some((p) => /plain text/.test(p)));
});

test('notes format (109): the format is required from 0.1.3, older releases keep the format they went out in', () => {
  assert.equal(patchNotesRequired('0.1.1'), false);
  assert.equal(patchNotesRequired('0.1.0'), false);
  assert.equal(patchNotesRequired('0.1.2'), false);
  assert.equal(patchNotesRequired('0.1.3'), true);
  assert.equal(patchNotesRequired('0.2.0'), true);
  assert.equal(patchNotesRequired('1.0.0'), true);
});

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't' };
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
  const write = (name, text) => writeFileSync(join(dir, name), text);
  let n = 0;
  const commit = (message) => { n += 1; write('f.txt', String(n)); git('add', '-A'); git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message); return git('rev-parse', 'HEAD').trim(); };
  const tag = (name) => git('-c', 'commit.gpgsign=false', 'tag', '-a', name, '-m', name);
  const lock = (v) => JSON.stringify({ name: 'kynes', version: v, lockfileVersion: 3, packages: { '': { name: 'kynes', version: v } } }, null, 2) + '\n';
  const setVersion = (v) => { write('package.json', JSON.stringify({ name: 'kynes', version: v }) + '\n'); write('package-lock.json', lock(v)); };
  git('init', '-q', '-b', 'main');
  setVersion('0.1.2');
  write('CHANGELOG.md', '# Changelog\n\n## [0.1.2] - 2026-12-13\n\n' + GOOD + '\n');
  mkdirSync(join(dir, 'docs', 'discord'), { recursive: true });
  for (const v of ['0.1.2', '0.1.3']) write(join('docs', 'discord', `${v}.md`), DISCORD);
  const base = commit('Release 0.1.2: version (#102)');
  tag('v0.1.2');
  tag('v0.1.2-rc.1');
  const done = (sha) => git('update-ref', 'refs/remotes/origin/main', sha);
  done(base);
  return { dir, git, write, commit, tag, setVersion, done, base, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const sectionWith = (prs, extra = '') => GOOD.replace(/\| 99 \| rulers \(#50\) \|\n\| 104 \| storm marks \(#98\) \|$/, prs.map((n) => `| ${n} | change ${n} |`).join('\n') + extra);

test('notes cross-check (109): the pull requests of the release are the commits since the previous final tag, the release PR itself is not one of them', () => {
  const r = makeRepo();
  try {
    r.tag('v0.1.3-beta.1'); // a candidate tag is no final: it is never the base
    r.commit('Fix a thing (#201)');
    r.commit('Add a thing (#202)');
    const tip = r.commit('Release 0.1.3: version, changelog section, README version (#203)');
    const got = releasePrs(r.dir, '0.1.3', tip);
    assert.equal(got.base, 'v0.1.2');
    assert.deepEqual(got.prs.map((p) => p.n), [201, 202]);
    assert.deepEqual(got.noPr, []);
    assert.equal(previousFinal(r.dir, '0.1.3', tip), 'v0.1.2');
  } finally { r.cleanup(); }
});

test('notes cross-check (109): a pull request that is missing from the table fails the pre-tag check, and the message names it', () => {
  const r = makeRepo();
  try {
    r.commit('Fix a thing (#201)');
    r.commit('Add a thing (#202)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201]) + '\n\n## [0.1.2] - 2026-12-13\n\nold\n');
    const tip = r.commit('Release 0.1.3: version, changelog section, README version (#203)');
    r.done(tip);
    const missing = check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main');
    assert.ok(missing.some((p) => /202/.test(p) && /not in the release notes|missing/.test(p)), missing.join('\n'));
    assert.ok(!missing.some((p) => /201|203/.test(p)), 'a listed pull request and the release pull request are fine: ' + missing.join('\n'));
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201, 202]) + '\n\n## [0.1.2] - 2026-12-13\n\nold\n');
    // the release pull request is one commit (its fix-up is amended into it): only the newest 'Release 0.1.3:' commit is exempt (review L3)
    r.git('add', '-A'); r.git('-c', 'commit.gpgsign=false', 'commit', '-q', '--amend', '--no-edit');
    const fixed = r.git('rev-parse', 'HEAD').trim();
    r.done(fixed);
    assert.deepEqual(check(r.dir, 'v0.1.3-rc.1', fixed, true, 'origin/main'), []);
  } finally { r.cleanup(); }
});

test('notes cross-check (109): a number only counts in the table of every pull request, not in a passing mention elsewhere', () => {
  const r = makeRepo();
  try {
    r.commit('Add a thing (#202)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201]).replace('- Rulers along the grid. (#50, PR 99)', '- Rulers along the grid. (#50, PR 99), see also PR 202.') + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    assert.ok(check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main').some((p) => /202/.test(p)));
  } finally { r.cleanup(); }
});

test('notes cross-check (109): a commit with no pull request number must carry its short id in the table', () => {
  const r = makeRepo();
  try {
    const direct = r.commit('A direct commit without a number');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([]) + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    const got = releasePrs(r.dir, '0.1.3', tip);
    assert.equal(got.noPr.length, 1);
    assert.equal(got.noPr[0].sha, direct.slice(0, 7));
    assert.ok(check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main').some((p) => p.includes(direct.slice(0, 7))));
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([], `\n| ${direct.slice(0, 7)} | the direct commit |`) + '\n');
    // the release pull request is one commit (its fix-up is amended into it): only the newest 'Release 0.1.3:' commit is exempt (review L3)
    r.git('add', '-A'); r.git('-c', 'commit.gpgsign=false', 'commit', '-q', '--amend', '--no-edit');
    const fixed = r.git('rev-parse', 'HEAD').trim();
    r.done(fixed);
    assert.deepEqual(check(r.dir, 'v0.1.3-rc.1', fixed, true, 'origin/main'), []);
  } finally { r.cleanup(); }
});

test('notes cross-check (109): the check also runs with the tag, and a section without the format fails for a version from 0.1.3', () => {
  const r = makeRepo();
  try {
    r.commit('Fix a thing (#201)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n- the old kind of note (#201)\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    const problems = check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main');
    assert.ok(problems.some((p) => /introduction|before the first/.test(p)));
    assert.ok(problems.some((p) => /Known issues/.test(p)));
    assert.ok(problems.some((p) => /Pull requests in this release/.test(p)));
  } finally { r.cleanup(); }
});

test('notes cross-check (109): with no earlier final tag there is nothing to list, and a patch release then fails loudly (review L4); version 0.1.2 needs no patch notes', () => {
  const r = makeRepo();
  try {
    r.git('tag', '-d', 'v0.1.2'); r.git('tag', '-d', 'v0.1.2-rc.1');
    assert.equal(previousFinal(r.dir, '0.1.2', r.base), null);
    assert.deepEqual(releasePrs(r.dir, '0.1.2', r.base), { base: null, prs: [], noPr: [] });
    assert.deepEqual(check(r.dir, 'v0.1.2-rc.1', r.base, true, 'origin/main'), []);
  } finally { r.cleanup(); }
});

test('notes (109): the Discord file is checked with the release: a missing, too long or marked-up file fails the pre-tag check', () => {
  const r = makeRepo();
  try {
    r.commit('Fix a thing (#201)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201]) + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    assert.deepEqual(check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main'), []);
    r.git('rm', '-q', 'docs/discord/0.1.3.md');
    const gone = r.commit('Release 0.1.3: no discord file (#204)');
    r.done(gone);
    assert.ok(check(r.dir, 'v0.1.3-rc.1', gone, true, 'origin/main').some((p) => /docs\/discord\/0\.1\.3\.md/.test(p)));
    r.write(join('docs', 'discord', '0.1.3.md'), 'x'.repeat(1600));
    const long = r.commit('Release 0.1.3: long discord file (#205)');
    r.done(long);
    assert.ok(check(r.dir, 'v0.1.3-rc.1', long, true, 'origin/main').some((p) => /1,?500/.test(p)));
  } finally { r.cleanup(); }
});

test('notes (109): a TL;DR in the release notes fails the pre-tag check', () => {
  const r = makeRepo();
  try {
    r.commit('Fix a thing (#201)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n**TL;DR:** an editorial summary that belongs on Discord only.\n\n' + sectionWith([201]) + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    assert.ok(check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main').some((p) => /TL;DR/.test(p) && /Discord/.test(p)));
  } finally { r.cleanup(); }
});

test('notes (109): the discord command prints the file and fails when there is none', () => {
  const r = makeRepo();
  try {
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + GOOD + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    const out = []; const log = console.log; console.log = (s) => out.push(s);
    try { assert.equal(main(['discord', '--tag', 'v0.1.3', '--repo', r.dir, '--ref', tip]), 0); } finally { console.log = log; }
    assert.ok(out.join('\n').startsWith('The map is easier to read'));
    r.git('rm', '-q', 'docs/discord/0.1.3.md');
    const bare = r.commit('Release 0.1.3: w (#204)');
    const err = console.error; console.error = () => {};
    try { assert.equal(main(['discord', '--tag', 'v0.1.3', '--repo', r.dir, '--ref', bare]), 1); } finally { console.error = err; }
  } finally { r.cleanup(); }
});

test('notes (109): the release page is the formal record: "Released DATE." for a final, the candidate line for a candidate, the sections one level up', () => {
  const r = makeRepo();
  try {
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + GOOD + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    const final = notes(r.dir, 'v0.1.3', tip);
    assert.ok(final.startsWith('Released 2026-12-14.\n\n## Added\n\n### Deep Desert grid\n'), final.slice(0, 120));
    assert.match(final, /^## Known issues$/m);
    assert.match(final, /^## Pull requests in this release$/m);
    assert.doesNotMatch(final, /^#{3,4} (Added|Changed|Fixed|Removed|Known issues)/m);
    assert.ok(!/TL;DR/.test(final));
    assert.ok(notes(r.dir, 'v0.1.3-rc.2', tip).startsWith('Release candidate 2 of 0.1.3.\n\n## Added\n'));
  } finally { r.cleanup(); }
});

test('notes (109): this repository\'s own 0.1.3 section is in the format and has its Discord file; 0.1.2 has no TL;DR and no introduction; the docs and the known-issues file exist', () => {
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const section = changelogSection(log, '0.1.3');
  assert.ok(section);
  assert.deepEqual(formatProblems(section), []);
  const file = join(root, discordFile('0.1.3'));
  assert.ok(existsSync(file), discordFile('0.1.3'));
  assert.deepEqual(discordProblems(readFileSync(file, 'utf8'), '0.1.3'), []);
  const older = changelogSection(log, '0.1.2');
  assert.ok(older);
  assert.ok(!/\bTL;?DR\b/i.test(older));
  assert.ok(older.startsWith('### Added'), 'the 0.1.2 notes start with the first section');
  const releasing = readFileSync(join(root, 'docs', 'RELEASING.md'), 'utf8');
  assert.match(releasing, /TL;DR/);
  assert.match(releasing, /docs\/discord/);
  assert.match(releasing, /Known issues/);
  assert.match(releasing, /Pull requests in this release/);
  assert.match(releasing, /KNOWN-ISSUES\.md/);
  assert.ok(existsSync(join(root, 'docs', 'KNOWN-ISSUES.md')));
  assert.match(readFileSync(join(root, 'docs', 'KNOWN-ISSUES.md'), 'utf8'), /As of 20\d\d-\d\d-\d\d/);
});

// ---- review findings of the independent review of this change (M1, M2, L2, L3, L4, L9) ----

test('notes format (109, review M1): a TL;DR is a label, so a sentence that talks about the rule is fine, and the repository\'s own Unreleased text passes', () => {
  assert.deepEqual(formatProblems(GOOD.replace('- Rulers along the grid.', '- Rulers along the grid; the notes carry no TL;DR any more.')), []);
  for (const bad of ['TL;DR: short.\n\n' + GOOD, '> TL;DR: short.\n\n' + GOOD, '1. TL;DR short\n\n' + GOOD, GOOD.replace('- Rulers', '2) **TL;DR** rulers'), '**TL;DR** short\n\n' + GOOD, GOOD.replace('### Known issues', '### TL;DR\n\n- x\n\n### Known issues'), GOOD.replace('- Rulers', '- **tldr:** rulers')]) {
    assert.ok(formatProblems(bad).some((p) => /TL;DR/.test(p)), bad.slice(0, 60));
  }
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const unreleased = log.slice(log.indexOf('## Unreleased'), log.indexOf('\n## [0.1.3]'));
  assert.ok(unreleased.length > 100);
  assert.deepEqual(formatProblems(unreleased).filter((p) => /TL;DR/.test(p)), [], 'the next release moves this text into its notes: it must not fail on the word');
  assert.ok(!/\bTL;?DR\b/i.test(unreleased), 'and the entry does not even use the word');
});

test('notes format (109, review M2): only the six known ### headings, once each and in order: an introduction cannot hide under a heading of its own', () => {
  for (const name of ['Highlights', 'Summary', 'In short', 'Overview']) {
    const problems = formatProblems(`### ${name}\n\nThe map is better.\n\n` + GOOD);
    assert.ok(problems.some((p) => p.includes(`### ${name}`) && /Added, Changed, Fixed, Removed, Known issues/.test(p)), `${name}: ${problems.join(' | ')}`);
  }
  assert.ok(formatProblems(GOOD.replace('### Known issues', '### Highlights')).some((p) => /Highlights/.test(p)));
  // out of order, and twice
  const swapped = GOOD.replace('### Fixed', '### TEMP').replace('### Changed', '### Fixed').replace('### TEMP', '### Changed');
  assert.ok(formatProblems(swapped).some((p) => /order/.test(p)), formatProblems(swapped).join(' | '));
  assert.ok(formatProblems(GOOD + '\n\n### Fixed\n\n- again').some((p) => /twice|once|order/.test(p)));
  // not every area has to be there
  assert.deepEqual(formatProblems(GOOD.replace(/### Removed\n\n- The small chip in every square. \(#50\)\n\n/, '')), []);
  assert.deepEqual(formatProblems(GOOD), []);
});

test('notes cross-check (109, review L2): only the first cell of a table row lists a pull request; an issue number or a mention in the What column does not', () => {
  const found = { base: 'v0.1.2', prs: [{ n: 120, subject: 'Add (#120)' }], noPr: [] };
  const withRow = (row) => GOOD.replace('| 104 | storm marks (#98) |', row);
  assert.ok(crossCheckProblems(withRow('| 104 | follow-up to #120 |'), found).some((p) => /120/.test(p)));
  assert.ok(crossCheckProblems(withRow('| 104 | storm marks, PR 120 |'), found).some((p) => /120/.test(p)));
  assert.deepEqual(crossCheckProblems(withRow('| 120 | storm marks (#98) |'), found), []);
  assert.deepEqual(crossCheckProblems(withRow('| #120 | storm marks |'), found), []);
  assert.deepEqual(crossCheckProblems(withRow('| PR 120 | storm marks |'), found), []);
  // a commit without a number: its short id in the first cell, not in a sentence
  const direct = { base: 'v0.1.2', prs: [], noPr: [{ sha: 'abc1234', subject: 'direct' }] };
  assert.ok(crossCheckProblems(withRow('| 104 | see abc1234 |'), direct).some((p) => /abc1234/.test(p)));
  assert.deepEqual(crossCheckProblems(withRow('| abc1234 | the direct commit |'), direct), []);
});

test('notes cross-check (109, review L3): only the release pull request of THIS version is left out, and only the newest such commit', () => {
  const r = makeRepo();
  try {
    r.commit('Release 0.1.4 prep: new feed parser (#130)'); // another version's subject: it is a real change and must be listed
    r.commit('Release 0.1.3: an earlier try (#131)'); // a second commit with this version's subject: only the newest is exempt
    const tip = r.commit('Release 0.1.3: version, changelog section, README version (#132)');
    const got = releasePrs(r.dir, '0.1.3', tip);
    assert.deepEqual(got.prs.map((p) => p.n), [130, 131], JSON.stringify(got));
  } finally { r.cleanup(); }
});

test('notes cross-check (109, review L4): with no earlier final tag, or in a shallow clone, the check says so and fails; it never passes in silence', () => {
  const r = makeRepo();
  const clones = [];
  try {
    r.commit('Fix a thing (#201)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201]) + '\n\n## [0.1.2] - 2026-12-13\n\nold\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    r.done(tip);
    assert.deepEqual(check(r.dir, 'v0.1.3-rc.1', tip, true, 'origin/main'), []);
    // the tags are missing (a clone made with --no-tags)
    const noTags = mkdtempSync(join(tmpdir(), 'release-notes-clone-')); clones.push(noTags);
    execFileSync('git', ['clone', '-q', '--no-tags', r.dir, join(noTags, 'c')]);
    execFileSync('git', ['-C', join(noTags, 'c'), 'update-ref', 'refs/remotes/origin/main', tip]);
    const noBase = check(join(noTags, 'c'), 'v0.1.3-rc.1', tip, true, 'origin/main');
    assert.ok(noBase.some((p) => /no earlier final tag/.test(p) && /git fetch --tags/.test(p)), noBase.join(' | '));
    // a shallow clone (file:// is needed for --depth to apply)
    const shallow = mkdtempSync(join(tmpdir(), 'release-notes-shallow-')); clones.push(shallow);
    execFileSync('git', ['clone', '-q', '--depth', '1', 'file://' + r.dir.replace(/\\/g, '/'), join(shallow, 'c')]);
    execFileSync('git', ['-C', join(shallow, 'c'), 'update-ref', 'refs/remotes/origin/main', tip]);
    const sh = check(join(shallow, 'c'), 'v0.1.3-rc.1', tip, true, 'origin/main');
    assert.ok(sh.some((p) => /shallow/.test(p) && /--unshallow/.test(p)), sh.join(' | '));
  } finally { r.cleanup(); for (const c of clones) rmSync(c, { recursive: true, force: true }); }
});

test('notes (109, review L9): the date line of the page is the dated section line, not an earlier undated one', () => {
  const r = makeRepo();
  try {
    r.commit('Fix a thing (#201)');
    r.setVersion('0.1.3');
    r.write('CHANGELOG.md', '# Changelog\n\n## [0.1.3] - TBD\n\nnot the section\n\n## [0.1.3] - 2026-12-14\n\n' + sectionWith([201]) + '\n');
    const tip = r.commit('Release 0.1.3: v (#203)');
    const page = notes(r.dir, 'v0.1.3', tip);
    assert.ok(page.startsWith('Released 2026-12-14.\n'), page.slice(0, 80));
  } finally { r.cleanup(); }
});

test('notes format (109, Copilot): the Pull requests section must hold a real markdown table: a header with a PR column, a separator row and a data row led by a pull request number or a commit id', () => {
  const TABLE = '| PR | What |\n|---|---|\n| 99 | rulers (#50) |\n| 104 | storm marks (#98) |';
  assert.ok(GOOD.includes(TABLE));
  const swap = (table) => GOOD.replace(TABLE, table);
  for (const [name, table] of [
    ['prose', 'PR 201 and PR 202.'],
    ['a list', '- PR 201\n- PR 202'],
    ['no separator row', '| PR | What |\n| 99 | rulers (#50) |'],
    ['a header and a separator and no row', '| PR | What |\n|---|---|'],
    ['no PR column', '| Change | What |\n|---|---|\n| 99 | rulers (#50) |'],
    ['a row that does not start with a pull request', '| PR | What |\n|---|---|\n| rulers | PR 99 |'],
    ['nothing under the heading', ''],
  ]) {
    const problems = formatProblems(swap(table));
    assert.ok(problems.some((p) => /table/.test(p) && /Pull requests in this release/.test(p)), `${name}: ${problems.join(' / ')}`);
  }
  for (const [name, table] of [
    ['a spaced separator', '| PR | What |\n| --- | --- |\n| 99 | rulers (#50) |'],
    ['an aligned separator', '| PR | What |\n|:--|--:|\n| #99 | rulers (#50) |'],
    ['a Pull request header and PR n cells', '| Pull request | What |\n|---|---|\n| PR 99 | rulers (#50) |'],
    ['a commit id', '| PR | What |\n|---|---|\n| 3049c3e | a change with no pull request |'],
  ]) assert.deepEqual(formatProblems(swap(table)), [], name);
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const s013 = log.slice(log.indexOf('## [0.1.3]'), log.indexOf('\n## [0.1.2]'));
  assert.deepEqual(formatProblems(s013.slice(s013.indexOf('### '))), [], 'the repository\'s own 0.1.3 section still passes');
});

// ---- public text: the notes and the Discord text must not name the private tools (kynes#120) ----
const T = 'train' + 'er';
const PRIV = ['ta' + 'u', 'Ta' + 'u', 'ta' + 'br-' + T, 'Ta' + 'br-' + 'ta' + 'u'];
test('notes (120): a release section that names a private tool fails, in a line of any section and in any case', () => {
  assert.deepEqual(formatProblems(GOOD), []);
  const withLine = (line) => GOOD.replace('### Added\n', `### Added\n\n${line}\n`);
  for (const line of [`- The sizes are like the ${T}'s map.`, `- As in the ${T}.`, `- ${T.toUpperCase()} sizes.`, `- Checked against ${PRIV[0]}.`, `- ${PRIV[1]} parity.`, `- From ${PRIV[2]}.`, `- ${PRIV[3]} too.`]) {
    const problems = formatProblems(withLine(line));
    assert.ok(problems.some((p) => /private/i.test(p)), `${line}: ${problems.join(' | ')}`);
  }
});

test('notes (120): the game\'s skill trainers (plural), a place called Sietch Tabr and words that only contain the letters are fine', () => {
  const withLine = (line) => GOOD.replace('### Added\n', `### Added\n\n${line}\n`);
  for (const line of [`- Trainers are a kind of their own.`, `- Skill ${T}s are shown with their role.`, '- Sietch Tabr is a place in the game.', '- A tautology, a plateau and a stau are not names.']) {
    assert.deepEqual(formatProblems(withLine(line)), [], line);
  }
});

test('discord text (120): a text that names a private tool fails, a neutral one passes', () => {
  assert.deepEqual(discordProblems(DISCORD, '0.2.0'), []);
  for (const bad of [`${DISCORD}Sizes as in the ${T}'s map.`, `${DISCORD}Like the ${T}.`, `${DISCORD}${PRIV[0]} parity.`, `${DISCORD}${PRIV[1]}`]) {
    assert.ok(discordProblems(bad, '0.2.0').some((p) => /private/i.test(p) && /docs\/discord\/0\.2\.0\.md/.test(p)), bad);
  }
});

test('docs (120): docs/RELEASING.md says the notes and the Discord text must not name the private tools', () => {
  const docs = readFileSync(join(root, 'docs/RELEASING.md'), 'utf8');
  assert.match(docs, /private tools/i);
});

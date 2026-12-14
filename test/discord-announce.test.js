// scripts/discord-announce.js: the release news posted to Discord after a FINAL release. No test touches the network: the post takes an injected fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changelogSection } from '../scripts/release-check.js';
import { MAX_DESCRIPTION_CHARS, WEBHOOK_ENV, neutralise, redact, validateWebhook, buildFromChangelog, post, main } from '../scripts/discord-announce.js';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'discord-announce.js');
const REPO = 'acme/kynes';
const RELEASE_URL = 'https://github.com/acme/kynes/releases/tag/v0.2.0';
// a made-up address with a recognisable token: the tests assert that neither the address nor the token is ever printed
const TOKEN = 'SECRETTOKENxyz-12345';
const FAKE_URL = `https://discord.com/api/webhooks/987654321/${TOKEN}`;

const CHANGELOG = [
  '# Changelog',
  '',
  '## Unreleased',
  '',
  '- later',
  '',
  '## [0.2.0] - 2026-12-20',
  '',
  '### Added',
  '',
  '- **Storm radar (#12).** The page shows a radar ring round each storm, with a long explanation that must not appear.',
  '- **Short links, again (#82, #83).** More words that must not appear.',
  '',
  '### Fixed',
  '',
  '- **The `Spice` rows work (#90).** Details that must not appear.',
  '- **A worm no longer jumps.** Details.',
  '',
  '### Changed',
  '',
  '- **Names follow the game (#55, #56).** Details.',
  '',
  '### Security',
  '',
  '- **The page checks a header (#7).** Details.',
  '',
  '### Removed',
  '',
  '- **The old switch (#3).** Details.',
  '',
  '## [0.1.0] - 2026-12-01',
  '',
  '### Added',
  '',
  '- **Old thing.** old.',
  '',
].join('\n');

const WITH_NOTES = CHANGELOG.replace('### Removed', [
  '### Player notes',
  '',
  '- New: A radar ring now shows round every storm.',
  '- Fixed: Worms no longer jump about on the map.',
  '- Changed: Names now match the game.',
  '- Security: The page is safer to open.',
  '- Removed: The old switch is gone.',
  '- A plain line with no label.',
  '',
  '### Removed',
].join('\n'));

const build = (changelog = CHANGELOG, tag = 'v0.2.0') => buildFromChangelog(tag, changelog, REPO);
const lines = (payload) => payload.embeds[0].description.split('\n');

function fakeFetch(behaviour) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return behaviour(url, init); };
  fn.calls = calls;
  return fn;
}

function io() {
  const out = []; const err = [];
  return { out: (s) => out.push(String(s)), err: (s) => err.push(String(s)), outText: () => out.join('\n'), errText: () => err.join('\n') };
}

function withChangelog(text, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'discord-announce-'));
  try { const file = join(dir, 'CHANGELOG.md'); writeFileSync(file, text); return fn(file); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const args = (file, cmd = 'post', tag = 'v0.2.0') => [cmd, '--tag', tag, '--changelog', file, '--repo', REPO];

test('message: title with the version and an emoji, one embed, empty content', () => {
  const p = build();
  assert.equal(p.content, '');
  assert.equal(p.embeds.length, 1);
  assert.match(p.embeds[0].title, /^\p{Extended_Pictographic}/u);
  assert.match(p.embeds[0].title, /Kynes 0\.2\.0/);
  assert.equal(p.embeds[0].url, RELEASE_URL);
});

test('message: one part per changelog heading, each with its emoji, in a fixed order', () => {
  const text = build().embeds[0].description;
  const at = ['✨ New', '🛠️ Fixed', '🔧 Changed', '🔒 Security', '🗑️ Removed'].map((h) => text.indexOf(h));
  assert.ok(at.every((i) => i >= 0), `every part is present: ${at}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'New, Fixed, Changed, Security, Removed in that order');
});

test('message: every entry line starts with an emoji', () => {
  const entries = lines(build()).filter((l) => l && !l.startsWith('**') && !l.includes('http'));
  assert.equal(entries.length, 7);
  for (const l of entries) assert.match(l, /^\p{Extended_Pictographic}/u, l);
});

test('message: a part that the section does not have is left out', () => {
  const text = build(CHANGELOG.replace(/### Security[\s\S]*?(?=### Removed)/, '')).embeds[0].description;
  assert.ok(!text.includes('Security'));
  assert.ok(text.includes('✨ New'));
});

test('fallback: the bold headline of each entry, without issue references, full stop or code formatting', () => {
  const text = build().embeds[0].description;
  for (const want of ['Storm radar', 'Short links, again', 'The Spice rows work', 'A worm no longer jumps', 'Names follow the game', 'The page checks a header', 'The old switch']) {
    assert.ok(lines(build()).some((l) => l.endsWith(` ${want}`)), `a line ends with "${want}"`);
  }
  assert.ok(!/#\d/.test(text), 'no issue number');
  assert.ok(!text.includes('`'), 'no code formatting');
  assert.ok(!text.includes('must not appear'), 'only the headline, not the rest of the entry');
  assert.ok(!text.includes('**Storm'), 'no bold marks round a headline');
});

test('fallback: an entry without a bold headline uses its first sentence', () => {
  const log = CHANGELOG.replace('- **A worm no longer jumps.** Details.', '- A worm no longer jumps (#9). The rest is detail.');
  assert.ok(lines(build(log)).some((l) => l.endsWith(' A worm no longer jumps')));
});

test('player notes: when the block exists only its lines are used', () => {
  const p = build(WITH_NOTES);
  const text = p.embeds[0].description;
  for (const want of ['A radar ring now shows round every storm', 'Worms no longer jump about on the map', 'Names now match the game', 'The page is safer to open', 'The old switch is gone', 'A plain line with no label']) {
    assert.ok(text.includes(want), want);
  }
  for (const gone of ['Storm radar', 'Short links', 'worm no longer jumps', 'Names follow the game', 'The page checks a header']) assert.ok(!text.includes(gone), `${gone} is not used`);
  assert.ok(!text.includes('Player notes'), 'the block name is not shown');
});

test('player notes: the label picks the part, an unlabelled line goes under News, labels are not repeated in the line', () => {
  const text = build(WITH_NOTES).embeds[0].description;
  assert.ok(text.indexOf('✨ New') < text.indexOf('A radar ring'));
  assert.ok(text.indexOf('🛠️ Fixed') < text.indexOf('Worms no longer jump'));
  assert.ok(text.indexOf('📣 News') >= 0 && text.indexOf('📣 News') < text.indexOf('A plain line with no label'));
  assert.ok(!text.includes('New: A radar'), 'the label is removed');
  assert.ok(!text.includes('Fixed: Worms'), 'the label is removed');
});

test('player notes: an empty block falls back to the headlines', () => {
  const log = CHANGELOG.replace('### Removed', '### Player notes\n\n### Removed');
  assert.ok(build(log).embeds[0].description.includes('Storm radar'));
});

test('link: the description ends with the link to the release page', () => {
  const l = lines(build());
  assert.ok(l[l.length - 1].includes(RELEASE_URL));
});

test('truncation: whole lines only, never over the limit, a count of the rest and the link kept', () => {
  const many = Array.from({ length: 300 }, (_, i) => `- **Entry number ${i} with a fairly long headline to fill the space (#${i}).** Details.`).join('\n');
  const log = `## [0.2.0] - 2026-12-20\n\n### Added\n\n${many}\n\n### Fixed\n\n- **A fix.**\n`;
  const p = build(log);
  const text = p.embeds[0].description;
  assert.ok(text.length <= 4096, `Discord's limit for an embed description is 4096, this is ${text.length}`);
  assert.ok(text.length <= MAX_DESCRIPTION_CHARS, `length ${text.length}`);
  assert.ok(text.length > 3000, 'the cut is made close to the limit, not far below it');
  const l = lines(p);
  const shown = l.filter((x) => /^\p{Extended_Pictographic}\S* Entry number \d+ with a fairly long headline to fill the space$/u.test(x));
  assert.ok(shown.length > 10 && shown.length < 300, `shown ${shown.length}`);
  // every entry line that is there is whole, and they are the first ones in order
  shown.forEach((x, i) => assert.ok(x.endsWith(`Entry number ${i} with a fairly long headline to fill the space`), x));
  const more = l.find((x) => /and \d+ more: see the full notes/.test(x));
  assert.ok(more, 'a line says how many are left');
  assert.equal(Number(/and (\d+) more/.exec(more)[1]), 301 - shown.length);
  assert.ok(l[l.length - 1].includes(RELEASE_URL), 'the link is last');
  assert.ok(!text.includes('🛠️ Fixed'), 'a heading whose entries were all cut is not shown');
});

test('truncation: a release that fits is not cut and has no "more" line', () => {
  assert.ok(!build().embeds[0].description.includes('more: see the full notes'));
});

test('truncation: a single very long line is shortened with an ellipsis, never over the limit', () => {
  const log = `## [0.2.0] - 2026-12-20\n\n### Added\n\n- **${'word '.repeat(2000)}**\n`;
  const text = build(log).embeds[0].description;
  assert.ok(text.length <= MAX_DESCRIPTION_CHARS);
  assert.ok(text.includes('…'));
});

test('mentions: allowed_mentions parses nothing and @everyone, @here and role or user mentions are neutralised', () => {
  const log = CHANGELOG.replace('**Storm radar (#12).**', '**Ping @everyone and @here and <@&12345> and <@!678> and <@678> and @Everyone.**');
  const p = build(log);
  assert.deepEqual(p.allowed_mentions, { parse: [] });
  const text = JSON.stringify(p);
  assert.ok(!/@everyone|@here|<@/i.test(text), text);
  assert.ok(!/@(?!\u200b)/.test(p.embeds[0].description), 'every @ is followed by a zero-width space');
  assert.ok(p.embeds[0].description.includes('Ping'), 'the words stay');
});

test('neutralise: plain text is unchanged', () => {
  assert.equal(neutralise('Storms are smoother'), 'Storms are smoother');
  assert.ok(!neutralise('x @everyone y').includes('@everyone'));
});

test('only a final release is announced', () => {
  for (const tag of ['v0.2.0-rc.1', 'v0.2.0-beta.2', 'v0.2.0-alpha.1', 'nonsense', '0.2.0']) assert.throws(() => build(CHANGELOG, tag), /final|release tag/, tag);
});

test('a version without a changelog section cannot be built', () => {
  assert.throws(() => build(CHANGELOG, 'v0.9.9'), /no .*section/i);
});

test('webhook check: only https discord.com and discordapp.com webhook addresses pass', () => {
  assert.equal(validateWebhook(FAKE_URL).ok, true);
  assert.equal(validateWebhook(FAKE_URL.replace('discord.com', 'discordapp.com')).ok, true);
  // the addresses that the Discord PTB and Canary clients copy
  assert.equal(validateWebhook(FAKE_URL.replace('discord.com', 'ptb.discord.com')).ok, true);
  assert.equal(validateWebhook(FAKE_URL.replace('discord.com', 'canary.discord.com')).ok, true);
  const bad = [
    '', undefined, null, 42, 'not a url',
    FAKE_URL.replace('https', 'http'),
    FAKE_URL.replace('discord.com', 'example.com'),
    FAKE_URL.replace('discord.com', 'discord.com.example.com'),
    FAKE_URL.replace('discord.com', 'evil.discord.com'),
    FAKE_URL.replace('discord.com', 'ptb.discord.com.example.com'),
    FAKE_URL.replace('https://discord.com', 'https://ptb.discord.com@example.com'),
    FAKE_URL.replace('https://discord.com', 'http://canary.discord.com'),
    `https://discord.com@example.com/api/webhooks/987654321/${TOKEN}`,
    `https://user:pw@discord.com/api/webhooks/987654321/${TOKEN}`,
    `https://example.com/?u=${FAKE_URL}`,
    FAKE_URL.replace('discord.com', 'discord.com:8443'),
    'https://discord.com/api/webhooks/987654321',
    'https://discord.com/api/other/987654321/abc',
    `${FAKE_URL}?x=1`,
    `${FAKE_URL}#frag`,
    `file:///api/webhooks/987654321/${TOKEN}`,
  ];
  for (const b of bad) assert.equal(validateWebhook(b).ok, false, String(b));
});

test('redact: the address, its token and the path are removed from any text', () => {
  const text = redact(`failed for ${FAKE_URL} and ${TOKEN} again /api/webhooks/987654321/${TOKEN}`, FAKE_URL);
  assert.ok(!text.includes(TOKEN));
  assert.ok(!text.includes('987654321'));
  assert.ok(!text.includes(FAKE_URL));
  assert.equal(redact('nothing here', FAKE_URL), 'nothing here');
});

test('post: sends one JSON POST of the payload with a timeout signal and no redirects', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const payload = build();
  const r = await post(payload, { url: FAKE_URL, fetch: f });
  assert.equal(r.status, 'posted');
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, FAKE_URL);
  assert.equal(init.method, 'POST');
  assert.match(init.headers['content-type'], /application\/json/);
  assert.deepEqual(JSON.parse(init.body), payload);
  assert.ok(init.signal, 'a timeout signal');
  assert.equal(init.redirect, 'error');
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('post: a rejected fetch does not throw and the result holds no address', async () => {
  const f = fakeFetch(() => { throw new TypeError(`fetch failed for ${FAKE_URL}`, { cause: new Error(`ECONNREFUSED ${FAKE_URL}`) }); });
  const r = await post(build(), { url: FAKE_URL, fetch: f });
  assert.equal(r.status, 'failed');
  assert.ok(!JSON.stringify(r).includes(TOKEN));
  assert.ok(!JSON.stringify(r).includes('987654321'));
});

test('post: a 500 answer is a failure, not a throw, and the body of the answer is not repeated', async () => {
  const f = fakeFetch(() => ({ ok: false, status: 500, text: async () => `oops ${FAKE_URL}` }));
  const r = await post(build(), { url: FAKE_URL, fetch: f });
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /500/);
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('post: a post that never answers times out', async () => {
  const f = fakeFetch((_u, init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason))));
  const r = await post(build(), { url: FAKE_URL, fetch: f, timeoutMs: 20 });
  assert.equal(r.status, 'failed');
  assert.match(r.reason, /time/i);
});

test('main build: prints the payload as JSON, needs no secret and posts nothing', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file, 'build'), { env: {}, fetch: f, io: o }));
  assert.equal(code, 0);
  assert.equal(f.calls.length, 0);
  const p = JSON.parse(o.outText());
  assert.equal(p.embeds[0].url, RELEASE_URL);
  assert.deepEqual(p.allowed_mentions, { parse: [] });
});

test('main build: a candidate tag is refused (exit 1)', async () => {
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file, 'build', 'v0.2.0-rc.1'), { env: {}, io: o }));
  assert.equal(code, 1);
  assert.match(o.errText(), /final/);
});

test('main post: no secret set is skipped with exit 0 and no request', async () => {
  for (const env of [{}, { [WEBHOOK_ENV]: '' }, { [WEBHOOK_ENV]: '   ' }]) {
    const f = fakeFetch(() => ({ ok: true, status: 204 }));
    const o = io();
    const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env, fetch: f, io: o }));
    assert.equal(code, 0);
    assert.equal(f.calls.length, 0);
    assert.ok(o.outText().includes('DISCORD_RELEASE_WEBHOOK_URL not set: skipping'), o.outText() + o.errText());
  }
});

test('main post: an address that is not a Discord webhook is refused with exit 0, no request and no echo', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const bad = 'http://internal.example.test/api/webhooks/987654321/' + TOKEN;
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env: { [WEBHOOK_ENV]: bad }, fetch: f, io: o }));
  assert.equal(code, 0);
  assert.equal(f.calls.length, 0);
  assert.match(o.outText() + o.errText(), /warning/i);
  assert.ok(!(o.outText() + o.errText()).includes(TOKEN));
  assert.ok(!(o.outText() + o.errText()).includes('internal.example.test'));
});

test('main post: a good post exits 0 and prints neither the address nor its token', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: f, io: o }));
  assert.equal(code, 0);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, FAKE_URL);
  const all = o.outText() + o.errText();
  assert.ok(!all.includes(TOKEN) && !all.includes('987654321') && !all.includes('webhooks'), all);
  assert.match(all, /v0\.2\.0/);
});

test('main post: a failing fetch (rejects with the address in its message) warns, exits 0 and leaks nothing', async () => {
  const f = fakeFetch(() => { throw new Error(`connect failed: ${FAKE_URL}`); });
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: f, io: o }));
  assert.equal(code, 0);
  const all = o.outText() + o.errText();
  assert.match(all, /warning/i);
  assert.ok(!all.includes(TOKEN) && !all.includes('987654321') && !all.includes('webhooks'), all);
});

test('main post: a 500 answer warns, exits 0 and leaks nothing', async () => {
  const f = fakeFetch(() => ({ ok: false, status: 500, text: async () => FAKE_URL }));
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: f, io: o }));
  assert.equal(code, 0);
  const all = o.outText() + o.errText();
  assert.match(all, /warning/i);
  assert.match(all, /500/);
  assert.ok(!all.includes(TOKEN) && !all.includes('987654321'), all);
});

test('main post: a candidate tag is not announced (exit 0, no request)', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  const code = await withChangelog(CHANGELOG, (file) => main(args(file, 'post', 'v0.2.0-rc.1'), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: f, io: o }));
  assert.equal(code, 0);
  assert.equal(f.calls.length, 0);
  assert.match(o.outText() + o.errText(), /final/);
});

test('main post: a changelog that cannot be read or has no section is a warning with exit 0 (never fails a release), no request', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  const code = await main(args(join(tmpdir(), 'no-such-changelog-file.md')), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: f, io: o });
  assert.equal(code, 0);
  assert.equal(f.calls.length, 0);
  assert.ok(!(o.outText() + o.errText()).includes(TOKEN));
});

test('main: wrong usage is exit 2', async () => {
  const o = io();
  assert.equal(await main([], { env: {}, io: o }), 2);
  assert.equal(await main(['frobnicate', '--tag', 'v0.2.0'], { env: {}, io: o }), 2);
  assert.equal(await main(['build'], { env: {}, io: o }), 2);
  assert.equal(await main(['build', '--tag', 'v0.2.0', '--bogus'], { env: {}, io: o }), 2);
  assert.equal(await main(['build', '--tag', 'v0.2.0', '--repo', 'not a repo'], { env: {}, io: o }), 2);
});

test('the command line: build prints JSON; post with no secret skips; post with a foreign host is refused (no network in any of them)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'discord-announce-cli-'));
  try {
    const file = join(dir, 'CHANGELOG.md');
    writeFileSync(file, CHANGELOG);
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
    const built = execFileSync(process.execPath, [SCRIPT, 'build', '--tag', 'v0.2.0', '--changelog', file, '--repo', REPO], { encoding: 'utf8', env });
    assert.equal(JSON.parse(built).embeds[0].url, RELEASE_URL);
    const skipped = spawnSync(process.execPath, [SCRIPT, 'post', '--tag', 'v0.2.0', '--changelog', file, '--repo', REPO], { encoding: 'utf8', env });
    assert.equal(skipped.status, 0);
    assert.ok(skipped.stdout.includes('DISCORD_RELEASE_WEBHOOK_URL not set: skipping'));
    const foreign = spawnSync(process.execPath, [SCRIPT, 'post', '--tag', 'v0.2.0', '--changelog', file, '--repo', REPO], { encoding: 'utf8', env: { ...env, [WEBHOOK_ENV]: `https://example.invalid/api/webhooks/987654321/${TOKEN}` } });
    assert.equal(foreign.status, 0);
    assert.ok(!(foreign.stdout + foreign.stderr).includes(TOKEN));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('post: the timeout keeps the process alive until it fires (a fetch that never answers must not end the process silently)', () => {
  // nothing but the timeout is pending in this child: with an unreferenced timer node would exit with "unsettled top-level await" before it fired
  const code = [
    `import { post } from ${JSON.stringify(pathToFileURL(SCRIPT).href)};`,
    "const f = (_u, init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)));",
    "const r = await post({}, { url: 'https://discord.com/api/webhooks/1/abc', fetch: f, timeoutMs: 50 });",
    'console.log(JSON.stringify(r));',
  ].join('\n');
  const done = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000 });
  assert.equal(done.status, 0, done.stderr);
  assert.equal(JSON.parse(done.stdout).status, 'failed');
  assert.match(done.stdout, /timed out/);
});

// ---- review findings: markdown, links and invisible characters must not reach the public post (M1, L5) ----
// invisible characters are written as code points, never typed into the source (a file with bidi characters is flagged by the scanners)
const CP = (n) => String.fromCodePoint(n);
const entry = (headlineText) => `## [0.2.0] - 2026-12-20\n\n### Fixed\n\n- **${headlineText}** Details.\n`;
const entryLines = (changelog) => lines(build(changelog)).filter((l) => l.startsWith('🩹'));

test('markdown: a masked link keeps its words and loses the address', () => {
  const [l] = entryLines(entry('[Download the 0.2.0 fix](https://update.example/x)'));
  assert.equal(l, '🩹 Download the 0.2.0 fix');
  assert.ok(!JSON.stringify(build(entry('[Download the fix](https://update.example/x)'))).includes('update.example'));
});

test('markdown: a bare address is dropped', () => {
  for (const text of ['See https://update.example/x for it', 'See http://update.example now', 'Go to www.update.example/x now']) {
    const [l] = entryLines(entry(text));
    assert.ok(!/update\.example|https?:/.test(l), l);
    assert.match(l, /^🩹 (See|Go to)/);
  }
});

test('markdown: <...> tokens (channels, commands, timestamps, autolinks) are dropped', () => {
  const [l] = entryLines(entry('Look in <#123456> and </ping:99> at <t:1700000000:R> or <https://update.example/x> today'));
  assert.ok(!/[<>]/.test(l) && !l.includes('update.example') && !l.includes('1700000000'), l);
  assert.match(l, /Look in/);
  assert.match(l, /today$/);
});

test('markdown: heading, subtext and quote marks at the start of a line are dropped', () => {
  for (const text of ['# Big words', '-# Small words', '> Quoted words', '### Third']) {
    const [l] = entryLines(entry(text));
    assert.match(l, /^🩹 [A-Z]/, l);
  }
});

test('markdown: emphasis, spoiler and strike marks are escaped so the line is plain text', () => {
  const [l] = entryLines(entry('Some ||hidden|| and *stars* and _under_ and ~~gone~~ and a > b'));
  const body = l.slice('🩹 '.length);
  assert.ok(!/(?<!\\)[*_~|>]/.test(body), `every mark is escaped: ${body}`);
  assert.ok(body.includes('\\|\\|hidden\\|\\|'));
});

test('markdown: Player notes lines are cleaned the same way', () => {
  const log = CHANGELOG.replace('### Removed', '### Player notes\n\n- Fixed: [click](https://update.example/x) **now** <#42>\n\n### Removed');
  const text = build(log).embeds[0].description;
  assert.ok(!text.includes('update.example') && !text.includes('<#42>') && !text.includes('(http'));
  assert.ok(text.includes('🩹 click \\*\\*now\\*\\*'));
});

test('invisible characters: direction overrides, zero-width and other format characters are removed from the text', () => {
  const [l] = entryLines(entry(`Pay${CP(0x202e)}example.com${CP(0x200b)}${CP(0x2066)} now${CP(7)} ok${CP(0x200d)}`));
  const body = l.slice('🩹 '.length);
  assert.ok(!/[\p{Cf}\p{Cc}]/u.test(body), JSON.stringify(body));
  assert.ok(body.startsWith('Payexample.com'));
});

test('invisible characters: the only format character left in the message is the space that keeps a mention from pinging', () => {
  const text = build(CHANGELOG.replace('**Storm radar (#12).**', `**Ping @everyone ${CP(0x202e)} now.**`)).embeds[0].description;
  const left = [...text].filter((c) => /\p{Cf}/u.test(c));
  assert.deepEqual([...new Set(left)], ['\u200b']);
});

test('annotations: every refusal and failure is a ::warning:: line the run shows, still without the address (review L2)', async () => {
  const cases = [
    ['invalid address', { [WEBHOOK_ENV]: 'http://internal.example.test/api/webhooks/987654321/' + TOKEN }, () => ({ ok: true, status: 204 })],
    ['rejected fetch', { [WEBHOOK_ENV]: FAKE_URL }, () => { throw new Error(FAKE_URL); }],
    ['HTTP 500', { [WEBHOOK_ENV]: FAKE_URL }, () => ({ ok: false, status: 500 })],
    ['HTTP 429', { [WEBHOOK_ENV]: FAKE_URL }, () => ({ ok: false, status: 429 })],
  ];
  for (const [name, env, behaviour] of cases) {
    const o = io();
    const code = await withChangelog(CHANGELOG, (file) => main(args(file), { env, fetch: fakeFetch(behaviour), io: o }));
    assert.equal(code, 0, name);
    assert.ok(o.errText().startsWith('::warning::'), `${name}: ${o.errText()}`);
    assert.ok(!o.errText().includes('\n'), 'one line');
    assert.ok(!(o.outText() + o.errText()).includes(TOKEN), name);
  }
  const o = io();
  await main(args(join(tmpdir(), 'no-such-changelog-file.md')), { env: { [WEBHOOK_ENV]: FAKE_URL }, fetch: fakeFetch(() => ({ ok: true, status: 204 })), io: o });
  assert.ok(o.errText().startsWith('::warning::'), o.errText());
});

// ---- the release workflow and the docs (review M2, L1, L3, L4, L7) ----
const ROOT = join(dirname(SCRIPT), '..');
const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');

// the text of one job of the workflow: from its "  name:" line to the next job (a two-space key) or the end
function jobBlock(name) {
  const all = WORKFLOW.split('\n');
  const from = all.indexOf(`  ${name}:`);
  assert.ok(from >= 0, `the job ${name} exists`);
  let to = all.length;
  for (let i = from + 1; i < all.length; i += 1) if (/^ {2}[a-z][\w-]*:$/.test(all[i])) { to = i; break; }
  return all.slice(from, to);
}
const keyOf = (block, key) => block.find((l) => l.startsWith(`    ${key}:`))?.slice(`    ${key}:`.length).trim();

// a GitHub "if" made of == comparisons joined by && (all the workflow uses); anything else throws, so a new form must be added here on purpose
function evalIf(expr, ctx) {
  return expr.split(' && ').every((clause) => {
    const m = /^([\w.]+) == '([^']*)'$/.exec(clause.trim());
    if (!m) throw new Error(`cannot evaluate: ${clause}`);
    return String(m[1].split('.').reduce((o, k) => o?.[k], ctx) ?? '') === m[2];
  });
}

test('workflow: announce runs for a final that this run published, and for nothing else', () => {
  const block = jobBlock('announce');
  assert.equal(keyOf(block, 'needs'), '[verify, release]');
  const cond = keyOf(block, 'if');
  const ctx = (stage, published) => ({ needs: { verify: { outputs: { stage } }, release: { outputs: { published } } } });
  assert.equal(evalIf(cond, ctx('final', 'true')), true, 'a published final is announced');
  assert.equal(evalIf(cond, ctx('final', '')), false, 'a final that was already published (no output) is not');
  assert.equal(evalIf(cond, ctx('final', 'false')), false);
  for (const stage of ['rc', 'beta', 'alpha']) assert.equal(evalIf(cond, ctx(stage, 'true')), false, `${stage} is never announced`);
  assert.equal(keyOf(block, 'continue-on-error'), 'true');
  assert.deepEqual(block.slice(block.indexOf('    permissions:'), block.indexOf('    permissions:') + 2).map((l) => l.trim()), ['permissions:', 'contents: read']);
});

test('workflow: the webhook comes from the discord-release environment, read in one step and nowhere else', () => {
  const block = jobBlock('announce');
  assert.equal(keyOf(block, 'environment'), 'discord-release');
  assert.equal(keyOf(block, 'env'), undefined, 'no job-level env');
  const uses = block.filter((l) => l.includes('DISCORD_RELEASE_WEBHOOK_URL'));
  assert.equal(uses.length, 1, 'exactly one step env line');
  assert.ok(uses.some((l) => /^ {10}DISCORD_RELEASE_WEBHOOK_URL: \$\{\{ secrets\.DISCORD_RELEASE_WEBHOOK_URL \}\}$/.test(l)));
  assert.ok(!block.some((l) => /set -x|--webhook|echo .*WEBHOOK/.test(l)));
  for (const other of ['verify', 'release']) assert.ok(!jobBlock(other).some((l) => l.includes('DISCORD_RELEASE_WEBHOOK_URL')), `${other} never sees it`);
});

test('workflow: announce checks out the verified commit, not the tag name', () => {
  const block = jobBlock('announce');
  const checkout = block.findIndex((l) => l.includes('actions/checkout@'));
  assert.ok(checkout >= 0);
  const ref = block.slice(checkout, checkout + 6).find((l) => l.trim().startsWith('ref:'));
  assert.equal(ref.trim(), 'ref: ${{ needs.verify.outputs.sha }}');
  assert.ok(/uses: actions\/checkout@[0-9a-f]{40} /.test(block[checkout]), 'pinned to a full commit');
});

test('workflow: published=true is set only by the final branch, right after the edit that publishes it, and the read-back cannot undo it', () => {
  const block = jobBlock('release');
  assert.equal(keyOf(block, 'outputs'), '');
  assert.ok(block.includes('      published: ${{ steps.publish.outputs.published }}'));
  const echoes = block.map((l, i) => [l, i]).filter(([l]) => l.includes('published=true'));
  assert.equal(echoes.length, 1);
  const at = echoes[0][1];
  const publish = block.findIndex((l) => l.includes('gh release edit "$TAG" --draft=false --prerelease=false --latest') && !l.includes('--latest='));
  const otherBranch = block.findIndex((l, i) => i > publish && l === '          else');
  assert.ok(publish >= 0 && at === publish + 1, 'the line after the edit that makes the final public');
  assert.ok(otherBranch > at, 'inside the final branch, before the candidate branch');
  const view = block.filter((l) => l.includes('gh release view "$TAG"')).pop();
  assert.ok(view.includes('||'), 'a failed read-back must not fail the job after the release is public (it would skip announce for good)');
});

test('docs: the secret lives in the discord-release environment, limited to v* tags, not in the repository secrets', () => {
  const docs = readFileSync(join(ROOT, 'docs', 'RELEASING.md'), 'utf8');
  assert.ok(docs.includes('discord-release'));
  assert.match(docs, /Environments/);
  assert.match(docs, /\bv\*/);
  assert.ok(!/New repository secret/i.test(docs));
  assert.ok(docs.includes('### Player notes'), 'the Player notes example is in the docs');
});

test('changelog: a released section is never rewritten (0.1.2 is out and has no Player notes)', () => {
  const log = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const released = changelogSection(log, '0.1.2');
  assert.ok(released);
  assert.ok(!released.includes('Player notes'));
});

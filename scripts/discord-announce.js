#!/usr/bin/env node
// Release news for Discord, posted after a FINAL release is published (issue #103). Standard library only.
//
//   node scripts/discord-announce.js build --tag vX.Y.Z --changelog CHANGELOG.md --repo owner/name
//   node scripts/discord-announce.js post  --tag vX.Y.Z --changelog CHANGELOG.md --repo owner/name
//
// `build` prints the message (the JSON a webhook takes) and posts nothing: a dry run that needs no secret.
// `post` builds the same message and posts it to the webhook address in the environment variable DISCORD_RELEASE_WEBHOOK_URL, and only
// from there: it is never an argument, never printed, never written to a file, never in the message, and every text this script prints
// has it taken out first (see redact). `post` never fails a release: no secret, a value that is not a Discord webhook address, a
// network error, a timeout or a non-2xx answer each print one warning (a ::warning:: annotation, so the run shows it; without the address) and exit 0. A candidate tag is never announced.
//
// The text comes from the version's CHANGELOG.md section. A `### Player notes` block, when the section has one, is used on its own
// (plain-language lines, each optionally starting with New:, Fixed:, Changed:, Security: or Removed: to pick its part; a line with no
// label goes under News). Without it, the bold headline of each entry under Added, Fixed, Changed, Security and Removed is used, with
// issue references, the closing full stop and code formatting dropped.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { changelogSection, parseTag } from './release-check.js';

export const WEBHOOK_ENV = 'DISCORD_RELEASE_WEBHOOK_URL';
// Discord allows 4096 characters in an embed description; this leaves room (its count differs from JavaScript's for some emoji).
export const MAX_DESCRIPTION_CHARS = 3800;
const MAX_LINE_CHARS = 300;
const MORE_RESERVE = 60; // room for the "and N more" line while entries are being cut
const DEFAULT_TIMEOUT_MS = 10000;
// the hosts of the stable, PTB and Canary clients and the old domain: the address as the Discord client copies it
const WEBHOOK_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);
const WEBHOOK_PATH = /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ZWSP = '\u200b';

// What the part is called, the emoji of its title and the emoji that starts each of its lines, in the order shown.
const PARTS = [
  { key: 'News', title: '📣 News', bullet: '📣' },
  { key: 'Added', title: '✨ New', bullet: '🌟' },
  { key: 'Fixed', title: '🛠️ Fixed', bullet: '🩹' },
  { key: 'Changed', title: '🔧 Changed', bullet: '🔁' },
  { key: 'Security', title: '🔒 Security', bullet: '🛡️' },
  { key: 'Removed', title: '🗑️ Removed', bullet: '➖' },
];
const LABELS = { new: 'Added', added: 'Added', fixed: 'Fixed', changed: 'Changed', security: 'Security', removed: 'Removed' };

// Nothing in the text may ping anyone: a zero-width space breaks @everyone, @here, <@id>, <@!id> and <@&role>. allowed_mentions is empty as well.
export function neutralise(text) {
  return String(text).replace(/<(?=@)/g, `<${ZWSP}`).replace(/@(?!\u200b)/g, `@${ZWSP}`);
}

// Takes the webhook address out of any text, with the id and token parts of its path, so an error can be printed safely.
export function redact(text, url) {
  let out = String(text);
  const secret = typeof url === 'string' ? url.trim() : '';
  if (!secret) return out;
  const pieces = [secret];
  try {
    for (const seg of new URL(secret).pathname.split('/')) if (seg.length >= 4 && seg !== 'api' && seg !== 'webhooks') pieces.push(seg);
  } catch { /* not a URL: the whole value is replaced below */ }
  pieces.sort((a, b) => b.length - a.length);
  for (const piece of pieces) out = out.split(piece).join('[removed]');
  return out;
}

// {ok: true} for an https address on discord.com or discordapp.com of the form /api/webhooks/ID/TOKEN, else {ok: false, reason}. The reason never repeats the value.
export function validateWebhook(value) {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, reason: 'it is empty' };
  let u;
  try { u = new URL(value.trim()); } catch { return { ok: false, reason: 'it is not an address' }; }
  if (u.protocol !== 'https:') return { ok: false, reason: 'it is not https' };
  if (!WEBHOOK_HOSTS.has(u.hostname)) return { ok: false, reason: 'its host is not discord.com, discordapp.com, ptb.discord.com or canary.discord.com' };
  if (u.username || u.password || u.port) return { ok: false, reason: 'it has a user, password or port' };
  if (u.search || u.hash) return { ok: false, reason: 'it has a query or fragment' };
  if (!WEBHOOK_PATH.test(u.pathname)) return { ok: false, reason: 'its path is not /api/webhooks/ID/TOKEN' };
  return { ok: true, url: value.trim() };
}

// the text of an entry as a player reads it, as plain text: no links, addresses, <...> tokens, issue references, code formatting or closing
// full stop, no invisible or direction-changing characters, no markdown (the characters that make it are escaped), one line, no ping
function tidy(text) {
  const cleaned = text
    .replace(/\s+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [words](address) keeps the words
    .replace(/<[^>]*>/g, '') // <#channel>, </command:id>, <t:time>, <https://...>
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/\s*\(\s*#\d+(?:\s*,\s*#\d+)*\s*\)/g, '')
    .replace(/`/g, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, '') // controls, zero-width, bidi overrides: none can be kept
    .replace(/^[\s#>-]+/, '') // a heading, subtext or quote mark at the start
    .replace(/[\s.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\*_~|>]/g, '\\$&'); // what is left of emphasis, spoiler, strike and quote marks shows as itself
  let line = neutralise(cleaned);
  if (line.length > MAX_LINE_CHARS) {
    const cut = line.slice(0, MAX_LINE_CHARS - 1);
    const space = cut.lastIndexOf(' ');
    line = `${(space > MAX_LINE_CHARS / 2 ? cut.slice(0, space) : cut).replace(/\\+$/, '').trimEnd()}…`;
  }
  return line;
}

// the text of one changelog entry line: the bold headline, else the first sentence
function headline(entry) {
  const bold = /^[-*]\s+\*\*(.+?)\*\*/.exec(entry);
  if (bold) return bold[1];
  const rest = entry.replace(/^[-*]\s+/, '');
  const sentence = /^(.*?[.!?])(?:\s|$)/.exec(rest);
  return sentence ? sentence[1] : rest;
}

// {Added: [line, ...], Fixed: [...], ...} for the section's text (what changelogSection returns)
export function collect(section) {
  const wanted = new Set(PARTS.map((p) => p.key));
  const byHeading = {};
  const notes = [];
  let current = null;
  for (const raw of section.split(/\r?\n/)) {
    const h = /^###\s+(.*?)\s*$/.exec(raw);
    if (h) { current = h[1]; continue; }
    if (current === null || raw.trim() === '') continue;
    if (current === 'Player notes') { notes.push(raw.trim().replace(/^[-*]\s+/, '')); continue; }
    if (wanted.has(current) && /^[-*]\s+/.test(raw)) (byHeading[current] ||= []).push(headline(raw));
  }
  const groups = {};
  if (notes.length > 0) {
    for (const note of notes) {
      const label = /^(new|added|fixed|changed|security|removed)\s*:\s*(.+)$/i.exec(note);
      const key = label ? LABELS[label[1].toLowerCase()] : 'News';
      (groups[key] ||= []).push(tidy(label ? label[2] : note));
    }
  } else {
    for (const [key, entries] of Object.entries(byHeading)) groups[key] = entries.map(tidy);
  }
  for (const key of Object.keys(groups)) groups[key] = groups[key].filter((l) => l !== '');
  return groups;
}

function render(parts) {
  return parts.map((p) => `**${p.title}**\n${p.lines.join('\n')}`).join('\n\n');
}

// The description: the parts, then the link. When the whole thing is too long whole lines are dropped from the end, never cut through.
function describe(groups, footer) {
  const parts = PARTS.filter((p) => groups[p.key]?.length).map((p) => ({ title: p.title, lines: groups[p.key].map((l) => `${p.bullet} ${l}`) }));
  const total = parts.reduce((n, p) => n + p.lines.length, 0);
  if (total === 0) return `See the full release notes.\n\n${footer}`;
  const full = `${render(parts)}\n\n${footer}`;
  if (full.length <= MAX_DESCRIPTION_CHARS) return full;
  const budget = MAX_DESCRIPTION_CHARS - footer.length - 2 - MORE_RESERVE;
  const kept = [];
  let shown = 0;
  let stop = false;
  for (const part of parts) {
    const mine = { title: part.title, lines: [] };
    kept.push(mine);
    for (const line of part.lines) {
      mine.lines.push(line);
      if (render(kept).length > budget) { mine.lines.pop(); stop = true; break; }
      shown += 1;
    }
    if (mine.lines.length === 0) kept.pop();
    if (stop) break;
  }
  const left = total - shown;
  return `${render(kept)}\n\n…and ${left} more: see the full notes\n\n${footer}`;
}

// The message for a final release: one embed, nothing that can ping. Throws for a tag that is not final or a changelog with no section for it.
export function buildFromChangelog(tag, changelogText, repo) {
  const parsed = parseTag(tag);
  if (!parsed) throw new Error(`'${tag}' is not a release tag (vX.Y.Z)`);
  if (parsed.stage !== null) throw new Error(`${tag} is not a final release: only a final release is announced`);
  if (!REPO.test(repo || '')) throw new Error('the repository must be owner/name');
  const section = changelogSection(changelogText, parsed.core);
  if (section === null) throw new Error(`CHANGELOG.md has no '## [${parsed.core}] - YYYY-MM-DD' section`);
  const releaseUrl = `https://github.com/${repo}/releases/tag/${tag}`;
  const name = repo.split('/')[1];
  return {
    content: '',
    embeds: [{
      title: `🚀 ${name.charAt(0).toUpperCase()}${name.slice(1)} ${parsed.core} is out`,
      url: releaseUrl,
      description: describe(collect(section), `📖 Full release notes: ${releaseUrl}`),
      color: 0xc2813b,
    }],
    allowed_mentions: { parse: [] },
  };
}

// One POST of the payload. Never throws; the result never holds the address or anything the other side said.
export async function post(payload, { url, fetch: doFetch = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let res;
  // an explicit timer, not AbortSignal.timeout(): that one is unreferenced, so a request that never answers could end the process silently
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), timeoutMs);
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: controller.signal,
    });
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return { status: 'failed', reason: `no answer within ${timeoutMs} ms (timed out)` };
    const kind = /^[A-Za-z]{1,40}$/.test(e?.name || '') ? e.name : 'error';
    const code = /^[A-Z0-9_]{1,40}$/.test(e?.cause?.code || e?.code || '') ? ` ${e?.cause?.code || e.code}` : '';
    return { status: 'failed', reason: `the request failed (${kind}${code})` };
  } finally {
    clearTimeout(timer);
  }
  if (!res || !res.ok) return { status: 'failed', reason: `Discord answered HTTP ${Number.isInteger(res?.status) ? res.status : 'unknown'}` };
  return { status: 'posted', httpStatus: res.status };
}

function parseArgs(argv) {
  const args = { cmd: argv[0], tag: null, changelog: 'CHANGELOG.md', repo: null };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    const value = () => { i += 1; if (i >= argv.length) throw new Error(`${a} needs a value`); return argv[i]; };
    if (a === '--tag') args.tag = value();
    else if (a === '--changelog') args.changelog = value();
    else if (a === '--repo') args.repo = value();
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

const defaultIo = { out: (s) => console.log(s), err: (s) => console.error(s) };

// Exit codes: 2 wrong usage; `build` 1 when the message cannot be built; `post` never anything but 0 (or 2 for wrong usage).
export async function main(argv, { env = process.env, fetch: doFetch = globalThis.fetch, io = defaultIo, timeoutMs } = {}) {
  let args;
  try { args = parseArgs(argv); } catch (e) { io.err(e.message); return 2; }
  const usage = 'usage: discord-announce.js build|post --tag vX.Y.Z [--changelog FILE] --repo owner/name';
  if (!['build', 'post'].includes(args.cmd) || !args.tag || !args.repo) { io.err(usage); return 2; }
  if (!REPO.test(args.repo)) { io.err('the repository must be owner/name'); return 2; }
  const parsed = parseTag(args.tag);
  if (!parsed) { io.err(`'${args.tag}' is not a release tag (vX.Y.Z)`); return 2; }

  if (args.cmd === 'build') {
    try {
      io.out(JSON.stringify(buildFromChangelog(args.tag, readFileSync(args.changelog, 'utf8'), args.repo), null, 2));
      return 0;
    } catch (e) { io.err(e.message); return 1; }
  }

  // post: from here on nothing may fail the release
  if (parsed.stage !== null) { io.out(`not announced: ${args.tag} is not a final release (only a final release is announced)`); return 0; }
  const raw = typeof env[WEBHOOK_ENV] === 'string' ? env[WEBHOOK_ENV].trim() : '';
  if (raw === '') { io.out(`${WEBHOOK_ENV} not set: skipping`); return 0; }
  const checked = validateWebhook(raw);
  if (!checked.ok) { io.err(`::warning::${WEBHOOK_ENV} is not a Discord webhook address (${checked.reason}): nothing posted`); return 0; }
  try {
    const payload = buildFromChangelog(args.tag, readFileSync(args.changelog, 'utf8'), args.repo);
    const result = await post(payload, { url: checked.url, fetch: doFetch, timeoutMs });
    if (result.status === 'posted') io.out(`posted the release news for ${args.tag} to Discord (HTTP ${result.httpStatus})`);
    else io.err(redact(`::warning::the release news for ${args.tag} was not posted: ${result.reason}`, raw));
  } catch (e) {
    io.err(redact(`::warning::the release news for ${args.tag} was not posted: ${String(e?.message || 'unexpected error').replace(/\s+/g, ' ')}`, raw));
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((code) => process.exit(code));

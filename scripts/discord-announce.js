#!/usr/bin/env node
// Release news for Discord, posted after a FINAL release is published (issue #103). Standard library only.
//
//   node scripts/discord-announce.js build --tag vX.Y.Z --text docs/discord/X.Y.Z.md --repo owner/name
//   node scripts/discord-announce.js post  --tag vX.Y.Z --text docs/discord/X.Y.Z.md --repo owner/name
//
// `build` prints the message (the JSON a webhook takes) and posts nothing: a dry run that needs no secret.
// `post` builds the same message and posts it to the webhook address in the environment variable DISCORD_RELEASE_WEBHOOK_URL, and only
// from there: it is never an argument, never printed, never written to a file, never in the message, and every text this script prints
// has it taken out first (see redact). `post` never fails a release: no secret, a value that is not a Discord webhook address, a
// network error, a timeout or a non-2xx answer each print one warning (a ::warning:: annotation, so the run shows it; without the address) and exit 0. A candidate tag is never announced.
//
// The text is the file docs/discord/X.Y.Z.md of the release (plain text, written for Discord, checked by the pre-tag check of scripts/release-check.js) and
// nothing else, then the link to the release page, which is the formal record and lists everything that changed. The changelog and the release notes are
// never read here. The text is sent as written, except that nothing in it can ping anyone, invisible and direction-changing characters are removed, and
// Discord's <...> tokens (channels, commands, times) are dropped.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseTag } from './release-check.js';

export const WEBHOOK_ENV = 'DISCORD_RELEASE_WEBHOOK_URL';
// Discord allows 4096 characters in an embed description; a Discord post is meant to be short, so the whole description (the text and the link) stays within 1,800.
export const MAX_DESCRIPTION_CHARS = 1800;
const DEFAULT_TIMEOUT_MS = 10000;
// the hosts of the stable, PTB and Canary clients and the old domain: the address as the Discord client copies it
const WEBHOOK_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);
const WEBHOOK_PATH = /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ZWSP = '\u200b';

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

// Discord's markup shown as written: a backslash before * _ ~ | ` and before a # > or -# that starts a line (a heading, a quote, small text). A line that starts
// with "- " stays a list. It runs once, on the finished text: running it twice would escape the backslashes it added.
export function escapeMarkdown(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/[*_~|`]/g, '\\$&')
    .replace(/^([ \t]*)(#|>|-#)/gm, '$1\\$2');
}

// The text as it is posted: Discord's <...> tokens dropped, controls (but not the line breaks) and invisible or direction-changing characters
// removed, Discord's markup escaped, mentions neutralised. The line breaks and the list the maintainer wrote stay.
export function clean(block) {
  return neutralise(escapeMarkdown(String(block)
    .replace(/<[^>\n]*>/g, '')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' ? c : ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim()));
}

// A link or address in the text: the post adds the one link, to the release page, so the text itself holds none.
export const hasLink = (text) => /https?:\/\/|\bwww\./i.test(String(text));

// The description: the text, then the link. When the whole thing is too long, whole lines are dropped from the end of the text (never cut through
// a line), but never the first paragraph: the link always stays.
function describe(block, footer) {
  const full = `${block}\n\n${footer}`;
  if (full.length <= MAX_DESCRIPTION_CHARS) return full;
  const lines = block.split('\n');
  const firstBreak = lines.findIndex((l) => l.trim() === '');
  const keepAtLeast = firstBreak < 0 ? lines.length : firstBreak;
  while (lines.length > keepAtLeast && `${lines.join('\n').trimEnd()}\n…\n\n${footer}`.length > MAX_DESCRIPTION_CHARS) lines.pop();
  let text = lines.join('\n').trimEnd();
  if (text.length + footer.length + 6 > MAX_DESCRIPTION_CHARS) {
    const room = MAX_DESCRIPTION_CHARS - footer.length - 6;
    const cutAt = text.slice(0, room - 1);
    const space = cutAt.lastIndexOf(' ');
    text = (space > room / 2 ? cutAt.slice(0, space) : cutAt).trimEnd();
  }
  return `${text}…\n\n${footer}`;
}

// The message for a final release: one embed, nothing that can ping. Throws for a tag that is not final or a text with under 20 characters.
export function buildFromText(tag, text, repo) {
  const parsed = parseTag(tag);
  if (!parsed) throw new Error(`'${tag}' is not a release tag (vX.Y.Z)`);
  if (parsed.stage !== null) throw new Error(`${tag} is not a final release: only a final release is announced`);
  if (!REPO.test(repo || '')) throw new Error('the repository must be owner/name');
  if (hasLink(text ?? '')) throw new Error(`docs/discord/${parsed.core}.md has a link or address: the post adds the link to the release page itself, write plain text`);
  const block = clean(text ?? '');
  if (block.length < 20) throw new Error(`docs/discord/${parsed.core}.md has no text (at least 20 characters): nothing to announce`);
  const releaseUrl = `https://github.com/${repo}/releases/tag/${tag}`;
  const name = repo.split('/')[1];
  return {
    content: '',
    embeds: [{
      title: `🗺️ ${name.charAt(0).toUpperCase()}${name.slice(1)} patch notes: v${parsed.core}`,
      url: releaseUrl,
      description: describe(block, `📜 Full list of every change: ${releaseUrl}`),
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
  const args = { cmd: argv[0], tag: null, text: null, repo: null };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    const value = () => { i += 1; if (i >= argv.length) throw new Error(`${a} needs a value`); return argv[i]; };
    if (a === '--tag') args.tag = value();
    else if (a === '--text') args.text = value();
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
  const usage = 'usage: discord-announce.js build|post --tag vX.Y.Z [--text FILE] --repo owner/name';
  if (!['build', 'post'].includes(args.cmd) || !args.tag || !args.repo) { io.err(usage); return 2; }
  if (!REPO.test(args.repo)) { io.err('the repository must be owner/name'); return 2; }
  const parsed = parseTag(args.tag);
  if (!parsed) { io.err(`'${args.tag}' is not a release tag (vX.Y.Z)`); return 2; }
  const textFile = args.text || `docs/discord/${parsed.core}.md`;

  if (args.cmd === 'build') {
    try {
      io.out(JSON.stringify(buildFromText(args.tag, readFileSync(textFile, 'utf8'), args.repo), null, 2));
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
    const payload = buildFromText(args.tag, readFileSync(textFile, 'utf8'), args.repo);
    const result = await post(payload, { url: checked.url, fetch: doFetch, timeoutMs });
    if (result.status === 'posted') io.out(`posted the release news for ${args.tag} to Discord (HTTP ${result.httpStatus})`);
    else io.err(redact(`::warning::the release news for ${args.tag} was not posted: ${result.reason}`, raw));
  } catch (e) {
    io.err(redact(`::warning::the release news for ${args.tag} was not posted: ${String(e?.message || 'unexpected error').replace(/\s+/g, ' ')}`, raw));
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((code) => process.exit(code));

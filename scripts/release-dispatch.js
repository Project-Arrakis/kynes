#!/usr/bin/env node
// Tells a repository that follows Kynes releases that a release was published: one repository_dispatch event with the tag and nothing else.
// Standard library only.
//
//   node scripts/release-dispatch.js check              is the notification set up? (the notify job's first step; writes enabled=true|false to GITHUB_OUTPUT)
//   node scripts/release-dispatch.js send --tag vX.Y.Z  sends the event (the notify job's last step)
//
// The event has the type `kynes-release` and the payload {"tag": "vX.Y.Z"}: the receiving repository decides what to do with it (a candidate tag is sent too, an
// alpha never, because an alpha is never published). Nothing else leaves: no commit, no notes, no actor.
//
// Nothing here may fail a release, and nothing here is needed for one. `check` and `send` never exit with anything but 0 (or 2 for wrong usage): a setting that
// is not there prints one `::notice::` line and the step ends; a refusal, a network error, a timeout or a non-2xx answer prints one `::warning::` line.
// The token is read only from the environment variable GH_TOKEN, it is never an argument, never printed, never in the request body, and every text this script
// prints has it taken out first. The answer's body is never read. The request is not retried and a redirect is not followed (the token would go with it).
// The name of the receiving repository is a secret of the environment, so a public run log shows ***: this script prints it nowhere, and `check` asks the runner to
// mask its two parts for the later steps.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseTag } from './release-check.js';

export const EVENT_TYPE = 'kynes-release';
const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const DEFAULT_TIMEOUT_MS = 10000;
const OWNER_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

// {ok: true, owner, repo} for owner/name, else {ok: false}. The reason never repeats the value.
export function validateTarget(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!OWNER_NAME.test(text)) return { ok: false };
  const [owner, repo] = text.split('/');
  if (['.', '..'].includes(owner) || ['.', '..'].includes(repo)) return { ok: false };
  return { ok: true, owner, repo };
}

// Takes the token out of any text, so a message can be printed safely.
export function redact(text, token) {
  const secret = typeof token === 'string' ? token.trim() : '';
  return secret ? String(text).split(secret).join('[removed]') : String(text);
}

const set = (v) => typeof v === 'string' && v.trim() !== '';

// One POST. Never throws; the result never holds the token or anything the other side said.
export async function send(target, tag, { token, fetch: doFetch = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let res;
  // an explicit timer, not AbortSignal.timeout(): that one is unreferenced, so a request that never answers could end the process silently
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), timeoutMs);
  try {
    res = await doFetch(`${API}/repos/${target.owner}/${target.repo}/dispatches`, {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'kynes-release-dispatch',
        'x-github-api-version': API_VERSION,
      },
      body: JSON.stringify({ event_type: EVENT_TYPE, client_payload: { tag } }),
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
  const code = Number.isInteger(res?.status) ? res.status : null;
  if (res?.ok && code === 204) return { status: 'sent', httpStatus: code };
  const hint = code === 401 || code === 403 ? ' (the token or its permission)' : code === 404 ? ' (the repository name, or the app is not installed on it)' : code === 422 ? ' (the event was refused)' : '';
  return { status: 'failed', reason: `GitHub answered HTTP ${code ?? 'unknown'}${hint}` };
}

function parseArgs(argv) {
  const args = { cmd: argv[0], tag: null };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--tag' && args.cmd === 'send') {
      i += 1;
      if (i >= argv.length) throw new Error('--tag needs a value');
      args.tag = argv[i];
    } else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

const defaultIo = { out: (s) => console.log(s), err: (s) => console.error(s) };

// The result of `check`, one line each, for GITHUB_OUTPUT (or, without it, the output).
function writeOutputs(lines, env, io) {
  const file = typeof env.GITHUB_OUTPUT === 'string' ? env.GITHUB_OUTPUT.trim() : '';
  if (file) appendFileSync(file, `${lines.join('\n')}\n`);
  else for (const l of lines) io.out(l);
}

// Exit codes: 2 wrong usage; anything else 0.
export async function main(argv, { env = process.env, fetch: doFetch = globalThis.fetch, io = defaultIo, timeoutMs } = {}) {
  let args;
  try { args = parseArgs(argv); } catch (e) { io.err(e.message); return 2; }
  const usage = 'usage: release-dispatch.js check | send --tag vX.Y.Z';
  if (!['check', 'send'].includes(args.cmd)) { io.err(usage); return 2; }

  if (args.cmd === 'check') {
    const missing = [];
    if (!set(env.DISPATCH_REPO)) missing.push('the secret RELEASE_NOTIFY_REPO');
    if (!set(env.DISPATCH_CLIENT_ID)) missing.push('the variable RELEASE_NOTIFY_CLIENT_ID');
    if (!(typeof env.DISPATCH_HAVE_KEY === 'string' && env.DISPATCH_HAVE_KEY.trim() === 'true')) missing.push('the secret RELEASE_NOTIFY_APP_KEY');
    const target = set(env.DISPATCH_REPO) ? validateTarget(env.DISPATCH_REPO) : null;
    if (missing.length === 0 && !target.ok) {
      io.out('::notice::release notification skipped: RELEASE_NOTIFY_REPO is not owner/name');
      writeOutputs(['enabled=false'], env, io);
      return 0;
    }
    if (missing.length > 0) {
      io.out(`::notice::release notification skipped: not set up (missing ${missing.join(', ')}); the release is not affected`);
      writeOutputs(['enabled=false'], env, io);
      return 0;
    }
    // keep the receiving repository out of the public log: mask both parts for the later steps (the secret itself is masked already)
    io.out(`::add-mask::${target.owner}`);
    io.out(`::add-mask::${target.repo}`);
    writeOutputs(['enabled=true', `owner=${target.owner}`, `repo=${target.repo}`], env, io);
    return 0;
  }

  // send: from here on nothing may fail the release
  if (!args.tag) { io.err(usage); return 2; }
  const parsed = parseTag(args.tag);
  if (!parsed) { io.err(`'${args.tag}' is not a release tag (vX.Y.Z)`); return 2; }
  if (parsed.stage === 'alpha') { io.out(`not sent: ${args.tag} is an alpha, which is never published`); return 0; }
  const token = typeof env.GH_TOKEN === 'string' ? env.GH_TOKEN.trim() : '';
  const target = set(env.DISPATCH_REPO) ? validateTarget(env.DISPATCH_REPO) : { ok: false };
  if (token === '') { io.out('::notice::release notification skipped: no token'); return 0; }
  if (!target.ok) { io.out('::notice::release notification skipped: no valid repository'); return 0; }
  try {
    const result = await send(target, args.tag, { token, fetch: doFetch, timeoutMs });
    if (result.status === 'sent') io.out(`sent the release event for ${args.tag} (HTTP ${result.httpStatus})`);
    else io.err(redact(`::warning::the release event for ${args.tag} was not sent: ${result.reason}`, token));
  } catch (e) {
    io.err(redact(`::warning::the release event for ${args.tag} was not sent: ${String(e?.message || 'unexpected error').replace(/\s+/g, ' ')}`, token));
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((code) => process.exit(code));

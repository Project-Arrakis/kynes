// scripts/release-dispatch.js and the `notify` job of the release workflow: after a release is published, one repository_dispatch event (the tag only)
// is sent to a repository that follows Kynes releases. No test touches the network: the send takes an injected fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_TYPE, validateTarget, main } from '../scripts/release-dispatch.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = 'acme/downstream';
// a made-up token with a recognisable body: the tests assert that it is never printed
const TOKEN = 'ghs_SECRETTOKENxyz12345';
const KEY_WORDS = 'BEGIN PRIVATE KEY';

function io() {
  const out = []; const err = [];
  return { out: (s) => out.push(String(s)), err: (s) => err.push(String(s)), outText: () => out.join('\n'), errText: () => err.join('\n'), all: () => out.concat(err).join('\n') };
}

function fakeFetch(behaviour) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return behaviour(url, init); };
  fn.calls = calls;
  return fn;
}

// where GITHUB_OUTPUT would be: a file the check appends enabled=... to
async function withOutputFile(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'release-dispatch-'));
  const file = join(dir, 'out.txt');
  writeFileSync(file, '');
  try { return await fn(file, () => readFileSync(file, 'utf8')); } finally { rmSync(dir, { recursive: true, force: true }); }
}

const SETUP = { DISPATCH_REPO: TARGET, DISPATCH_CLIENT_ID: 'Iv1.abcdef0123456789', DISPATCH_HAVE_KEY: 'true' };

// ---- check: is the notification set up? It must never fail the run, and it says out loud when it is not ----

test('check: with the repository, the app id and the key all set, it is enabled and prints no notice', async () => {
  await withOutputFile(async (file, read) => {
    const o = io();
    assert.equal(await main(['check'], { env: { ...SETUP, GITHUB_OUTPUT: file }, io: o }), 0);
    assert.match(read(), /^enabled=true$/m);
    assert.equal(o.all().split('\n').filter((l) => l && !l.startsWith('::add-mask::')).join('\n'), '', 'no notice and no warning');
  });
});

test('check: when enabled it asks the runner to mask both parts of the receiving repository, so a public log shows ***', async () => {
  await withOutputFile(async (file) => {
    const o = io();
    assert.equal(await main(['check'], { env: { ...SETUP, GITHUB_OUTPUT: file }, io: o }), 0);
    const masks = o.outText().split('\n').filter((l) => l.startsWith('::add-mask::')).map((l) => l.slice('::add-mask::'.length)).sort();
    assert.deepEqual(masks, ['acme', 'downstream']);
  });
});

test('check: each missing piece skips cleanly with a visible notice that names it, and the run goes on', async () => {
  const cases = [
    ['DISPATCH_REPO', /secret RELEASE_NOTIFY_REPO/],
    ['DISPATCH_CLIENT_ID', /variable RELEASE_NOTIFY_CLIENT_ID/],
    ['DISPATCH_HAVE_KEY', /secret RELEASE_NOTIFY_APP_KEY/],
  ];
  for (const [name, words] of cases) {
    for (const blank of [undefined, '', '   ']) {
      await withOutputFile(async (file, read) => {
        const env = { ...SETUP, GITHUB_OUTPUT: file };
        if (blank === undefined) delete env[name]; else env[name] = blank;
        const o = io();
        assert.equal(await main(['check'], { env, io: o }), 0, `${name} ${JSON.stringify(blank)}`);
        assert.equal(read().trim(), 'enabled=false');
        assert.ok(o.outText().startsWith('::notice::'), o.outText());
        assert.match(o.outText(), words);
        assert.ok(!o.outText().includes('::add-mask::'));
        assert.ok(!o.outText().includes('\n'), 'one line');
      });
    }
  }
});

test('check: a key flag other than the word true is not a key', async () => {
  for (const flag of ['false', 'no', '1', 'TRUE ', 'yes']) {
    await withOutputFile(async (file, read) => {
      const o = io();
      assert.equal(await main(['check'], { env: { ...SETUP, DISPATCH_HAVE_KEY: flag, GITHUB_OUTPUT: file }, io: o }), 0);
      assert.equal(read().trim(), 'enabled=false', flag);
      assert.ok(o.outText().startsWith('::notice::'));
    });
  }
});

test('check: a repository that is not owner/name is refused with a notice that does not repeat it', async () => {
  for (const bad of ['downstream', 'acme/down/stream', 'https://github.com/acme/downstream', 'acme/down stream', '../acme', 'acme/', '/downstream', 'acme/downstream\nx=1']) {
    await withOutputFile(async (file, read) => {
      const o = io();
      assert.equal(await main(['check'], { env: { ...SETUP, DISPATCH_REPO: bad, GITHUB_OUTPUT: file }, io: o }), 0, JSON.stringify(bad));
      assert.equal(read().trim(), 'enabled=false', JSON.stringify(bad));
      assert.ok(o.outText().startsWith('::notice::') || o.errText().startsWith('::warning::'), o.all());
      assert.ok(!o.all().includes(bad.trim()) || bad.trim() === '', 'the value is not repeated');
    });
  }
  assert.equal(validateTarget('acme/downstream').ok, true);
  assert.equal(validateTarget('Acme-1/down_stream.x').ok, true);
  assert.equal(validateTarget('acme/downstream/').ok, false);
});

test('check: without a GITHUB_OUTPUT file it still exits 0 and says the result', async () => {
  const o = io();
  assert.equal(await main(['check'], { env: { ...SETUP }, io: o }), 0);
  assert.match(o.outText(), /enabled=true/);
});

// ---- send: one POST, the tag only, never fails the release ----

const sendArgs = (tag = 'v0.2.0') => ['send', '--tag', tag];
const SEND_ENV = { DISPATCH_REPO: TARGET, GH_TOKEN: TOKEN };

test('send: one POST to the repository dispatch address of the one repository, with the tag and nothing else', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  assert.equal(await main(sendArgs(), { env: SEND_ENV, fetch: f, io: o }), 0);
  assert.equal(f.calls.length, 1, 'one request, no retry');
  const { url, init } = f.calls[0];
  assert.equal(url, `https://api.github.com/repos/${TARGET}/dispatches`);
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(init.body), { event_type: EVENT_TYPE, client_payload: { tag: 'v0.2.0' } });
  assert.equal(EVENT_TYPE, 'kynes-release');
  assert.equal(init.headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(init.redirect, 'error', 'a redirect is not followed with the token');
  assert.ok(init.signal, 'it has a timer');
  assert.match(o.outText(), /sent the release event for v0\.2\.0/);
  assert.ok(!o.all().includes(TOKEN), 'the token is never printed');
});

test('send: the payload holds the tag only: no commit, no notes, no repository name, no actor', async () => {
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  await main(sendArgs('v0.3.1'), { env: { ...SEND_ENV, GITHUB_ACTOR: 'someone', GITHUB_SHA: 'a'.repeat(40) }, fetch: f, io: io() });
  const body = JSON.parse(f.calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(), ['client_payload', 'event_type']);
  assert.deepEqual(Object.keys(body.client_payload), ['tag']);
});

test('send: a candidate tag is sent too (the receiver decides), an alpha is not, and a bad tag is a usage error', async () => {
  for (const tag of ['v0.2.0-rc.1', 'v0.2.0-beta.3']) {
    const f = fakeFetch(() => ({ ok: true, status: 204 }));
    assert.equal(await main(sendArgs(tag), { env: SEND_ENV, fetch: f, io: io() }), 0);
    assert.equal(f.calls.length, 1, tag);
    assert.equal(JSON.parse(f.calls[0].init.body).client_payload.tag, tag);
  }
  const f = fakeFetch(() => ({ ok: true, status: 204 }));
  const o = io();
  assert.equal(await main(sendArgs('v0.2.0-alpha.1'), { env: SEND_ENV, fetch: f, io: o }), 0);
  assert.equal(f.calls.length, 0, 'an alpha is never published, so never announced');
  assert.match(o.outText(), /alpha/);
  for (const bad of ['0.2.0', 'v0.2', 'main', 'v0.2.0 ', 'v0.2.0\nx', '']) {
    const e = io();
    assert.equal(await main(['send', '--tag', bad], { env: SEND_ENV, fetch: f, io: e }), 2, JSON.stringify(bad));
  }
  assert.equal(f.calls.length, 0);
});

test('send: without a token, or without a valid repository, it skips with a notice and sends nothing', async () => {
  for (const env of [{ DISPATCH_REPO: TARGET }, { DISPATCH_REPO: TARGET, GH_TOKEN: '  ' }, { GH_TOKEN: TOKEN }, { DISPATCH_REPO: 'nope', GH_TOKEN: TOKEN }]) {
    const f = fakeFetch(() => ({ ok: true, status: 204 }));
    const o = io();
    assert.equal(await main(sendArgs(), { env, fetch: f, io: o }), 0, JSON.stringify(Object.keys(env)));
    assert.equal(f.calls.length, 0);
    assert.ok(o.outText().startsWith('::notice::') || o.errText().startsWith('::warning::'), o.all());
    assert.ok(!o.all().includes(TOKEN));
  }
});

test('send: every refusal and failure is one ::warning:: line, exit 0, and never the token (failure injection)', async () => {
  const cases = [
    ['HTTP 401', () => ({ ok: false, status: 401 })],
    ['HTTP 403', () => ({ ok: false, status: 403 })],
    ['HTTP 404', () => ({ ok: false, status: 404 })],
    ['HTTP 422', () => ({ ok: false, status: 422 })],
    ['HTTP 500', () => ({ ok: false, status: 500 })],
    ['HTTP 200 (not the 204 the API gives)', () => ({ ok: true, status: 200 })],
    ['rejected fetch that names the token', () => { throw new Error(`failed with ${TOKEN}`); }],
    ['rejected fetch with a code', () => { const e = new TypeError('fetch failed'); e.cause = { code: 'ECONNRESET' }; throw e; }],
    ['a redirect (redirect: error)', () => { throw new TypeError('unexpected redirect'); }],
  ];
  for (const [name, behaviour] of cases) {
    const o = io();
    const f = fakeFetch(behaviour);
    assert.equal(await main(sendArgs(), { env: SEND_ENV, fetch: f, io: o }), 0, name);
    assert.equal(f.calls.length, 1, `${name}: no retry`);
    assert.ok(o.errText().startsWith('::warning::'), `${name}: ${o.all()}`);
    assert.ok(!o.errText().includes('\n'), `${name}: one line`);
    assert.ok(!o.all().includes(TOKEN), `${name}: the token is never printed`);
    assert.ok(!o.all().includes(TARGET), `${name}: the receiving repository is not printed`);
  }
});

test('send: a request that never answers ends in a warning after the timeout', async () => {
  const f = fakeFetch((url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
  const o = io();
  assert.equal(await main(sendArgs(), { env: SEND_ENV, fetch: f, io: o, timeoutMs: 30 }), 0);
  assert.match(o.errText(), /::warning::.*timed out/);
  assert.ok(!o.all().includes(TOKEN));
});

test('send: the answer body is never read or printed', async () => {
  const f = fakeFetch(() => ({ ok: false, status: 404, text: async () => { throw new Error('read the body'); }, json: async () => { throw new Error('read the body'); } }));
  const o = io();
  assert.equal(await main(sendArgs(), { env: SEND_ENV, fetch: f, io: o }), 0);
  assert.match(o.errText(), /HTTP 404/);
});

test('usage: an unknown command, a missing --tag or an unknown argument exits 2', async () => {
  for (const argv of [[], ['nope'], ['send'], ['send', '--tag'], ['send', '--tag', 'v0.2.0', '--repo', 'x/y'], ['check', '--tag', 'v0.2.0']]) {
    const o = io();
    assert.equal(await main(argv, { env: SEND_ENV, fetch: fakeFetch(() => ({ ok: true, status: 204 })), io: o }), 2, JSON.stringify(argv));
  }
});

// ---- the release workflow and the docs ----

const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
const DOCS = readFileSync(join(ROOT, 'docs', 'RELEASING.md'), 'utf8');

// the text of one job: from its "  name:" line to the next job (a two-space key) or the end
function jobBlock(name) {
  const all = WORKFLOW.split('\n');
  const from = all.indexOf(`  ${name}:`);
  assert.ok(from >= 0, `the job ${name} exists`);
  let to = all.length;
  for (let i = from + 1; i < all.length; i += 1) if (/^ {2}[a-z][\w-]*:$/.test(all[i])) { to = i; break; }
  return all.slice(from, to);
}
const keyOf = (block, key) => block.find((l) => l.startsWith(`    ${key}:`))?.slice(`    ${key}:`.length).trim();

// a GitHub "if" made of == and != comparisons joined by &&; anything else throws, so a new form must be added here on purpose
function evalIf(expr, ctx) {
  return expr.split(' && ').every((clause) => {
    const m = /^([\w.]+) (==|!=) '([^']*)'$/.exec(clause.trim());
    if (!m) throw new Error(`cannot evaluate: ${clause}`);
    const got = String(m[1].split('.').reduce((o, k) => o?.[k], ctx) ?? '');
    return m[2] === '==' ? got === m[3] : got !== m[3];
  });
}

test('workflow: notify runs after a release run that succeeded, for a final or a candidate, and never for an alpha', () => {
  const block = jobBlock('notify');
  assert.equal(keyOf(block, 'needs'), '[verify, release]');
  const cond = keyOf(block, 'if');
  const ctx = (stage, result, refType = 'tag') => ({ github: { ref_type: refType }, needs: { verify: { outputs: { stage } }, release: { result } } });
  for (const stage of ['final', 'rc', 'beta']) assert.equal(evalIf(cond, ctx(stage, 'success')), true, `${stage} is notified`);
  assert.equal(evalIf(cond, ctx('alpha', 'success')), false, 'an alpha is never published');
  for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(evalIf(cond, ctx('final', result)), false, `a release job that ${result}`);
  // a resume run started by hand on a branch cannot use the tag-only environment: the job is skipped instead of going red
  assert.equal(evalIf(cond, ctx('final', 'success', 'branch')), false, 'a run on a branch never notifies');
  assert.equal(keyOf(block, 'continue-on-error'), 'true', 'the release is already public: nothing here can fail the run');
});

test('workflow: notify has read-only contents, its own environment, no job-level env and no second job reading its secret', () => {
  const block = jobBlock('notify');
  assert.deepEqual(block.slice(block.indexOf('    permissions:'), block.indexOf('    permissions:') + 2).map((l) => l.trim()), ['permissions:', 'contents: read']);
  assert.equal(keyOf(block, 'environment'), 'release-notify');
  assert.equal(keyOf(block, 'env'), undefined, 'no job-level env');
  assert.ok(!block.some((l) => /set -x|echo .*(TOKEN|KEY)/.test(l)));
  const key = WORKFLOW.split('\n').filter((l) => l.includes('RELEASE_NOTIFY_APP_KEY'));
  assert.equal(key.filter((l) => l.includes('secrets.RELEASE_NOTIFY_APP_KEY')).length, 2, 'the secret is named in the flag line and in the one step that mints the token');
  const repoSecret = WORKFLOW.split('\n').filter((l) => l.includes('secrets.RELEASE_NOTIFY_REPO'));
  assert.equal(repoSecret.length, 1, 'the name of the receiving repository is read in one step (the check), a secret so a public log shows ***');
  for (const other of ['verify', 'release', 'announce']) assert.ok(!jobBlock(other).some((l) => l.includes('RELEASE_NOTIFY')), `${other} never sees it`);
});

test('workflow: the private key never reaches a step that runs a script; only a true/false flag does', () => {
  const block = jobBlock('notify');
  const flag = block.find((l) => l.includes('DISPATCH_HAVE_KEY'));
  assert.ok(flag, 'the flag line');
  assert.match(flag, /\$\{\{ secrets\.RELEASE_NOTIFY_APP_KEY != '' \}\}$/);
  const mint = block.findIndex((l) => l.includes('actions/create-github-app-token@'));
  assert.ok(mint >= 0, 'the mint step');
  const withBlock = block.slice(mint, mint + 14);
  assert.ok(withBlock.some((l) => /^\s+private-key: \$\{\{ secrets\.RELEASE_NOTIFY_APP_KEY \}\}$/.test(l)));
  const runs = block.map((l, i) => [l, i]).filter(([l]) => /^\s+run: /.test(l));
  for (const [, i] of runs) assert.ok(!block.slice(i, i + 3).some((l) => l.includes('private-key')), 'no run step has the key');
});

test('workflow: the token is minted for ONE repository with Contents write and no other permission, only when the check enabled it', () => {
  const block = jobBlock('notify');
  const mint = block.findIndex((l) => l.includes('actions/create-github-app-token@'));
  assert.ok(/uses: actions\/create-github-app-token@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(block[mint].trim() ? block[mint].replace(/^\s*-\s*/, '') : ''), 'pinned to a full commit');
  const step = block.slice(Math.max(0, mint - 3), mint + 14).join('\n');
  assert.match(step, /if: steps\.cfg\.outputs\.enabled == 'true'/);
  assert.match(step, /client-id: \$\{\{ vars\.RELEASE_NOTIFY_CLIENT_ID \}\}/);
  assert.match(step, /owner: \$\{\{ steps\.cfg\.outputs\.owner \}\}/);
  assert.match(step, /repositories: \$\{\{ steps\.cfg\.outputs\.repo \}\}/);
  const perms = step.split('\n').filter((l) => /permission-/.test(l)).map((l) => l.trim());
  assert.deepEqual(perms, ['permission-contents: write'], 'the one permission repository_dispatch needs');
  assert.ok(!/skip-token-revoke/.test(step), 'the token is revoked when the job ends');
});

test('workflow: the dispatch step takes the token from the mint step only, and only when it ran', () => {
  const block = jobBlock('notify');
  const at = block.findIndex((l) => l.includes('release-dispatch.js send'));
  assert.ok(at >= 0, 'the send step');
  const from = block.map((l, i) => [l, i]).filter(([l, i]) => i < at && /^\s+- name: /.test(l)).pop()[1];
  const step = block.slice(from, at + 1).join('\n');
  assert.match(step, /if: steps\.cfg\.outputs\.enabled == 'true'/);
  assert.match(step, /GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
  assert.match(step, /DISPATCH_REPO: \$\{\{ steps\.cfg\.outputs\.owner \}\}\/\$\{\{ steps\.cfg\.outputs\.repo \}\}/);
  assert.match(step, /release-dispatch\.js send --tag "\$TAG"/);
  assert.ok(!/secrets\./.test(step), 'no secret in the send step');
  assert.ok(!/github\.token/.test(block.join('\n')), 'the run token is not used to dispatch');
});

test('workflow: every action of the notify job is pinned to a full commit, and the checkout is of the verified commit', () => {
  const block = jobBlock('notify');
  const uses = block.filter((l) => /\buses:/.test(l));
  assert.ok(uses.length >= 3);
  for (const l of uses) assert.match(l, /uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d/, l);
  const checkout = block.findIndex((l) => l.includes('actions/checkout@'));
  assert.ok(block.slice(checkout, checkout + 6).some((l) => l.trim() === 'ref: ${{ needs.verify.outputs.sha }}'));
  assert.ok(block.slice(checkout, checkout + 6).some((l) => l.trim() === 'persist-credentials: false'));
});

test('workflow: the check-run gate of a final ignores the notify job of the candidate run', () => {
  const verify = jobBlock('verify').join('\n');
  const name = keyOf(jobBlock('notify'), 'name');
  assert.ok(name && name.length > 5);
  assert.ok(verify.includes(`--ignore "${name}"`), 'the name is in the ignore list');
});

test('workflow: the check step runs before the mint step, with the variables and the flag, and prints the owner and name it found', () => {
  const block = jobBlock('notify');
  const cfg = block.findIndex((l) => /id: cfg/.test(l));
  const mint = block.findIndex((l) => l.includes('actions/create-github-app-token@'));
  assert.ok(cfg >= 0 && cfg < mint);
  const step = block.slice(cfg - 2, cfg + 12).join('\n');
  assert.match(step, /DISPATCH_REPO: \$\{\{ secrets\.RELEASE_NOTIFY_REPO \}\}/);
  assert.match(step, /DISPATCH_CLIENT_ID: \$\{\{ vars\.RELEASE_NOTIFY_CLIENT_ID \}\}/);
  assert.match(step, /release-dispatch\.js check/);
});

test('check: when it is enabled it also writes the owner and the repository name for the mint step', async () => {
  await withOutputFile(async (file, read) => {
    assert.equal(await main(['check'], { env: { ...SETUP, GITHUB_OUTPUT: file }, io: io() }), 0);
    const text = read();
    assert.match(text, /^enabled=true$/m);
    assert.match(text, /^owner=acme$/m);
    assert.match(text, /^repo=downstream$/m);
  });
});

test('docs: RELEASING.md names the environment, the variables, the one permission and the one repository, and says it never fails a release', () => {
  assert.ok(DOCS.includes('release-notify'));
  for (const word of ['RELEASE_NOTIFY_REPO', 'RELEASE_NOTIFY_CLIENT_ID', 'RELEASE_NOTIFY_APP_KEY', 'kynes-release', 'repository_dispatch']) assert.ok(DOCS.includes(word), word);
  assert.match(DOCS, /Contents: Read and write/);
  assert.match(DOCS, /one repository/i);
  assert.match(DOCS, /never fail/i);
  assert.match(DOCS, /\bv\*/);
  assert.ok(!new RegExp(KEY_WORDS).test(DOCS));
});

test('public text: the script, the workflow and the docs name no address and no local path (private names are covered by no-private-names.test.js)', () => {
  const script = readFileSync(join(ROOT, 'scripts', 'release-dispatch.js'), 'utf8');
  for (const [name, text] of [['script', script], ['workflow', WORKFLOW], ['docs', DOCS]]) {
    assert.doesNotMatch(text, /\b(?:\d{1,3}\.){3}\d{1,3}\b/, `${name}: no address`);
    assert.doesNotMatch(text, /[A-Z]:\\Users|\/home\//, `${name}: no local path`);
  }
});

test('workflow: a token that cannot be made is a warning-level skip, not a red job: the mint step does not stop the job', () => {
  const block = jobBlock('notify');
  const from = block.findIndex((l) => l.includes('id: app'));
  assert.ok(from > 0);
  const step = block.slice(from - 2, from + 12).join('\n');
  assert.match(step, /continue-on-error: true/, 'the mint step carries continue-on-error');
  // the send step runs with the (empty) token and says so in a notice: nothing is sent without one
  assert.match(block.join('\n'), /steps\.app\.outputs\.token/);
});

test('workflow comments and docs do not claim a deployment rule that the environments may not have', () => {
  assert.ok(!/whose deployment rule allows only/.test(WORKFLOW), 'the comments of the jobs do not say the rule is there');
  assert.ok(!/the same rule as `?discord-release`?/.test(DOCS), 'the docs do not point at another environment as the example of a rule');
});

test('docs: the environment is set up the way that protects it (selected tags, one rule, before the secrets, checked after the first release)', () => {
  assert.match(DOCS, /Selected branches and tags/);
  assert.match(DOCS, /ONE rule of type Tag|one rule of type Tag/i);
  assert.match(DOCS, /before (you )?add(ing)? (any )?(of )?the (secrets|settings)/i);
  assert.match(DOCS, /first release/i);
  assert.match(DOCS, /creat(ed|es) (it )?automatically|automatically creat/i);
  assert.match(DOCS, /release tags creation|tag ruleset|ruleset/i, 'it depends on who may create v* tags');
});

test('docs: a resume run on a branch never notifies and the way to send again is named', () => {
  assert.match(DOCS, /Run workflow/);
  assert.match(DOCS, /never notif/i);
  assert.match(DOCS, /re-run the .?notify.? job of the (original )?tag/i);
});

test('docs: the receiver is told to be idempotent and independent of order', () => {
  assert.match(DOCS, /idempotent/i);
  assert.match(DOCS, /any order|either order|out of order/i);
});

test('docs: the choice of permission is recorded (repository dispatch with Contents, against a workflow dispatch with Actions)', () => {
  assert.match(DOCS, /workflow_dispatch/);
  assert.match(DOCS, /Actions: Read and write/);
});

// .github/workflows/release.yml, the step that creates or resumes the release and publishes it: for a final, the promotion gate that looks at the accepted candidate (-rc.N).
// The step's own shell script is cut out of the workflow and run under bash with stand-ins for gh, git and node on the path, so the real text is what is tested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');

const have = (cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0;
const CAN_RUN = process.platform !== 'win32' && have('bash') && have('jq');

// the shell text of the step with the given name, without the YAML indentation
function stepScript(name = 'create or resume the release, then publish it') {
  const at = WORKFLOW.indexOf(`- name: ${name}`);
  assert.ok(at > 0, `the step "${name}" exists`);
  const lines = WORKFLOW.slice(at).split('\n');
  const start = lines.findIndex((l) => /^\s+run: \|\s*$/.test(l));
  assert.ok(start > 0, 'the step has a run block');
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && !line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

const GH = `#!/bin/bash
# a stand-in for gh that behaves as the real one does where it matters here:
#  - "api repos/.../releases" lists EVERY release, drafts included, from a JSON file ($FAKE_RELEASES) and applies the --jq filter asked for (the filters read env.TAG and
#    env.RC); in the mode "error" the candidate lookup (the filter that reads env.RC) fails as the API does (HTTP 502)
#  - in the mode "listerror" the lookup of the tag's own state (the filter that reads env.TAG) fails the same way
#  - "release view TAG" finds a release, a draft too (the real one does), and answers with the fields and the --jq filter asked for; a tag that is not in the list is "release not found"
echo "gh $*" >> "$FAKE_LOG"
filter=""; a=("$@"); for ((i = 0; i < \${#a[@]}; i++)); do if [ "\${a[$i]}" = --jq ]; then filter=\${a[$((i + 1))]}; fi; done
if [ "$1" = api ]; then
  if [ "$FAKE_RC_MODE" = error ] && [[ "$filter" == *env.RC* ]]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi
  if [ "$FAKE_RC_MODE" = listerror ] && [[ "$filter" == *env.TAG* ]]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi
  jq -r "$filter" "$FAKE_RELEASES"; exit 0
fi
if [ "$1 $2" = "release view" ]; then
  if [ "$(jq -r --arg t "$3" '[.[] | select(.tag_name == $t)] | length' "$FAKE_RELEASES")" = 0 ]; then echo "release not found" >&2; exit 1; fi
  json='{"tagName":"'"$3"'","isDraft":false,"isPrerelease":false,"url":"u"}'
  if [ -n "$filter" ]; then echo "$json" | jq -r "$filter"; else echo "$json"; fi
  exit 0
fi
exit 0
`;
const GIT = `#!/bin/bash
if [ "$1" = rev-parse ]; then
  if [ "$FAKE_GIT" = fail ]; then echo "fatal: ambiguous argument" >&2; exit 128; fi
  if [ "$FAKE_GIT" = empty ]; then echo ""; exit 0; fi
  echo "$FAKE_SHA"; exit 0
fi
exit 0
`;
const NODE = `#!/bin/bash
echo "node $*" >> "$FAKE_LOG"
case "$*" in
  *rc-for*) if [ "$FAKE_NODE" = norc ]; then echo "no -rc.N tag on this commit" >&2; exit 1; fi; echo "$FAKE_RC"; exit 0 ;;
  *notes*) echo "notes"; exit 0 ;;
  *release-check.js*check*) exit 0 ;;
esac
exit 1
`;

const RC = 'v0.2.0-rc.1';
const rcRelease = (extra = {}) => ({ tag_name: RC, draft: false, prerelease: true, assets: [], ...extra });

// runs a step script of the workflow under bash with the stand-ins; `releases` is what the releases list holds (drafts included)
function run({ mode = 'ok', releases = [rcRelease()], tag = 'v0.2.0', stage = 'final', step = undefined, git = 'ok', node = 'ok', verified = 'abc123' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-promotion-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    for (const [name, text] of [['gh', GH], ['git', GIT], ['node', NODE]]) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
    writeFileSync(join(dir, 'step.sh'), stepScript(step));
    writeFileSync(join(dir, 'releases.json'), JSON.stringify(releases));
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: join(dir, 'out'), FAKE_LOG: join(dir, 'log'),
      FAKE_RC: RC, FAKE_RC_MODE: mode, FAKE_RELEASES: join(dir, 'releases.json'), FAKE_SHA: 'abc123', FAKE_GIT: git, FAKE_NODE: node,
      GH_TOKEN: 'x', REPO: 'o/r', TAG: tag, STAGE: stage, VERIFIED_SHA: verified
    };
    writeFileSync(env.GITHUB_OUTPUT, '');
    writeFileSync(env.FAKE_LOG, '');
    const done = spawnSync('bash', [join(dir, 'step.sh')], { encoding: 'utf8', env, cwd: dir, timeout: 30000 });
    const log = readFileSync(env.FAKE_LOG, 'utf8');
    return {
      status: done.status, text: `${done.stdout}${done.stderr}`, log, output: readFileSync(env.GITHUB_OUTPUT, 'utf8'),
      published: /gh release edit \S+ --draft=false --prerelease=false --latest/.test(log),
      created: /gh release create /.test(log), edited: /gh release edit /.test(log)
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const opts = { skip: CAN_RUN ? false : 'needs bash and jq (the runner and the CI have both)' };

test('promotion: an accepted candidate that is published and has no files is promoted, and the final is published as Latest', opts, () => {
  const r = run();
  assert.equal(r.status, 0, r.text);
  assert.ok(r.published, r.log);
  assert.match(r.output, /published=true/);
  assert.match(r.text, /has no assets: nothing to promote/);
});

test('promotion: a candidate release that does not exist stops the run with an error, publishes nothing and leaves no draft for the final behind (#145)', opts, () => {
  const r = run({ releases: [] });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::.*does not exist/);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
  assert.ok(!r.created && !r.edited, `no release may be created or changed before the gate has passed:\n${r.log}`);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: a candidate lookup that fails (the API answers with an error) stops the run, publishes nothing and leaves no draft behind (#145)', opts, () => {
  const r = run({ mode: 'error' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::.*could not be read/);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
  assert.ok(!r.created && !r.edited, r.log);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: a tag with no -rc.N tag on the commit stops the run before any release is created (#145)', opts, () => {
  const r = run({ node: 'norc' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::no -rc\.N tag/);
  assert.ok(!r.created && !r.edited && !r.published, r.log);
});

test('promotion: a candidate that is still a DRAFT gets its own message, not "could not be read" (the list of every release tells the three cases apart) (#145)', opts, () => {
  const r = run({ releases: [rcRelease({ draft: true })] });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::the candidate release v0\.2\.0-rc\.1 is a draft/);
  assert.doesNotMatch(r.text, /could not be read/, 'a draft must not read as "could not be read"');
  assert.ok(!r.created && !r.edited && !r.published, r.log);
  assert.doesNotMatch(r.log, /gh release view v0\.2\.0-rc\.1/, 'the candidate is looked up in the list of every release');
});

test('promotion: a failed lookup of the tag\'s own state stops the step with its own message and creates, changes and publishes nothing (#145)', opts, () => {
  const r = run({ mode: 'listerror' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::the list of releases could not be read/);
  assert.ok(!r.created && !r.edited && !r.published, r.log);
  assert.doesNotMatch(r.log, /rc-for/, 'the gate is not reached');
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: with many releases of the same tag in the list, the first one decides (this proves the first-line choice only; the absence of a pipe into head is pinned by the source test below) (#145)', opts, () => {
  const many = Array.from({ length: 400 }, () => ({ tag_name: 'v0.2.0', draft: true, assets: [] }));
  const r = run({ releases: [rcRelease(), ...many, { tag_name: 'v0.2.0', draft: false, assets: [] }] });
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /Resuming the draft release v0\.2\.0/);
  const two = run({ releases: [rcRelease(), rcRelease()] });
  assert.equal(two.status, 0, two.text);
  assert.ok(two.published, two.log);
});

test('promotion: an empty verified commit stops the step before the tag-moved comparison can pass on two empty values (#145)', opts, () => {
  const r = run({ verified: '', git: 'empty' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::the tag moved after it was verified/);
  assert.ok(!r.created && !r.edited && !r.published, r.log);
});

test('the release lookups of the step never pipe into head under pipefail (#145)', () => {
  const script = stepScript();
  assert.match(script, /set -euo pipefail/);
  assert.doesNotMatch(script, /\|\s*head\b/, 'no pipe into head');
});

test('promotion: a candidate that has files still stops, as before (the checksum check is not written yet)', opts, () => {
  const r = run({ releases: [rcRelease({ assets: [{ name: 'a.tgz' }] })] });
  assert.notEqual(r.status, 0);
  assert.match(r.text, /has assets, but the checksum check of the promotion is not written yet/);
  assert.ok(!r.published);
  assert.ok(!r.created && !r.edited, `no draft for the final may be left behind (#145):\n${r.log}`);
});

test('promotion: a beta or a candidate is published as a prerelease and never looks for a candidate', opts, () => {
  const r = run({ releases: [], tag: 'v0.2.0-rc.1', stage: 'rc' });
  assert.equal(r.status, 0, r.text);
  assert.match(r.log, /--prerelease --latest=false/);
  assert.doesNotMatch(r.log, /rc-for/);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: when every check passes the draft is created after the gate, the notes are written and the final is published (no change for a good release) (#145)', opts, () => {
  const r = run();
  assert.equal(r.status, 0, r.text);
  const create = r.log.indexOf('gh release create');
  assert.ok(create > 0, r.log);
  assert.ok(r.log.indexOf('rc-for') < create, 'the candidate gate (rc-for, then the lookup) runs before the draft is created');
  assert.ok(r.log.lastIndexOf('gh api') < create, `the candidate lookup is made before the draft is created:\n${r.log}`);
  assert.ok(r.published && /published=true/.test(r.output), r.log);
});

test('promotion: a draft of the final that an earlier run left is resumed, after the gate (#145)', opts, () => {
  const r = run({ releases: [rcRelease(), { tag_name: 'v0.2.0', draft: true, assets: [] }] });
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /Resuming the draft release v0\.2\.0/);
  assert.ok(!r.created, 'a resumed draft is not created again');
  assert.ok(r.published, r.log);
});

test('promotion: a draft of the final that an earlier run left is NOT published when the candidate gate fails (#145)', opts, () => {
  const r = run({ releases: [{ tag_name: 'v0.2.0', draft: true, assets: [] }] });
  assert.notEqual(r.status, 0);
  assert.ok(!r.published && !r.edited, r.log);
});

// the verify job, the step "the tag check": the commit of the tag is read into a variable first, so a failed `git rev-parse` stops the step (and writes no empty sha=)
test('the tag check: a failed git rev-parse stops the step and no empty sha= is written (#145)', opts, () => {
  const r = run({ step: 'the tag check', git: 'fail', tag: 'v0.2.0' });
  assert.notEqual(r.status, 0, `the step must fail:\n${r.text}`);
  assert.doesNotMatch(r.output, /^sha=/m, 'no sha= line may be written');
});

test('the tag check: with the tag present the verified commit is written to the job output (#145)', opts, () => {
  const r = run({ step: 'the tag check', tag: 'v0.2.0' });
  assert.equal(r.status, 0, r.text);
  assert.match(r.output, /^sha=abc123$/m);
});

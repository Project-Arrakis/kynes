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

// the shell text of the step named "create or resume the release, then publish it", without the YAML indentation
function stepScript() {
  const at = WORKFLOW.indexOf('- name: create or resume the release, then publish it');
  assert.ok(at > 0, 'the step exists');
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
# a stand-in for gh: records every call; "release view" answers from a JSON file with the fields and the --jq filter asked for, as the real one does
echo "gh $*" >> "$FAKE_LOG"
if [ "$1" = api ]; then exit 0; fi   # no release exists for the tag yet
if [ "$1 $2" = "release view" ]; then
  if [ "$3" = "$FAKE_RC" ]; then
    if [ "$FAKE_RC_MODE" = missing ]; then echo "release not found" >&2; exit 1; fi
    if [ "$FAKE_RC_MODE" = error ]; then echo "HTTP 502: Bad Gateway" >&2; exit 1; fi
    if [ "$FAKE_RC_MODE" = empty ]; then exit 0; fi   # the call succeeds and prints nothing
    json=$(cat "$FAKE_RC_JSON")
  else
    json='{"tagName":"'"$3"'","isDraft":false,"isPrerelease":false,"url":"u"}'
  fi
  filter=""; while [ $# -gt 0 ]; do if [ "$1" = --jq ]; then filter=$2; fi; shift; done
  if [ -n "$filter" ]; then echo "$json" | jq -r "$filter"; else echo "$json"; fi
  exit 0
fi
exit 0
`;
const GIT = `#!/bin/bash
if [ "$1" = rev-parse ]; then echo "$FAKE_SHA"; exit 0; fi
exit 0
`;
const NODE = `#!/bin/bash
echo "node $*" >> "$FAKE_LOG"
case "$*" in
  *rc-for*) echo "$FAKE_RC"; exit 0 ;;
  *notes*) echo "notes"; exit 0 ;;
esac
exit 1
`;

function run({ mode = 'ok', json = null, tag = 'v0.2.0', stage = 'final' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-promotion-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    for (const [name, text] of [['gh', GH], ['git', GIT], ['node', NODE]]) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
    writeFileSync(join(dir, 'step.sh'), stepScript());
    writeFileSync(join(dir, 'rc.json'), JSON.stringify(json || { tagName: 'v0.2.0-rc.1', isDraft: false, isPrerelease: true, assets: [] }));
    const env = {
      PATH: `${bin}:${process.env.PATH}`, HOME: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: join(dir, 'out'), FAKE_LOG: join(dir, 'log'),
      FAKE_RC: 'v0.2.0-rc.1', FAKE_RC_MODE: mode, FAKE_RC_JSON: join(dir, 'rc.json'), FAKE_SHA: 'abc123',
      GH_TOKEN: 'x', REPO: 'o/r', TAG: tag, STAGE: stage, VERIFIED_SHA: 'abc123'
    };
    writeFileSync(env.GITHUB_OUTPUT, '');
    writeFileSync(env.FAKE_LOG, '');
    const done = spawnSync('bash', [join(dir, 'step.sh')], { encoding: 'utf8', env, cwd: dir, timeout: 30000 });
    const log = readFileSync(env.FAKE_LOG, 'utf8');
    return { status: done.status, text: `${done.stdout}${done.stderr}`, log, output: readFileSync(env.GITHUB_OUTPUT, 'utf8'), published: /gh release edit \S+ --draft=false --prerelease=false --latest/.test(log) };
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

test('promotion: a candidate release that does not exist stops the run with an error and publishes nothing', opts, () => {
  const r = run({ mode: 'missing' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::/);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: a candidate lookup that fails (the API answers with an error) stops the run and publishes nothing', opts, () => {
  const r = run({ mode: 'error' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::/);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: a lookup that succeeds but prints nothing is not read as "no assets": the run stops and publishes nothing', opts, () => {
  const r = run({ mode: 'empty' });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::/);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
  assert.doesNotMatch(r.output, /published=true/);
});

test('promotion: a candidate that is still a draft is not promoted from', opts, () => {
  const r = run({ json: { tagName: 'v0.2.0-rc.1', isDraft: true, isPrerelease: true, assets: [] } });
  assert.notEqual(r.status, 0, 'the run must fail');
  assert.match(r.text, /::error::.*draft/i);
  assert.ok(!r.published, `nothing may be published:\n${r.log}`);
});

test('promotion: a candidate that has files still stops, as before (the checksum check is not written yet)', opts, () => {
  const r = run({ json: { tagName: 'v0.2.0-rc.1', isDraft: false, isPrerelease: true, assets: [{ name: 'a.tgz' }] } });
  assert.notEqual(r.status, 0);
  assert.match(r.text, /has assets, but the checksum check of the promotion is not written yet/);
  assert.ok(!r.published);
});

test('promotion: a beta or a candidate is published as a prerelease and never looks for a candidate', opts, () => {
  const r = run({ tag: 'v0.2.0-rc.1', stage: 'rc' });
  assert.equal(r.status, 0, r.text);
  assert.match(r.log, /--prerelease --latest=false/);
  assert.doesNotMatch(r.log, /rc-for/);
  assert.doesNotMatch(r.output, /published=true/);
});

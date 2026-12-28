// #298 (follow-up to #292): the Semgrep job must not pass on an empty or partial scan, must not keep the checkout's token, must not send metrics, and its workflow
// must not carry a switch that quietly turns the scan off. `scripts/semgrep-scan-guard.py` reads the scan's JSON and fails unless rules ran and files were scanned.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const wf = readFileSync(new URL("../.github/workflows/semgrep.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const script = new URL("../scripts/semgrep-scan-guard.py", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const good = () => ({
  version: "1.190.0", results: [], errors: [],
  paths: { scanned: ["src/a.js", "src/b.js"] },
  time: { rules: ["r1", "r2"], targets: [{ path: "src/a.js" }] }
});
const partial = (path) => ({ type: ["PartialParsing", [{ path, start: { line: 1 }, end: { line: 2 } }]], level: "warn" });

function guard(doc, raw) {
  const dir = mkdtempSync(join(tmpdir(), "sg-"));
  try {
    const file = join(dir, "semgrep.json");
    writeFileSync(file, raw !== undefined ? raw : JSON.stringify(doc));
    const r = spawnSync("python3", ["-I", script, file], { encoding: "utf8" });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("the guard passes a scan that ran rules over files, with only the known workflow-shell warnings", () => {
  assert.equal(guard(good()).code, 0);
  const d = good();
  d.errors = [partial(".github/workflows/release.yml"), partial(".github/workflows/security-gates.yml")];
  assert.equal(guard(d).code, 0, "partial parsing of the workflow files' shell blocks is not a finding");
});

test("the guard fails an empty scan: no rules, no files, or no targets", () => {
  const norules = good(); norules.time.rules = [];
  const nofiles = good(); nofiles.paths.scanned = [];
  for (const [name, d] of [["no rules", norules], ["no files", nofiles]]) { const r = guard(d); assert.equal(r.code, 1, name); assert.match(r.out, /semgrep-scan-guard/); }
  const nokeys = good(); delete nokeys.paths;
  assert.equal(guard(nokeys).code, 1, "a missing key is a failure, never a pass");
});

test("the guard fails a partial scan: a timeout, a file that did not parse, partial parsing outside the workflow files, an unknown error", () => {
  for (const err of [
    { type: ["Timeout", { path: "src/a.js" }], level: "warn" },
    { type: ["SyntaxError", "x"], level: "error" },
    partial("src/map/service.js"),
    { type: "SomethingNew", level: "warn" }
  ]) {
    const d = good(); d.errors = [err];
    const r = guard(d);
    assert.equal(r.code, 1, JSON.stringify(err).slice(0, 60));
    assert.match(r.out, /semgrep-scan-guard/);
  }
});

test("the guard fails on a file that is not JSON, or is empty", () => {
  assert.equal(guard(null, "not json").code, 1);
  assert.equal(guard(null, "").code, 1);
  assert.equal(guard(null, "[]").code, 1);
});

test("the job: the scan writes JSON with rule timing and no metrics; the guard runs after it; the checkout keeps no token", () => {
  const steps = wf.split("\n");
  const scan = steps.findIndex((l) => /semgrep scan\b/.test(l));
  const guardAt = steps.findIndex((l) => /semgrep-scan-guard\.py/.test(l));
  assert.ok(scan > 0 && guardAt > scan, "the guard step comes after the scan step");
  const line = steps[scan];
  for (const flag of ["--metrics=off", "--time", "--json-output=semgrep.json"]) assert.ok(line.includes(flag), flag);
  assert.match(steps[guardAt], /python3 -I scripts\/semgrep-scan-guard\.py semgrep\.json/);
  assert.match(wf, /uses: actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n\s+persist-credentials: false/);
});

test("the workflow carries no switch that turns the scan off or narrows it", () => {
  for (const bad of [/^\s+if:/m, /continue-on-error/, /--exclude\b/, /--include\b/, /--dryrun/, /--baseline-commit/, /--no-error/, /\|\|\s*true/, /--disable-version-check/, /--config\s+(?!p\/(default|secrets)\b)\S+/]) assert.doesNotMatch(wf, bad, String(bad));
});

test("docs and changelog: the unpinned rule sets are an accepted risk and say so", () => {
  const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split("\n## [0.4.1]")[0];
  assert.match(log, /#298\b/);
  assert.match(wf, /rule sets are fetched at run time, unpinned/i);
});

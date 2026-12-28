// #298 (follow-up to #292): the Semgrep job must not pass on an empty or partial scan, must not keep the checkout's token, must not send metrics, and its workflow
// must not carry a switch that quietly turns the scan off. `scripts/semgrep-scan-guard.py` reads the scan's JSON and fails unless rules were loaded, files were scanned and nothing was found.
// These tests run the guard with python3 (CI's runner image has it). Without python3 the guard tests are skipped with a message; the workflow tests still run.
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

const hasPython = spawnSync("python3", ["--version"]).status === 0;
if (!hasPython) console.log("# python3 not found: the semgrep-scan-guard tests that run the guard are skipped (CI has python3)");
const gtest = (name, fn) => test(name, { skip: hasPython ? false : "python3 is not installed" }, fn);

function guard(doc, raw) {
  const dir = mkdtempSync(join(tmpdir(), "sg-"));
  try {
    const file = join(dir, "semgrep.json");
    writeFileSync(file, raw !== undefined ? raw : JSON.stringify(doc));
    const r = spawnSync("python3", ["-I", script, file], { encoding: "utf8" });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

gtest("the guard passes a scan that loaded rules and scanned files, with only the known workflow-shell warnings", () => {
  assert.equal(guard(good()).code, 0);
  const d = good();
  d.errors = [partial(".github/workflows/release.yml"), partial(".github/workflows/security-gates.yml")];
  assert.equal(guard(d).code, 0, "partial parsing of the workflow files' shell blocks is not a finding");
});

gtest("the guard fails an empty scan: no rules loaded, or no files scanned", () => {
  const norules = good(); norules.time.rules = [];
  assert.match(guard(norules).out, /no rule was loaded/);
  const nofiles = good(); nofiles.paths.scanned = [];
  for (const [name, d] of [["no rules loaded", norules], ["no files", nofiles]]) { const r = guard(d); assert.equal(r.code, 1, name); assert.match(r.out, /semgrep-scan-guard/); }
  const nokeys = good(); delete nokeys.paths;
  assert.equal(guard(nokeys).code, 1, "a missing key is a failure, never a pass");
});

gtest("the guard fails a partial scan: a timeout, a file that did not parse, partial parsing outside the workflow files, an unknown error", () => {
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

gtest("the guard fails on a file that is not JSON, or is empty", () => {
  assert.equal(guard(null, "not json").code, 1);
  assert.equal(guard(null, "").code, 1);
  assert.equal(guard(null, "[]").code, 1);
});

gtest("the guard fails on a finding in the results, even if --error did not stop the job", () => {
  const d = good(); d.results = [{ check_id: "x" }];
  const r = guard(d); assert.equal(r.code, 1); assert.match(r.out, /finding/);
  const e = good(); delete e.results;
  assert.equal(guard(e).code, 1, "a missing results key is a failure");
  const n = good(); n.results = "none";
  assert.equal(guard(n).code, 1);
});

gtest("the guard allows partial parsing only of a .yml or .yaml file straight under .github/workflows/, never a path with .. or another suffix", () => {
  for (const ok of [".github/workflows/a.yml", ".github/workflows/b.yaml", ".github/workflows/sub/c.yml"]) { const d = good(); d.errors = [partial(ok)]; assert.equal(guard(d).code, 0, ok); }
  for (const bad of [".github/workflows/../../src/map/service.js", ".github/workflows/../x.yml", ".github/workflows/a.js", ".github/workflows/", ".github/workflows/a.yml.js", ".github/workflows\\a.yml", ".github/workflowsx/a.yml", "/.github/workflows/a.yml", ""]) {
    const d = good(); d.errors = [partial(bad)];
    assert.equal(guard(d).code, 1, JSON.stringify(bad));
  }
});

gtest("the guard fails with its own message, never a traceback, on malformed input", () => {
  const cases = [
    ["errors null", (d) => { d.errors = null; }],
    ["paths a string", (d) => { d.paths = "x"; }],
    ["paths null", (d) => { d.paths = null; }],
    ["time a list", (d) => { d.time = []; }],
    ["an error entry that is a string", (d) => { d.errors = ["PartialParsing"]; }],
    ["an error entry that is null", (d) => { d.errors = [null]; }],
    ["an error entry that is a number", (d) => { d.errors = [3]; }],
    ["error type is a list whose second item is not a list", (d) => { d.errors = [{ type: ["PartialParsing", "x"], level: "warn" }]; }],
    ["a path that is a number", (d) => { d.errors = [{ type: ["PartialParsing", [{ path: 7 }]], level: "warn" }]; }],
    ["a path entry that is a string", (d) => { d.errors = [{ type: ["PartialParsing", [".github/workflows/a.yml"]], level: "warn" }]; }],
    ["an error type that is a dict", (d) => { d.errors = [{ type: { a: 1 } }]; }]
  ];
  for (const [name, mut] of cases) {
    const d = good(); mut(d);
    const r = guard(d);
    assert.equal(r.code, 1, name);
    assert.match(r.out, /semgrep-scan-guard:/, name);
    assert.doesNotMatch(r.out, /Traceback/, `${name}: no traceback`);
  }
});

gtest("the guard fails with its own message when the file is missing or the arguments are wrong", () => {
  for (const args of [["/nonexistent/semgrep.json"], [], ["a", "b"]]) {
    const r = spawnSync("python3", ["-I", script, ...args], { encoding: "utf8" });
    assert.equal(r.status, 1, JSON.stringify(args));
    assert.match(r.stderr, /semgrep-scan-guard:/);
    assert.doesNotMatch(r.stderr, /Traceback/);
  }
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
  for (const bad of [/^\s*(-\s+)?if\s*:/m, /^\s*-\s+name:[^\n]*\n\s+if\s*:/m, /continue-on-error/, /\bSEMGREP_[A-Z_]+/, /^\s*env\s*:/m, /--exclude\b/, /--include\b/, /--dryrun/, /--baseline-commit/, /--no-error/, /\|\|\s*true/, /--disable-version-check/, /--config\s+(?!p\/(default|secrets)\b)\S+/]) assert.doesNotMatch(wf, bad, String(bad));
});

test("the job runs on every pull request and every push to the workflow itself: no paths or branches filter on pull_request, and nothing is ignored beyond node_modules", () => {
  const on = wf.slice(0, wf.indexOf("\njobs:"));
  assert.match(on, /^\s{2}pull_request: \{\}\s*$/m, "pull_request has no filter");
  assert.doesNotMatch(on, /pull_request:\s*\n/, "no filter block under pull_request");
  const ignore = readFileSync(new URL("../.semgrepignore", import.meta.url), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  assert.deepEqual(ignore, ["node_modules/"], ".semgrepignore holds only node_modules/");
  assert.ok(!/semgrep\.json/.test(readFileSync(new URL("../.semgrepignore", import.meta.url), "utf8")));
});

test("the notes say what the numbers are: rules loaded, not rules that ran", () => {
  const guardSrc = readFileSync(new URL("../scripts/semgrep-scan-guard.py", import.meta.url), "utf8");
  assert.doesNotMatch(guardSrc, /rules? (that )?ran\b|rule ran\b|rules ran\b/i);
  assert.match(guardSrc, /rules loaded/i);
  assert.doesNotMatch(wf, /lists the rules that ran/);
  assert.match(wf, /lists the rules loaded/);
  const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split("\n## [0.4.1]")[0];
  assert.doesNotMatch(log, /unless rules ran/);
  assert.match(log, /rules were loaded/);
});

test("docs and changelog: the unpinned rule sets are an accepted risk and say so", () => {
  const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split("\n## [0.4.1]")[0];
  assert.match(log, /#298\b/);
  assert.match(wf, /rule sets are fetched at run time, unpinned/i);
});

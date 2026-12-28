// #292: the `semgrep/ci` job was green without scanning: `semgrep ci` needs an app token this repository does not have, said so in its log, and exited 0.
// The job now runs `semgrep scan` with the rule sets named here, and a finding of ERROR or WARNING severity fails it; a scan that cannot run exits non-zero by itself (proved by a control run, see the pull request).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wf = readFileSync(new URL("../.github/workflows/semgrep.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const runLines = wf.split("\n").filter((l) => /^\s*-?\s*run:/.test(l));

test("the semgrep job scans: it runs `semgrep scan` with the rule sets, and no step is `semgrep ci`", () => {
  assert.ok(!runLines.some((l) => /\bsemgrep ci\b/.test(l)), "semgrep ci needs a token this repository does not have and passes without scanning");
  const scan = runLines.filter((l) => /\bsemgrep scan\b/.test(l));
  assert.equal(scan.length, 1, "one scan step");
  for (const flag of ["--config p/default", "--config p/secrets"]) assert.ok(scan[0].includes(flag), flag);
});

test("a scan that cannot run, or that finds something, fails the job", () => {
  const scan = runLines.find((l) => /\bsemgrep scan\b/.test(l)) || "";
  for (const flag of ["--error", "--severity ERROR", "--severity WARNING"]) assert.ok(scan.includes(flag), flag);
  assert.doesNotMatch(wf, /continue-on-error/);
  assert.doesNotMatch(scan, /\|\|\s*true|;\s*true\b/);
});

test("the job needs no secret (the scan does not use the app token)", () => {
  assert.doesNotMatch(wf, /SEMGREP_APP_TOKEN/);
});

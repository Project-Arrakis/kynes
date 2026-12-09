// The two repository guards: the commit-message check and the personal-identifier guard.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;
const opts = { skip: !hasBash && "bash is not available" };

function checkMessage(text) {
  const file = join(mkdtempSync(join(tmpdir(), "kynes-msg-")), "MSG");
  writeFileSync(file, text);
  return spawnSync("bash", [join(ROOT, "scripts/check-commit-messages.sh"), "--file", file], { encoding: "utf8" });
}

test("commit-message check: a plain message passes", opts, () => {
  assert.equal(checkMessage("fix: keep the breach mound after gone\n\nA longer explanation.\n").status, 0);
  assert.equal(checkMessage("docs: mention Claude Code in the notes\n").status, 0, "a word in the subject is not a trailer");
});

test("commit-message check: co-author and AI trailers are rejected", opts, () => {
  for (const trailer of [
    "Co-Authored-By: Someone <someone@example.org>",
    "co-authored-by: Claude <noreply@anthropic.com>",
    "Generated with Claude Code",
    "Signed-off-by: Claude <x@example.org>"
  ]) {
    const r = checkMessage(`feat: something\n\nbody\n\n${trailer}\n`);
    assert.equal(r.status, 1, `should reject: ${trailer}`);
    assert.match(r.stderr, /REJECTED/);
  }
});

test("commit-message check: comment lines in the message file are ignored", opts, () => {
  assert.equal(checkMessage("fix: x\n\n# Co-authored-by: a template comment\n").status, 0);
});

test("commit-message check: a usage error exits 2", opts, () => {
  const r = spawnSync("bash", [join(ROOT, "scripts/check-commit-messages.sh")], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("personal-identifier guard: passes on this repository", opts, () => {
  const r = spawnSync("bash", [join(ROOT, "tests/no-personal-identifiers.sh")], { encoding: "utf8", cwd: ROOT });

  assert.equal(r.status, 0, r.stdout + r.stderr);
});

// ---- the personal-identifier guard, against planted values in a temporary repository ---------
// The values are built from pieces so that this file does not hold them itself.
const WIN_BACK = `C:${"\\"}Users${"\\"}bob${"\\"}x`;
const WIN_FWD = "C:/Users/" + "bob/x";
const WIN_JSON = `C:${"\\\\"}Users${"\\\\"}bob`;
const LAN = ["192", "168", "7", "9"].join(".");
const REAL_KEY = "dak_" + "a1b2c3d4" + "_" + "Zx9".repeat(10);
const MADE_UP_KEY = "dak_" + "00000000" + "_" + "fake";
const GUARD_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.org", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.org", KYNES_GUARD_EXTRA: "" };

function guardRepo(files, message = "docs: add notes") {
  const dir = mkdtempSync(join(tmpdir(), "kynes-guard-"));
  const git = (...args) => spawnSync("git", args, { cwd: dir, encoding: "utf8", env: GUARD_ENV });
  git("init", "-q");
  mkdirSync(join(dir, "tests"));
  copyFileSync(join(ROOT, "tests/no-personal-identifiers.sh"), join(dir, "tests/no-personal-identifiers.sh"));
  writeFileSync(join(dir, "notes.txt"), "nothing here\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", message);
  return { dir, git };
}
function runGuard(dir, args = [], extraEnv = {}) {
  return spawnSync("bash", [join(dir, "tests/no-personal-identifiers.sh"), ...args], { cwd: dir, encoding: "utf8", env: { ...GUARD_ENV, ...extraEnv } });
}

test("personal-identifier guard: a clean repository passes", opts, () => {
  const { dir } = guardRepo({ "a.txt": "an example.org name and 10.0.0.5 and C:/<path> and dak_00000000_fake\n" });
  assert.equal(runGuard(dir, ["--commits", "HEAD~1..HEAD"]).status, 0);
});

test("personal-identifier guard: a Windows home folder is blocked in every spelling", opts, () => {
  for (const value of [WIN_BACK, WIN_FWD, WIN_JSON]) {
    const { dir } = guardRepo({ "a.txt": `see ${value} here\n` });
    const r = runGuard(dir);
    assert.equal(r.status, 1, value);
    assert.match(r.stdout, /BLOCKED: a\.txt .*built-in pattern 2/);
    assert.ok(!r.stdout.includes("Users") && !r.stdout.includes("[A-Za-z]"), "the pattern text is not printed");
  }
});

test("personal-identifier guard: a made-up key is no excuse for another value on the same line", opts, () => {
  const lan = guardRepo({ "a.txt": `${MADE_UP_KEY} at ${LAN}\n` });
  const r = runGuard(lan.dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /built-in pattern 1/);
  assert.equal(runGuard(guardRepo({ "a.txt": `${MADE_UP_KEY}_${"0".repeat(30)}\n` }).dir).status, 0, "a made-up key alone passes");
  const real = runGuard(guardRepo({ "a.txt": `${REAL_KEY}\n` }).dir);
  assert.equal(real.status, 1);
  assert.match(real.stdout, /built-in pattern 5/);
  assert.equal(runGuard(guardRepo({ "a.txt": `dak_00000000_${"0".repeat(30)} ${REAL_KEY}\n` }).dir).status, 1, "a real-looking key next to a made-up one");
});

test("personal-identifier guard: an extra pattern blocks, and its text is never printed", opts, () => {
  const { dir } = guardRepo({ "a.txt": "the host is zzprivatehostzz today\n" });
  const r = runGuard(dir, [], { KYNES_GUARD_EXTRA: "zzprivate[a-z]+zz" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /extra pattern 1/);
  assert.ok(!r.stdout.includes("zzprivate") && !r.stderr.includes("zzprivate"));
});

test("personal-identifier guard: commit messages and author lines of a range are scanned", opts, () => {
  const bad = guardRepo({}, `fix: move the tunnel to ${LAN}`);
  const r = runGuard(bad.dir, ["--commits", "HEAD~1..HEAD"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /BLOCKED: commit [0-9a-f]{12} .*built-in pattern 1/);
  assert.ok(!r.stdout.includes(LAN), "the value is not printed");
  assert.equal(runGuard(bad.dir).status, 0, "without a range only files are scanned");
  const ok = guardRepo({}, "fix: a clean message");
  assert.equal(runGuard(ok.dir, ["--commits", "HEAD~1..HEAD"]).status, 0);
  assert.equal(runGuard(ok.dir, ["--commits", "HEAD~1..HEAD"], { KYNES_GUARD_EXTRA: "@example\.org" }).status, 1, "author line is scanned for extra patterns");
  assert.equal(runGuard(ok.dir, ["--commits"]).status, 2);
});

test("commit-message check: the common trailer spellings are rejected too", opts, () => {
  for (const line of [
    "\u{1F916} Generated with [Claude Code](https://claude.com/claude-code)",
    "Assisted-by: Claude",
    "Co‑Authored‑By: Someone <someone@example.org>",
    "Co‐authored‐by: Someone <someone@example.org>"
  ]) {
    const r = checkMessage(`feat: something\n\nbody\n\n${line}\n`);
    assert.equal(r.status, 1, `should reject: ${line}`);
    assert.match(r.stderr, /REJECTED/);
  }
  assert.equal(checkMessage("docs: this page was generated by a script\n\nAssisted-by: a colleague\n").status, 0, "no AI name, no trailer");
});

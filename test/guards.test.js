// The two repository guards: the commit-message check and the personal-identifier guard.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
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

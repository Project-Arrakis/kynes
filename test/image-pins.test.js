// #194: the two container images the repository uses (the runtime base image in the Dockerfile and the job container of the Semgrep workflow)
// are named by tag AND digest, so a moved tag cannot change what is built or scanned. Dependabot's docker ecosystem proposes new digests for the Dockerfile.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const PINNED = /^[a-z0-9][a-z0-9._\/-]*:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/;

test("Dockerfile: every FROM names an image by tag and sha256 digest", () => {
  const froms = read("Dockerfile").split(/\r?\n/).filter((l) => /^\s*FROM\s/i.test(l));
  assert.ok(froms.length >= 1);
  for (const line of froms) {
    const ref = line.trim().split(/\s+/)[1];
    assert.match(ref, PINNED, `FROM ${ref}`);
  }
});

test("workflows: every container or service image names a tag and a sha256 digest", () => {
  const dir = join(ROOT, ".github", "workflows");
  let seen = 0;
  for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    for (const line of readFileSync(join(dir, f), "utf8").split(/\r?\n/)) {
      const m = /^\s*image:\s*(\S+)\s*(#.*)?$/.exec(line);
      if (!m) continue;
      seen += 1;
      assert.match(m[1], PINNED, `${f}: image ${m[1]}`);
    }
  }
  assert.ok(seen >= 1, "the Semgrep job container is found");
});

test("the Semgrep workflow still runs in a container, and its image is the one pinned", () => {
  assert.match(read(".github/workflows/semgrep.yml"), /container:\s*\n(\s+#.*\n)*\s+image: semgrep\/semgrep:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}/);
});

test("dependabot: the docker ecosystem watches the Dockerfile (weekly or monthly, with the same cooldown as the others)", () => {
  const text = read(".github/dependabot.yml");
  const block = text.split(/\n(?=  - package-ecosystem:)/).find((b) => /package-ecosystem: "docker"/.test(b));
  assert.ok(block, "a docker entry exists");
  assert.match(block, /directory: "\/"/);
  assert.match(block, /interval: "(weekly|monthly)"/);
  assert.match(block, /cooldown:\s*\n\s+default-days: 7/);
});

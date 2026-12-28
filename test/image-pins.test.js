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

// Every way a workflow can name an image (#252): `image:` (a job container's or a service's block form), `container: <image>` (the short form), `container: { image: <image> }`
// (the flow form), `uses: docker://<image>`, and `docker run|pull|create ... <image>` in a script. An image built by the same job from this repository's Dockerfile (`kynes:<sha>`) is
// local and not pulled. NOT covered, so that nobody believes it is: an image named through a variable or an expression (`${{ ... }}`); a service in the flow form (`db: { image: postgres:16 }`);
// an `image:` value on the next line, or a quoted "image" key; a second `docker run` on the same line, `docker container run`, `docker compose` and podman; `COPY --from=<image>`
// and Dockerfiles other than the root one; `--build-arg` and `--cache-from` images; and images that an action pulls inside its own code (those are the action's pin,
// which a full-SHA `uses:` already gives).
const RUN_FLAGS_WITH_VALUE = new Set(["-e", "--env", "--name", "-p", "--publish", "--tmpfs", "-v", "--volume", "--network", "--net", "-u", "--user", "-w", "--workdir", "--entrypoint", "--env-file", "--mount", "--platform", "--pull", "--cap-add", "--cap-drop", "--memory", "-m", "--cpus", "--add-host", "-h", "--hostname", "--label", "-l"]);
export function imageRefs(text) {
  const refs = [];
  // an expression `${{ a.b }}` is one token whatever its spaces, and a script line continued with a backslash is one command
  const joined = text.replace(/\$\{\{([^}]*)\}\}/g, (_, e) => `\${{${e.replace(/\s+/g, "")}}}`).replace(/\\\r?\n\s*/g, " ");
  for (const line of joined.split(/\r?\n/)) {
    let m;
    if ((m = /^\s*(?:-\s+)?image:\s*(\S+)\s*(#.*)?$/.exec(line))) refs.push(m[1]);
    else if ((m = /^\s*container:\s*([^\s{|>#][^\s#]*)\s*(#.*)?$/.exec(line))) refs.push(m[1]);
    else if ((m = /^\s*container:\s*\{[^}]*\bimage:\s*([^\s,}]+)/.exec(line))) refs.push(m[1].replace(/^["']|["']$/g, ""));
    if ((m = /\buses:\s*["']?docker:\/\/([^\s"']+)/.exec(line))) refs.push(m[1]);
    const d = /\bdocker\s+(run|pull|create)\b(.*)$/.exec(line);
    if (d) {
      const tokens = d[2].trim().split(/\s+/).filter(Boolean);
      if (d[1] === "pull") { const t = tokens.find((x) => !x.startsWith("-")); if (t) refs.push(t); continue; }
      for (let i = 0; i < tokens.length; i += 1) {
        const t = tokens[i];
        if (t.startsWith("-")) { if (RUN_FLAGS_WITH_VALUE.has(t)) i += 1; continue; }
        refs.push(t);
        break;
      }
    }
  }
  return refs;
}
const LOCAL_BUILD = /^kynes:\$\{\{github\.sha\}\}$/; // built by the same job from the Dockerfile (docker build -t kynes:<sha> .)

test("the image scanner sees every form it claims to (so the check below cannot pass by finding nothing)", () => {
  const A = "ghcr.io/o/a:1.2.3@sha256:" + "a".repeat(64);
  assert.deepEqual(imageRefs(`    container:\n      image: ${A}\n`), [A]);
  assert.deepEqual(imageRefs(`    services:\n      db:\n        image: ${A} # note\n`), [A]);
  assert.deepEqual(imageRefs("    container: node:22\n"), ["node:22"]);
  assert.deepEqual(imageRefs("    container: { image: node:22, options: --user 1 }\n"), ["node:22"]);
  assert.deepEqual(imageRefs("    - uses: docker://alpine:3\n"), ["alpine:3"]);
  assert.deepEqual(imageRefs("        run: docker run --rm -e A=b --name x -p 1:1 alpine:3 sh -c ok\n"), ["alpine:3"]);
  assert.deepEqual(imageRefs("        run: |\n          docker run -d --name x \\\n            --tmpfs /tmp kynes:${{ github.sha }} sh -c 'ok'\n"), ["kynes:${{github.sha}}"]);
  assert.deepEqual(imageRefs("        run: docker pull busybox\n"), ["busybox"]);
  assert.deepEqual(imageRefs("    container:\n      credentials:\n"), [], "a block-form container names no image on its own line");
});

test("workflows: every container, service, docker:// and docker run image names a tag and a sha256 digest (or is built by the job itself)", () => {
  const dir = join(ROOT, ".github", "workflows");
  let seen = 0;
  for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    for (const ref of imageRefs(readFileSync(join(dir, f), "utf8"))) {
      if (LOCAL_BUILD.test(ref)) continue;
      seen += 1;
      assert.match(ref, PINNED, `${f}: image ${ref}`);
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

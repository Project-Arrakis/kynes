// A release once shipped with leftover merge conflict markers in CHANGELOG.md. No text file of the repository may carry one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set([".git", "node_modules"]);
const TEXT = /\.(md|js|json|ya?ml|sh|py|html|css|service|conf|example|txt)$/;
const MARKER = /^(<{7} |={7}\r?$|>{7} )/m;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (TEXT.test(entry.name)) yield path;
  }
}

test("no text file carries a merge conflict marker", () => {
  const seen = [...files(ROOT)];
  assert.ok(seen.some((f) => f.endsWith("CHANGELOG.md")), "the changelog is among the files read");
  assert.deepEqual(seen.filter((f) => MARKER.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f)), []);
});

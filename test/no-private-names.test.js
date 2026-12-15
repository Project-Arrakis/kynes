// Public text must not name the private tools the project was checked against (kynes#120): the repository's own text says things neutrally ("as in the game").
// The words are built from pieces here so that this file does not hold them itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = 'train' + 'er';
const PRIVATE_A = 'ta' + 'br';
const PRIVATE_B = 'ta' + 'u';
// What names a private tool (the plural "trainers" is the game's skill teachers, and the NPC kind key `trainer` is a game word: neither is matched).
const PATTERNS = [
  new RegExp(`\\b${T}['’]s\\b`, 'i'),
  new RegExp(`\\b(?:the|a|our|as|like|by|from|to|in) ${T}\\b(?!s)`, 'i'),
  new RegExp(`${PRIVATE_A}[-_](?:${T}|${PRIVATE_B})`, 'i'),
  new RegExp(`\\b[${PRIVATE_B[0].toUpperCase()}${PRIVATE_B[0]}]${PRIVATE_B.slice(1)}\\b`),
];
const SKIP_DIRS = new Set(['.git', 'node_modules', 'icons', 'pictures']);
const TEXT = new Set(['.md', '.js', '.mjs', '.json', '.html', '.css', '.yml', '.yaml', '.txt', '']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT.has(extname(name))) out.push(p);
  }
  return out;
}

test('public text (120): no file of the repository names a private tool', () => {
  const bad = [];
  for (const file of walk(root)) {
    const rel = relative(root, file).replace(/\\/g, '/');
    if (rel === 'test/no-private-names.test.js' || rel === 'package-lock.json') continue;
    readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      for (const re of PATTERNS) if (re.test(line)) bad.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], 'these lines name a private tool: say it neutrally');
});

test('public text (120): the icons manifest does not name a private project either', () => {
  const text = readFileSync(join(root, 'src/map/web/icons/MANIFEST.json'), 'utf8');
  assert.ok(!PATTERNS.some((re) => re.test(text)));
});

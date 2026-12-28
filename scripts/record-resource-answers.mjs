#!/usr/bin/env node
// Records the store's answers for the fixed feed and Console of test/helpers/resource-answers.js with the code of ANOTHER checkout (a release), so a later version can be
// checked against what that release answered (test/fixtures/resource-answers-0.4.2.json, #273 and #312).
//   usage: node scripts/record-resource-answers.mjs --src <directory that holds src/map> --out <file> --label "<what it was recorded from>"
// To make the 0.4.2 file again (the shared test runner or any machine with node and git):
//   git archive v0.4.2 src | tar -x -C <empty directory>
//   node scripts/record-resource-answers.mjs --src <that directory> --out test/fixtures/resource-answers-0.4.2.json --label "v0.4.2 (f7ec52a)"
import { writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { recordAnswers } from "../test/helpers/resource-answers.js";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const src = arg("--src");
const out = arg("--out");
const label = arg("--label");
if (!src || !out || !label) {
  console.error('usage: node scripts/record-resource-answers.mjs --src <directory that holds src/map> --out <file> --label "<recorded from>"');
  process.exit(2);
}
const load = async (file) => import(pathToFileURL(join(resolve(src), "src/map", file)).href);
const { createStaticStore } = await load("staticStore.js");
const { createResourceSource } = await load("resourceSource.js");
const result = { recordedFrom: label };
for (const feedMode of ["plain", "down"]) result[feedMode] = await recordAnswers({ createStaticStore, createResourceSource, feedMode });
writeFileSync(out, JSON.stringify(result, null, 1) + "\n");
console.log(`recorded ${result.plain.answers.length} answers for each of ${["plain", "down"].join(" and ")} from ${label}`);

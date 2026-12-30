// #415: the browser checks run in Playwright's container. Its browser and the npm package must be the same version, or the run cannot start.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the browser job's container is the installed @playwright/test version, pinned by digest", () => {
  const version = JSON.parse(read("package.json")).devDependencies["@playwright/test"];
  assert.match(version, /^\d+\.\d+\.\d+$/, "pinned exactly");
  const image = /image: (mcr\.microsoft\.com\/playwright:\S+)/.exec(read(".github/workflows/ci.yml"))?.[1] || "";
  assert.match(image, new RegExp(`^mcr\\.microsoft\\.com/playwright:v${version.replaceAll(".", "\\.")}-noble@sha256:[0-9a-f]{64}$`));
});

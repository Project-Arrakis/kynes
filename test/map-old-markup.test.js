// The Embedding contract of 0.5.0 says a site serving its own copy of the page needs no markup change (#344): the scripts must run on the 0.4.4 page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const at = (p) => new URL(`../${p}`, import.meta.url);
const oldIds = new Set([...readFileSync(at("test/fixtures/index-0.4.4.html"), "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const scripts = readdirSync(at("src/map/web/js")).map((f) => readFileSync(at(`src/map/web/js/${f}`), "utf8"));
const main = readFileSync(at("src/map/web/js/main.js"), "utf8").replaceAll("\r\n", "\n");

test("the only elements the scripts ask for that the 0.4.4 page does not have are the loading words and the version in help", () => {
  const asked = new Set(scripts.flatMap((s) => [...s.matchAll(/(?:\$|getElementById)\("([A-Za-z0-9_-]+)"\)/g)].map((m) => m[1])));
  assert.deepEqual([...asked].filter((id) => !oldIds.has(id)).sort(), ["help-ver", "map-loading"]);
  assert.match(main, /const help = \$\("help-ver"\); if \(help\)/);
});

test("painting the loading words does nothing on the 0.4.4 page, loading or loaded", () => {
  const source = /^function paintLoading\(\) \{\n[\s\S]*?\n\}/m.exec(main)[0];
  for (const ready of [false, true]) {
    const store = { s: { ready, loadedStaticOnce: false, noStatic: false, mapDef: { label: "Hagga Basin" } } };
    const paint = new Function("store", "$", `${source}\nreturn paintLoading;`)(store, (id) => (oldIds.has(id) ? {} : null));
    assert.doesNotThrow(paint);
  }
});

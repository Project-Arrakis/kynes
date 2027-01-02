// The Embedding contract of 0.5.0 says a site serving its own copy of the page needs no markup change (#344): the scripts must run on the 0.4.4 page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { setupNotes } from "../src/map/web/js/notes.js";

const at = (p) => new URL(`../${p}`, import.meta.url);
const oldIds = new Set([...readFileSync(at("test/fixtures/index-0.4.4.html"), "utf8").matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const names = readdirSync(at("src/map/web/js"));
const scripts = names.map((f) => readFileSync(at(`src/map/web/js/${f}`), "utf8"));
const main = readFileSync(at("src/map/web/js/main.js"), "utf8").replaceAll("\r\n", "\n");

test("the only elements the scripts ask for that the 0.4.4 page does not have are the loading words, the version in help, the release notes panel and the legend of a signed-in player's places", () => {
  // the release notes panel (#465) finds its elements through the function it is given (`el`), so its file is read for that name too
  const found = scripts.flatMap((s, i) => [...s.matchAll(names[i] === "notes.js" ? /\bel\("([A-Za-z0-9_-]+)"\)/g : /(?:\$|getElementById)\("([A-Za-z0-9_-]+)"\)/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(found)].filter((id) => !oldIds.has(id)).sort(), ["help-ver", "map-loading", "mine-key", "notes", "notes-full", "notes-text", "notes-title", "ver-dot", "ver-text"]);
  assert.match(main, /if \(\$\("notes"\)\?\.open\) return;/);
  assert.match(main, /Boolean\(\$\("notes"\)\?\.open\)/);
});

test("the release notes wiring runs on the 0.4.4 page: the version stays text, nothing is asked for", () => {
  const made = new Map([...oldIds].map((id) => [id, { tagName: "SPAN", hidden: true, title: "", textContent: "" }]));
  setupNotes({ version: "0.7.9", el: (id) => made.get(id) || null, page: "https://example.org/", own: "/api/map/notes", get: () => null, set: () => {}, fetch: () => { throw new Error("asked"); }, beforeOpen: () => {} });
  assert.equal(made.get("ver").textContent, "v0.7.9");
  assert.equal(made.get("ver").title, "Kynes v0.7.9");
  assert.equal(made.get("ver").hidden, false);
});

test("painting the loading words does nothing on the 0.4.4 page, loading or loaded", () => {
  const source = /^function paintLoading\(\) \{\n[\s\S]*?\n\}/m.exec(main)[0];
  for (const ready of [false, true]) {
    const store = { s: { ready, loadedStaticOnce: false, noStatic: false, mapDef: { label: "Hagga Basin" } } };
    const paint = new Function("store", "$", `${source}\nreturn paintLoading;`)(store, (id) => (oldIds.has(id) ? {} : null));
    assert.doesNotThrow(paint);
  }
});

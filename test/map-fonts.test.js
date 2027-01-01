// Issue 391: a look changes colours and map styling, never the typefaces. Text is the system sans, panel headings are Dune Rise, category names are not (issue 395).
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "src", "map", "web");
const css = readFileSync(join(WEB, "map.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const render = readFileSync(join(WEB, "js", "render.js"), "utf8");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

test("the faces are set once, on the root: no look sets its own", () => {
  const setting = rules.filter((r) => /--(font|mono|head)\s*:/.test(r.body));
  assert.equal(setting.length, 1, setting.map((r) => r.sel).join(" | "));
  assert.match(setting[0].sel, /:root/);
  assert.match(setting[0].body, /--font:\s*"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif;/);
  assert.match(setting[0].body, /--mono:\s*"Cascadia Mono", Consolas, ui-monospace, monospace;/);
  assert.match(setting[0].body, /--head:\s*"Dune Rise", var\(--font\);/);
  assert.doesNotMatch(css, /Georgia|Palatino|Iowan/);
});

test("panel headings are in Dune Rise, one weight, in capitals; category names, rows and numbers are not", () => {
  const head = rules.filter((r) => /font-family:\s*var\(--head\)/.test(r.body));
  assert.equal(head.length, 1);
  const sels = head[0].sel.split(",").map((s) => s.trim());
  for (const s of [".brand-name", ".panel h2", ".presc-head", ".sheet-title", ".filters-title", ".fold > summary", ".look-title", ".look-label", ".dlg-head h2", ".dlg-body h3", ".fiefs-body h3"]) assert.ok(sels.includes(s), s);
  for (const s of sels) assert.doesNotMatch(s, /\.sub\b|\.n\b|\.results|\.strip|\bdd\b|\.brand-sub/, s);
  assert.match(head[0].body, /font-weight:\s*400/);
  assert.match(head[0].body, /font-synthesis:\s*none/);
  assert.match(head[0].body, /text-transform:\s*uppercase/);
  assert.ok(css.trimEnd().endsWith("}") && css.lastIndexOf("var(--head)") > css.lastIndexOf("font-weight: 700"), "the heading rule comes after the rules it overrides");
});

test("a category name is the plain face, 12 px bold capitals on one line, as in the editor", () => {
  const name = rules.filter((r) => r.sel.split(",").some((x) => x.trim() === ".layers .head .name"));
  assert.equal(name.length, 1, "one rule styles a category name");
  for (const want of [/font-size:\s*0\.857rem/, /font-weight:\s*700/, /letter-spacing:\s*\.05em/, /text-transform:\s*uppercase/, /white-space:\s*nowrap/]) assert.match(name[0].body, want);
  assert.doesNotMatch(name[0].body, /font-family|var\(--head\)/);
  const others = rules.filter((r) => r.sel.split(",").some((x) => /\.layers\b.*\.name$/.test(x.trim()) && /head/.test(x)) && r !== name[0]);
  for (const r of others) assert.doesNotMatch(r.body, /font-(weight|size|family)|letter-spacing|text-transform/, `no other rule restyles a category name, sub-categories included (issue 399): ${r.sel}`);
});

test("a panel heading is the editor's size: 11 px with tight letter spacing (issue 403)", () => {
  for (const h of [".panel h2", ".presc-head", ".sheet-title", ".filters-title", ".fold > summary"]) {
    const sized = rules.filter((r) => r.sel.split(",").some((x) => x.trim().endsWith(h)) && /font-size|letter-spacing/.test(r.body));
    assert.ok(sized.length, h);
    assert.match(sized.at(-1).body, /font-size:\s*0\.786rem/, h);
    assert.match(sized.at(-1).body, /letter-spacing:\s*\.02em/, h);
  }
});

test("a step title of the sub-fief panel is a heading, and a name in it stays as it was written (issue 507)", () => {
  const only = (sel) => rules.filter((r) => r.sel.split(",").some((x) => x.trim() === sel)).map((r) => r.body).join(" ");
  for (const want of [/font-size:\s*0\.875rem/, /letter-spacing:\s*\.02em/, /font-family:\s*var\(--head\)/]) assert.match(only(".fiefs-body h3"), want);
  for (const want of [/font-family:\s*var\(--font\)/, /text-transform:\s*none/, /letter-spacing:\s*normal/]) assert.match(only(".fiefs-name"), want);
});

test("the words drawn on the map use the same faces in every look", () => {
  const skins = [...render.matchAll(/\bfont: '([^']*)'/g)].map((m) => m[1]);
  assert.equal(skins.length, 4);
  for (const f of skins) assert.equal(f, '"Segoe UI Variable Text", "Segoe UI", "Trebuchet MS", system-ui, sans-serif');
  assert.doesNotMatch(render, /Georgia|\dpx ui-monospace/);
});

test("the font ships unmodified with its licence, is named in the notice and is served to the page", async (t) => {
  const font = readFileSync(join(WEB, "fonts", "DuneRise.ttf"));
  assert.equal(createHash("sha256").update(font).digest("hex"), "cb9c956d14b4e743658904484d2e7e7bd6621d16faaafe7d0e47c022f70a99f9");
  assert.match(readFileSync(join(WEB, "fonts", "DuneRise-OFL.txt"), "utf8"), /SIL OPEN FONT LICENSE/i);
  assert.match(readFileSync(join(ROOT, "NOTICE"), "utf8"), /Dune Rise[\s\S]*Fontswan[\s\S]*Open\s+Font License/);
  assert.match(css, /@font-face\s*\{[^}]*"Dune Rise"[^}]*url\("fonts\/DuneRise\.ttf"\)/);
  const server = express().use(express.static(WEB)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/fonts/DuneRise.ttf`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /font\/ttf/);
  assert.equal((await res.arrayBuffer()).byteLength, font.length);
});

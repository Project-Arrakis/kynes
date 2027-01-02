// #465: the version chip (and the version line in Help) open a panel over the map with the running version's short notes, the text a release already keeps in
// docs/discord/X.Y.Z.md. The text is only ever text. A dot on the chip says the notes of this version have not been opened in this browser.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";
import { createMapApp } from "../src/map/server.js";
import { releaseNotes } from "../src/map/notes.js";
import { VERSION } from "../src/map/version.js";
import { NOTES_KEY, safeAddress, setupNotes } from "../src/map/web/js/notes.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const tempDirs = [];
after(() => { for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true }); });
function tempDir(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "map-notes-"));
  tempDirs.push(dir);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}
const dirUrl = (dir) => pathToFileURL(dir + sep);

async function app(extra = {}) {
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: tempDir(), maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 1000 };
  const handler = createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => 100_000, ...extra });
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const get = (path, method = "GET") => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(c).toString("utf8") })); });
    req.on("error", reject); req.end();
  });
  return { get, stop: () => { server.closeAllConnections?.(); server.close(); } };
}

// ---- the service ------------------------------------------------------------------------------------------------------

test("#465 the notes of a version are its Discord text, read by a plain version only", () => {
  const dir = dirUrl(tempDir({ "1.2.3.md": "One line.\r\n\r\nAnother.\r\n", "2.0.0.md": " \n" }));
  assert.equal(releaseNotes("1.2.3", dir), "One line.\n\nAnother.");
  assert.equal(releaseNotes("1.2.3-rc.1", dir), "One line.\n\nAnother.", "a candidate has the notes of its version");
  for (const v of ["9.9.9", "2.0.0", "", null, undefined, "latest", "../1.2.3", "1.2.3/../x"]) assert.equal(releaseNotes(v, dir), null, String(v));
});

test("#465 the running version has notes in the repository", () => {
  assert.equal(releaseNotes(VERSION), text(`docs/discord/${VERSION}.md`).trim());
});

test("#465 GET /api/map/notes answers the running version's notes as plain text, and 404 when there are none", async () => {
  const s = await app();
  try {
    const r = await s.get("/api/map/notes");
    assert.equal(r.status, 200);
    assert.match(r.headers["content-type"], /^text\/plain; charset=utf-8/);
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.equal(r.text, releaseNotes(VERSION));
    assert.equal(r.headers["x-kynes-version"], VERSION, "the answer says whose notes it is (#468)");
    assert.equal((await s.get("/api/map/notes", "POST")).status, 405);
  } finally { s.stop(); }
  const none = await app({ notesDir: dirUrl(tempDir()) });
  try {
    const r = await none.get("/api/map/notes");
    assert.equal(r.status, 404);
    assert.match(r.headers["content-type"], /^text\/plain/);
  } finally { none.stop(); }
});

test("#465 the container image carries the notes, and the image check of CI asks the running image for them", () => {
  assert.match(text("Dockerfile"), /^COPY docs\/discord \.\/docs\/discord$/m);
  const ignore = text(".dockerignore").split("\n");
  assert.ok(ignore.indexOf("!docs/discord") > ignore.indexOf("docs"), "the folder is taken back after docs is left out");
  // the whole failure branch: a read that fails must end the step with a failure, not be shrugged off
  const gates = text(".github/workflows/security-gates.yml");
  assert.match(gates, /^ *curl -fsS http:\/\/127\.0\.0\.1:3102\/api\/map\/notes \|\| \{ [^{}\n]*exit 1; \}$/m);
  const healthy = gates.indexOf("/healthz; then");
  assert.ok(healthy > 0 && gates.indexOf("/api/map/notes ||", healthy) < gates.indexOf("exit 0", healthy), "asked before the step may succeed");
});

// ---- the page's addresses ---------------------------------------------------------------------------------------------

const PAGE = "https://maps.example.org/kynes/#map=DeepDesert";

test("#465 a site's own address: none means the map's own, https or the page's own origin are taken", () => {
  assert.equal(safeAddress(null, "/api/map/notes", PAGE), "/api/map/notes");
  assert.equal(safeAddress(undefined, "x", PAGE), "x");
  assert.equal(safeAddress("/releases/notes.txt", "x", PAGE), "https://maps.example.org/releases/notes.txt");
  assert.equal(safeAddress("notes.txt", "x", PAGE), "https://maps.example.org/kynes/notes.txt");
  assert.equal(safeAddress("https://news.example.com/notes", "x", PAGE), "https://news.example.com/notes");
  assert.equal(safeAddress("/releases/", "x", "http://127.0.0.1:8080/"), "http://127.0.0.1:8080/releases/", "a plain-http install may name a file of its own");
});

test("#465 anything else is refused, and the map's own address never stands in for it", () => {
  const bad = ["", "   ", "javascript:alert(1)", " JavaScript:alert(1)", "java\tscript:alert(1)", "data:text/html,x", "blob:https://maps.example.org/1", "file:///x", "ftp://example.org/x", "mailto:a@example.org",
    "http://news.example.com/notes", "http://maps.example.org/releases/", "http://["];
  for (const a of bad) assert.equal(safeAddress(a, "/api/map/notes", PAGE), null, JSON.stringify(a));
});

// ---- the panel --------------------------------------------------------------------------------------------------------

// Enough of a page for setupNotes: elements with attributes, text, a click listener and, for the panel, showModal.
function element(tag, attrs = {}, inner = {}) {
  const listeners = [];
  const el = {
    tagName: tag.toUpperCase(), attrs: { ...attrs }, hidden: true, title: "", textContent: "", open: false, shown: 0,
    getAttribute: (n) => (n in el.attrs ? el.attrs[n] : null),
    setAttribute: (n, v) => { el.attrs[n] = String(v); },
    removeAttribute: (n) => { delete el.attrs[n]; },
    addEventListener: (type, fn) => { assert.equal(type, "click"); listeners.push(fn); },
    querySelector: (sel) => inner[sel] || null,
    showModal: () => { el.open = true; el.shown += 1; },
    click: async () => { await Promise.all(listeners.map((fn) => fn())); }
  };
  return el;
}

const answer = (status, body = "", type = "text/plain; charset=utf-8") => ({ ok: status >= 200 && status < 300, status, headers: { get: (n) => (n.toLowerCase() === "content-type" ? type : null) }, text: async () => body });

function page({ version = "0.7.9", stored = null, chipAttrs = {}, replies = [answer(200, "Notes of 0.7.9.\n\nMore.")], storage = null, timeoutMs } = {}) {
  const helpButton = element("button");
  const els = {
    ver: element("button", chipAttrs), "ver-text": element("span"), "ver-dot": element("span"),
    "help-ver": element("p", {}, { button: helpButton }),
    notes: element("dialog"), "notes-title": element("h2"), "notes-text": element("p"), "notes-full": element("a")
  };
  els["ver-dot"].hidden = true;
  const kept = new Map(stored === null ? [] : [[NOTES_KEY, stored]]);
  const asked = [];
  let before = 0;
  setupNotes({
    version, el: (id) => els[id] || null, page: PAGE, own: "/kynes/api/map/notes",
    get: storage?.get || ((k) => (kept.has(k) ? kept.get(k) : null)), set: storage?.set || ((k, v) => { kept.set(k, v); }),
    // a reply that is a function is given the request's options: it may answer as late as it likes, or never
    fetch: async (address, options) => { asked.push(address); const next = replies.length > 1 ? replies.shift() : replies[0]; if (next instanceof Error) throw next; return typeof next === "function" ? next(options) : next; },
    timeoutMs,
    beforeOpen: () => { before += 1; }
  });
  return { els, helpButton, kept, asked, opened: () => before };
}

test("#465 the chip shows the version and a dot until the notes of this version were opened; only the version is remembered", async () => {
  for (const stored of [null, "0.7.8", "anything"]) {
    const { els } = page({ stored });
    assert.equal(els.ver.hidden, false);
    assert.equal(els["ver-text"].textContent, "v0.7.9");
    assert.equal(els.ver.title, "Kynes v0.7.9: what is new");
    assert.equal(els["ver-dot"].hidden, false, `the dot shows with ${stored} remembered`);
  }
  assert.equal(page({ stored: "0.7.9" }).els["ver-dot"].hidden, true);

  const p = page();
  await p.els.ver.click();
  assert.equal(p.els["ver-dot"].hidden, true, "opening clears it");
  assert.deepEqual([...p.kept], [[NOTES_KEY, "0.7.9"]]);
  assert.equal(p.els.notes.shown, 1);
  assert.equal(p.opened(), 1);
});

test("#465 the panel: title, the notes as text, a full notes link to the release page in a new tab", async () => {
  const p = page({ replies: [answer(200, "<img src=x onerror=alert(1)>")] });
  assert.deepEqual(p.asked, [], "nothing is asked for before the panel is opened");
  await p.els.ver.click();
  assert.deepEqual(p.asked, ["/kynes/api/map/notes"]);
  assert.equal(p.els["notes-title"].textContent, "Kynes v0.7.9");
  assert.equal(p.els["notes-text"].textContent, "<img src=x onerror=alert(1)>");
  const full = p.els["notes-full"];
  assert.equal(full.hidden, false);
  assert.deepEqual(full.attrs, { href: "https://github.com/Project-Arrakis/kynes/releases/tag/v0.7.9", target: "_blank", rel: "noopener noreferrer" });
  await p.els.ver.click();
  assert.equal(p.asked.length, 1, "read once");
});

test("#465 the version line in Help opens the same panel", async () => {
  const p = page();
  assert.equal(p.els["help-ver"].hidden, false);
  assert.equal(p.helpButton.textContent, "Kynes v0.7.9: what is new");
  await p.helpButton.click();
  assert.equal(p.els.notes.shown, 1);
  assert.equal(p.els["ver-dot"].hidden, true);
});

test("#465 no notes says so plainly; a read that failed says so and is asked again", async () => {
  for (const reply of [answer(404, "No notes"), answer(200, "  \n"), answer(200, "<!doctype html>", "text/html; charset=utf-8")]) {
    const p = page({ replies: [reply] });
    await p.els.ver.click();
    assert.equal(p.els["notes-text"].textContent, "There are no notes for Kynes v0.7.9 here.");
  }
  for (const failure of [answer(500), answer(429), new Error("offline")]) {
    const p = page({ replies: [failure, answer(200, "Back.")] });
    await p.els.ver.click();
    assert.equal(p.els["notes-text"].textContent, "The notes could not be read. Close this and try again shortly.");
    await p.els.ver.click();
    assert.equal(p.els["notes-text"].textContent, "Back.");
  }
});

test("#465 a request that never answers is given up on, and the next opening asks again", async () => {
  const never = (signal) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
  const noAnswer = ({ signal }) => never(signal);
  const noBody = async ({ signal }) => ({ ...answer(200), text: () => never(signal) }); // the headers come, the text never does
  for (const silent of [noAnswer, noBody]) {
    const p = page({ timeoutMs: 20, replies: [silent, answer(200, "Back.")] });
    const first = await Promise.race([p.els.ver.click().then(() => "given up"), delay(1000).then(() => "still waiting")]);
    assert.equal(first, "given up");
    assert.equal(p.els["notes-text"].textContent, "The notes could not be read. Close this and try again shortly.");
    await p.els.ver.click();
    assert.equal(p.els["notes-text"].textContent, "Back.");
    assert.equal(p.asked.length, 2);
  }
});

test("#465 a site's own notes and full notes address, on the chip; a refused one is not replaced by the map's own", async () => {
  const p = page({ chipAttrs: { "data-notes": "/releases/notes.txt", "data-notes-full": "/releases/" } });
  await p.els.ver.click();
  assert.deepEqual(p.asked, ["https://maps.example.org/releases/notes.txt"]);
  assert.equal(p.els["notes-full"].attrs.href, "https://maps.example.org/releases/");

  const refused = page({ chipAttrs: { "data-notes": "javascript:alert(1)", "data-notes-full": "data:text/html,x" } });
  await refused.els.ver.click();
  assert.deepEqual(refused.asked, []);
  assert.equal(refused.els["notes-text"].textContent, "There are no notes for Kynes v0.7.9 here.");
  assert.equal(refused.els["notes-full"].hidden, true);
  assert.deepEqual(refused.els["notes-full"].attrs, {});
});

test("#465 storage that cannot be used: the dot shows, opening still clears it, nothing throws", async () => {
  const blocked = () => { throw new Error("blocked"); };
  const p = page({ storage: { get: blocked, set: blocked } });
  assert.equal(p.els["ver-dot"].hidden, false);
  await p.els.ver.click();
  assert.equal(p.els["ver-dot"].hidden, true);
  assert.equal(p.els["notes-text"].textContent, "Notes of 0.7.9.\n\nMore.");
});

test("#465 no plain version shows nothing; a page of an earlier release, without the panel, still shows the version as text", () => {
  const p = page({ version: "latest" });
  assert.equal(p.els.ver.hidden, true);
  assert.equal(p.els["help-ver"].hidden, true);

  const old = { ver: element("span"), "help-ver": element("p") };
  setupNotes({ version: "0.7.9", el: (id) => old[id] || null, page: PAGE, own: "/api/map/notes", get: () => null, set: () => {}, fetch: async () => answer(200), beforeOpen: () => {} });
  assert.equal(old.ver.textContent, "v0.7.9");
  assert.equal(old.ver.title, "Kynes v0.7.9");
  assert.equal(old.ver.hidden, false);
  assert.equal(old["help-ver"].textContent, "Kynes v0.7.9");
});

// ---- the page ---------------------------------------------------------------------------------------------------------

test("#465 the markup: a button for the chip with a named dot, a panel as the Help dialog is, a new tab for the full notes", () => {
  const html = text("src/map/web/index.html");
  assert.match(html, /<button type="button" class="ver" id="ver" aria-haspopup="dialog" hidden><span id="ver-text"><\/span><span class="ver-dot" id="ver-dot" role="img" aria-label="new release notes" hidden><\/span><\/button>/);
  assert.match(html, /<p class="muted fine" id="help-ver" hidden><button type="button" class="link" aria-haspopup="dialog"><\/button><\/p>/);
  const panel = html.slice(html.indexOf('<dialog id="notes"'), html.indexOf("</dialog>", html.indexOf('<dialog id="notes"')));
  assert.match(panel, /aria-labelledby="notes-title"/);
  assert.match(panel, /<form method="dialog"><button class="dlg-x" aria-label="Close the release notes">/);
  assert.match(panel, /<div class="dlg-body" tabindex="0"/);
  assert.match(panel, /<a class="link" id="notes-full" target="_blank" rel="noopener noreferrer" hidden>Full release notes<\/a>/);
});

test("#465 the page wires it up, and the map's keys and the first-visit card stay quiet while the panel is open", () => {
  const main = text("src/map/web/js/main.js");
  assert.match(main, /import \{ setupNotes \} from "\.\/notes\.js"/);
  assert.match(main, /setupNotes\(\{ version: cfg\.version, el: \$, page: location\.href, own: at\("\/api\/map\/notes"\), get: lsGet, set: lsSet,/);
  assert.match(main, /document\.addEventListener\("keydown", \(e\) => \{\n {2}if \(\$\("notes"\)\?\.open\) return;/);
  assert.match(main, /helpOpen: \$\("help"\)\.open \|\| Boolean\(\$\("notes"\)\?\.open\)/);
  assert.doesNotMatch(text("src/map/web/js/notes.js"), /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
});

test("#465 the style: the chip looks pressable, the dot sits on it, the notes keep their lines, in the looks' own colours", () => {
  const css = text("src/map/web/map.css");
  assert.match(css, /^button\.ver \{[^}]*text-decoration: underline;/m);
  assert.match(css, /^\.ver-dot \{[^}]*position: absolute;[^}]*var\(--accent\)/m);
  assert.match(css, /^\.notes-text \{[^}]*white-space: pre-wrap;/m);
});

test("#465 docs: the embedding page says how a site gives its own notes, and the changelog names the contract change", () => {
  const doc = text("docs/embedding.md");
  for (const word of ["data-notes=", "data-notes-full=", "GET /api/map/notes", "#notes"]) assert.ok(doc.includes(word), word);
  const unreleased = text("CHANGELOG.md").split("\n## [0.7.9]")[0]; // above the last release: still found when a release commit moves it under its own heading
  assert.match(unreleased, /#465\b/);
  assert.match(unreleased, /\*\*Embedding contract:\*\*[^\n]*#465/);
});

test("#468 notes of a newer version are not shown under this page's number", async () => {
  const from = (version) => ({ ...answer(200, "Notes of another."), headers: { get: (n) => ({ "content-type": "text/plain", "x-kynes-version": version })[n.toLowerCase()] ?? null } });
  const p = page({ replies: [from("0.8.0")] });
  await p.els.ver.click();
  assert.equal(p.els["notes-title"].textContent, "Kynes v0.7.9");
  assert.equal(p.els["notes-text"].textContent, "The map has been updated since this page was opened. Reload the page to read what is new in v0.8.0.");
  const back = page({ replies: [from("0.7.8")] });
  await back.els.ver.click();
  assert.equal(back.els["notes-text"].textContent, "The map has changed to v0.7.8 since this page was opened. Reload the page to read its notes.", "an older one, after a rollback, is not called an update");
  const none = page({ replies: [{ ...from("0.8.0"), ok: false, status: 404 }] });
  await none.els.ver.click();
  assert.match(none.els["notes-text"].textContent, /Reload the page to read what is new in v0\.8\.0/, "also when the newer version has no notes");
  for (const v of ["0.7.9", "0.7.9-rc.2", "junk"]) {
    const q = page({ replies: [from(v)] });
    await q.els.ver.click();
    assert.equal(q.els["notes-text"].textContent, "Notes of another.", v);
  }
});

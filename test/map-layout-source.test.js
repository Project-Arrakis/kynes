// #20: the live Deep Desert layout is read from the Console (`coriolisLayout` on /api/map/markers, a whole number 0 to 11, null or anything else is "unknown"), and
// KYNES_DD_LAYOUT stays as a manual override. While the layout is unknown nothing layout-specific is shown. One log line for each change, the layout number only.
// NOT CHECKED against the live Console: the answer is a mock shaped as docs/map.md says.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLayoutSource, readLayout, LAYOUT_GRACE_MS, LAYOUT_POLL_MS } from "../src/map/layoutSource.js";
import { createMapApp } from "../src/map/server.js";
import { createConsoleClient } from "../src/map/consoleClient.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const idle = { setInterval: () => 0, clearInterval() {} };

function fake(answers) {
  const calls = [];
  const client = {
    async getJsonConditional(path, query, opts) {
      calls.push({ path, query, etag: opts?.etag || "", maxBytes: opts?.maxBytes });
      const a = answers.shift();
      if (a instanceof Error) throw a;
      if (a === "304") return { notModified: true };
      return { body: a, etag: "e1" };
    }
  };
  return { client, calls };
}

test("readLayout: a whole number from 0 to 11 is a layout, anything else is unknown", () => {
  for (let n = 0; n <= 11; n += 1) assert.equal(readLayout(n), n);
  for (const v of [null, undefined, -1, 12, 1.5, "3", "06", true, NaN, Infinity, [], {}, { toString: 1 }, 1e9]) assert.equal(readLayout(v), null, String(typeof v === "object" ? JSON.stringify(v) : v));
});

test("the Console's coriolisLayout is the layout; the route is /api/map/markers; the read is size-capped and conditional", async () => {
  const { client, calls } = fake([{ coriolisLayout: 6, coriolisSeed: "x", markers: [1, 2, 3] }, "304"]);
  const src = createLayoutSource({ client, timers: idle });
  assert.equal(src.current(), null, "unknown until the first answer");
  await src.refresh();
  assert.equal(src.current(), 6);
  await src.refresh();
  assert.equal(src.current(), 6, "a 304 keeps it");
  assert.equal(calls[0].path, "/api/map/markers");
  assert.deepEqual(calls[0].query, { map: "DeepDesert", static: "0" }, "the Deep Desert is asked for by name (#338), without the static rows");
  assert.ok(calls[0].maxBytes > 0 && calls[0].maxBytes <= 16_000_000, "the answer is read with a size cap");
  assert.equal(calls[1].etag, "e1", "the second read is conditional");
});

// #338: the Console answers for the Hagga Basin when no map is named, and only a Deep Desert server logs a layout. So an unnamed read is null for ever.
test("against a Console that answers as the real one does, the layout is read: it must be asked for the Deep Desert", async () => {
  const asked = [];
  const console_ = createServer((req, res) => {
    const url = new URL(req.url, "http://console.invalid");
    asked.push(`${url.pathname}${url.search}`);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ coriolisLayout: url.searchParams.get("map") === "DeepDesert" ? 8 : null, rows: [] }));
  });
  await new Promise((resolve) => console_.listen(0, "127.0.0.1", resolve));
  try {
    const client = createConsoleClient({ baseUrl: `http://127.0.0.1:${console_.address().port}`, apiKey: "test-key" });
    const src = createLayoutSource({ client, timers: idle });
    await src.refresh();
    assert.equal(src.current(), 8, asked.join(" "));
  } finally { console_.closeAllConnections?.(); console_.close(); }
});

test("unknown stays unknown: null, a missing field, a value out of range or of another type, an unreadable answer: nothing layout-specific", async () => {
  for (const body of [{ coriolisLayout: null }, {}, { coriolisLayout: 12 }, { coriolisLayout: "6" }, { coriolisLayout: { toString: 1 } }, null, "text", []]) {
    const src = createLayoutSource({ client: fake([body]).client, timers: idle });
    await assert.doesNotReject(src.refresh());
    assert.equal(src.current(), null, JSON.stringify(body));
  }
});

test("the manual override wins and the Console is not asked at all", async () => {
  const { client, calls } = fake([{ coriolisLayout: 6 }]);
  const src = createLayoutSource({ client, override: 3, timers: idle });
  await src.refresh();
  assert.equal(src.current(), 3);
  assert.equal(calls.length, 0, "an override means no Console read for the layout");
});

test("a change is logged once, with the layout number only; the same answer again and a first unknown are not", async () => {
  const logs = [];
  const { client } = fake([{ coriolisLayout: null }, { coriolisLayout: 6 }, { coriolisLayout: 6 }, { coriolisLayout: 7, secret: "TEXT-FROM-CONSOLE" }, { coriolisLayout: null }]);
  const src = createLayoutSource({ client, log: (event, fields) => logs.push([event, fields]), timers: idle });
  for (let i = 0; i < 5; i += 1) await src.refresh();
  assert.deepEqual(logs, [["map.dd_layout_changed", { layout: 6, from: null }], ["map.dd_layout_changed", { layout: 7, from: 6 }], ["map.dd_layout_changed", { layout: null, from: 7 }]]);
  assert.ok(!JSON.stringify(logs).includes("TEXT-FROM-CONSOLE"));
});

test("a failed read keeps the last layout for a grace time and then shows none; one log line per change of status, never the answer", async () => {
  const logs = [];
  let t = 1_000_000;
  const { client } = fake([{ coriolisLayout: 4 }, Object.assign(new Error("Console /api/map/markers returned HTTP 503 TEXT"), { status: 503 }), Object.assign(new Error("too large"), { status: 0 }), { coriolisLayout: 4 }]);
  const src = createLayoutSource({ client, now: () => t, log: (event, fields) => logs.push([event, fields]), timers: idle });
  await src.refresh();
  assert.equal(src.current(), 4);
  t += 60_000; await src.refresh();
  assert.equal(src.current(), 4, "inside the grace the last layout stands");
  t += LAYOUT_GRACE_MS; await src.refresh();
  assert.equal(src.current(), null, "past the grace nothing layout-specific is shown");
  t += 60_000; await src.refresh();
  assert.equal(src.current(), 4, "it comes back with the next good answer");
  const failures = logs.filter(([e]) => e === "map.dd_layout_unreadable");
  assert.equal(failures.length, 1, "one line for a run of failures");
  assert.deepEqual(failures[0][1], { status: 503 });
  assert.ok(!JSON.stringify(logs).includes("TEXT"));
});

test("start polls on a timer and stop ends it; with an override there is no timer at all", () => {
  const set = [], cleared = [];
  const timers = { setInterval: (fn, ms) => { set.push(ms); return 7; }, clearInterval: (id) => cleared.push(id) };
  const src = createLayoutSource({ client: fake([{ coriolisLayout: 1 }]).client, timers });
  src.start(); src.start();
  assert.deepEqual(set, [LAYOUT_POLL_MS], "started once");
  src.stop();
  assert.deepEqual(cleared, [7]);
  const pinned = createLayoutSource({ client: fake([]).client, override: 2, timers });
  pinned.start();
  assert.equal(set.length, 1, "no timer for an override");
});

async function configOf(layout, configLayout) {
  const dir = mkdtempSync(join(tmpdir(), "map-layout-"));
  writeFileSync(join(dir, "deep-desert-L06.webp"), "x");
  writeFileSync(join(dir, "deep-desert.png"), "x");
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, feed: null, publicTypes: ["ore"], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, homeUrl: "", assetsDir: dir, maxViewers: 2, maxViewersPerIp: 1, clientIpHeader: "", staticRate: 100000, ddLayout: configLayout };
  const server = createServer(createMapApp({ config, hub: { status: () => ({ ok: true }) }, store: {}, now: () => 100_000, ...(layout ? { layout } : {}) }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const body = await new Promise((resolve, reject) => { const r = request({ host: "127.0.0.1", port, path: "/api/map/config" }, (res) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => resolve(JSON.parse(Buffer.concat(c).toString()))); }); r.on("error", reject); r.end(); });
    return body.maps.find((m) => m.key === "DeepDesert");
  } finally { server.closeAllConnections?.(); server.close(); rmSync(dir, { recursive: true, force: true }); }
}

test("/api/map/config: the Deep Desert's layout and picture follow the source, and the flat picture stays while it is unknown", async () => {
  const live = await configOf(() => 6, null);
  assert.equal(live.layout, 6);
  assert.match(live.image, /deep-desert-L06\.webp$/);
  const unknown = await configOf(() => null, null);
  assert.equal(unknown.layout, null);
  assert.doesNotMatch(unknown.image || "", /-L\d\d/);
  const plain = await configOf(null, 6);
  assert.equal(plain.layout, 6, "without a source the configured number is used, as before");
});

test("wiring and docs: main.js builds the source from the setting and the Console client, hands it to the store and the app, and stops it; docs, example file and changelog say so", () => {
  const main = text("src/map/main.js");
  assert.match(main, /createLayoutSource\(\{ client, override: config\.ddLayout, log \}\)/);
  assert.match(main, /layout: \(\) => layoutSource\.current\(\)/);
  assert.match(main, /createMapApp\(\{[^}]*layout: \(\) => layoutSource\.current\(\)/);
  assert.match(main, /layoutSource\.start\(\)/);
  assert.match(main, /layoutSource\.stop\(\)/);
  assert.match(text("docs/map.md"), /`coriolisLayout`[^\n]*(read|reads|reading)/);
  assert.match(text("docs/map.md"), /answered `null`\*\*, so the field is read as this table describes it/);
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#20\b/);
});

// #283
test("the layout going unknown because the grace ran out is logged once, with the previous number only; a good answer re-arms it", async () => {
  const logs = [];
  let t = 1_000_000;
  const fail = () => Object.assign(new Error("secret body"), { status: 503 });
  const { client } = fake([{ coriolisLayout: 7 }, fail(), fail(), { coriolisLayout: 7 }, fail()]);
  const src = createLayoutSource({ client, now: () => t, log: (event, fields) => logs.push([event, fields]), timers: idle });
  const expired = () => logs.filter(([e]) => e === "map.dd_layout_expired");
  await src.refresh();
  assert.equal(src.current(), 7);
  t += 60_000; await src.refresh();
  assert.equal(src.current(), 7, "inside the grace");
  assert.equal(expired().length, 0, "nothing logged while the grace holds");
  t += LAYOUT_GRACE_MS; await src.refresh();
  assert.equal(src.current(), null);
  assert.equal(src.current(), null, "asked again, still unknown");
  assert.equal(expired().length, 1, "one line, however often it is asked");
  assert.deepEqual(expired()[0][1], { layout: 7 });
  assert.ok(!JSON.stringify(logs).includes("secret"));
  t += 60_000; await src.refresh();
  assert.equal(src.current(), 7, "the next good answer brings it back");
  t += LAYOUT_GRACE_MS + 1; await src.refresh();
  assert.equal(src.current(), null);
  assert.equal(expired().length, 2, "a second expiry is a second line");
});

test("an override never expires and logs nothing; an answer of null is a change, not an expiry", async () => {
  const logs = [];
  let t = 1_000_000;
  const pinned = createLayoutSource({ client: fake([]).client, override: 3, now: () => t, log: (e) => logs.push(e), timers: idle });
  t += 10 * LAYOUT_GRACE_MS;
  assert.equal(pinned.current(), 3);
  const { client } = fake([{ coriolisLayout: 5 }, { coriolisLayout: null }]);
  const src = createLayoutSource({ client, now: () => t, log: (e) => logs.push(e), timers: idle });
  await src.refresh();
  t += 60_000; await src.refresh();
  assert.equal(src.current(), null, "the Console says it does not know: unknown at once, no grace");
  t += 10 * LAYOUT_GRACE_MS;
  assert.equal(src.current(), null);
  assert.ok(!logs.includes("map.dd_layout_expired"));
});

test("docs: the restart remedy is named, the row says the setting once, the expiry line is listed", () => {
  const map = text("docs/map.md");
  const row = map.split("\n").find((l) => l.startsWith("| `KYNES_DD_LAYOUT`"));
  assert.ok(row);
  assert.equal(row.split("`deep-desert-L<NN>.webp` in the assets folder").length - 1, 1, "said once");
  assert.match(map, /restart[^\n]*`KYNES_DD_LAYOUT`|`KYNES_DD_LAYOUT`[^\n]*restart/i);
  assert.match(map, /map\.dd_layout_expired/);
  assert.match(text("CHANGELOG.md").split("\n## [0.3.8]")[0], /#283\b/);
});

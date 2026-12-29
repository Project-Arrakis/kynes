// #240: when the feed's fields and ships are withdrawn because no snapshot was accepted for 60 seconds (#226), the page can tell that from a map that really has none.
// Wire key `feedStale` (a boolean, on the snapshot only, only while the feed is connected and its snapshot has expired); the page says so in one line under Live layers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRealtimeHub, FEED_SNAPSHOT_MAX_AGE_MS } from "../src/map/realtimeHub.js";
import { DEFAULT_PUBLIC_KINDS, FEED_KINDS } from "../src/map/config.js";
import { feedNotes, FEED_STALE, NOT_PER_SIETCH, MAY_BE_OTHER_SIETCH } from "../src/map/web/js/sietch.js";

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NOW = 1_796_618_507_000;
const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
function hubWith() {
  let t = NOW;
  const hub = createRealtimeHub({ client: {}, allowedKinds: DEFAULT_PUBLIC_KINDS, feedKinds: [...FEED_KINDS], now: () => t, log() {}, timers: noTimers });
  const sent = [];
  hub.subscribe({ map: "HaggaBasin", send: (event, payload) => sent.push([event, payload]) });
  const snap = () => { hub.tick(); return sent.filter(([e]) => e === "snap").at(-1)[1]; };
  return { hub, sent, snap, advance: (ms) => { t += ms; } };
}
const ship = (i) => ({ i, k: "ship", map: "HaggaBasin", c: "smallshipwreck", x: 3000, y: 4000, z: 0, st: "falling" });

test("feedStale: absent while the feed is healthy, true once its snapshot has expired while still connected, gone with the next accepted snapshot", () => {
  const { hub, sent, snap, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  assert.equal("feedStale" in snap(), false, "healthy: the key is not sent at all");
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000);
  const n = sent.length;
  const stale = snap();
  assert.equal(stale.feedStale, true);
  assert.equal(stale.feed, true, "the link is up");
  assert.equal(stale.objects.filter((o) => String(o.i).startsWith("f:")).length, 0, "the marks are withdrawn");
  assert.ok(sent.length > n, "viewers already connected are sent a fresh snapshot when the flag turns on");
  hub.ingestFeed({ t: NOW, objects: [ship("b")] });
  const back = snap();
  assert.equal("feedStale" in back, false, "an accepted snapshot clears it");
});

test("feedStale: cleared and re-sent also when the accepted snapshot is empty (no object change would announce it)", () => {
  const { hub, sent, snap, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [] });
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000);
  assert.equal(snap().feedStale, true);
  const n = sent.filter(([e]) => e === "snap").length;
  hub.ingestFeed({ t: NOW, objects: [] });
  hub.tick();
  const snaps = sent.filter(([e]) => e === "snap");
  assert.ok(snaps.length > n, "a fresh snapshot went out");
  assert.equal("feedStale" in snaps.at(-1)[1], false);
});

test("feedStale: a feed that is not connected is a different state: no stale flag (the existing feed:false says it)", () => {
  const { hub, snap, advance } = hubWith();
  hub.setFeedConnected(true);
  hub.ingestFeed({ t: NOW, objects: [ship("a")] });
  advance(FEED_SNAPSHOT_MAX_AGE_MS + 1000);
  assert.equal(snap().feedStale, true);
  hub.setFeedConnected(false, "down");
  const s = snap();
  assert.equal(s.feed, false);
  assert.equal("feedStale" in s, false);
  hub.setFeedConnected(true);
  assert.equal("feedStale" in snap(), false, "a reconnect starts clean until a snapshot expires again");
});

test("the page note: one line, the words decided; it wins over \"from one sietch\" but NOT over \"not available per sietch\" (nothing from the feed is shown on that sietch)", () => {
  assert.equal(FEED_STALE, "Live fields and ships are paused: waiting for fresh data from the feed.");
  assert.deepEqual(feedNotes({ feedStale: true, feedLayers: true, untaggedHere: true, multi: true }), { live: FEED_STALE, resources: null });
  assert.equal(feedNotes({ feedStale: true, feedLayers: true, untaggedHere: false, multi: true }).live, NOT_PER_SIETCH, "on a sietch the feed does not serve, \"paused\" would be a false hope");
  assert.equal(feedNotes({ feedStale: true, feedLayers: false }).live, null, "a map with no feed layers has nothing paused");
  assert.equal(feedNotes({ feedStale: false, feedLayers: true, untaggedHere: false }).live, NOT_PER_SIETCH, "the sietch notes are unchanged when not stale");
  assert.equal(feedNotes({ feedLayers: true, multi: true }).live, MAY_BE_OTHER_SIETCH);
});

test("the page keeps the flag from the snapshot, only while the feed is connected, and renders the note again when it flips", () => {
  const store = text("src/map/web/js/store.js");
  assert.match(store, /s\.feedStale = p\.feedStale === true && Boolean\(p\.feed\)/);
  const panels = text("src/map/web/js/panels.js");
  assert.match(panels, /const notes = \(\) => feedNotes\(\{[^}]*feedStale: s\.feedStale/, "the panel hands the flag to feedNotes (fails on the base, which did not)");
  // the render signature already holds the note's text (notes().live), so a flip redraws; this is the existing behaviour the new note relies on
  assert.match(panels, /notes\(\)\.live, notes\(\)\.resources, notes\(\)\.log\]/);
});

test("docs: the wire key, the page line and the known-issues line is gone", () => {
  assert.match(text("docs/map.md"), /`feedStale`/);
  assert.match(text("docs/embedding.md") + text("docs/map.md"), /waiting for fresh data from the feed/);
  assert.ok(!/cannot tell that from a map that has none\*\* \(#240\)/.test(text("docs/KNOWN-ISSUES.md")), "the #240 line is gone");
  assert.match(text("CHANGELOG.md").split("## [0.3.8]")[0], /#240\b/);
});

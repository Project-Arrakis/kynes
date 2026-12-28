// feedSource.js -- the optional second upstream: spice-field state and fallen
// ships, which the Console's agent does not read.
//
// The reader that produces them lives on the game host and is not part of
// this repository (its memory offsets stay in a private project). All this
// file knows is the output contract in docs/map.md: an SSE stream at
// /feed/v1/stream with `snap` events of already-normalised objects.

import { createSseParser } from "./sse.js";
import { reasonFor } from "./realtimeHub.js";

const STALE_AFTER_MS = 45_000;
const BACKOFF_MIN_MS = 2_000;
const BACKOFF_MAX_MS = 60_000;

export function createFeedSource({ client, hub, split = false, now = Date.now, monotonic = () => performance.now(), log = () => {}, timers = { setInterval, clearInterval, setTimeout } }) {
  let stopped = true;
  let abort = null;
  let wake = null;
  // What the expiry's log line needs to say about this source (#306): when bytes last arrived, and how many messages threw while they were read.
  let lastBytesAt = null; // on the monotonic clock, like the hub's snapshot age
  let framesThrew = 0; // frames of any kind (snap, worm, storm-spawn, roam) whose reading threw
  let lastThrewLog = -Infinity;
  hub.setFeedDiagnostics?.(() => ({ bytesAgeMs: lastBytesAt === null ? null : monotonic() - lastBytesAt, framesThrew }));

  async function run() {
    let backoff = BACKOFF_MIN_MS;
    while (!stopped) {
      abort = new AbortController();
      let watchdog = null;
      try {
        // With `split` the feed is asked to tag each object with its instance (`pt`). A feed that was not switched on answers with the plain stream, which works as before.
        const response = await client.openStream("/feed/v1/stream", { signal: abort.signal, query: split ? { split: "partition" } : undefined });
        // An open stream is a connected feed. A reader that sends only `worm` events never sends a `snap`, so
        // waiting for one would leave the feed marked paused for good. An unhealthy reader answers an error,
        // openStream then throws (below), and a stream that ends is marked disconnected again.
        if (!stopped) { hub.setFeedConnected(true); backoff = BACKOFF_MIN_MS; }
        const decoder = new TextDecoder();
        let lastBytes = now();
        const parser = createSseParser(({ event, data }) => {
          try {
            if (event === "snap") { hub.ingestFeed(JSON.parse(data)); backoff = BACKOFF_MIN_MS; }
            else if (event === "worm") hub.ingestBreach(JSON.parse(data));
            else if (event === "storm-spawn") hub.ingestStormSpawn(JSON.parse(data));
            else if (event === "roam") hub.ingestRoam(JSON.parse(data));
          } catch (error) {
            // A bad frame is skipped, not fatal, but never silent (#306): counted, and said by the error's name only (its message may carry the data), at most once a minute.
            framesThrew += 1;
            const t = now();
            if (t - lastThrewLog >= 60_000) { lastThrewLog = t; log("map.feed.snapshot_threw", { event, error: error?.name || "Error", threw: framesThrew }); }
          }
        }, () => { lastBytes = now(); lastBytesAt = monotonic(); });
        watchdog = timers.setInterval(() => { if (now() - lastBytes > STALE_AFTER_MS) abort?.abort(); }, 5_000);
        for await (const chunk of response.body) parser.push(decoder.decode(chunk, { stream: true }));
        hub.setFeedConnected(false, "network");
      } catch (error) {
        if (!stopped) {
          const why = error?.name === "AbortError" ? "network" : reasonFor(error);
          log("map.feed.disconnected", { reason: why, status: error?.status || 0 });
          hub.setFeedConnected(false, why);
        }
      } finally {
        if (watchdog) timers.clearInterval(watchdog);
      }
      if (stopped) break;
      await new Promise((resolve) => { wake = resolve; timers.setTimeout(resolve, backoff); });
      backoff = Math.min(BACKOFF_MAX_MS, backoff * 2);
    }
  }

  return {
    start() { if (!stopped) return; stopped = false; void run(); },
    stop() { stopped = true; abort?.abort(); wake?.(); }
  };
}

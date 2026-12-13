// objectsSource.js -- the third upstream: the Console's snapshot route, asked for the kinds the live stream does not carry.
//
// The position agent's stream holds no storm (nor the Coriolis storm), but its objects route does. So, next to the stream, this asks
// GET /api/realtime/objects every few seconds and hands the answer to the hub, which keeps those objects apart from the stream's
// (the hub replaces only its own, flagged ones). Storms move slowly, so a poll every 7 seconds is plenty. A poll that fails keeps
// the last answer for two more rounds and then drops it: a frozen storm is never shown as live.

const KINDS = "storm,coriolis";
export const POLL_MS = 7_000;
const MISSES_BEFORE_DROP = 3;

export function createObjectsSource({ client, hub, intervalMs = POLL_MS, log = () => {}, timers = { setTimeout, clearTimeout } }) {
  let stopped = true;
  let timer = null;
  let misses = 0;
  let lastWhy = "";

  async function poll() {
    try {
      // The route lists every kind it may; the hub keeps only storms and the Coriolis storm (and only what the public allow-list admits).
      hub.ingestObjects(await client.getJson("/api/realtime/objects", { kinds: KINDS }));
      misses = 0;
      if (lastWhy) { log("map.objects.recovered", {}); lastWhy = ""; }
    } catch (error) {
      misses += 1;
      const why = `status ${error?.status || 0}`;
      if (why !== lastWhy) { lastWhy = why; log("map.objects.failed", { status: error?.status || 0, route: error?.route || "" }); }
      if (misses >= MISSES_BEFORE_DROP) hub.dropPolled();
    }
    if (!stopped) timer = timers.setTimeout(() => { void poll(); }, intervalMs);
  }

  return {
    start() { if (!stopped) return; stopped = false; void poll(); },
    stop() { stopped = true; if (timer) timers.clearTimeout(timer); timer = null; hub.dropPolled(); },
    poll
  };
}

// objectsSource.js -- the third upstream: the Console's snapshot route, asked for the kinds the live stream does not carry.
//
// The position agent's stream holds no storm (nor the Coriolis storm), but its objects route does. So, next to the stream, this asks
// GET /api/realtime/objects every few seconds and hands the answer to the hub, which keeps those objects apart from the stream's
// (the hub replaces only its own, flagged ones). Storms move slowly, so a poll every 7 seconds is plenty. A poll that fails keeps
// the last answer for two more rounds and then drops it: a frozen storm is never shown as live. An answer that is not a snapshot
// (no objects list), or a request that hangs, counts as a failed poll, never as 'no storms'.

const KINDS = "storm,coriolis";
export const POLL_MS = 7_000;
const MISSES_BEFORE_DROP = 3;
export const REQUEST_TIMEOUT_MS = 10_000; // a poll that has not answered by then is a miss; the next poll is still scheduled

export function createObjectsSource({ client, hub, intervalMs = POLL_MS, log = () => {}, timers = { setTimeout, clearTimeout } }) {
  let stopped = true;
  let timer = null;
  let misses = 0;
  let lastWhy = "";
  let gen = 0; // a poll that was in flight when the source stopped (or restarted) is not allowed to land

  // Why a poll failed, in a word: an HTTP status, a timeout (the client's or ours), a body that is not JSON, an answer that is not a snapshot, or the network.
  function reasonOf(error) {
    if (error?.status) return `http ${error.status}`;
    if (error?.why) return error.why;
    const message = String(error?.message || "");
    if (/timeout|timed out/i.test(message)) return "timeout";
    if (/invalid JSON/i.test(message)) return "bad json";
    return "network";
  }
  function withTimeout(promise) {
    let t;
    const limit = new Promise((_, reject) => { t = timers.setTimeout(() => reject(Object.assign(new Error("poll timed out"), { why: "timeout" })), REQUEST_TIMEOUT_MS); });
    return Promise.race([promise, limit]).finally(() => timers.clearTimeout(t));
  }

  async function poll() {
    const mine = gen;
    try {
      // The route lists every kind it may; the hub keeps only storms and the Coriolis storm (and only what the public allow-list admits).
      const answer = await withTimeout(client.getJson("/api/realtime/objects", { kinds: KINDS }));
      if (mine !== gen) return;
      if (hub.ingestObjects(answer) === false) throw Object.assign(new Error("not a snapshot"), { why: "malformed" });
      misses = 0;
      if (lastWhy) { log("map.objects.recovered", {}); lastWhy = ""; }
    } catch (error) {
      if (mine !== gen) return;
      misses += 1;
      const why = reasonOf(error);
      // The route is the path only (the client names the path, never the query).
      if (why !== lastWhy) { lastWhy = why; log("map.objects.failed", { why, status: error?.status || 0, route: String(error?.route || "").split("?")[0] }); }
      if (misses === MISSES_BEFORE_DROP) log("map.objects.dropped", { why, misses });
      if (misses >= MISSES_BEFORE_DROP) hub.dropPolled();
    }
    if (!stopped && mine === gen) timer = timers.setTimeout(() => { if (!stopped) void poll(); }, intervalMs);
  }

  return {
    start() { if (!stopped) return; stopped = false; gen += 1; void poll(); },
    stop() { stopped = true; gen += 1; if (timer) timers.clearTimeout(timer); timer = null; hub.dropPolled(); },
    poll
  };
}

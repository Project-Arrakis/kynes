// layoutSource.js -- which Deep Desert layout is live (#20).
//
// The game picks one of twelve Deep Desert layouts for each Coriolis cycle. The Console reports it as `coriolisLayout` (a whole number 0 to 11, `null` when it does not
// know) on GET /api/map/markers?map=DeepDesert&static=0, with the key this service already uses for the other map routes (no new credential). Only that one field is read; the rest of the answer is
// never copied or logged. Anything that is not a whole number from 0 to 11 is "unknown", and while the layout is unknown the page shows nothing layout-specific.
//
// KYNES_DD_LAYOUT stays as a manual override: when it is set, it is the layout and the Console is not asked at all.
//
// Polled every minute, read with a size cap and If-None-Match. A failed read keeps the last layout for a grace time (a Console hiccup must not flip the picture), then shows none.
// One log line for each change of layout (the number only), one for a run of failed reads (the status only) and one when the grace runs out (#283: the number it had).
//
// On 2026-12-28 a live Console answered `null` to the unnamed request used until #338. The named request is checked against the Console's code and a stand-in, not yet live.

const POLL_MS = 60_000;
const GRACE_MS = 15 * 60_000;
const MAX_BYTES = 8_000_000;
// The Deep Desert is asked for by name (#338): with no map the Console answers for the Hagga Basin and reads no Deep Desert log, so the layout is never found.
// static=0 leaves out the fixed places and spice places, which are not read here.
const DD_QUERY = Object.freeze({ map: "DeepDesert", static: "0" });
export const LAYOUT_POLL_MS = POLL_MS;
export const LAYOUT_GRACE_MS = GRACE_MS;
export const DD_LAYOUTS = 12;

export const readLayout = (value) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < DD_LAYOUTS ? value : null);

export function createLayoutSource({ client, override = null, now = Date.now, log = () => {}, timers = { setInterval, clearInterval }, intervalMs = POLL_MS }) {
  const pinned = readLayout(override);
  let value = null; // the Console's last good answer
  let at = 0; // when it was last confirmed
  let etag = "";
  let failing = false;
  let expiredLogged = false; // the grace ran out and said so; a good answer re-arms it
  let timer = null;

  function set(next) {
    if (next !== value) {
      log("map.dd_layout_changed", { layout: next, from: value });
      value = next;
    }
  }

  async function refresh() {
    if (pinned !== null) return true;
    try {
      const r = await client.getJsonConditional("/api/map/markers", DD_QUERY, { etag, maxBytes: MAX_BYTES });
      if (r.notModified) {
        at = now();
        expiredLogged = false;
      } else {
        const body = r.body;
        const got = body && typeof body === "object" && !Array.isArray(body) ? readLayout(body.coriolisLayout) : null;
        etag = r.etag || "";
        at = now();
        expiredLogged = false;
        set(got);
      }
      failing = false;
      return true;
    } catch (error) {
      if (!failing) log("map.dd_layout_unreadable", { status: error?.status || 0 });
      failing = true;
      return false;
    }
  }

  return {
    refresh,
    // The layout to use now: the override, else the Console's, while it was confirmed within the grace time; null is unknown.
    current() {
      if (pinned !== null) return pinned;
      if (value === null) return null;
      if (now() - at <= GRACE_MS) return value;
      if (!expiredLogged) { expiredLogged = true; log("map.dd_layout_expired", { layout: value }); }
      return null;
    },
    start() { if (timer || pinned !== null) return; void refresh(); timer = timers.setInterval(() => { void refresh(); }, intervalMs); },
    stop() { if (timer) timers.clearInterval(timer); timer = null; }
  };
}

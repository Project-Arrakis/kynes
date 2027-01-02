// layoutSource.js -- which Deep Desert layout is live (#20).
//
// The game picks one of twelve Deep Desert layouts for each Coriolis cycle. The Console reports it as `coriolisLayout` (a whole number 0 to 11, `null` when it does not
// know) on GET /api/map/markers?map=DeepDesert&static=0, with the key this service already uses for the other map routes (no new credential). It reads it from the Deep
// Desert server, so it is `null` while that server is off (#525). The same answer has `coriolisSeed` ("cor-N"), which every server of the farm states, and on a
// multiplayer server N is the layout's number. So while `coriolisLayout` is null or missing, N is the layout, if `coriolisSeedStaleSince` is empty and
// `coriolisNextCycleAt` is still to come. A layout is never used past that date. Only these four fields are read; the rest of the answer is never copied or logged.
// Anything that is not a whole number from 0 to 11 is "unknown", and while the layout is unknown the page shows nothing layout-specific.
//
// KYNES_DD_LAYOUT stays as a manual override: when it is set, it is the layout and the Console is not asked at all.
//
// An answer with no layout and no seed at all says nothing (#529): the Console answers so when its own read of the log failed. It neither takes a good layout away
// nor confirms it, so the layout goes when the grace runs out or its week ends, whichever comes first.
//
// Polled every minute, read with a size cap and If-None-Match. A failed read keeps the last layout for a grace time (a Console hiccup must not flip the picture), then shows none.
// One log line for each change of layout (the number, and whether the layout or the seed gave it), one when the two differ (both numbers), one when the week ends, one
// for a run of failed reads (the status only) and one when the grace runs out (#283: the number it had).
//
// On 2026-12-28 a live Console answered `null` to the unnamed request used until #338. The named request works with a live Console (seen on 2027-01-01).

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

// Exactly "cor-0" to "cor-11", as the Console writes it.
const SEED = /^cor-([0-9]|1[01])$/;
const readSeed = (value) => (typeof value === "string" && SEED.test(value) ? Number(value.slice(4)) : null);
// A date with a time and a zone, as the Console writes it (`toISOString`); anything else is no date.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const readDate = (value) => {
  const ms = typeof value === "string" && ISO_DATE.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

// What one answer says: the layout to keep, where it came from, when its week ends (null: the answer gives no end) and the seed's number when it differs.
function readAnswer(body, time) {
  const answer = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const layout = readLayout(answer.coriolisLayout);
  const end = readDate(answer.coriolisNextCycleAt);
  const seed = answer.coriolisSeedStaleSince === "" && end !== null && end > time ? readSeed(answer.coriolisSeed) : null;
  if (layout !== null) {
    const over = end !== null && end <= time;
    return { layout: over ? null : layout, source: "layout", end: over ? null : end, other: seed !== null && seed !== layout ? seed : null };
  }
  const none = answer.coriolisLayout === null || answer.coriolisLayout === undefined;
  // Blank: no layout, and no seed at all. A seed that is named but not usable, or marked as of a week that is over, says something.
  const blank = none && !answer.coriolisSeedStaleSince && [undefined, null, ""].includes(answer.coriolisSeed);
  return { layout: none ? seed : null, source: "seed", end: none && seed !== null ? end : null, other: null, blank };
}

export function createLayoutSource({ client, override = null, now = Date.now, log = () => {}, timers = { setInterval, clearInterval }, intervalMs = POLL_MS }) {
  const pinned = readLayout(override);
  let value = null; // the Console's last good answer
  let end = null; // when its week ends, if the answer said
  let differs = ""; // the last disagreement of layout and seed that was logged
  let at = 0; // when it was last confirmed
  let etag = "";
  let failing = false;
  let blanked = false; // a run of blank answers over a held layout said so once
  let expiredLogged = false; // the grace ran out and said so; a good answer re-arms it
  let timer = null;

  function set(next, source) {
    if (next !== value) {
      log("map.dd_layout_changed", { layout: next, from: value, ...(next === null ? {} : { source }) });
      value = next;
    }
  }

  // The week ended: the layout is dropped, whether or not the Console can be read.
  function endWeek() {
    if (end === null || now() < end) return;
    log("map.dd_layout_week_over", { layout: value });
    value = null;
    end = null;
  }

  async function refresh() {
    if (pinned !== null) return true;
    try {
      const r = await client.getJsonConditional("/api/map/markers", DD_QUERY, { etag, maxBytes: MAX_BYTES });
      endWeek();
      const got = r.notModified ? null : readAnswer(r.body, now()); // read once: a second reading could fall on the other side of the week's end
      if (r.notModified) {
        at = now();
        expiredLogged = false;
      } else if (got.blank && value !== null && current() !== null) {
        etag = ""; // not kept: a 304 to a blank answer would confirm the held layout for ever
        if (!blanked) log("map.dd_layout_blank", { layout: value });
        blanked = true;
      } else {
        if (got.blank) value = null; // the grace is over: let it go, so the blank answer's tag is kept and the next reads can be answered 304
        blanked = false;
        etag = r.etag || "";
        at = now();
        expiredLogged = false;
        set(got.layout, got.source);
        end = got.end;
        const pair = got.other === null ? "" : `${got.layout}/${got.other}`;
        if (pair && pair !== differs) log("map.dd_layout_differs_from_seed", { layout: got.layout, seed: got.other });
        differs = pair;
      }
      failing = false;
      return true;
    } catch (error) {
      if (!failing) log("map.dd_layout_unreadable", { status: error?.status || 0 });
      failing = true;
      return false;
    }
  }

  // The layout to use now: the override, else the Console's, while its week lasts and it was confirmed within the grace time; null is unknown.
  function current() {
    if (pinned !== null) return pinned;
    endWeek();
    if (value === null) return null;
    if (now() - at <= GRACE_MS) return value;
    if (!expiredLogged) { expiredLogged = true; log("map.dd_layout_expired", { layout: value }); }
    return null;
  }

  return {
    refresh,
    current,
    start() { if (timer || pinned !== null) return; void refresh(); timer = timers.setInterval(() => { void refresh(); }, intervalMs); },
    stop() { if (timer) timers.clearInterval(timer); timer = null; }
  };
}

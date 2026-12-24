// resourceSource.js -- live resource nodes (ore, scrap, plants) from the optional feed.
//
// The feed reader on the game host provides them at GET /feed/v1/resources?map=<key> (contract: docs/map.md "Resource
// nodes"). Every map is live data: Hagga Basin's nodes are placed again after each Coriolis storm and the Deep Desert and
// the Polar Sink re-roll, so nothing here is kept for long. A copy is asked for again after a short time, only while
// somebody is looking (the caller asks; nothing runs on a timer), with If-None-Match, and a copy that cannot be
// refreshed is used for a short grace and then dropped, so the page falls back to the Console's own markers.
//
// This file only fetches, checks the shape and remembers. Turning rows into what the page draws, and the replace rule,
// are in staticStore.js.

import { mapKeyForFeed, partitionOf } from "./catalog.js";

const TTL_MS = 30_000; // how long a copy counts as fresh; short on purpose, `sp` (spent) changes by the minute
const FAIL_RETRY_MS = 30_000; // after a failed ask, wait this long before asking again (the feed says 30 s when it is not ready)
const GRACE_MS = 10 * 60_000; // a copy that could not be confirmed for this long is not used any more
const MAX_ROWS = 150_000; // a hard ceiling, not the aim: the feed lists every node (Hagga Basin about 99,000); more than this is refused whole, never cut short
const MAX_BYTES = 24_000_000; // the answer's size ceiling (150,000 rows are about 15 MB)

export const RESOURCE_TTL_MS = TTL_MS;
export const RESOURCE_GRACE_MS = GRACE_MS;
export const RESOURCE_MAX_ROWS = MAX_ROWS;
export const RESOURCE_MAX_BYTES = MAX_BYTES;

export function createResourceSource({ client, now = Date.now, log = () => {} }) {
  const entries = new Map(); // mapKey -> { copy, inflight, failedAt, lastLogged }

  function entryFor(key) {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { copy: null, inflight: null, failedAt: 0, lastError: null }));
    return e;
  }

  function accept(key, body) {
    if (!body || typeof body !== "object" || !Array.isArray(body.rows)) return { refused: "unusable" };
    if (body.rows.length > MAX_ROWS) return { refused: "too many rows" };
    if (body.map !== undefined && mapKeyForFeed(body.map) !== key) return { refused: "unusable" };
    // `readAt` is not judged: it is the time of the read that last changed a row, so a list that has not changed for an hour
    // is still current. The feed itself answers 503 when its last good read is too old.
    const omitted = Number(body.omitted);
    const out = {
      rows: body.rows,
      complete: body.complete === true,
      omitted: Number.isInteger(omitted) && omitted > 0 ? Math.min(omitted, 10_000_000) : 0 // nodes the feed left out for its size cap (plants first)
    };
    // The feed's instance tag (#213, optional): the list is of that running instance (game process) only. Not a partition: untagged.
    const pt = partitionOf(body.pt);
    if (pt !== null) out.pt = pt;
    return out;
  }

  async function refresh(key, e) {
    const t = now();
    try {
      const r = await client.getJsonConditional("/feed/v1/resources", { map: key }, { etag: e.copy?.etag || "", maxBytes: MAX_BYTES });
      if (r.notModified && e.copy) {
        // The same rows, confirmed again. The rows array is kept as it is, so work built on it is kept too.
        e.copy = { ...e.copy, at: now() };
      } else if (r.body) {
        const got = accept(key, r.body);
        if (got.refused) throw Object.assign(new Error(got.refused), { status: 0, reason: got.refused });
        e.copy = { ...got, etag: r.etag || "", at: now() };
      } else {
        throw Object.assign(new Error("empty"), { status: 0, reason: "unusable" });
      }
      e.failedAt = 0;
      e.lastError = null;
      e.lastLogged = undefined;
    } catch (error) {
      e.failedAt = t;
      // 503 "not ready" is normal until the feed's first read, and 404 means the feed does not offer the route: one line
      // when the status changes, naming the map and the status only.
      const status = error?.status || 0;
      // why a list with a good answer was still refused: too many rows, too large (bytes), or unusable (not the shape of a list)
      const reason = error?.reason || (error?.message === "too large" ? "too large" : "");
      e.lastError = reason ? { status, reason } : { status };
      const logged = reason ? `${status}:${reason}` : status;
      if (e.lastLogged !== logged) log("map.resources.refresh_failed", reason ? { map: key, status, reason } : { map: key, status });
      e.lastLogged = logged;
    }
  }

  return {
    // True when asking now would make a request: the copy is missing or older than the TTL, and the last ask did not just fail.
    due(key) {
      const e = entries.get(key);
      const t = now();
      if (e?.copy && t - e.copy.at < TTL_MS) return false;
      if (e?.failedAt && t - e.failedAt < FAIL_RETRY_MS) return false;
      return true;
    },
    // Brings the copy up to date when it is due (one ask at a time per map). Never throws: a failure leaves the last copy in place.
    async ensure(key) {
      if (!this.due(key)) return;
      const e = entryFor(key);
      if (!e.inflight) e.inflight = refresh(key, e).finally(() => { e.inflight = null; });
      await e.inflight;
    },
    // The copy as it stands. `usable`: complete and confirmed within the grace. `state`: "live", or "stale"
    // when it has not been confirmed for a minute (the feed is not answering), or null when it must not be used.
    // Why the page shows what it shows for this map, for the status (counts and words only, never a row): "live", "stale" (not
    // confirmed for a minute; `used` is false past the grace), "incomplete" (the feed marked its list incomplete: the Console's list
    // is shown), "not ready" (the feed answered 503), "route off" (404), "failed" (any other failure, with its status; 0 is a timeout
    // or an unusable body) or "none" (never asked).
    inspect(key) {
      const e = entries.get(key);
      if (!e || (!e.copy && !e.lastError)) return { state: "none" };
      if (!e.copy) {
        const status = e.lastError.status;
        const out = { state: status === 503 ? "not ready" : status === 404 ? "route off" : "failed", status };
        if (e.lastError.reason) out.reason = e.lastError.reason;
        return out;
      }
      const ageMs = Math.max(0, now() - e.copy.at);
      const usable = e.copy.complete && ageMs <= GRACE_MS;
      const state = !e.copy.complete ? "incomplete" : ageMs > TTL_MS * 2 ? "stale" : "live";
      const out = { state, used: usable, complete: e.copy.complete, ageSeconds: Math.round(ageMs / 1000), rows: e.copy.rows.length, omitted: e.copy.omitted };
      if (e.lastError) { out.lastStatus = e.lastError.status; if (e.lastError.reason) out.lastReason = e.lastError.reason; }
      return out;
    },
    peek(key) {
      const copy = entries.get(key)?.copy || null;
      if (!copy) return { copy: null, usable: false, state: null };
      const age = now() - copy.at;
      const usable = copy.complete && age <= GRACE_MS;
      return { copy, usable, state: usable ? (age > TTL_MS * 2 ? "stale" : "live") : null };
    }
  };
}

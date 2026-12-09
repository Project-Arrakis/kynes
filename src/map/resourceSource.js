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

import { mapKeyForFeed } from "./catalog.js";

const TTL_MS = 30_000; // how long a copy counts as fresh; short on purpose, `sp` (spent) changes by the minute
const FAIL_RETRY_MS = 10_000; // after a failed ask, wait this long before asking again
const GRACE_MS = 10 * 60_000; // a copy that could not be confirmed for this long is not used any more
const MAX_READ_AGE_MS = 30 * 60_000; // a body whose own read time is older than this when it arrives is not used
const MAX_ROWS = 30_000; // the feed aims at 25,000 or fewer per map; more than this is refused, never cut short

export const RESOURCE_TTL_MS = TTL_MS;
export const RESOURCE_GRACE_MS = GRACE_MS;
export const RESOURCE_MAX_ROWS = MAX_ROWS;

export function createResourceSource({ client, now = Date.now, log = () => {} }) {
  const entries = new Map(); // mapKey -> { copy, inflight, failedAt }

  function entryFor(key) {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { copy: null, inflight: null, failedAt: 0 }));
    return e;
  }

  function accept(key, body) {
    if (!body || typeof body !== "object" || !Array.isArray(body.rows) || body.rows.length > MAX_ROWS) return null;
    if (body.map !== undefined && mapKeyForFeed(body.map) !== key) return null;
    const readAt = Number(body.readAt);
    return {
      rows: body.rows,
      complete: body.complete === true,
      readAt: Number.isFinite(readAt) ? readAt : 0,
      // A body that says its own read happened long ago is a stalled reader: do not trust it as current.
      old: Number.isFinite(readAt) && readAt > 0 && now() - readAt > MAX_READ_AGE_MS
    };
  }

  async function refresh(key, e) {
    const t = now();
    try {
      const r = await client.getJsonConditional("/feed/v1/resources", { map: key }, { etag: e.copy?.etag || "" });
      if (r.notModified && e.copy) {
        // The same rows, confirmed again. The rows array is kept as it is, so work built on it is kept too.
        e.copy = { ...e.copy, at: now() };
      } else if (r.body) {
        const got = accept(key, r.body);
        if (!got) throw Object.assign(new Error("unusable"), { status: 0 });
        e.copy = { ...got, etag: r.etag || "", at: now() };
      } else {
        throw Object.assign(new Error("empty"), { status: 0 });
      }
      e.failedAt = 0;
    } catch (error) {
      e.failedAt = t;
      // 503 "not ready" is normal until the feed's first read; the line names the map and the status only.
      log("map.resources.refresh_failed", { map: key, status: error?.status || 0 });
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
    // The copy as it stands. `usable`: complete, not stalled and confirmed within the grace. `state`: "live", or "stale"
    // when it has not been confirmed for a minute (the feed is not answering), or null when it must not be used.
    peek(key) {
      const copy = entries.get(key)?.copy || null;
      if (!copy) return { copy: null, usable: false, state: null };
      const age = now() - copy.at;
      const usable = copy.complete && !copy.old && age <= GRACE_MS;
      return { copy, usable, state: usable ? (age > TTL_MS * 2 ? "stale" : "live") : null };
    }
  };
}

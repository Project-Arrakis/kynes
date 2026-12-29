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

// A list asked for with `pt` (one running sietch's, #273) is bounded tighter than the plain one: the feed caps a sietch's list at 40,000 rows and 8 MiB (kynes-feed#134),
// so more than that is refused whole, and at most four such copies are kept in all (the one asked for least recently goes first). A feed that does not serve `pt`
// (404, or an untagged answer to a tagged ask) is not asked again for ten minutes.
export const RESOURCE_PT_MAX_ROWS = 40_000;
export const RESOURCE_PT_MAX_BYTES = 8 * 1024 * 1024;
export const RESOURCE_PT_COPIES = 4;
export const RESOURCE_PT_OFF_MS = 10 * 60_000;

export function createResourceSource({ client, now = Date.now, log = () => {}, split = false }) {
  const entries = new Map(); // mapKey -> { copy, inflight, failedAt, lastLogged }; with the setting on also `map:pt` -> the same, for one running sietch (#273)
  const lastAsk = new Map(); // `map:pt` -> when it was last asked for, kept after its copy is gone: a sietch whose copy was pushed out is not asked for again within the freshness time
  const ptOffUntil = new Map(); // mapKey -> when tagged asks may start again, after the feed showed it does not serve `pt`
  const slotKey = (key, pt) => (pt === null || pt === undefined ? key : `${key}:${pt}`);
  const tagged = (pt) => split && pt !== null && pt !== undefined; // with the setting off a sietch is never asked for and there is only the plain list

  function entryFor(key, pt = null) {
    const k = slotKey(key, pt);
    let e = entries.get(k);
    if (!e) {
      if (pt !== null) {
        // at most RESOURCE_PT_COPIES sietch copies in all: the one asked for least recently goes first
        const mine = [...entries].filter(([name]) => name.includes(":"));
        if (mine.length >= RESOURCE_PT_COPIES) {
          mine.sort((a, b) => a[1].askedAt - b[1].askedAt);
          entries.delete(mine[0][0]);
        }
      }
      entries.set(k, (e = { copy: null, inflight: null, failedAt: 0, lastError: null, askedAt: 0 }));
    }
    return e;
  }

  function accept(key, body, asked = null) {
    if (!body || typeof body !== "object" || !Array.isArray(body.rows)) return { refused: "unusable" };
    // a list asked for with `pt` must say it is of that sietch: another tag, or none (a feed that ignored the parameter sent its plain list), is not kept under this one.
    // Judged BEFORE the size: an older feed's plain list is far over a sietch's limits, and must still show that the feed does not serve `pt`.
    if (asked !== null) {
      const got = partitionOf(body.pt);
      if (got === null) return { refused: "untagged answer", off: true };
      if (got !== asked) return { refused: "pt mismatch", off: true };
    }
    if (body.rows.length > (asked === null ? MAX_ROWS : RESOURCE_PT_MAX_ROWS)) return { refused: "too many rows" };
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

  async function refresh(key, e, pt = null) {
    const t = now();
    try {
      const r = await client.getJsonConditional("/feed/v1/resources", pt === null ? { map: key } : { map: key, pt }, { etag: e.copy?.etag || "", maxBytes: pt === null ? MAX_BYTES : RESOURCE_PT_MAX_BYTES });
      if (r.notModified && e.copy) {
        // The same rows, confirmed again. The rows array is kept as it is, so work built on it is kept too.
        e.copy = { ...e.copy, at: now() };
      } else if (r.body) {
        const got = accept(key, r.body, pt);
        if (got.refused) throw Object.assign(new Error(got.refused), { status: 0, reason: got.refused, off: got.off === true });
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
      // The feed does not serve `pt` (404, an answer without the tag or with another, or one past the byte ceiling, which is what a feed that ignores `pt` sends: its plain list): stop asking for a while.
      if (pt !== null && (status === 404 || error?.off || reason === "too large")) ptOffUntil.set(key, t + RESOURCE_PT_OFF_MS);
      e.lastError = reason ? { status, reason } : { status };
      const logged = reason ? `${status}:${reason}` : status;
      const said = { map: key, ...(pt === null ? {} : { pt }), status, ...(reason ? { reason } : {}) };
      if (e.lastLogged !== logged) log("map.resources.refresh_failed", said);
      e.lastLogged = logged;
    }
  }

  return {
    // The setting is on: the lists of the running sietches may be asked for (#273).
    perSietch: split,
    // False for a while after the feed showed it does not serve `pt` (404, or an untagged or other-tagged answer to a tagged ask).
    perSietchAvailable(key) {
      return split && now() >= (ptOffUntil.get(key) || 0);
    },
    // Lets a sietch's copy go (the store dropped the entry that used it).
    drop(key, pt) {
      if (pt !== null && pt !== undefined) entries.delete(slotKey(key, pt));
    },
    // True when asking now would make a request: the copy is missing or older than the TTL, and the last ask did not just fail.
    // With `pt` (a sietch): never while the setting is off or the feed was found not to serve it.
    due(key, pt = null) {
      if (pt !== null) {
        if (!tagged(pt) || !this.perSietchAvailable(key)) return false;
      }
      const e = entries.get(slotKey(key, pt));
      const t = now();
      if (pt !== null && !e && t - (lastAsk.get(slotKey(key, pt)) ?? -Infinity) < TTL_MS) return false;
      if (e?.copy && t - e.copy.at < TTL_MS) return false;
      if (e?.failedAt && t - e.failedAt < FAIL_RETRY_MS) return false;
      return true;
    },
    // The copy is past its grace only because nobody has asked for a while (#343): the last ask did not fail, so a new one is worth waiting for.
    lapsed(key, pt = null) {
      const e = entries.get(slotKey(key, pt));
      return Boolean(e?.copy?.complete && !e.failedAt && now() - e.copy.at > GRACE_MS && this.due(key, pt));
    },
    // Brings the copy up to date when it is due (one ask at a time per map). Never throws: a failure leaves the last copy in place.
    async ensure(key, pt = null) {
      if (!this.due(key, pt)) return;
      const e = entryFor(key, pt);
      e.askedAt = now();
      if (pt !== null) {
        lastAsk.delete(slotKey(key, pt));
        lastAsk.set(slotKey(key, pt), e.askedAt);
        while (lastAsk.size > 64) lastAsk.delete(lastAsk.keys().next().value);
      }
      if (!e.inflight) e.inflight = refresh(key, e, pt).finally(() => { e.inflight = null; });
      await e.inflight;
    },
    // The copy as it stands. `usable`: complete and confirmed within the grace. `state`: "live", or "stale"
    // when it has not been confirmed for a minute (the feed is not answering), or null when it must not be used.
    // Why the page shows what it shows for this map, for the status (counts and words only, never a row): "live", "stale" (not
    // confirmed for a minute; `used` is false past the grace), "incomplete" (the feed marked its list incomplete: the Console's list
    // is shown), "not ready" (the feed answered 503), "route off" (404), "failed" (any other failure, with its status; 0 is a timeout
    // or an unusable body) or "none" (never asked).
    inspect(key, pt = null) {
      const e = entries.get(slotKey(key, pt));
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
    peek(key, pt = null) {
      const copy = entries.get(slotKey(key, pt))?.copy || null;
      if (!copy) return { copy: null, usable: false, state: null };
      const age = now() - copy.at;
      const usable = copy.complete && age <= GRACE_MS;
      return { copy, usable, state: usable ? (age > TTL_MS * 2 ? "stale" : "live") : null };
    }
  };
}

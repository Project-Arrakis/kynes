// live.js -- the shared live picture (#384), for a page behind a proxy that keeps one copy for everyone: it is asked for again on
// a timer instead of holding a stream. A page asks this way only when it says so (<html data-live="poll">, or "poll:2000" with
// its own interval); every other page holds the stream as before. No DOM in here.

export const LIVE = Object.freeze({
  DEFAULT_MS: 1000, MIN_MS: 500, MAX_MS: 10_000, JITTER: 0.1,
  HELD_MS: 15_000, // no newer picture for this long on this page's own clock: what is drawn is no longer live
  OLD_MS: 15_000, // a picture this old by the server's clock is not drawn at all (a quiet map makes a new one every 5 s; two clocks may differ a little)
  RETRY_MAX_MS: 60_000, // the longest a retry-after is obeyed
  WAKE_GRACE_MS: 1_500, // looked at again after a long while: the next picture has this long to arrive before what is drawn is taken off
  CLOCK_STEP_MS: 1_000, // the Date header is in whole seconds, so a picture's age is known only to about this
  SKEW_STEP_MS: 2_000, // and a difference under this, whole seconds plus an answer's delay, is not the server's clock moving
  GIVE_UP_MS: 8_000, // one ask that takes longer is dropped
  BACKOFF_MS: Object.freeze([2_000, 4_000, 8_000, 16_000, 30_000]),
  MISSING: 3 // this many "no such route" answers in a row: a service without the route, so the stream is used
});

// The page's mark, read: the interval in ms, or null for the stream.
export function liveInterval(mark) {
  const m = /^poll(?::(\d{1,5}))?$/.exec(String(mark ?? ""));
  if (!m) return null;
  return Math.min(LIVE.MAX_MS, Math.max(LIVE.MIN_MS, m[1] ? Number(m[1]) : LIVE.DEFAULT_MS));
}

// Asks `url` until close(). onPicture(body, { skew }) for each newer, live picture; onStale() once when what was told last is no
// longer live (the next live picture follows through onPicture); onGone() when there is no such route. skew: server ms minus ours.
export function createLivePoller({ url, intervalMs = LIVE.DEFAULT_MS, fetchImpl, onPicture, onStale, onGone, isHidden = () => false, now = () => Date.now(), timers = globalThis, random = Math.random }) {
  let closed = false;
  let timer = null;
  let busy = false;
  let etag = null;
  let skew = null;
  let lastT = null; // the server's time of the newest picture
  let freshAt = null; // our time when a newer live one last arrived
  let stale = false;
  let failures = 0;
  let missing = 0;
  let expiry = null; // fires when what was told last stops being live, however the asks are going
  let ranOut = false; // it fired while nobody was looking
  let asking = null; // the ask in flight, so close() can drop it

  const later = (ms) => { if (!closed) timer = timers.setTimeout(ask, ms); };
  const goneStale = () => {
    if (stale) return;
    stale = true;
    etag = null; // the next answer in full
    onStale();
  };
  const overdue = () => freshAt === null || now() - freshAt > LIVE.HELD_MS;
  // Counted by the timer alone, not by the wall clock, which the visitor's computer may set back at any moment.
  const arm = (ms) => {
    if (expiry !== null) timers.clearTimeout(expiry);
    ranOut = false;
    expiry = timers.setTimeout(() => {
      expiry = null;
      if (closed) return;
      if (isHidden()) ranOut = true;
      else goneStale();
    }, ms);
  };

  async function ask() {
    if (closed || busy) return;
    timer = null;
    if (isHidden()) return; // wake() starts it again
    busy = true;
    let wait = intervalMs * (1 - LIVE.JITTER + 2 * LIVE.JITTER * random());
    let failed = false;
    const giveUp = new AbortController();
    asking = giveUp;
    const limit = timers.setTimeout(() => giveUp.abort(), LIVE.GIVE_UP_MS);
    try {
      const response = await fetchImpl(url, { cache: "no-store", headers: etag ? { "if-none-match": etag } : {}, signal: giveUp.signal });
      if (closed) return;
      // the Date header is set new by every proxy on the way, also on a copy it kept; it is cut to whole seconds
      const date = Date.parse(response.headers.get("date") || "");
      if (Number.isFinite(date)) {
        const seen = date + 500 - now();
        if (skew === null || Math.abs(seen - skew) > LIVE.SKEW_STEP_MS) skew = seen;
      }
      missing = response.status === 404 ? missing + 1 : 0;
      if (missing >= LIVE.MISSING) { close(); onGone(); return; }
      if (response.status === 200) {
        const body = await response.json();
        if (closed) return;
        const t = Number(body?.snap?.t);
        if (!Number.isFinite(t)) throw new Error("not a picture");
        failures = 0;
        etag = response.headers.get("etag");
        const offset = skew ?? (Number.isFinite(body.snap.serverT) ? body.snap.serverT - now() : 0);
        // once nothing is live, any other picture will do: the server's clock may have been set back
        const newer = lastT === null || t > lastT || (stale && t !== lastT);
        // the age is judged by the header's clock or our own, never by the picture's own serverT: a kept copy would always look new
        const age = now() + (skew ?? 0) - t;
        if (newer && age <= LIVE.OLD_MS) {
          lastT = t;
          const spent = Math.max(0, age - LIVE.CLOCK_STEP_MS); // an old copy has only the rest of its life
          freshAt = now() - spent;
          stale = false;
          arm(Math.max(0, LIVE.HELD_MS - spent) + 1);
          onPicture(body, { skew: offset });
        }
      } else if (response.status === 304) {
        failures = 0;
      } else {
        failed = true;
        const after = Number(response.headers.get("retry-after"));
        if (Number.isFinite(after) && after > 0) wait = Math.min(after * 1000, LIVE.RETRY_MAX_MS);
      }
    } catch {
      failed = true;
    } finally {
      timers.clearTimeout(limit);
      asking = null;
      busy = false;
    }
    if (closed) return;
    if (failed) {
      wait = Math.max(wait, LIVE.BACKOFF_MS[Math.min(failures, LIVE.BACKOFF_MS.length - 1)]);
      failures += 1;
    }
    // nothing live has arrived yet: said at once, so the map is not held back. And the wall clock is looked at too, for a computer
    // that slept and held the timer back
    if (overdue()) goneStale();
    later(wait);
  }

  function close() {
    closed = true;
    if (timer !== null) timers.clearTimeout(timer);
    if (expiry !== null) timers.clearTimeout(expiry);
    asking?.abort();
  }

  return {
    start() { void ask(); },
    // the page is looked at again: it asks now, and what was held too long while nobody looked goes unless a newer picture comes at once
    wake() {
      if (closed) return;
      if (timer !== null) { timers.clearTimeout(timer); timer = null; }
      if (freshAt !== null && !stale && (ranOut || overdue())) arm(LIVE.WAKE_GRACE_MS);
      etag = null;
      void ask();
    },
    close
  };
}

// live.js -- the shared live picture (#384), for a page behind a proxy that keeps one copy for everyone: it is asked for again on
// a timer instead of holding a stream. A page asks this way only when it says so (<html data-live="poll">, or "poll:2000" with
// its own interval); every other page holds the stream as before. No DOM in here.

export const LIVE = Object.freeze({
  DEFAULT_MS: 1000, MIN_MS: 500, MAX_MS: 10_000, JITTER: 0.1,
  HELD_MS: 15_000, // no newer picture for this long on this page's own clock: what is drawn is no longer live
  OLD_MS: 60_000, // and a picture this old by the server's clock is not drawn even on first sight (two clocks may differ a little)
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

  const later = (ms) => { if (!closed) timer = timers.setTimeout(ask, ms); };
  const goneStale = () => {
    if (stale) return;
    stale = true;
    etag = null; // the next answer in full
    onStale();
  };

  async function ask() {
    if (closed || busy) return;
    timer = null;
    if (isHidden()) return; // wake() starts it again
    busy = true;
    let wait = intervalMs * (1 - LIVE.JITTER + 2 * LIVE.JITTER * random());
    let failed = false;
    const giveUp = new AbortController();
    const limit = timers.setTimeout(() => giveUp.abort(), LIVE.GIVE_UP_MS);
    try {
      const response = await fetchImpl(url, { cache: "no-store", headers: etag ? { "if-none-match": etag } : {}, signal: giveUp.signal });
      if (closed) return;
      // the Date header is set new by every proxy on the way, also on a copy it kept; it is cut to whole seconds
      const date = Date.parse(response.headers.get("date") || "");
      if (Number.isFinite(date)) skew = date + 500 - now();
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
        const newer = lastT === null || t > lastT;
        // the age is judged by the header's clock or our own, never by the picture's own serverT: a kept copy would always look new
        if (newer && now() + (skew ?? 0) - t <= LIVE.OLD_MS) {
          lastT = t;
          freshAt = now();
          stale = false;
          onPicture(body, { skew: offset });
        }
      } else if (response.status === 304) {
        failures = 0;
      } else {
        failed = true;
        const after = Number(response.headers.get("retry-after"));
        if (Number.isFinite(after) && after > 0) wait = after * 1000;
      }
    } catch {
      failed = true;
    } finally {
      timers.clearTimeout(limit);
      busy = false;
    }
    if (closed) return;
    if (failed) {
      wait = Math.max(wait, LIVE.BACKOFF_MS[Math.min(failures, LIVE.BACKOFF_MS.length - 1)]);
      failures += 1;
    }
    // nothing live has arrived yet: said at once, so the map is not held back; else after HELD_MS without a newer picture
    if (freshAt === null || now() - freshAt > LIVE.HELD_MS) goneStale();
    later(wait);
  }

  function close() {
    closed = true;
    if (timer !== null) timers.clearTimeout(timer);
  }

  return {
    start() { void ask(); },
    // the page is looked at again: ask now. What was held while nobody looked does not count against its freshness.
    wake() {
      if (closed) return;
      if (timer !== null) { timers.clearTimeout(timer); timer = null; }
      if (freshAt !== null) freshAt = now();
      etag = null;
      void ask();
    },
    close
  };
}

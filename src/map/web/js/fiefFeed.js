// fiefFeed.js -- when a page with a sub-fief register reads the members' sub-fiefs (#501), and what it says while it has none to show. Only a signed-in member
// sees them: the moment nobody is signed in any more, a member is blocked or somebody else signs in, everything goes, before anything else happens. No DOM.

import { FIEF_NOTES } from "./fiefs.js";

export const EVERY_MS = 60_000; // also how long a block may take to reach an open page
export const SPREAD_MS = 10_000; // pages that were opened together do not ask together
const AGAIN_MS = [5_000, 15_000, 30_000, 60_000]; // after a failure, when the service does not say how long to wait
const APART_MS = 5_000; // and a little more, by chance, so that all who were refused do not come back at once
const LONGEST_MS = 86_400_000; // a timer cannot wait longer than some 24 days
// What the page waits after a call that failed: never less than the service asked for, up to a day.
export const waitAfter = (error, times, random) => Math.max(Math.min((error.retryAfter ?? 0) * 1000, LONGEST_MS), AGAIN_MS[Math.min(times, AGAIN_MS.length) - 1]) + random() * APART_MS;

const SHUT = { "no-token": "out", "sign-in": "refused", session: "ended", over: "ended", blocked: "blocked" };

// `client()` resolves to the register's client. `load()` makes the store read the list, which it does with read(). `clear()` takes everything of the members off the
// page. `onNote` gets the line for the filter panel, "" while the sub-fiefs are shown.
export function createFiefFeed({ client, load, clear, onNote, isHidden = () => false, now = () => Date.now(), random = Math.random }) {
  let register = null; // the client, once its file is here
  let state = "loading"; // a key of FIEF_NOTES, or "shown"
  let out = false; // nobody who may see them is signed in
  let known = false; // somebody was signed in on this page
  let times = 0; // failures in a row
  let held = null; // { until, error }: nothing is asked before that time
  let timer = null;
  let loading = false;
  let again = false;

  const say = (next) => { state = next; onNote(FIEF_NOTES[next] ?? ""); };
  function shut(next) { out = next !== "loading"; times = 0; held = null; clear(); say(next); } // what was to be asked again is asked no more
  function failed(error) {
    let why = SHUT[error.code];
    if (why) {
      if (why === "refused" && known) why = "ended";
      if (out && state === "down" && error.code === "session") return; // a list that was on its way when the time was over: that has been said
      if (!out || state !== why) shut(why); else { times = 0; held = null; }
      return;
    }
    if (error.code === "other-member") { again = true; return; } // the new member is signed in by now
    times++;
    held = { until: now() + waitAfter(error, times, random), error };
    if (state === "loading") say("down");
  }
  const get = async () => (register ??= await client());

  // The list, for the store.
  async function read(tag) {
    if (held && now() < held.until) throw held.error;
    try {
      const answer = await (await get()).list(tag);
      times = 0; held = null;
      if (state !== "shown") say("shown");
      return answer;
    } catch (error) { failed(error); throw error; }
  }
  function plan() {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), held ? Math.max(0, held.until - now()) : EVERY_MS + random() * SPREAD_MS);
    timer?.unref?.();
  }
  async function run() {
    if (loading) return;
    register?.check();
    if (!isHidden() && !(out && !register?.can())) { // signed out: there is nothing to ask with before the next token
      loading = true;
      try { do { again = false; await load(); } while (again); } finally { loading = false; }
    }
    plan();
  }

  return {
    read,
    start: () => run(),
    wake: () => run(), // the page is looked at again
    // what the client says of who is signed in (fiefRegister.js, onState)
    heard(code) {
      if (code === "in") {
        known = true; out = false; held = null; times = 0;
        if (state !== "shown") say("loading");
        if (!loading) void run();
      } else if (code === "other-member") shut("loading");
      else shut(code === "over" && times > 0 ? "down" : SHUT[code]); // the service could not be reached when the time was over: to sign in again would not help
    },
    async renew(token) {
      try { await (await get()).renew(token); } catch (error) { failed(error); plan(); }
    },
    open: () => !out // somebody who may see them is signed in: what they have just saved may be shown
  };
}

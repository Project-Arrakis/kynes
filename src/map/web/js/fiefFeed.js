// fiefFeed.js -- when a page with a sub-fief register reads the members' sub-fiefs (#501), and what it says while it has none to show. Only a signed-in member
// sees them: the moment nobody is signed in any more, a member is blocked or somebody else signs in, everything goes, before anything else happens. No DOM.

import { FIEF_NOTES } from "./fiefs.js";

export const EVERY_MS = 60_000; // also how long a block may take to reach an open page
export const SPREAD_MS = 10_000; // pages that were opened together do not ask together
const AGAIN_MS = [5_000, 15_000, 30_000, 60_000]; // after a failure, when the service does not say how long to wait
const APART_MS = 5_000; // and a little more, by chance, so that all who were refused do not come back at once
const QUIET_MS = 600_000; // refused again within this time, the page waits longer than before
const LONGEST_MS = 86_400_000; // a timer cannot wait longer than some 24 days
const LIST_MS = 300_000; // the list never waits longer, whoever asked for it: only the list says that a member is blocked, and a copy of the service's words looks like them (#505)
// What the page waits after a call that failed: never less than the service asked for, up to a day.
export const waitAfter = (error, times, random) => Math.max(Math.min((error.retryAfter ?? 0) * 1000, LONGEST_MS), AGAIN_MS[Math.min(times, AGAIN_MS.length) - 1]) + random() * APART_MS;

const SHUT = { "no-token": "out", "sign-in": "refused", session: "ended", over: "ended", blocked: "blocked" };

// `client()` resolves to the register's client. `load()` makes the store read the list, which it does with read(). `clear()` takes everything of the members off the
// page. `onNote` gets the line for the filter panel, "" while the sub-fiefs are shown. `onFault` gets an error of the page itself.
export function createFiefFeed({ client, load, clear, onNote, onFault = () => {}, isHidden = () => false, now = () => Date.now(), random = Math.random }) {
  let register = null; // the client, once its file is here
  let state = "loading"; // a key of FIEF_NOTES, or "shown"
  let out = false; // nobody who may see them is signed in
  let known = false; // somebody was signed in on this page
  let times = 0; // failures in a row
  let denials = 0; // how often a read was refused without a reason, each within ten minutes of the one before: one good answer in between does not start anew
  let deniedAt = -Infinity;
  let asked = -Infinity; // when the list was last asked for
  let held = null; // { until, error, asked }: nothing is asked before that time. `asked`: the service asked for the wait
  let timer = null;
  let loading = false;
  let again = false; // the list is read once more when this one is over. "at once": also when the page would wait by itself, not when the service asked for that

  const say = (next) => { state = next; onNote(FIEF_NOTES[next] ?? ""); };
  function shut(next) { out = next !== "loading"; times = 0; held = null; clear(); say(next); } // what was to be asked again is asked no more
  function failed(error) {
    if (error.code === "denied") return; // heard() has done it
    let why = SHUT[error.code];
    if (why) {
      if (why === "refused" && known) why = "ended";
      if (!out || state !== why) shut(why); else { times = 0; held = null; }
      return;
    }
    if (error.code === "other-member") { again = true; return; } // the new member is signed in by now
    times++;
    held = { until: now() + Math.min(waitAfter(error, times, random), LIST_MS), error, asked: Boolean(error.retryAfter) };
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
    try {
      register?.check();
      if (!isHidden() && !(out && !register?.can())) { // signed out: there is nothing to ask with before the next token
        loading = true; asked = now();
        do { if (again === "at once" && !held?.asked) held = null; again = false; await load(); } while (again);
      } else again = false; // the next one is an ordinary one again
    } catch (error) { onFault(error); } finally { loading = false; plan(); } // an error of the page itself: the next list is read all the same, as it may say that a member is blocked
  }

  return {
    read,
    start: () => run(),
    // The page is looked at again. A browser may say so in more than one way: `apart` leaves the list alone when it was asked for less than so many milliseconds ago.
    async wake(apart = 0) {
      register?.check();
      if (now() - asked >= apart) await run();
    },
    // A save was refused by something that does not say why (fiefRegister.js, onStray). The list shows whether the member may still see it: it is read at once, and once
    // more when one is on its way, unless the service asked for a wait.
    async ask() {
      again = "at once";
      await run();
    },
    // what the client says of who is signed in (fiefRegister.js, onState)
    heard(code) {
      if (code === "in") {
        known = true; out = false; held = null; times = 0;
        if (state !== "shown") say("loading");
        if (!loading) void run();
      } else if (code === "other-member") shut("loading");
      else if (code === "denied") {
        denials = now() - deniedAt > QUIET_MS ? 1 : denials + 1; deniedAt = now();
        shut("down");
        times = denials;
        held = { until: now() + waitAfter({}, times, random), error: Object.assign(new Error(code), { code }), asked: false };
        plan();
      }
      else shut(SHUT[code]);
    },
    async renew(token) {
      try { await (await get()).renew(token); } catch (error) { failed(error); plan(); }
    },
    open: () => !out // somebody who may see them is signed in: what they have just saved may be shown
  };
}

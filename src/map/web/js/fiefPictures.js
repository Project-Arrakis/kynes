// fiefPictures.js -- the pictures of members' sub-fiefs on a page with a register (#501). Only who is signed in may see them, and an <img> cannot say who that is: so
// each one is fetched with the session when a card with it is opened, kept in memory only, and shown from there.

import { waitAfter } from "./fiefFeed.js";
import { PICTURE_NAME } from "./fiefs.js";
import { h } from "./panels.js";

const KEPT = 12; // pictures in memory, 1 MB each at most. A new picture has a new name, so none of them is ever out of date
const AT_ONCE = 3;
const REST_MS = 150; // the pointer has to rest on a marker that long
const TRIES = 4; // not for FULL: such a wait may last an hour, and the picture keeps its place meanwhile
const AGAIN = ["too-many", "slow-down", "busy", "storage", "down", "offline", "timeout"];
const FULL = ["too-many", "slow-down"]; // said of all calls together and not of the one picture
const EMPTY = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='9'/%3E"; // keeps the picture's place

// `image(name, { signal })` resolves to the picture, a Blob.
export function createFiefPictures({ image, now = () => Date.now(), random = Math.random }) {
  const kept = new Map(); // name -> Blob, the one used last at the end
  const jobs = new Map(); // name -> { name, imgs, card, at, times, tries, stop }
  let shut = false; // one was refused without a reason, and everything went off the page for it: no small one is asked for by itself until the member opens the panel or a card whose picture comes, or somebody signs in (#503)
  let rest = 0; // until then no picture is asked for
  let full = 0; // how often in a row that was said. Counted for all pictures together: a card that is opened meanwhile does not begin with a short wait again

  // The address of a blob is made for one <img> and is gone as soon as that has it.
  function show(img, blob) {
    const src = URL.createObjectURL(blob);
    const over = () => { if (img.src === src) URL.revokeObjectURL(src); };
    img.addEventListener("load", over);
    img.addEventListener("error", () => { over(); img.remove(); });
    img.src = src;
  }
  function keep(name, blob) {
    kept.delete(name);
    kept.set(name, blob);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value);
  }
  const inSight = (img) => img.isConnected && !img.closest("[hidden]");
  // Gives up what nobody looks at any more, and begins what waits: a card first, then the small ones of the member's own list in their order.
  function go() {
    for (const job of jobs.values()) if (![...job.imgs].some(inSight)) { jobs.delete(job.name); job.stop?.abort(); }
    if (rest > now() + 20) return; // a timer may ring a little early
    const under = [...jobs.values()].filter((job) => job.stop).length;
    const next = [...jobs.values()].filter((job) => !job.stop && job.at <= now() + 20)
      .sort((a, b) => b.card - a.card);
    for (const job of next.slice(0, Math.max(0, (full ? 1 : AT_ONCE) - under))) void get(job);
  }
  const soon = (wait = 0) => { setTimeout(go, wait); }; // never at once: a card is built first, and then put on the page
  async function get(job) {
    job.stop = new AbortController();
    try {
      const blob = await image(job.name, { signal: job.stop.signal });
      if (jobs.get(job.name) !== job) return;
      jobs.delete(job.name);
      full = 0; shut = false;
      keep(job.name, blob);
      for (const img of job.imgs) show(img, blob);
    } catch (error) {
      if (error.refused) shut = true;
      const crowded = FULL.includes(error.code);
      if (crowded && rest <= now() + 20) full++; // those that were under way together count once
      const wait = waitAfter(error, crowded ? full : job.times + 1, random);
      if (crowded) { rest = Math.max(rest, now() + wait); soon(wait); } // also when nobody waits for this one any more
      if (jobs.get(job.name) !== job) return; // given up
      job.stop = null;
      job.times++;
      if (!crowded) job.tries++;
      if (AGAIN.includes(error.code) && job.tries < TRIES) {
        job.at = now() + wait;
        soon(wait);
      } else { jobs.delete(job.name); for (const img of job.imgs) img.remove(); }
    } finally { soon(); }
  }

  return {
    // The picture of a sub-fief, as an <img> that fills when it is here, or null when there is none.
    picture(item, cls) {
      const name = item.picture || "";
      if (!PICTURE_NAME.test(name)) return null;
      if (shut && cls !== "dossier-pic") return null; // a card the member opens asks for its own one
      const img = h("img", { class: cls, src: EMPTY, alt: `Picture of ${item.title}`, decoding: "async", draggable: "false", "data-member": "" });
      const blob = kept.get(name);
      if (blob) { keep(name, blob); show(img, blob); return img; }
      const wait = cls === "fief-pic" ? REST_MS : 0;
      let job = jobs.get(name);
      if (!job) { job = { name, imgs: new Set(), card: false, at: now() + wait, times: 0, tries: 0, stop: null }; jobs.set(name, job); }
      if (!wait && !job.times) job.at = Math.min(job.at, now());
      job.imgs.add(img);
      job.card ||= cls !== "";
      soon(wait);
      return img;
    },
    look: () => soon(), // a card was closed
    retry: () => { shut = false; }, // the member opens the panel, or somebody has signed in
    // Nobody may see them any more. A picture that is on the page stays there when its address is gone, so it is taken out itself.
    clear(page = document) {
      const old = [...jobs.values()];
      jobs.clear();
      kept.clear();
      for (const job of old) job.stop?.abort();
      for (const img of page.querySelectorAll("img[data-member]")) img.remove();
    }
  };
}

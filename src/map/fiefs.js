// fiefs.js -- reads the operator's folder of members' sub-fiefs (#449, KYNES_FIEFS_DIR): fiefs.json and pictures/<32 hex>.webp.
//
// It only reads. Nothing is fetched and nothing is written. The folder is the operator's, but what is in it was written by members of a community, so
// the list is checked whole (web/js/fiefs.js) and a picture is served only when the current list names it, it is a regular file and it starts as a WebP does.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import { isSystemFolder } from "./config.js";
import { PICTURE_NAME, readFiefs } from "./web/js/fiefs.js";

export const MAX_LIST_BYTES = 1024 * 1024;
export const MAX_PICTURE_BYTES = 1024 * 1024;
export const MAX_KEPT_BYTES = 32 * 1024 * 1024; // pictures kept in memory, so many viewers do not mean many reads of a slow drive
export const CHECK_MS = 30_000; // how often the list file is looked at
export const READ_MS = 5_000; // a read of a drive that does not answer is given up after this
export const MAX_READS = 2; // reads at once, the ones given up but still hanging included: Node has 4 threads for all files, so a dead drive never takes them all

// A regular file inside `root`, at most `max` bytes, or an error whose `why` is a fixed word. The file is judged through the handle it is read from; a link
// is not followed, and a FIFO does not hold the service up.
async function readInside(root, path, max) {
  const fail = (why) => Object.assign(new Error(why), { why });
  let file;
  try {
    const home = await realpath(root);
    if (isSystemFolder(home)) throw fail("system-folder"); // the folder may be a link; its name was judged at start (config.js)
    if (!(await realpath(path)).startsWith(home + sep)) throw fail("link");
    file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  } catch (error) {
    throw fail(error.why || ({ ENOENT: "missing", ELOOP: "link" }[error.code] ?? "unreadable"));
  }
  try {
    const info = await file.stat();
    if (!info.isFile()) throw fail("not-a-file");
    if (info.size > max) throw fail("too-large");
    const buffer = Buffer.alloc(info.size + 1); // one more than it says: a file that is being written is caught
    let n = 0;
    while (n < buffer.length) { const { bytesRead } = await file.read(buffer, n, buffer.length - n, null); if (bytesRead === 0) break; n += bytesRead; }
    if (n > info.size) throw fail("changing");
    return buffer.subarray(0, n);
  } catch (error) {
    throw error.why ? error : fail("unreadable");
  } finally { await file.close().catch(() => {}); }
}

// What the operator can do about it, for the words that do not say it themselves. Never a path.
const FIX = {
  link: "fiefs.json, pictures and every picture must be real files and folders inside KYNES_FIEFS_DIR, not links",
  "system-folder": "KYNES_FIEFS_DIR leads to a whole disk or a system folder: give it a folder of its own"
};
const reason = (why) => ({ why, ...(FIX[why] && { fix: FIX[why] }) });

export const isWebp = (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP";

// `log(event, fields)`. current() resolves to null, or { json, etag }; picture(name) to null, or { bytes, etag }.
// The folder may be on a network drive. Every read is off the main thread and given up after READ_MS, and at most MAX_READS are under way
// (the others wait their turn, inside the same time), so a drive that hangs costs a viewer the sub-fiefs and never the map.
export function createFiefs(dir, { mapKeys, now = Date.now, log = () => {}, read = readInside, readMs = READ_MS }) {
  let reads = 0;
  const waiting = [];
  function readSoon(path, max) {
    let timer;
    let turn = null;
    const work = (async () => {
      while (reads >= MAX_READS) await new Promise((yes) => { turn = yes; waiting.push(yes); });
      reads += 1;
      try { return await read(dir, path, max); } finally { reads -= 1; waiting.shift()?.(); }
    })();
    work.catch(() => {}); // it may fail after it was given up
    const late = new Promise((_, no) => {
      timer = setTimeout(() => {
        if (waiting.includes(turn)) waiting.splice(waiting.indexOf(turn), 1); // it never had its turn: it is not started later either
        no(Object.assign(new Error("slow"), { why: "slow" }));
      }, readMs);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }
  let checked = -Infinity;
  let good = null;
  let said = "";
  let kept = new Map(); // picture name -> { bytes, etag }, of the list in use; null for one that is not usable, until the next look
  let asked = new Map(); // picture name -> the read under way: many viewers wait for one
  let keptBytes = 0;
  let saidPicture = false; // a linked picture is said once for a list
  const forget = () => { saidPicture = false; kept = new Map(); asked = new Map(); keptBytes = 0; };
  function say(why) {
    if (why === said) return;
    said = why;
    // the word and the number only: no name, no position, no path
    if (why) log("map.fiefs_refused", { ...reason(why), kept: good ? good.count : 0 });
    else log("map.fiefs_read", { fiefs: good.count, ...(good.skipped && { skipped: good.skipped }) });
  }
  let checking = null;
  function check() { // one look at a time, which every request of that moment waits for
    if (!checking && now() - checked >= CHECK_MS) { checked = now(); checking = look().finally(() => { checking = null; }); }
    return checking;
  }
  async function look() {
    for (const [name, entry] of kept) if (!entry) kept.delete(name); // it may have been put right
    let bytes;
    try { bytes = await readSoon(join(dir, "fiefs.json"), MAX_LIST_BYTES); } catch (error) {
      if (error.why === "missing") { good = null; forget(); } // taken away on purpose: nothing of it is shown any more
      say(error.why);
      return;
    }
    const etag = `"${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}"`;
    if (good?.etag === etag) { say(""); return; }
    let raw;
    try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { say("not-json"); return; }
    const { list, skipped, reason } = readFiefs(raw, mapKeys);
    if (!list) { say(reason); return; } // the last good list stays
    good = { etag, json: Buffer.from(JSON.stringify(list)), count: list.fiefs.length, skipped, pictures: new Set(list.fiefs.map((f) => f.picture).filter(Boolean)) };
    forget();
    said = null;
    say("");
  }
  async function load(name) {
    const list = good;
    let entry = null;
    try {
      const bytes = await readSoon(join(dir, "pictures", name), MAX_PICTURE_BYTES);
      if (isWebp(bytes)) entry = { bytes, etag: `"${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}"` };
    } catch (error) {
      if (error.why === "slow" || error.why === "changing") return null; // says nothing about the picture: asked again next time
      if (FIX[error.why] && !saidPicture) { saidPicture = true; log("map.fiefs_picture_refused", reason(error.why)); }
    }
    if (good !== list) return good?.pictures.has(name) ? entry : null; // another list came meanwhile
    if (!entry) kept.set(name, null); // not read again until the next look
    else if (keptBytes + entry.bytes.length <= MAX_KEPT_BYTES) { kept.set(name, entry); keptBytes += entry.bytes.length; }
    return entry;
  }
  return {
    async current() { await check(); return good; },
    async picture(name) {
      await check();
      if (typeof name !== "string" || !PICTURE_NAME.test(name) || !good?.pictures.has(name)) return null;
      if (kept.has(name)) return kept.get(name);
      if (!asked.has(name)) { const mine = asked; mine.set(name, load(name).finally(() => mine.delete(name))); }
      return asked.get(name);
    }
  };
}

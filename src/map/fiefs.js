// fiefs.js -- reads the operator's folder of members' sub-fiefs (#449, KYNES_FIEFS_DIR): fiefs.json and pictures/<32 hex>.webp.
//
// It only reads. Nothing is fetched and nothing is written. The folder is the operator's, but what is in it was written by members of a community, so
// the list is checked whole (web/js/fiefs.js) and a picture is served only when the current list names it, it is a regular file and it starts as a WebP does.

import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { PICTURE_NAME, readFiefs } from "./web/js/fiefs.js";

export const MAX_LIST_BYTES = 1024 * 1024;
export const MAX_PICTURE_BYTES = 1024 * 1024;
export const MAX_KEPT_BYTES = 32 * 1024 * 1024; // pictures kept in memory, so many viewers do not mean many reads of a slow drive
export const CHECK_MS = 30_000; // how often the list file is looked at

// A regular file inside `root`, at most `max` bytes, or an error whose `why` is a fixed word. The file is judged through the handle it is read from; a link
// is not followed, and a FIFO does not hold the service up.
function readInside(root, path, max) {
  const fail = (why) => Object.assign(new Error(why), { why });
  let fd;
  try {
    if (!realpathSync(path).startsWith(realpathSync(root) + sep)) throw fail("outside");
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  } catch (error) {
    throw fail(error.why || (error.code === "ENOENT" ? "missing" : "unreadable"));
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw fail("not-a-file");
    if (info.size > max) throw fail("too-large");
    const buffer = Buffer.alloc(info.size + 1); // one more than it says: a file that is being written is caught
    let n = 0;
    while (n < buffer.length) { const got = readSync(fd, buffer, n, buffer.length - n, null); if (got === 0) break; n += got; }
    if (n > info.size) throw fail("changing");
    return buffer.subarray(0, n);
  } catch (error) {
    throw error.why ? error : fail("unreadable");
  } finally { closeSync(fd); }
}

export const isWebp = (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP";

// `log(event, fields)`. current() is null, or { json, etag }; picture(name) is null or the bytes.
export function createFiefs(dir, { mapKeys, now = Date.now, log = () => {} }) {
  let checked = -Infinity;
  let good = null;
  let said = "";
  let kept = new Map(); // picture name -> bytes, of the list in use
  let keptBytes = 0;
  const forget = () => { kept = new Map(); keptBytes = 0; };
  function say(why) {
    if (why === said) return;
    said = why;
    // the word and the number only: no name, no position, no path
    if (why) log("map.fiefs_refused", { why, kept: good ? good.count : 0 });
    else log("map.fiefs_read", { fiefs: good.count });
  }
  function check() {
    if (now() - checked < CHECK_MS) return;
    checked = now();
    let bytes;
    try { bytes = readInside(dir, join(dir, "fiefs.json"), MAX_LIST_BYTES); } catch (error) {
      if (error.why === "missing") { good = null; forget(); } // taken away on purpose: nothing of it is shown any more
      say(error.why);
      return;
    }
    const etag = `"${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}"`;
    if (good?.etag === etag) { say(""); return; }
    let raw;
    try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { say("not-json"); return; }
    const { list, reason } = readFiefs(raw, mapKeys);
    if (!list) { say(reason); return; } // the last good list stays
    good = { etag, json: Buffer.from(JSON.stringify(list)), count: list.fiefs.length, pictures: new Set(list.fiefs.map((f) => f.picture).filter(Boolean)) };
    forget();
    said = null;
    say("");
  }
  return {
    current() { check(); return good; },
    picture(name) {
      check();
      if (typeof name !== "string" || !PICTURE_NAME.test(name) || !good?.pictures.has(name)) return null;
      if (kept.has(name)) return kept.get(name);
      try {
        const bytes = readInside(dir, join(dir, "pictures", name), MAX_PICTURE_BYTES);
        if (!isWebp(bytes)) return null;
        if (keptBytes + bytes.length <= MAX_KEPT_BYTES) { kept.set(name, bytes); keptBytes += bytes.length; }
        return bytes;
      } catch { return null; }
    }
  };
}

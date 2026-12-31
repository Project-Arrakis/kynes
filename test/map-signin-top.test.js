// The sign-in link inside a frame (#143): with KYNES_FRAME_SELF the map can be shown in a frame of the same site. Steam refuses to be shown inside a frame, so the link must leave the frame:
// it opens in the top-level window (target="_top"), and the visitor comes back to the map there. Outside a frame, "_top" is the window itself: nothing changes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { renderIndex } from "../src/map/server.js";

const html = readFileSync(new URL("../src/map/web/index.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const link = (page) => /<a [^>]*id="signin"[^>]*>/.exec(page)?.[0];

test("#143 the sign-in link carries the top-level target, and keeps its address", () => {
  const a = link(html);
  assert.ok(a, "the sign-in link is in the page");
  assert.match(a, /\btarget="_top"/, "it opens in the top-level window, so a frame is left");
  assert.match(a, /\bhref="\/auth\/steam\/login"/, "its address is as before");
});

test("#143 under a path prefix the link still carries the target and moves under the prefix", () => {
  const a = link(renderIndex(html, "/kynes"));
  assert.match(a, /\btarget="_top"/);
  assert.match(a, /\bhref="\/kynes\/auth\/steam\/login"/);
});

// #465: the one other target is the full release notes, in a new tab: it opens beside the map and never replaces it or the page that frames it.
test("#143 only the sign-in link leaves the frame: the one other target in the page is a new tab that cannot reach back", () => {
  const targets = [...html.matchAll(/<[a-z]+ [^>]*\btarget="[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.equal(targets.length, 2, targets.join("\n"));
  assert.match(targets[0], /id="signin"/);
  assert.match(targets[1], /id="notes-full" target="_blank" rel="noopener noreferrer"/);
});

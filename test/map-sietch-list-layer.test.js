// The list of maps and sietches on a phone (#230): the list is a child of the top bar, so its own z-index (9) counts only inside the bar's layer (5). Anything over the map at a
// layer of 6 or more (the first-visit card at 7, the Map style panel at 8) lay over the list, and a tap on the second sietch landed on the card. While the list is
// open the bar must be above every one of them. Source-level check (the suite has no browser); the phone view was looked at in a real browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const lines = css.split("\n");
// z-index of the first one-line rule whose selector is exactly `sel` (the rules here are one line each); null when it has none.
const zOf = (sel) => { const l = lines.find((x) => x.startsWith(`${sel} {`)); const m = l && l.match(/z-index:\s*(-?\d+)/); return m ? Number(m[1]) : null; };

test("#230 the open list of maps and sietches lifts the top bar above the first-visit card, the Map style panel and the sheets", () => {
  const open = lines.find((l) => /^\.bar:has\(#map-btn\[aria-expanded="true"\]\) \{/.test(l));
  assert.ok(open, "a rule that raises the bar only while the list is open");
  const z = Number(open.match(/z-index:\s*(\d+)/)?.[1]);
  for (const sel of [".hint", ".look", ".panel", ".rail", ".alerts", ".strip", ".dock", ".maptools"]) {
    const other = zOf(sel);
    assert.ok(other !== null, `${sel} has a z-index`);
    assert.ok(z > other, `the open list's bar (${z}) is above ${sel} (${other})`);
  }
  assert.ok(z > 6, "above the dossier sheet (6) too");
});

test("#230 the bar keeps its own layer while the list is closed (the rule is for the open list only)", () => {
  assert.equal(zOf(".bar"), 5);
});

// A browser that does not give a tapped button focus (iOS Safari among them) reports a focus loss with no new target as soon as a tap starts; the list must not close
// on that, or the tap never reaches the entry. Closing on a tap outside the box and on Escape is done by other handlers.
import * as sietchPage from "../src/map/web/js/sietch.js";
test("#230 a focus loss with no new target does not close the sietch list; a loss to something outside the box does", () => {
  const inside = {}; const outside = {};
  const box = { contains: (n) => n === inside };
  assert.equal(typeof sietchPage.focusLeavesSietch, "function");
  assert.equal(sietchPage.focusLeavesSietch(box, null), false, "no new target (a tap on a button that takes no focus): stays open");
  assert.equal(sietchPage.focusLeavesSietch(box, undefined), false);
  assert.equal(sietchPage.focusLeavesSietch(box, inside), false, "focus moved inside the box (an arrow key, a tap on an entry)");
  assert.equal(sietchPage.focusLeavesSietch(box, outside), true, "focus moved to something outside the box (Tab away)");
});

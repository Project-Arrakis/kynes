// A phone with a notch held wide (#155): the status bar and the zoom card keep out of the safe-area insets the phone reports, so neither the scale nor a zoom button sits under the notch.
// Source-level checks (the suite has no browser); scripts/map-layout-check.py runs the phone sizes held wide with simulated insets in a real browser and measures the card and every status bar cell.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("src/map/web/map.css");
const html = read("src/map/web/index.html");
const check = read("scripts/map-layout-check.py");

// every rule body for one selector, in the order they appear (the base rule first, then the media rules)
const rules = (sel) => {
  const out = [];
  let i = 0;
  for (;;) {
    i = css.indexOf(`${sel} {`, i);
    if (i < 0) return out;
    const before = css[i - 1];
    if (before === undefined || before === "\n" || before === " ") out.push(css.slice(i + sel.length + 2, css.indexOf("}", i)));
    i += sel.length;
  }
};
const SAFE_L = "env(safe-area-inset-left, 0px)";
const SAFE_R = "env(safe-area-inset-right, 0px)";

test("the page asks for the whole screen, so the insets are the page's to keep", () => {
  assert.ok(html.includes('content="width=device-width, initial-scale=1, viewport-fit=cover"'));
});

test("status bar: its cells keep the left and right insets on top of its own 12 px padding", () => {
  const base = rules(".strip")[0];
  assert.ok(base, "the status bar rule");
  assert.ok(base.includes(`padding: 4px calc(12px + ${SAFE_R}) 4px calc(12px + ${SAFE_L});`), base);
});

test("zoom card: its right edge keeps the right inset, on a wide window and on a phone", () => {
  const all = rules(".maptools").filter((r) => r.includes("right:"));
  assert.equal(all.length, 2, "the base rule and the phone rule both place the card");
  assert.ok(all[0].includes(`right: calc(10px + ${SAFE_R});`), all[0]);
  assert.ok(all[1].includes(`right: calc(8px + ${SAFE_R});`), all[1]);
  for (const r of all) assert.doesNotMatch(r, /right: \d+px;/, "no bare pixel right edge left");
});

test("held wide, the Alerts strip and the first-visit card stop short of the zoom card where the card now is (the right inset is in the stop), and the card stays in the window", () => {
  const wide = css.slice(css.indexOf("(max-height: 26em) and (orientation: landscape)"));
  const block = wide.slice(0, wide.indexOf("\n}\n"));
  const notes = /\.map-notes \{([^}]*)\}/.exec(block)[1];
  assert.ok(notes.includes(`right: calc(var(--gap) + 170px + ${SAFE_R});`), "the column stops short of the zoom card where the safe area puts it, so the card never covers a zoom button");
  assert.ok(notes.includes("max-height: calc(100% - var(--bar-h) - 2 * var(--gap));"), "the column ends inside the window");
  assert.ok(block.includes(".map-notes > .alerts { flex: none; }"), "the strip keeps its height");
  assert.ok(block.includes(".map-notes > .hint { min-height: 0; overflow-y: auto; }"), "the card scrolls when the narrower column makes it taller than the room (a 640 by 360 phone at 150 percent text, found by the layout check)");
});

test("guard: the layout check runs the phone sizes held wide with a notch, reads the insets back and fails a card or cell under them", () => {
  for (const size of ["844x390-notch", "667x375-notch", "640x360-notch"]) assert.ok(check.includes(`"phone-landscape-${size}"`), size);
  assert.ok(check.includes('"notch": {"top": 0, "left": 47, "right": 47, "bottom": 21}'), "the insets of a phone with a notch held wide");
  assert.ok(check.includes('"Emulation.setSafeAreaInsetsOverride"'), "the browser is told the insets");
  assert.ok(check.includes("the simulated safe area did not reach the page"), "an inset that does not reach env() fails the run");
  assert.ok(check.includes("this browser cannot simulate a safe area") && check.includes("counted as a failure, not a pass"), "a browser without the override is not run, never a pass");
  assert.ok(check.includes("lies under the notch at the left") && check.includes("lies under the notch at the right"));
  assert.ok(check.includes("#strip .sg") && check.includes("getElementById('maptools')"), "the status bar cells and the zoom card are measured");
});

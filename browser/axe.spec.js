// axe on the DOM panels, in each look, on a desktop and a phone. The map canvas is excluded: axe cannot read it.
//
// A violation fails the check. One that is a known defect with an open issue may be listed in KNOWN, with that
// issue and as narrowly as it was seen. Remove the entry with the fix: nothing else notices that it went stale.

import AxeBuilder from "@axe-core/playwright";
import { test, expect, hideHint, ready } from "./fixtures.js";

const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const SIZES = [["desktop", 1440, 900], ["phone", 390, 844]];
const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);

// What each state must show before axe looks, so that a button which stops working is not read as a clean page.
const SHOWS = { "look panel": ".look", "map list": "#map-list", help: "#help[open]", "release notes": "#notes[open]", "atlas sheet": "#atlas", "prescience sheet": "#prescience" };

const STATES = {
  page: async () => {},
  "look panel": async (page) => click(page, "#look-btn"),
  "map list": async (page) => click(page, "#map-btn"),
  help: async (page) => click(page, "#help-btn"),
  "release notes": async (page) => { await click(page, "#help-ver button"); await expect(page.locator("#notes-text")).not.toBeEmpty(); },
  "search and dossier": async (page, phone) => {
    if (phone) await click(page, "[data-sheet=atlas]");
    await page.fill("#q", "Sietch");
    await page.locator("#results button").first().click();
    await expect(page.locator("#dossier")).toBeVisible();
  },
  "atlas sheet": async (page, phone) => { if (phone) await click(page, "[data-sheet=atlas]"); },
  "prescience sheet": async (page, phone) => { if (phone) await click(page, "[data-sheet=presc]"); }
};

// `target` matches the selector axe reports; `when` limits the entry to the cases where the defect was seen.
const KNOWN = [
  { issue: 421, rule: "color-contrast", target: /^#look-now$/, when: (t) => t.state === "look panel" && t.mode === "light" },
  { issue: 421, rule: "color-contrast", target: /^li:nth-child\(\d+\) > button\[type="button"\] > span:nth-child\(1\)$/, when: (t) => t.state === "search and dossier" && t.theme === "survey" && t.mode === "light" && t.size === "phone" },
  { issue: 422, rule: "label-content-name-mismatch", target: /^#map-btn$/ },
  { issue: 423, rule: "scrollable-region-focusable", target: /^\.dlg-body$/, when: (t) => t.state === "help" && t.size === "phone" },
  { issue: 424, rule: "region", target: /^(#look|#maptools|\.scale-label|(\.sg-cur)?\.sg:nth-child\(\d\))$/ },
  { issue: 424, rule: "heading-order", target: /^header > div > h3$/, when: (t) => t.state === "search and dossier" && t.size === "phone" }
];

for (const [size, w, h] of SIZES) {
  for (const [theme, mode] of LOOKS) {
    for (const [state, open] of Object.entries(STATES)) {
      test(`${state}, ${theme} ${mode}, ${size}`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await hideHint(page);
        await page.addInitScript(([t, m]) => { localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
        await page.goto("#map=DeepDesert");
        await ready(page);
        await open(page, size === "phone");
        if (SHOWS[state]) await expect(page.locator(SHOWS[state])).toBeVisible();
        await page.waitForTimeout(500); // sheets and panels slide in: contrast is read when they stand
        const scan = () => new AxeBuilder({ page }).exclude("#table");
        const { violations } = await scan().analyze();
        // The panels are a little translucent over the canvas, and axe cannot judge contrast over a canvas: it reports
        // "incomplete" and no violation. A second pass, for contrast only, has the canvas out of sight and reads the
        // panels over the page's own background. (Only contrast: other rules would see a page without its map.)
        await page.evaluate(() => { document.getElementById("table").style.visibility = "hidden"; });
        const contrast = await scan().withRules(["color-contrast"]).analyze();
        // "imgNode": a picture or canvas behind the text stopped axe from deciding.
        const undecided = contrast.incomplete.flatMap((v) => v.nodes).filter((n) => n.any.some((c) => c.data?.messageKey === "imgNode")).map((n) => n.target.join(" "));
        expect(undecided, "contrast left undecided because of what lies behind the text").toEqual([]);
        const found = [...violations, ...contrast.violations].flatMap((v) => v.nodes.map((n) => ({ rule: v.id, target: n.target.join(" "), why: n.failureSummary })));
        const here = { state, theme, mode, size };
        const known = (f) => KNOWN.some((k) => k.rule === f.rule && k.target.test(f.target) && (!k.when || k.when(here)));
        expect(found.filter((f) => !known(f))).toEqual([]);
      });
    }
  }
}

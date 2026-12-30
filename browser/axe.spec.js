// axe on the DOM panels, in each look, on a desktop and a phone. The map canvas is excluded: axe cannot read it.
//
// A violation fails the check. One that is a known defect with an open issue may be listed in KNOWN, with that
// issue; a listed one that no longer happens fails too, so the list only shrinks.

import AxeBuilder from "@axe-core/playwright";
import { test, expect, hideHint, ready } from "./fixtures.js";

const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const SIZES = [["desktop", 1440, 900], ["phone", 390, 844]];
const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);

const STATES = {
  page: async () => {},
  "look panel": async (page) => click(page, "#look-btn"),
  "map list": async (page) => click(page, "#map-btn"),
  help: async (page) => click(page, "#help-btn"),
  "search and dossier": async (page, phone) => {
    if (phone) await click(page, "[data-sheet=atlas]");
    await page.fill("#q", "Sietch");
    await page.locator("#results button").first().click();
    await expect(page.locator("#dossier")).toBeVisible();
  },
  "atlas sheet": async (page, phone) => { if (phone) await click(page, "[data-sheet=atlas]"); },
  "prescience sheet": async (page, phone) => { if (phone) await click(page, "[data-sheet=presc]"); }
};

// { rule, target, size?, issue }: `target` is the selector axe reports.
const KNOWN = [];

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
        await page.waitForTimeout(500); // sheets and panels slide in: contrast is read when they stand
        const { violations } = await new AxeBuilder({ page }).exclude("#table").analyze();
        const found = violations.flatMap((v) => v.nodes.map((n) => ({ rule: v.id, target: n.target.join(" "), why: n.failureSummary })));
        const known = (f) => KNOWN.some((k) => k.rule === f.rule && k.target === f.target && (!k.size || k.size === size));
        expect(found.filter((f) => !known(f))).toEqual([]);
      });
    }
  }
}

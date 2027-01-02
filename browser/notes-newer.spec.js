// The release notes panel of a page left open across an update (#468): it says that a newer version is there and does not show that one's notes under its own number.
// The newer version is invented; one picture of the panel in each look, on a phone and on a desktop.

import { test, expect, hideHint, ready } from "./fixtures.js";

const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];

for (const [width, height] of [[375, 812], [1440, 900]]) {
  for (const [theme, mode] of LOOKS) {
    test(`a newer version's notes are not shown: ${theme} ${mode} at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await hideHint(page);
      await page.addInitScript(([t, m]) => { localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
      await page.route("**/api/map/notes", (route) => route.fulfill({ contentType: "text/plain; charset=utf-8", headers: { "x-kynes-version": "99.0.0" }, body: "Notes of a later version." }));
      await page.goto("./");
      await ready(page);
      await page.locator("#ver").click();
      await expect(page.locator("#notes-text")).toHaveText("The map has been updated since this page was opened. Reload the page to read what is new in v99.0.0.");
      await expect(page.locator("#notes")).toHaveScreenshot(`notes-newer-${theme}-${mode}-${width}.png`, { mask: [page.locator("#notes-title")], maxDiffPixelRatio: 0.005 }); // the title's number changes with every release; the rounded corners show the moving map
    });
  }
}

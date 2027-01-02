// A picture of each look (theme and mode) at a phone, a tablet and a desktop width, with a fixed clock,
// reduced motion and a frozen world. The server of these checks is its own, started with --clock.

import { test, expect, hideHint, ready, startServer } from "./fixtures.js";

const CLOCK = "2026-01-15T12:00:05Z";
const SIZES = [["390", 390, 844], ["1024", 1024, 768], ["1440", 1440, 900]];
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];

for (const [width, w, h] of SIZES) {
  for (const [theme, mode] of LOOKS) {
    test(`${theme} ${mode} at ${width} px`, async ({ page }, testInfo) => {
      const server = await startServer(8100 + testInfo.parallelIndex, CLOCK);
      try {
        await page.setViewportSize({ width: w, height: h });
        await page.clock.setFixedTime(new Date(CLOCK));
        await hideHint(page);
        await page.addInitScript(([t, m]) => {
          Math.random = () => 0.5; // the chart's paper grain is the one random thing drawn: every dot the same
          localStorage.setItem("arrakisSurvey.skin", t);
          localStorage.setItem("arrakisSurvey.mode", m);
        }, [theme, mode]);
        await page.goto(`${server.url}#map=DeepDesert`);
        await ready(page);
        await page.waitForLoadState("load");
        await expect(page.locator("#toast")).toBeHidden({ timeout: 10_000 });
        await expect(page).toHaveScreenshot(`${theme}-${mode}-${width}.png`, {
          mask: [page.locator("#ver")], // the version number changes with every release
          maxDiffPixelRatio: 0.001,
          timeout: 15_000
        });
      } finally {
        server.stop();
      }
    });
  }
}

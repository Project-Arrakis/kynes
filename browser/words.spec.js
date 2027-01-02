// New words and colours, pictured in each look: the paused live layers after a map restart (#517), and a Prescience line under the pointer (#493).

import { test, expect, hideHint, ready, startServer, toastGone } from "./fixtures.js";

const CLOCK = "2026-01-15T12:00:05Z";
const SIZES = [["375", 375, 812], ["1440", 1440, 900]];
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];

async function open(page, [theme, mode], [w, h], url) {
  await page.setViewportSize({ width: w, height: h });
  await page.clock.setFixedTime(new Date(CLOCK));
  await hideHint(page);
  await page.addInitScript(([t, m]) => { Math.random = () => 0.5; localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
  await page.goto(`${url}#map=DeepDesert`);
  await ready(page);
}

for (const size of SIZES) {
  for (const look of LOOKS) {
    const name = `${look.join("-")}-${size[0]}`;
    test(`worms and sandstorms paused after a restart, ${name}`, async ({ page }, testInfo) => {
      const server = await startServer(8130 + testInfo.parallelIndex, CLOCK, "--restarted");
      try {
        await open(page, look, size.slice(1), server.url);
        if (size[0] === "375") await page.click("[data-sheet=atlas]");
        const live = page.locator("#layers > .grp").first();
        await expect(live.locator(".paused-note")).toHaveText("Live worms and sandstorms are paused, which usually follows a restart of this map's server. They come back by themselves, usually within 30 minutes.");
        for (const key of ["Sandworms", "Sandstorms"]) await expect(live.locator("label.sub", { hasText: key }).locator(".n")).toHaveText("paused");
        await expect(page.locator("#chart-sr")).toContainText("are paused");
        await toastGone(page);
        await live.locator(".paused-note").scrollIntoViewIfNeeded();
        await expect(live.locator(".paused-note")).toBeInViewport();
        // on a phone the whole screen, as the sheet cuts the group; on a desktop the group
        await expect(size[0] === "375" ? page : live).toHaveScreenshot(`paused-${name}.png`, { mask: [page.locator("#ver")], maxDiffPixelRatio: 0.001, timeout: 15_000 });
      } finally {
        server.stop();
      }
    });
  }
}

const lum = (rgb) => { const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
for (const look of LOOKS) {
  test(`a Prescience line under the pointer can be read, ${look.join("-")}`, async ({ page }, testInfo) => {
    const server = await startServer(8160 + testInfo.parallelIndex, CLOCK);
    try {
      await open(page, look, [1440, 900], server.url);
      const line = page.locator("#presc-list li.go").first();
      await line.hover();
      // the colour of the words against the card under them (a translucent panel over the chart: the card's solid colour stands for it)
      const [ink, card] = await line.evaluate((el) => {
        const read = (c) => { const x = document.createElement("canvas").getContext("2d"); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        return [read(getComputedStyle(el.querySelector(".pname")).color), read(getComputedStyle(document.body).getPropertyValue("--solid").trim())];
      });
      const [hi, lo] = [lum(ink), lum(card)].sort((a, b) => b - a);
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
      await expect(line).toHaveScreenshot(`presc-hover-${look.join("-")}.png`, { maxDiffPixelRatio: 0.001, timeout: 15_000 });
    } finally {
      server.stop();
    }
  });
}

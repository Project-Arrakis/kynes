// A picture of each look (theme and mode) at a phone, a tablet and a desktop width, with a fixed clock,
// reduced motion and a frozen world. The server of these checks is its own, started with --clock.

import { spawn } from "node:child_process";
import { test, expect, hideHint, ready } from "./fixtures.js";

const CLOCK = "2026-01-15T12:00:05Z";
const SIZES = [["390", 390, 844], ["1024", 1024, 768], ["1440", 1440, 900]];
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];

async function startServer(port) {
  const child = spawn(process.execPath, ["browser/server.js", "--port", String(port), "--clock", CLOCK], { stdio: "ignore", cwd: new URL("..", import.meta.url) }); // from the root
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) throw new Error(`the screenshot server ended with ${child.exitCode}`);
    try { if ((await fetch(`${url}healthz`)).ok) return { url, stop: () => child.kill() }; } catch { /* not listening yet */ }
    await new Promise((done) => setTimeout(done, 100));
  }
  child.kill();
  throw new Error("the screenshot server did not answer");
}

for (const [width, w, h] of SIZES) {
  for (const [theme, mode] of LOOKS) {
    test(`${theme} ${mode} at ${width} px`, async ({ page }, testInfo) => {
      const server = await startServer(8100 + testInfo.parallelIndex);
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

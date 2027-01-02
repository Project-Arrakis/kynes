// Controls whose hover colour was under 4.5:1 in the light looks (#532), pictured under the pointer.

import { test, expect, hideHint, ready, toastGone } from "./fixtures.js";
import { withRegister } from "./register.js";

const ORIGIN = "http://127.0.0.1:8081";
const LOOKS = [["survey", "light"], ["thumper", "light"]];

async function look(page, [theme, mode]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await hideHint(page);
  await page.addInitScript(([t, m]) => { Math.random = () => 0.5; localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
}
const pictured = async (locator, name) => {
  await locator.hover();
  await expect(locator).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.002 });
};

for (const pair of LOOKS) {
  const name = pair.join("-");
  test(`the controls under the pointer, ${name}`, async ({ page }) => {
    await look(page, pair);
    await page.route("**/api/map/config", async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, json: { ...(await r.json()), homeUrl: "https://example.com/" } }); });
    await page.goto("/#map=HaggaBasin");
    await ready(page);
    await toastGone(page);
    await pictured(page.locator("#home"), `hover-home-${name}`);
    await pictured(page.locator("#zoom-in"), `hover-zoom-${name}`);
    await page.fill("#q", "sietch");
    await pictured(page.locator("#q-clear"), `hover-search-clear-${name}`);
    await page.locator("#results button").first().click();
    await pictured(page.locator("#dossier .close"), `hover-card-close-${name}`);
  });

  test(`the close button of the sub-fief panel under the pointer, ${name}`, async ({ page }) => {
    await look(page, pair);
    const service = await withRegister(page, { origin: ORIGIN, sietch: "Sietch Tabr" });
    await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
    await ready(page);
    await toastGone(page);
    await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
    await pictured(page.getByRole("button", { name: "Close my sub-fiefs" }), `hover-fiefs-close-${name}`);
  });
}

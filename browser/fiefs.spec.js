// Members' sub-fiefs (#449) in the real page: an invented list (scripts/fake-fiefs.js) from KYNES_FIEFS_DIR.

import { test, expect, hideHint, ready } from "./fixtures.js";

const ORIGIN = "http://127.0.0.1:8083"; // the fourth server of playwright.config.js
const open = async (page, extra = "") => {
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6${extra}`);
  await ready(page);
};
// Where the marker at the middle of the view is: the middle of the part of the chart no panel covers, found by asking the page's own pick through the pointer.
async function hoverMarker(page) {
  const { width, height } = page.viewportSize();
  for (let x = width / 2; x < width - 60; x += 14) for (const y of [height / 2, height / 2 + 14, height / 2 - 14]) {
    await page.mouse.move(x, y);
    if (await page.locator("#tip.tip-fief").isVisible()) return { x, y };
  }
  throw new Error("no sub-fief under the pointer");
}

test("pointing shows the picture, the name and the member; a click opens the card; the link holds no name", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await open(page);
  const at = await hoverMarker(page);
  const tip = page.locator("#tip");
  await expect(tip).toContainText("Sandstone Hold");
  await expect(tip).toContainText("example-one");
  await expect.poll(() => tip.locator("img").evaluate((i) => i.naturalWidth)).toBe(320);
  await page.mouse.click(at.x, at.y);
  const card = page.locator("#dossier");
  await expect(card.locator("h3")).toHaveText("Sandstone Hold");
  await expect(card).toContainText("example-one");
  await expect.poll(() => card.locator("img").evaluate((i) => i.naturalWidth)).toBe(320);
  await expect(tip).toBeHidden();
  await card.getByRole("button", { name: "Copy link" }).click(); // the page writes its link then
  await expect.poll(() => page.url()).toContain("sel=m%3A1");
  expect(page.url()).not.toContain("Sandstone");
  expect(errors).toEqual([]);
});

test("the search finds a member; markup in a name is only text", async ({ page }) => {
  await open(page);
  await page.fill("#q", "example-two");
  await expect(page.locator("#results")).toContainText("<b>Windtrap</b> & Sons");
  await expect(page.locator("#results b")).toHaveCount(0);
  await page.locator("#results button", { hasText: "Windtrap" }).click();
  await expect(page.locator("#dossier h3")).toHaveText("<b>Windtrap</b> & Sons");
  await expect(page.locator("#dossier img")).toHaveCount(0); // it has no picture
});

test("a link opens the card, and an entry that is taken away closes it", async ({ page }) => {
  await page.clock.install();
  await open(page, "&sel=m%3A1");
  await expect(page.locator("#dossier h3")).toHaveText("Sandstone Hold");
  await page.route("**/api/map/fiefs", (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await page.clock.fastForward(301_000);
  await expect(page.locator("#dossier")).toBeHidden();
});

test("on a phone the card shows the picture", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, reducedMotion: "reduce", extraHTTPHeaders: { "x-test-visitor": "198.18.77.77" } });
  const page = await context.newPage();
  await open(page, "&sel=m%3A1");
  await expect(page.locator("#dossier h3")).toHaveText("Sandstone Hold");
  await expect.poll(() => page.locator("#dossier img").evaluate((i) => i.naturalWidth)).toBe(320);
  await context.close();
});

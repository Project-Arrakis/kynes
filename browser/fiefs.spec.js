// Members' sub-fiefs (#449) in the real page: an invented list (scripts/fake-fiefs.js) from KYNES_FIEFS_DIR.

import { readFileSync } from "node:fs";
import { test, expect, hideHint, ready } from "./fixtures.js";

const V2 = readFileSync(new URL("../test/fixtures/fiefs-v2.json", import.meta.url), "utf8"); // an invented list of version 2 (#475)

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
  const [name, member] = await Promise.all([tip.locator("b").boundingBox(), tip.locator(".muted").boundingBox()]);
  expect(member.y).toBeGreaterThanOrEqual(name.y + name.height - 1); // the member's name stands under the base's, not behind it
  await page.mouse.click(at.x, at.y);
  const card = page.locator("#dossier");
  await expect(card.locator("h3")).toHaveText("Sandstone Hold");
  await expect(card).toContainText("example-one");
  await expect(card.locator("dt", { hasText: "Member" })).toHaveCount(1);
  await expect(card.locator("dt", { hasText: "Character" })).toHaveCount(0); // the list names none: no empty row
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

// Version 2 (#475): the same page and service, with the list of test/fixtures/fiefs-v2.json in place of the folder's.
test("version 2: the card and the search show the character, and each map shows its own sub-fiefs", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/map/fiefs", (route) => route.fulfill({ status: 200, contentType: "application/json", body: V2 }));
  await open(page);
  const at = await hoverMarker(page);
  const tip = page.locator("#tip");
  await expect(tip).toContainText("Example Hold");
  await expect(tip).toContainText("Example Pilot (example-one)");
  await page.mouse.click(at.x, at.y);
  const card = page.locator("#dossier");
  await expect(card.locator("dt", { hasText: "Character" }).locator("xpath=following-sibling::dd[1]")).toHaveText("Example Pilot");
  await expect(card.locator("dt", { hasText: "Member" }).locator("xpath=following-sibling::dd[1]")).toHaveText("example-one");
  await expect.poll(() => card.locator("img").evaluate((i) => i.naturalWidth)).toBe(320);

  const results = page.locator("#results");
  await page.fill("#q", "example pilot");
  await expect(results.locator("button")).toHaveCount(1);
  await expect(results).toContainText("Sub-fief of Example Pilot (example-one)");
  await page.fill("#q", "cellar"); // on a sietch that is not the one shown
  await expect(results).toContainText("Nothing matches");
  await page.fill("#q", "smith"); // on the Polar Sink
  await expect(results).toContainText("Nothing matches");

  await page.goto("about:blank"); // another map in the link is another load of the page
  await page.goto(`${ORIGIN}/#map=PolarCap&sel=m%3A12`);
  await ready(page);
  await expect(card.locator("h3")).toHaveText("<b>Example</b> Ice Hold");
  await expect(card.locator("dd", { hasText: "Smith" })).toHaveText("<i>Example</i> Smith");
  await expect(card.locator("h3 b, dd i")).toHaveCount(0); // markup in a name is only text
  await page.fill("#q", "example pilot"); // on the Hagga Basin
  await expect(results).toContainText("Nothing matches");
  expect(errors).toEqual([]);
});

test("version 2: the longest names, with no space in them, stay inside the cards on a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const long = { v: 2, fiefs: [{ id: "1", map: "HaggaBasin", name: "W".repeat(64), member: "M".repeat(64), character: "Q".repeat(64), x: -95000, y: -70000 }, { id: "2", map: "HaggaBasin", name: "Example Hold", x: -94000, y: -70000 }] };
  await page.route("**/api/map/fiefs", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(long) }));
  await open(page, "&sel=m%3A1");
  const card = page.locator("#dossier");
  await expect(card.locator("h3")).toHaveText("W".repeat(64));
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  const close = await card.getByRole("button", { name: "Close dossier" }).boundingBox();
  expect(close.x + close.width).toBeLessThanOrEqual(320);

  await page.goto("about:blank"); // the card of the one beside it, which lists the long name as the nearest destination
  await open(page, "&sel=m%3A2");
  await expect(card.locator("h3")).toHaveText("Example Hold");
  const near = card.locator("li button", { hasText: "W".repeat(64) });
  await expect(near).toHaveCount(1);
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await near.locator(".muted").evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(2); // the distance is on one line
});

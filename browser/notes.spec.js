// The release notes panel (#465): opened from the version chip and from Help, by keyboard and by pointer, in each look; the unread dot; text only;
// a site's own addresses; storage that cannot be used.

import { readFileSync } from "node:fs";
import { test, expect, hideHint, ready } from "./fixtures.js";

const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const NOTES = readFileSync(new URL(`../docs/discord/${VERSION}.md`, import.meta.url), "utf8").replace(/\r\n/g, "\n").trim();
const RELEASE = `https://github.com/Project-Arrakis/kynes/releases/tag/v${VERSION}`;

async function open(page, look) {
  // the release page itself is never asked for: the checks reach nothing outside this machine
  await page.context().route("https://github.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>release</title>" }));
  await hideHint(page);
  if (look) await page.addInitScript(([t, m]) => { localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, look);
  await page.goto("#map=DeepDesert");
  await ready(page);
}

for (const [theme, mode] of LOOKS) {
  test(`the chip, the dot and the panel, ${theme} ${mode}`, async ({ page }) => {
    await open(page, [theme, mode]);
    const chip = page.locator("#ver");
    const panel = page.locator("#notes");
    await expect(chip).toHaveAccessibleName(new RegExp(`^v${VERSION.replaceAll(".", "\\.")}\\s*new release notes$`));
    await expect(page.locator("#ver-dot")).toBeVisible();
    await expect(chip).toHaveCSS("text-decoration-line", "underline");

    await page.locator("#look-btn").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(chip).toBeFocused();
    await expect(chip).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await expect(page.locator("#notes-title")).toHaveText(`Kynes v${VERSION}`);
    await expect.poll(() => page.locator("#notes-text").textContent()).toBe(NOTES);
    await expect(page.locator("#ver-dot")).toBeHidden();
    await page.keyboard.press("?"); // the map's keys are quiet while the panel is open
    await expect(page.locator("#help")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(chip).toBeFocused();

    await chip.click();
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(panel).toBeHidden();

    await page.reload();
    await ready(page);
    await expect(chip).toBeVisible();
    await expect(page.locator("#ver-dot")).toBeHidden(); // remembered in this browser
  });
}

test("the full release notes open in a new tab and leave the map where it was", async ({ page }) => {
  await open(page);
  await page.click("#ver");
  const link = page.getByRole("link", { name: "Full release notes" });
  await expect(link).toHaveAttribute("href", RELEASE);
  await page.evaluate(() => { window.stillHere = true; });
  const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
  await expect(tab).toHaveURL(RELEASE);
  expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ""]);
  await tab.close();
  expect(await page.evaluate(() => window.stillHere)).toBe(true);
});

test("the narrowest phones have no chip: Help opens the panel, which fits and closes back to the map", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await open(page);
  await expect(page.locator("#ver")).toBeHidden();
  await page.click("#help-btn");
  await page.locator("#help-ver button").click();
  await expect(page.locator("#help")).toBeHidden();
  const panel = page.locator("#notes");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 480).toBe(true);
  await expect(panel.getByRole("button", { name: "Close", exact: true })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator("#help")).toBeHidden();
  await expect(page.locator("#help-btn")).toBeFocused(); // back to what opened Help, not lost with the dialog that closed
});

test("the notes are text, never markup; a version with none says so", async ({ page }) => {
  await page.route("**/api/map/notes", (route) => route.fulfill({ contentType: "text/plain; charset=utf-8", body: "<img src=x alt=never> & <b>bold</b>" }));
  await open(page);
  await page.click("#ver");
  await expect(page.locator("#notes-text")).toHaveText("<img src=x alt=never> & <b>bold</b>");
  await expect(page.locator("#notes-text *")).toHaveCount(0);

  await page.unroute("**/api/map/notes");
  await page.route("**/api/map/notes", (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "No notes" }));
  await page.reload();
  await ready(page);
  await page.click("#ver");
  await expect(page.locator("#notes-text")).toHaveText(`There are no notes for Kynes v${VERSION} here.`);
});

test("a page that names its own notes on the chip shows those, under the map's own content policy", async ({ page }) => {
  await page.route((url) => url.pathname === "/", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('id="ver"', 'id="ver" data-notes="/releases/notes.txt" data-notes-full="/releases/"');
    await route.fulfill({ response, body });
  });
  await page.route("**/releases/notes.txt", (route) => route.fulfill({ contentType: "text/plain; charset=utf-8", body: "The site's own notes." }));
  await open(page);
  await page.click("#ver");
  await expect(page.locator("#notes-text")).toHaveText("The site's own notes.");
  await expect(page.getByRole("link", { name: "Full release notes" })).toHaveJSProperty("pathname", "/releases/");
});

test("storage that cannot be used: the dot shows, the panel opens and clears it", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  await page.goto("#map=DeepDesert");
  await ready(page);
  await expect(page.locator("#ver-dot")).toBeVisible();
  if (await page.locator("#hint").isVisible()) await page.click("#hint-ok");
  await page.click("#ver");
  await expect.poll(() => page.locator("#notes-text").textContent()).toBe(NOTES);
  await expect(page.locator("#ver-dot")).toBeHidden();
  expect(errors).toEqual([]);
});

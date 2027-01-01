// A config refused at the start (#471): the page waits, asks again and opens by itself.

import { test, expect, ready } from "./fixtures.js";

test("a page refused once at the start opens by itself", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/map/config", (route) => {
    asked += 1;
    return asked === 1 ? route.fulfill({ status: 429, json: { error: "slow down" } }) : route.continue();
  });
  await page.goto("#map=DeepDesert");
  await expect(page.locator("#status")).toHaveText("The map can't be loaded right now. Trying again.");
  await ready(page);
  expect(asked).toBe(2);
});

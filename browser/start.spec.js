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

const FAILED = "The map can't be loaded. Reload the page in a few minutes.";

// The page's pauses of two seconds and more pass at once, so the last message is reached in the test's time.
const shortPauses = (page) => page.addInitScript(() => {
  const real = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...rest) => real(fn, ms >= 2000 ? 20 : ms, ...rest);
});

// What the config route gives, try after try, and how often it was asked.
async function refuse(page, answer) {
  const seen = { asked: 0 };
  await shortPauses(page);
  await page.route("**/api/map/config", (route) => { seen.asked += 1; return answer(route); });
  await page.goto("#map=DeepDesert");
  await expect(page.locator("#status")).toHaveText(FAILED);
  return seen;
}

test("a lasting refusal ends with what to do, after the last try", async ({ page }) => {
  const seen = await refuse(page, (route) => route.fulfill({ status: 503, json: { error: "away" } }));
  expect(seen.asked).toBe(6);
});

test("a request that fails is tried again", async ({ page }) => {
  const seen = await refuse(page, (route) => route.abort());
  expect(seen.asked).toBe(6);
});

test("an answer that cannot be read ends at once", async ({ page }) => {
  const seen = await refuse(page, (route) => route.fulfill({ status: 200, contentType: "application/json", body: "not JSON" }));
  expect(seen.asked).toBe(1);
});

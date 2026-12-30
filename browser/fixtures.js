// What every browser check shares: an invented visitor per page, and a page that is known to be ready.

import { test as base, expect } from "@playwright/test";

let visitors = 0;

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    await asVisitor(page, testInfo);
    await use(page);
  }
});
export { expect };

// An address from the documentation and benchmarking range 198.18.0.0/15, a new one for each page.
export async function asVisitor(page, testInfo) {
  visitors += 1;
  const address = `198.18.${testInfo.parallelIndex % 256}.${visitors % 256}`;
  await page.setExtraHTTPHeaders({ "x-test-visitor": address });
}

// The first-visit card stays away unless a check asks for it: it would lie over the map.
export const hideHint = (page) => page.addInitScript(() => { try { localStorage.setItem("arrakisSurvey.hint", "1"); } catch { /* blocked */ } });

// Ready: the page has its places, the live stream is connected and the fonts are in.
export async function ready(page) {
  await expect(page.locator("#status")).toHaveText(/^Live ·/, { timeout: 15_000 });
  await expect(page.locator("#map-loading")).toBeHidden({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

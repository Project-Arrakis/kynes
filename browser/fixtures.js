// What every browser check shares: an invented visitor per page, and a page that is known to be ready.

import { randomInt } from "node:crypto";
import { test as base, expect } from "@playwright/test";

export const test = base.extend({
  page: async ({ page }, use) => {
    await asVisitor(page);
    await use(page);
  }
});
export { expect };

// An address from the benchmarking range 198.18.0.0/15, a new one for each page. Random, not counted: a counter
// starts again when a worker is restarted after a failure, and the address it then reuses has spent its budget.
export async function asVisitor(page) {
  const address = `198.${randomInt(18, 20)}.${randomInt(256)}.${randomInt(256)}`;
  await page.setExtraHTTPHeaders({ "x-test-visitor": address });
}

// A passing message (2.8 s) lies over the page's lower edge: a check that presses or pictures what is under it waits.
export const toastGone = (page) => expect(page.locator("#toast")).toBeHidden({ timeout: 10_000 });

// The first-visit card stays away unless a check asks for it: it would lie over the map.
export const hideHint = (page) => page.addInitScript(() => { try { localStorage.setItem("arrakisSurvey.hint", "1"); } catch { /* blocked */ } });

// Ready: the page has its places, the live stream is connected and the fonts are in.
export async function ready(page) {
  await expect(page.locator("#status")).toHaveText(/^Live ·/, { timeout: 15_000 });
  await expect(page.locator("#map-loading")).toBeHidden({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

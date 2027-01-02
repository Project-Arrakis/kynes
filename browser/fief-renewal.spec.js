// The site around the map hands it a new sign-in token while it is open, after the # of the frame's address (#501). Browsers decide what that does to a page, so this
// file also runs in Firefox and WebKit (playwright.config.js). Three invented sites: the one around the map, the map, and a hostile one. Every request to them is
// answered here; the map's own are passed on to a server that is running for the other checks. Every name is invented.

import { test, expect, hideHint } from "./fixtures.js";
import { marked, withRegister } from "./register.js";

const SERVER = "http://127.0.0.1:8083"; // the fourth server of playwright.config.js
const MAP = "http://map.example.test";
const PORTAL = "http://portal.example.test";
const HOSTILE = "http://hostile.example.test";
const SHORT = 30 * 60_000; // a session with less than 35 minutes left: each token is used
const html = (body) => ({ contentType: "text/html", body: `<!doctype html><title>Example</title>${body}` });

async function sites(page, { lasts, portal = "" } = {}) {
  const context = page.context(); // the hostile page opens a window of its own
  const service = await withRegister(context, { origin: MAP, lasts });
  service.add("two", { id: "r1", map: "HaggaBasin", name: "Example Tower", character: "Example Trader", x: -95000, y: -70000 });
  let loads = 0; // how often the map itself was loaded
  await context.route(`${MAP}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/fief-register/")) return route.fallback();
    if (url.pathname === "/api/map/stream") return route.abort(); // a stream that does not end cannot be passed on
    const response = await route.fetch({ url: `${SERVER}${url.pathname}${url.search}` });
    if (url.pathname !== "/") return route.fulfill({ response });
    loads += 1;
    const headers = { ...response.headers(), "content-security-policy": response.headers()["content-security-policy"].replace(/frame-ancestors [^;]+/, `frame-ancestors ${PORTAL}`) };
    delete headers["x-frame-options"];
    return route.fulfill({ response, headers, body: marked(await response.text()) });
  });
  await context.route(`${PORTAL}/**`, (route) => route.fulfill(html(`<iframe id="map" style="width:1000px;height:640px"></iframe>${portal}`)));
  await hideHint(context);
  return { service, loads: () => loads, sessions: () => service.calls.filter((c) => c.route === "session").length };
}
// What the site around the map does, at the first load and every time after it.
const hand = (page, token, address = `${MAP}/`) => page.evaluate(([to, t]) => { document.getElementById("map").contentWindow.location.replace(`${to}#fief-token=${t}`); }, [address, token]);
const mapOf = (page) => page.frames().find((f) => f.url().startsWith(MAP));
async function openMap(page, service) {
  await page.goto(`${PORTAL}/`);
  const entries = await page.evaluate(() => history.length);
  await hand(page, service.token());
  await expect.poll(() => mapOf(page)?.url() ?? "", { timeout: 20_000 }).toContain("&x="); // the map is up, has signed in and has written its own link
  await expect(mapOf(page).locator("#layers")).toContainText("Member sub-fiefs");
  return { map: mapOf(page), entries };
}
async function type(map) {
  await map.locator("#q").fill("example");
  await expect(map.locator("#results button")).toHaveCount(1);
  await map.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  const panel = map.getByRole("region", { name: "My sub-fiefs" });
  await panel.getByRole("button", { name: "Add a sub-fief" }).click();
  await panel.getByRole("button", { name: "Next" }).click();
  await panel.getByLabel("Base name").fill("Example Hold");
  return panel.getByLabel("Base name");
}

for (const [what, lasts, used] of [["is used when the session is nearly over", SHORT, true], ["is dropped while the session has time left", undefined, false]]) {
  test(`a new token ${what}: no reload, no new history entry, and the view and what is typed stay`, async ({ page }) => {
    const { service, loads, sessions } = await sites(page, { lasts });
    const { map, entries } = await openMap(page, service);
    const name = await type(map);
    await expect.poll(() => map.url()).toContain("q=example"); // its own link is written, and nothing more is on its way
    const link = map.url();
    await map.evaluate(() => { window.mark = "the same page"; window.seen = []; addEventListener("hashchange", () => seen.push(location.href)); });
    for (let i = 1; i <= 3; i++) {
      await hand(page, service.token());
      await expect.poll(() => map.evaluate(() => window.seen.length)).toBe(i);
      if (used) await expect.poll(sessions).toBe(1 + i);
    }
    expect(await map.evaluate(() => window.seen.join())).not.toContain("fief-token"); // taken out before anything that listens after the page's own script
    await expect.poll(() => map.url()).toBe(link);
    expect(await map.evaluate(() => window.mark)).toBe("the same page");
    expect(loads()).toBe(1);
    expect(sessions()).toBe(used ? 4 : 1);
    expect([await page.evaluate(() => history.length), await map.evaluate(() => history.length)]).toEqual([entries, entries]);
    await expect(name).toHaveValue("Example Hold");
    await expect(name).toBeFocused();
    await expect(map.locator("#results button")).toHaveCount(1);
    await page.context().unrouteAll({ behavior: "ignoreErrors" });
  });
}

test("the session has ended: the next token brings the sub-fiefs back, and the page is not loaded anew", async ({ page }) => {
  const { service, loads } = await sites(page);
  const { map } = await openMap(page, service);
  await map.locator("#q").fill("example");
  await expect(map.locator("#results button")).toHaveCount(1);
  service.endSessions();
  await map.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(map.locator("#layers")).toContainText("Your session has ended");
  await expect(map.locator("#results button")).toHaveCount(0);
  await hand(page, service.token());
  await expect(map.locator("#results button")).toHaveCount(1);
  expect(loads()).toBe(1);
  await page.context().unrouteAll({ behavior: "ignoreErrors" });
});

test("the address does not match exactly: the page is loaded anew, signs in all the same, and no token stays", async ({ page }) => {
  const { service, loads, sessions } = await sites(page);
  const { entries } = await openMap(page, service);
  await hand(page, service.token(), `${MAP}/?from=portal`);
  await expect.poll(loads).toBe(2);
  await expect.poll(sessions).toBe(2);
  await expect.poll(() => mapOf(page)?.url() ?? "").toContain("&x=");
  expect(mapOf(page).url()).not.toContain("fief-token");
  await mapOf(page).locator("#q").fill("example");
  await expect(mapOf(page).locator("#results button")).toHaveCount(1);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await page.context().unrouteAll({ behavior: "ignoreErrors" });
});

// What a page of another site tries on the map's window: a token of another member, which would sign the reader in as somebody else.
const attack = ([target, token, address]) => {
  const map = target === "opener" ? window.portal.frames[0] : parent.frames[0];
  const said = [];
  for (const go of [(to) => map.location.replace(to), (to) => { map.location.href = to; }, (to) => { map.location.hash = new URL(to).hash; }, (to) => { map.location = to; }]) {
    try { go(`${address}#fief-token=${token}`); said.push("not refused"); } catch (e) { said.push(e.name); }
  }
  return said;
};
async function refused(page, from, target, { map, service, sessions, loads }) {
  await expect.poll(sessions).toBe(1); // the page's own sign-in
  const before = [map.url(), sessions(), loads()];
  const said = await from.evaluate(attack, [target, service.token("two"), `${MAP}/`]);
  test.info().annotations.push({ type: "what the browser says", description: said.join(", ") });
  await page.waitForTimeout(1500); // there is nothing to wait for: nothing may come
  expect([map.url(), sessions(), loads()]).toEqual(before);
  expect(said).toEqual(["SecurityError", "SecurityError", "SecurityError", "SecurityError"]);
  await map.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(map.getByRole("region", { name: "My sub-fiefs" })).toContainText("Signed in as example-one");
}
test("a hostile page that opened the site around the map cannot hand the map a token", async ({ page }) => {
  const all = await sites(page, { lasts: SHORT }); // a token that came through would be used at once
  await page.context().route(`${HOSTILE}/**`, (route) => route.fulfill(html("<button onclick=\"window.portal = window.open('http://portal.example.test/')\">Open</button>")));
  await page.goto(`${HOSTILE}/`);
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open" }).click();
  const portal = await opened;
  await portal.waitForLoadState();
  await hand(portal, all.service.token());
  await expect.poll(() => mapOf(portal)?.url() ?? "", { timeout: 20_000 }).toContain("&x=");
  await refused(portal, page, "opener", { ...all, map: mapOf(portal) });
  await page.context().unrouteAll({ behavior: "ignoreErrors" });
});
test("a hostile frame beside the map cannot hand it a token", async ({ page }) => {
  const all = await sites(page, { lasts: SHORT, portal: `<iframe src="${HOSTILE}/" style="width:200px;height:60px"></iframe>` });
  await page.context().route(`${HOSTILE}/**`, (route) => route.fulfill(html("An example")));
  const { map } = await openMap(page, all.service);
  await refused(page, page.frames().find((f) => f.url().startsWith(HOSTILE)), "sibling", { ...all, map });
  await page.context().unrouteAll({ behavior: "ignoreErrors" });
});

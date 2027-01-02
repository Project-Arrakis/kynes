// Only signed-in members see the sub-fiefs of a register (#501): a visitor who is signed out, a blocked member, a page that stays open past the session, and a page
// that is handed the token of somebody else. The service is the stand-in in memory (register.js); every member, character and base is invented.

import AxeBuilder from "@axe-core/playwright";
import { test, expect, hideHint, ready } from "./fixtures.js";
import { withRegister } from "./register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const ORIGIN = "http://127.0.0.1:8083"; // the fourth server of playwright.config.js: it has an open list of its own, which a page with a register must never ask
const PICTURE = `${"a".repeat(32)}.webp`;
const OPEN_AGAIN = "Make sure you're signed in on the website this map belongs to, then open the map again.";
const NOTES = {
  out: "To see members' sub-fiefs, sign in on the website this map belongs to.",
  ended: `Your session has ended, so members' sub-fiefs are hidden. ${OPEN_AGAIN}`,
  blocked: "You can't see members' sub-fiefs. If you think this is a mistake, contact an admin.",
  down: "Members' sub-fiefs can't be loaded right now."
};
const MINUTE = 60_000; // the clock jumps (fastForward): to run through an hour draws every frame of it, and a slow machine needs longer than a check may take

// In the page: `unread` is how many calls to the register it has not read the answer of.
function countUnread() {
  const own = window.fetch;
  window.unread = 0;
  window.fetch = async (...call) => {
    if (!String(call[0]).includes("/api/fief-register/")) return own(...call);
    const read = () => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); window.unread--; }; port2.postMessage(0); }; // after all that the answer sets off at once
    window.unread++;
    let answer;
    try { answer = await own(...call); } catch (error) { read(); throw error; }
    for (const how of ["text", "blob"]) { const as = answer[how].bind(answer); answer[how] = () => as().finally(read); } // the page reads each answer in one of these two ways
    return answer;
  };
}
const answered = (page) => expect.poll(() => page.evaluate(() => window.unread)).toBe(0);
// The clock jumps only when every answer has been read, however slow the machine is (#519). The page gives up a call after twenty seconds of its own clock, so an answer
// that is on its way would never come; and a wait the service asks for begins when its answer is read.
async function later(page, ms) {
  await answered(page);
  await page.clock.fastForward(ms);
}
// `asked`: the path of every request of the page, with how it signed in.
async function open(page, { signed = true, hash = "#map=HaggaBasin&x=-95000&y=-70000&z=6", clock = false, prepare = () => {}, ...options } = {}) {
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  if (clock) {
    await page.clock.install();
    await page.addInitScript(countUnread);
  }
  const service = await withRegister(page, { origin: ORIGIN, ...options });
  service.add("two", { id: "r1", map: "HaggaBasin", name: "Example Tower", character: "Example Trader", x: -95000, y: -70000, picture: PICTURE });
  service.add("one", { id: "r2", map: "HaggaBasin", name: "Example Camp", character: "Example Pilot", x: -60000, y: -50000, picture: PICTURE });
  prepare(service);
  await hideHint(page);
  await page.goto(`${ORIGIN}/${hash}${signed ? `&fief-token=${service.token()}` : ""}`);
  await ready(page);
  return { service, asked, routes: () => service.calls.map((c) => c.route) };
}
const row = (page) => page.locator("#layers .grp", { hasText: "Member sub-fiefs" });
const panel = (page) => page.getByRole("region", { name: "My sub-fiefs" });
// The site around the map hands it another token, as it does every half hour.
const hand = (page, token) => page.evaluate((t) => { location.replace(`#fief-token=${t}`); }, token);
const lookAgain = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const shown = async (page) => { await page.fill("#q", "example"); await expect(page.locator("#results button")).toHaveCount(2); };
async function openCard(page) {
  await shown(page);
  await page.locator("#results button", { hasText: "Example Tower" }).click();
  await expect(page.locator("#dossier h3")).toHaveText("Example Tower");
  await expect.poll(() => page.locator("#dossier img").evaluate((i) => i.naturalWidth)).toBe(320);
}
// Nothing of any member is left: not on the page, not in what is hidden, not in the address.
async function nothingLeft(page) {
  await expect.poll(() => page.evaluate(() => /Example (Tower|Camp|Trader|Pilot)|example-(one|two)/.test(document.documentElement.outerHTML))).toBe(false);
  await expect(page.locator("img[data-member]")).toHaveCount(0);
  await expect(page.locator("#results button")).toHaveCount(0);
  await expect(page.locator("#dossier")).toBeHidden();
  await expect.poll(() => page.url()).not.toContain("sel=");
}

test("signed in: the list and the pictures come through the register alone, each picture when its card opens, and the session is in no address", async ({ page }) => {
  const { service, asked, routes } = await open(page);
  await shown(page);
  expect(routes()).toEqual(["session", "list"]);
  await openCard(page);
  expect(routes()).toEqual(["session", "list", "picture"]);
  await page.locator("#dossier").getByRole("button", { name: "Close" }).click();
  await page.locator("#results button", { hasText: "Example Tower" }).click();
  await expect.poll(() => page.locator("#dossier img").evaluate((i) => i.naturalWidth)).toBe(320);
  expect(routes()).toEqual(["session", "list", "picture"]); // it was kept
  expect(asked.filter((url) => url.includes("/api/map/fiefs"))).toEqual([]);
  const session = service.calls.at(-1).headers.authorization.replace("Bearer ", "");
  expect(session.length).toBeGreaterThan(20);
  expect(asked.join()).not.toContain(session);
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.documentElement.outerHTML]))).not.toContain(session);
});

test("a visitor who is signed out sees no sub-fief, and the layer says what to do", async ({ page }) => {
  const { routes, asked } = await open(page, { signed: false, hash: "#map=HaggaBasin&x=-95000&y=-70000&z=6&sel=m%3Ar1" });
  await expect(row(page)).toContainText(NOTES.out);
  await expect(row(page)).toContainText("not shown");
  await page.fill("#q", "example");
  await nothingLeft(page);
  await lookAgain(page);
  expect(routes()).toEqual([]);
  expect(asked.filter((url) => /api\/(map\/fiefs|fief-register)/.test(url))).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).include("#layers").analyze();
  expect(violations).toEqual([]);
});

test("a blocked member: everything goes within seventy seconds, and the layer says why", async ({ page }) => {
  const { service } = await open(page, { clock: true });
  await openCard(page);
  service.block("one");
  await later(page, 70_000);
  await expect(row(page)).toContainText(NOTES.blocked);
  await nothingLeft(page);
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("You can't add sub-fiefs");
  service.unblock("one");
  await later(page, 70_000);
  await expect(row(page)).toContainText(NOTES.ended);
  await hand(page, service.token());
  await shown(page);
});

test("blocked before the page is opened: nothing is ever shown", async ({ page }) => {
  const { routes } = await open(page, { prepare: (s) => s.block("one") });
  await expect(row(page)).toContainText(NOTES.blocked);
  await nothingLeft(page);
  expect(routes()).not.toContain("picture");
});

test("a page that stays open past the session: everything goes when the two hours are over, and the next token brings it back", async ({ page }) => {
  const { service, routes } = await open(page, { clock: true });
  await openCard(page);
  await later(page, 119 * MINUTE);
  await expect(page.locator("#dossier h3")).toHaveText("Example Tower");
  await later(page, MINUTE);
  await expect(row(page)).toContainText(NOTES.ended);
  await nothingLeft(page);
  const asked = routes().length;
  await later(page, 10 * MINUTE);
  expect(routes().length).toBe(asked);
  await hand(page, service.token());
  await shown(page);
});

test("the service cannot be reached: what is shown stays, but not past the end of the session", async ({ page }) => {
  const { service } = await open(page, { clock: true });
  await openCard(page);
  service.fail("list", "page", 1000);
  await later(page, 118 * MINUTE);
  await expect(page.locator("#dossier h3")).toHaveText("Example Tower");
  await later(page, 2 * MINUTE);
  await expect(row(page)).toContainText(NOTES.ended);
  await nothingLeft(page);
});

test("a picture that is refused for too many requests comes by itself, and not before the time that was asked for", async ({ page }) => {
  const { service, routes } = await open(page, { clock: true });
  service.fail("picture", { error: "too-many", retryAfter: 20 });
  await shown(page);
  const refused = page.waitForResponse((r) => r.status() === 429);
  await page.locator("#results button", { hasText: "Example Tower" }).click();
  await refused;
  await later(page, 19_000);
  expect(routes()).not.toContain("picture");
  await later(page, 6_100); // 20 seconds, and up to five more by chance
  await expect.poll(() => page.locator("#dossier img").evaluate((i) => i.naturalWidth)).toBe(320);
});

test("too many requests, said by something before the service for ten minutes: the picture keeps its place, and comes when that is over", async ({ page }) => {
  await open(page, { clock: true });
  let over = false;
  await page.route("**/api/fief-register/picture/*", (route) => (over ? route.fallback() : route.fulfill({ status: 429, json: { success: false } })));
  await shown(page);
  const refused = async (go) => { const told = page.waitForResponse((r) => r.status() === 429); await go(); await told; await answered(page); };
  await refused(() => page.locator("#results button", { hasText: "Example Tower" }).click());
  const picture = page.locator("#dossier img");
  for (let i = 0; i < 9; i++) await refused(() => later(page, 65_100));
  await expect(picture).toHaveCount(1);
  over = true;
  await later(page, 65_100);
  await expect.poll(() => picture.evaluate((i) => i.naturalWidth)).toBe(320);
});

test("one picture is refused for too many requests: no other one is asked for before that time either", async ({ page }) => {
  const { service, routes } = await open(page, { clock: true, prepare: (s) => s.change("r2", { picture: `${"b".repeat(32)}.webp` }) });
  service.fail("picture", { error: "too-many", retryAfter: 20 });
  await shown(page);
  const refused = page.waitForResponse((r) => r.status() === 429);
  await page.locator("#results button", { hasText: "Example Tower" }).click();
  await refused;
  await page.locator("#results button", { hasText: "Example Camp" }).click();
  await expect(page.locator("#dossier h3")).toHaveText("Example Camp");
  await later(page, 19_000);
  await page.waitForTimeout(300);
  expect(routes()).not.toContain("picture");
  await later(page, 6_100); // 20 seconds, and up to five more by chance
  await expect.poll(() => page.locator("#dossier img").evaluate((i) => i.naturalWidth)).toBe(320);
});

test("the list is refused with a page that gives no reason: everything goes at once, also in the open panel, and it comes back by itself", async ({ page }) => {
  const { service } = await open(page, { clock: true });
  await openCard(page);
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(panel(page)).toContainText("Example Camp");
  service.fail("list", { status: 403, body: "<html><body>Forbidden</body></html>" });
  await later(page, 70_000);
  await expect(row(page)).toContainText(NOTES.down);
  await nothingLeft(page);
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Your sub-fiefs can't be shown");
  await expect(panel(page)).toContainText("Your sub-fiefs can't be loaded right now. Try again in a few minutes.");
  await later(page, 10_100); // five seconds, and up to five more by chance
  await expect(page.locator("#results button")).toHaveCount(2);
  await expect(panel(page)).toContainText("Signed in as example-one");
  await expect(panel(page)).toContainText("Example Camp");
});

// #503: the list is allowed, and something else is refused for as long as it is asked for. Every refusal takes all sub-fiefs off the page, so the page asks for the same
// thing again only when the member does.
// `refuses(what)`: from now on it is refused, until the function it gives back is called.
async function refuses(page, what) {
  let on = true;
  await page.route(`**/api/fief-register/${what}`, (route) => (on ? route.fulfill({ status: 403, contentType: "text/html", body: "<html><body>Forbidden</body></html>" }) : route.fallback()));
  return () => { on = false; };
}
const count = (asked, what) => asked.filter((url) => url.includes(`/api/fief-register/${what}`)).length;
// The sub-fiefs are back, and then three minutes, list after list: they are not gone for a moment, as every change of the results is looked at.
async function stays(page) {
  await expect(page.locator("#results button")).toHaveCount(2);
  const seen = await page.evaluateHandle(() => {
    const results = document.getElementById("results"); const count = () => results.querySelectorAll("button").length;
    const all = [count()];
    new MutationObserver(() => all.push(count())).observe(results, { childList: true, subtree: true });
    return all;
  });
  for (let i = 0; i < 3; i++) {
    const list = page.waitForResponse((r) => r.url().endsWith("/api/fief-register/list"));
    await later(page, 70_000);
    await list;
    await page.waitForTimeout(400); // what the list sets off has been asked for by then
  }
  await answered(page);
  expect([...new Set(await seen.jsonValue())]).toEqual([2]);
}
for (const [whose, how] of [["the service", { error: "too-many", retryAfter: 10 }], ["something before it", { status: 429, body: { success: false } }]]) {
  test(`the member's own list is refused for too many requests by ${whose}: the open panel reads it again after each good list, and leaves the keyboard where it is`, async ({ page }) => {
    const { service, asked } = await open(page, { clock: true });
    await shown(page);
    service.fail("mine", how, 2);
    await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
    await expect(panel(page)).toContainText("Too many requests from your network right now.");
    await page.locator("#q").focus();
    await later(page, 70_100);
    await expect.poll(() => count(asked, "mine")).toBe(2);
    await answered(page); // it is refused once more
    await expect(panel(page)).toContainText("Too many requests from your network right now.");
    await later(page, 70_100);
    await expect(panel(page)).toContainText("Example Camp");
    expect(count(asked, "mine")).toBe(3);
    await expect(page.locator("#q")).toBeFocused();
    await expect(page.locator("#results button")).toHaveCount(2);
  });
}
test("the member's own list is refused again and again: everybody's sub-fiefs come back and stay, and Try again asks once more", async ({ page }) => {
  const { asked } = await open(page, { clock: true });
  await shown(page);
  const allow = await refuses(page, "mine");
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  const title = panel(page).getByRole("heading", { level: 3 });
  await expect(title).toHaveText("Your sub-fiefs can't be shown");
  await nothingLeft(page);
  await later(page, 10_100);
  await expect(page.locator("#results button")).toHaveCount(2);
  await stays(page);
  expect(count(asked, "mine")).toBe(1);
  await expect(title).toHaveText("Your sub-fiefs can't be shown");
  const again = panel(page).getByRole("button", { name: "Try again" });
  await again.click();
  await expect.poll(() => count(asked, "mine")).toBe(2);
  await expect(title).toHaveText("Your sub-fiefs can't be shown");
  allow();
  await again.click();
  await expect(panel(page)).toContainText("Example Camp");
});
// Ten sub-fiefs of the member with a picture each: nine of them on the other map, so the search has the same two as ever.
const many = (service) => { for (let i = 1; i < 10; i++) service.add("one", { id: `p${i}`, map: "PolarCap", name: `Example Hold ${i}`, character: "Example Pilot", x: 1, y: 2, picture: `${String(i).repeat(32)}.webp` }); };
test("every picture is refused again and again: the sub-fiefs come back and stay, and a picture is asked for again when the member opens the panel or a card", async ({ page }) => {
  const { asked } = await open(page, { clock: true, prepare: many });
  await shown(page);
  const allow = await refuses(page, "picture/*");
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(row(page)).toContainText(NOTES.down);
  await nothingLeft(page);
  await later(page, 10_100);
  await expect(page.locator("#results button")).toHaveCount(2);
  await expect(panel(page)).toContainText("Example Camp");
  await stays(page);
  await expect(panel(page)).toContainText("Example Hold 9");
  const first = count(asked, "picture");
  expect(first).toBeLessThanOrEqual(3); // those that were asked for together
  await panel(page).getByRole("button", { name: "Close my sub-fiefs" }).click();
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect.poll(() => count(asked, "picture")).toBeGreaterThan(first);
  await nothingLeft(page);
  await later(page, 21_000); // the second time it waits longer
  await expect(page.locator("#results button")).toHaveCount(2);
  await panel(page).getByRole("button", { name: "Close my sub-fiefs" }).click();
  const second = count(asked, "picture");
  await page.locator("#results button", { hasText: "Example Tower" }).click(); // a card asks for its own one, once
  await expect.poll(() => count(asked, "picture")).toBe(second + 1);
  await nothingLeft(page);
  await later(page, 36_000);
  await stays(page);
  expect(count(asked, "picture")).toBe(second + 1);
  allow();
  await openCard(page);
  expect(count(asked, "picture")).toBe(second + 2);
});
test("pictures are refused, and then somebody signs in: they are asked for anew, and when they are still refused the sub-fiefs go once and no more", async ({ page }) => {
  const { service, asked } = await open(page, { clock: true, lasts: 30 * MINUTE, prepare: many }); // less than 35 minutes: each token is used
  await shown(page);
  const allow = await refuses(page, "picture/*");
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await nothingLeft(page);
  await later(page, 10_100);
  await stays(page);
  const first = count(asked, "picture");
  await hand(page, service.token("two"));
  await expect.poll(() => count(asked, "picture")).toBe(first + 1); // they have one sub-fief
  await nothingLeft(page);
  await later(page, 21_000);
  await expect(panel(page)).toContainText("Signed in as example-two");
  await stays(page);
  expect(count(asked, "picture")).toBe(first + 1);
  allow();
  await hand(page, service.token("one"));
  await expect(panel(page)).toContainText("Signed in as example-one");
  await expect.poll(() => panel(page).locator("img").evaluateAll((all) => all.filter((i) => i.naturalWidth === 320).length)).toBeGreaterThan(2);
});

// #503: what takes the members' sub-fiefs off the page goes on when one part of it fails. The fault is put in from outside, as no way is known to get one.
const FAULTS = {
  "the search results": { look: openCard, put: () => { document.getElementById("results").replaceChildren = () => { throw new Error("example fault"); }; } },
  "the pictures": {
    look: async (page) => { await shown(page); await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click(); await expect(panel(page)).toContainText("Example Camp"); },
    put: () => { const all = document.querySelectorAll; document.querySelectorAll = (what) => { if (what.startsWith("img[")) throw new Error("example fault"); return all.call(document, what); }; }
  },
  "the pin": {
    before: (page) => page.route("**/pointPicker.js*", async (route) => { // nothing outside can reach the pin, so its file is changed on its way
      const answer = await route.fetch();
      const text = await answer.text();
      expect(text).toContain("    stop() {");
      await route.fulfill({ response: answer, body: text.replace("    stop() {", "    stop() { if (window.faulty) throw new Error(\"example fault\");") });
    }),
    look: async (page) => { await shown(page); await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click(); await expect(panel(page)).toContainText("Example Camp"); },
    put: () => { window.faulty = true; }
  }
};
for (const [what, { before = () => {}, look, put }] of Object.entries(FAULTS)) {
  test(`the session ends, and taking ${what} off the page fails: the rest goes all the same, and the error is in the console`, async ({ page }) => {
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await before(page);
    const { service } = await open(page);
    await look(page);
    await page.evaluate(put);
    service.endSessions();
    await lookAgain(page);
    await expect(page.locator("#dossier")).toBeHidden();
    await expect.poll(() => page.evaluate(() => /Example (Tower|Camp)|example-(one|two)/.test([...document.querySelectorAll("#dossier, .fiefs, #tip, #toast, #results")].map((e) => e.outerHTML).join()))).toBe(false);
    await expect(page.locator("img[data-member]")).toHaveCount(0);
    await expect(row(page)).toContainText(NOTES.ended);
    await expect.poll(() => errors.join()).toContain("example fault");
  });
}

for (const back of ["focus", "pageshow"]) {
  test(`the page is looked at again (${back}): a session that ended meanwhile is noticed at once, and a wait is not cut short`, async ({ page }) => {
    const { service, routes } = await open(page, { clock: true });
    const look = () => page.evaluate((name) => window.dispatchEvent(new Event(name)), back);
    await shown(page);
    await later(page, 6_000);
    const busy = page.waitForResponse((r) => r.status() === 503);
    service.fail("list", { error: "busy", retryAfter: 30 });
    await look();
    await busy;
    await later(page, 10_000);
    const asked = routes().length;
    await look();
    await page.waitForTimeout(300);
    expect(routes().length).toBe(asked);
    await later(page, 26_000); // 30 seconds, and up to five more by chance
    await expect.poll(() => routes().length).toBe(asked + 1);
    service.endSessions();
    await later(page, 6_000);
    await look();
    await expect(row(page)).toContainText(NOTES.ended);
    await nothingLeft(page);
  });
}

test("a picture on its way when the session ends is not shown", async ({ page }) => {
  const { service } = await open(page, { slow: { picture: 1500 } });
  await shown(page);
  await page.locator("#results button", { hasText: "Example Tower" }).click();
  await expect.poll(() => page.locator("#dossier img").count()).toBe(1);
  service.endSessions();
  await lookAgain(page);
  await expect(row(page)).toContainText(NOTES.ended);
  await page.waitForTimeout(2000); // longer than the picture takes
  await nothingLeft(page);
});

for (const [who, name, what] of [["one", "Example Hold", "the same member gets it back"], ["two", null, "it is gone for another member"]]) {
  test(`the session ends while a name is typed: the sub-fiefs go, and ${what}`, async ({ page }) => {
    const { service } = await open(page);
    await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
    await panel(page).getByRole("button", { name: "Add a sub-fief" }).click();
    await panel(page).getByRole("button", { name: "Next" }).click();
    await panel(page).getByLabel("Base name").fill("Example Hold");
    service.endSessions();
    await lookAgain(page);
    await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("You're signed out");
    await hand(page, service.token(who));
    if (name) await expect(panel(page).getByLabel("Base name")).toHaveValue(name);
    else {
      await expect(panel(page)).toContainText("Signed in as example-two");
      await expect(panel(page).getByLabel("Base name")).toHaveCount(0);
      expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain("Example Hold");
    }
  });
}

test("another member's token while the first one's session still runs: everything of the first goes, and then the page is the second one's", async ({ page }) => {
  const { service, routes } = await open(page, { lasts: 30 * MINUTE }); // less than 35 minutes: each token is used
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(panel(page)).toContainText("Signed in as example-one");
  await expect(panel(page)).toContainText("Example Camp");
  await hand(page, service.token("two"));
  await expect(panel(page)).toContainText("Signed in as example-two");
  await expect(panel(page)).toContainText("You're now signed in as a different member.");
  await expect(panel(page)).toContainText("Example Tower");
  await expect(panel(page)).not.toContainText("Example Camp");
  await expect.poll(() => routes().filter((r) => r === "session").length).toBe(2);
  await shown(page);
  expect(errors).toEqual([]);
});

test("another member's token while the first one's session has time left is dropped like any other: the site has to take the frame away", async ({ page }) => {
  const { service, routes } = await open(page);
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect(panel(page)).toContainText("Signed in as example-one");
  await hand(page, service.token("two"));
  await expect.poll(() => page.url()).not.toContain("fief-token");
  await page.waitForTimeout(500);
  await expect(panel(page)).toContainText("Signed in as example-one");
  expect(routes().filter((r) => r === "session")).toHaveLength(1);
});

for (const [what, how] of [["whose answer was lost", "lost"], ["that was refused", { error: "busy", retryAfter: 30 }]]) {
  test(`closed after a removal ${what}, and another member signs in: the panel tells them nothing of it`, async ({ page }) => {
    const { service } = await open(page, { lasts: 30 * MINUTE, slow: { relinquish: 400 } });
    await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
    await panel(page).getByRole("button", { name: "Remove Example Camp" }).click();
    service.fail("relinquish", how);
    await panel(page).getByRole("button", { name: "Remove", exact: true }).click();
    await panel(page).getByRole("button", { name: "Close my sub-fiefs" }).click();
    await expect(page.locator("#toast")).toContainText("Example Camp");
    await hand(page, service.token("two"));
    await expect.poll(() => service.calls.filter((c) => c.route === "session").length).toBe(2);
    await expect(page.locator("#toast")).not.toContainText("Example Camp");
    await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
    await expect(panel(page)).toContainText("Signed in as example-two");
    await expect(panel(page)).toContainText("Example Tower");
    await expect(panel(page)).not.toContainText("Example Camp");
  });
}
test("another member signs in while a claim of the first is being saved and the panel is closed: no line names it, and nothing of the first is left in the panel", async ({ page }) => {
  const { service } = await open(page, { lasts: 30 * MINUTE, slow: { claim: 1500 } });
  await page.evaluate(() => { window.said = []; new MutationObserver(() => said.push(document.getElementById("toast").textContent)).observe(document.getElementById("toast"), { childList: true, characterData: true, subtree: true }); });
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await panel(page).getByRole("button", { name: "Add a sub-fief" }).click();
  await panel(page).getByRole("button", { name: "Next" }).click();
  await panel(page).getByLabel("Base name").fill("Example Hold");
  await panel(page).locator('input[type="file"]').setInputFiles({ name: "example.webp", mimeType: "image/webp", buffer: FAKE_PICTURE });
  await expect(panel(page).getByText("This is how other members will see it.")).toBeAttached();
  await panel(page).getByRole("button", { name: "Next" }).click();
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Show where your base is");
  await page.locator("#table").focus();
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await panel(page).getByRole("button", { name: "Next" }).click();
  await panel(page).getByRole("button", { name: "Confirm" }).click();
  await panel(page).getByRole("button", { name: "Close my sub-fiefs" }).click();
  await hand(page, service.token("two"));
  await expect.poll(() => service.calls.filter((c) => c.route === "session").length).toBe(2);
  await page.waitForTimeout(2000); // longer than the claim takes
  expect(await page.evaluate(() => window.said.join())).not.toContain("Example Hold");
  expect(await page.evaluate(() => document.querySelector(".fiefs").outerHTML)).not.toMatch(/Example (Hold|Pilot|Camp)|example-one/);
});

test("a page without the mark is as it was: the open list, its picture by its address, and nothing of a register", async ({ page }) => {
  const asked = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6&sel=m%3A1`);
  await ready(page);
  await expect(page.locator("#dossier h3")).toHaveText("Sandstone Hold");
  await expect(page.locator("#dossier img")).toHaveAttribute("src", /\/api\/map\/fiefs\/[0-9a-f]{32}\.webp$/);
  await expect(page.locator("img[data-member]")).toHaveCount(0);
  expect(asked).toContain("/api/map/fiefs");
  expect(asked.filter((path) => /fief-register|fief(Register|Feed|Pictures|Panel)|pointPicker/.test(path))).toEqual([]);
});

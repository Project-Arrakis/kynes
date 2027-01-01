// "Pictures to check" (#509): the member who may approve looks at the pictures that wait, one at a time, and says yes or no. The service behind it is a stand-in in
// memory (register.js); every member, character and base is invented.

import AxeBuilder from "@axe-core/playwright";
import { asVisitor, test, expect, hideHint, ready, toastGone } from "./fixtures.js";
import { withRegister } from "./register.js";

const ORIGIN = "http://127.0.0.1:8081";
const SIETCH = "Sietch Tabr";
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const named = (c) => `${c.repeat(32)}.webp`;
const MINUTE = 60_000;
const CAMP = { map: "HaggaBasin", sietch: SIETCH, character: "Example Trader", x: 60000, y: 40000 };
const FOUR = [["a", "Example Tower", 3 * 24 * 60], ["b", "Example Hold", 26 * 60], ["c", "Example Night Post", 47], ["d", "Example Ice House", 2]];
// `n` pictures of another member wait, the oldest first; the member who is signed in may approve them.
const wait = (n) => (service) => {
  for (const [c, name, minutes] of FOUR.slice(0, n)) service.add("two", { ...CAMP, id: `w${c}`, name, waiting: named(c), since: Date.now() - minutes * MINUTE });
};
async function open(page, { prepare = wait(3), approvers = ["one"], clock = false, ...options } = {}) {
  if (clock) await page.clock.install();
  const service = await withRegister(page, { origin: ORIGIN, sietch: SIETCH, approval: true, approvers, ...options });
  prepare(service);
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin-1&fief-token=${service.token("one")}`);
  await ready(page);
  await toastGone(page);
  return service;
}
const panel = (page) => page.getByRole("region", { name: "My sub-fiefs" });
const button = (page, name) => panel(page).getByRole("button", { name, exact: true });
const press = (page, name) => button(page, name).click();
const title = (page) => panel(page).getByRole("heading", { level: 3 });
const opener = (page) => page.getByRole("button", { name: page.viewportSize().width <= 900 ? /^Sub-fiefs/ : /^My sub-fiefs/ });
const entry = (page) => panel(page).getByRole("button", { name: /^Pictures to check/ });
const said = (page) => panel(page).locator(".fiefs-trouble");
const calls = (service, route) => service.calls.filter((c) => c.route === route).length;
const decisions = (service) => service.calls.filter((c) => c.route === "decide").map((c) => JSON.parse(Buffer.from(c.body).toString()));
async function toCheck(page) {
  await opener(page).click();
  await entry(page).click();
}
// The picture of this sub-fief is up, and can be approved.
async function up(page, name) {
  await expect(title(page)).toHaveText(`Picture of ${name}`);
  await expect(panel(page).getByRole("img", { name: `Picture of ${name}`, exact: true })).toBeVisible();
  await expect(button(page, "Approve")).not.toHaveAttribute("aria-disabled", "true");
}

test("only who may approve has the entry and the mark, and with nothing to check the entry says so", async ({ page, browser }) => {
  await open(page, { approvers: ["two"] });
  await expect(opener(page)).toHaveAccessibleName(/^(My sub-fiefs|Sub-fiefs)$/);
  await opener(page).click();
  await expect(title(page)).toHaveText("You have no sub-fiefs yet");
  await expect(entry(page)).toHaveCount(0);
  const other = await (await browser.newContext()).newPage();
  await asVisitor(other);
  await open(other, { prepare: () => {} });
  await expect(opener(other)).toHaveAccessibleName("My sub-fiefs");
  await opener(other).click();
  await expect(entry(other)).toHaveText("Pictures to checkNothing to check right now");
  await entry(other).click();
  await expect(title(other)).toHaveText("No pictures to check");
  await other.context().close();
});

test("one at a time, the oldest first: who, where and how long, and after each decision the next one with the number that is left", async ({ page }) => {
  const service = await open(page);
  await expect(opener(page)).toHaveAccessibleName("My sub-fiefs, 3 pictures to check");
  await opener(page).click();
  await expect(entry(page)).toHaveText("Pictures to check3");
  expect(calls(service, "waiting"), "not before the part is opened").toBe(0);
  await entry(page).click();
  await up(page, "Example Tower");
  await expect(panel(page).locator(".fiefs-facts")).toHaveText("Example Trader (example-two) Hagga Basin · Waiting for 3 days");
  await expect(panel(page).locator(".fiefs-tally")).toHaveText("3 pictures to check");
  await press(page, "Approve");
  await up(page, "Example Hold");
  await expect(title(page), "the keyboard is at the next one").toBeFocused();
  await expect(title(page), "and who, where, how long and how many are left is read out with it").toHaveAccessibleDescription("Example Trader (example-two) Hagga Basin · Waiting for 26 hours 2 pictures to check Last one: approved");
  await press(page, "Approve");
  await up(page, "Example Night Post");
  await expect(panel(page).locator(".fiefs-tally")).toHaveText("1 picture to checkLast one: approved");
  await press(page, "Approve");
  await expect(title(page)).toHaveText("No pictures to check");
  expect(decisions(service)).toEqual(["a", "b", "c"].map((c) => ({ picture: named(c), approve: true })));
  expect(calls(service, "waiting"), "when it is opened, and after each decision").toBe(4);
  expect(service.list().fiefs.map((f) => f.picture).sort()).toEqual(["a", "b", "c"].map(named));
  await press(page, "Done");
  await expect(entry(page)).toContainText("Nothing to check right now");
  await press(page, "Close my sub-fiefs");
  await expect(opener(page)).toHaveAccessibleName("My sub-fiefs");
});

test("Approve waits for the very picture: not while it is on its way", async ({ page }) => {
  const slow = { picture: 1500 };
  const service = await open(page, { slow });
  await toCheck(page);
  await expect(title(page)).toHaveText("Picture of Example Tower");
  await expect(panel(page).getByText("Loading the picture…")).toBeVisible();
  await expect(button(page, "Approve")).toHaveAttribute("aria-disabled", "true");
  await button(page, "Approve").click({ force: true });
  expect(decisions(service)).toEqual([]);
  await up(page, "Example Tower");
});

test("Don't approve asks once more on the same button, and a double click is one press; Approve stays where it is", async ({ page }) => {
  const service = await open(page);
  await toCheck(page);
  await up(page, "Example Tower");
  const before = await button(page, "Approve").boundingBox();
  await button(page, "Don't approve").dblclick();
  await expect(said(page)).toHaveText("This deletes the picture for good. To confirm, press Delete picture.");
  expect(decisions(service)).toEqual([]);
  const after = await button(page, "Approve").boundingBox();
  expect([after.x, after.width, after.height]).toEqual([before.x, before.width, before.height]);
  await press(page, "Back"); // out of the question, not out of the part
  await expect(said(page)).toHaveText("");
  await expect(button(page, "Don't approve")).toBeFocused();
  await press(page, "Don't approve");
  await page.waitForTimeout(600);
  await press(page, "Delete picture");
  await up(page, "Example Hold");
  await expect(panel(page).locator(".fiefs-tally")).toHaveText("2 pictures to checkLast one: not approved");
  expect(decisions(service)).toEqual([{ picture: named("a"), approve: false }]);
});

test("a picture whose file is lost: it can't be approved, it can be skipped or deleted, and the page does not go round in a circle", async ({ page }) => {
  const service = await open(page, { prepare: (s) => { wait(2)(s); s.loseFile(named("a")); } });
  await toCheck(page);
  await expect(title(page)).toHaveText("Picture of Example Tower");
  await expect(panel(page).getByRole("alert").getByText("This picture can't be loaded.")).toBeVisible();
  await expect(button(page, "Approve")).toHaveAttribute("aria-disabled", "true");
  await press(page, "Try again");
  await expect(panel(page).getByText("This picture can't be loaded.")).toBeVisible();
  await press(page, "Skip for now");
  await up(page, "Example Hold");
  await press(page, "Approve");
  await expect(title(page), "only the skipped one is left").toHaveText("Picture of Example Tower");
  await expect(panel(page).getByText("This picture can't be loaded.")).toBeVisible();
  await expect(button(page, "Skip for now"), "there is no other one").toHaveCount(0);
  const asked = calls(service, "waiting");
  await page.waitForTimeout(800);
  expect(calls(service, "waiting"), "nothing is asked for by itself").toBe(asked);
  await press(page, "Don't approve");
  await page.waitForTimeout(600);
  await press(page, "Delete picture");
  await expect(title(page)).toHaveText("No pictures to check");
  expect(decisions(service)).toEqual([{ picture: named("b"), approve: true }, { picture: named("a"), approve: false }]);
});

test("the file is lost while the picture is on the screen: it still waits, so the page does not say that it is gone", async ({ page }) => {
  const service = await open(page, { prepare: wait(2) });
  await toCheck(page);
  await up(page, "Example Tower");
  service.loseFile(named("a"));
  await press(page, "Approve");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("This picture couldn't be approved.");
  await expect(title(page)).toHaveText("Picture of Example Tower");
  await expect(panel(page).getByText("This picture can't be loaded.")).toBeVisible();
  expect(decisions(service)).toHaveLength(1);
  await press(page, "Skip for now");
  await up(page, "Example Hold");
});

test("decided or changed somewhere else: one sentence that is true of all of it, and the next one", async ({ page }) => {
  const service = await open(page);
  await toCheck(page);
  await up(page, "Example Tower");
  service.decide("wa", true); // as by the same member in another tab
  await press(page, "Approve");
  await up(page, "Example Hold");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("The picture of Example Tower isn't waiting for approval any more.");
  service.remove("wb");
  await press(page, "Approve");
  await up(page, "Example Night Post");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("The picture of Example Hold isn't waiting for approval any more.");
});

test("who may not approve any more: the part goes away, and nothing else does", async ({ page }) => {
  const service = await open(page, { prepare: (s) => { wait(2)(s); s.add("one", { ...CAMP, id: "m1", name: "Example Camp", x: 1000, picture: named("e") }); } });
  await toCheck(page);
  await up(page, "Example Tower");
  service.approvers.delete("one");
  const own = calls(service, "mine");
  await press(page, "Approve");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("You can't approve pictures any more.");
  await expect(title(page)).toHaveText("1 of 30 sub-fiefs");
  await expect(entry(page)).toHaveCount(0);
  await expect.poll(() => calls(service, "mine")).toBe(own + 1);
  await expect(panel(page).locator("li")).toHaveCount(1);
  await press(page, "Close my sub-fiefs");
  await expect(opener(page)).toHaveAccessibleName("My sub-fiefs");
});

test("the answer to a decision is lost: the page asks what came of it before another one can be sent", async ({ page }) => {
  const service = await open(page);
  await toCheck(page);
  await up(page, "Example Tower");
  service.fail("decide", "lost");
  await press(page, "Approve");
  await expect(said(page)).toContainText("Your decision may already be saved, so check before you decide again.");
  for (const name of ["Approve", "Don't approve"]) await expect(button(page, name)).toHaveCount(0);
  await press(page, "Check");
  await up(page, "Example Hold");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("The picture of Example Tower isn't waiting for approval any more.");
  expect(decisions(service)).toHaveLength(1);
  service.fail("decide", "offline"); // and one that never reached the service
  await press(page, "Approve");
  await press(page, "Check");
  await up(page, "Example Hold");
  await expect(panel(page).locator(".fiefs-note")).toHaveText("This picture is still waiting for approval.");
  expect(decisions(service)).toHaveLength(1);
});

test("a decision that is refused for now can be pressed again, and a list that can't be read can be asked for again", async ({ page }) => {
  const service = await open(page);
  service.fail("waiting", { error: "storage" });
  await toCheck(page);
  await expect(said(page)).toHaveText("The pictures to check can't be loaded right now. Try again in a few minutes.");
  await press(page, "Try again");
  await up(page, "Example Tower");
  service.fail("decide", { error: "too-many", retryAfter: 120 });
  await press(page, "Approve");
  await expect(said(page)).toHaveText("Too many requests right now. Try again in 2 minutes.");
  await expect(button(page, "Approve")).not.toHaveAttribute("aria-disabled", "true");
  await press(page, "Approve");
  await up(page, "Example Hold");
  expect(decisions(service)).toEqual([{ picture: named("a"), approve: true }]);
});

test("the panel is closed while a decision is saved: a line says what came of it, and the mark follows", async ({ page }) => {
  const slow = { decide: 700 };
  const service = await open(page, { slow });
  await toCheck(page);
  await up(page, "Example Tower");
  await press(page, "Approve");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("The picture of Example Tower was approved.");
  await expect(opener(page)).toHaveAccessibleName("My sub-fiefs, 2 pictures to check");
  expect(decisions(service)).toHaveLength(1);
  await opener(page).click();
  await expect(title(page)).toHaveText("You have no sub-fiefs yet");
});

test("the session ends in the middle: nothing of anybody stays on the screen", async ({ page }) => {
  const service = await open(page);
  await toCheck(page);
  await up(page, "Example Tower");
  service.block("one");
  await press(page, "Approve");
  await expect(title(page)).toHaveText("You can't add sub-fiefs");
  await expect(panel(page).getByRole("img")).toHaveCount(0);
  await expect(panel(page).getByText(/Example Tower|example-two/)).toHaveCount(0);
  await expect(page.locator(".fiefs-mark")).toHaveCount(0);
});

test("nothing is asked for on a timer", async ({ page }) => {
  const service = await open(page, { clock: true });
  await toCheck(page);
  await expect(panel(page).getByRole("img")).toBeVisible();
  await expect.poll(() => calls(service, "picture"), "the next one is fetched ahead").toBe(2);
  await page.waitForTimeout(150);
  const [waiting, pictures] = [calls(service, "waiting"), calls(service, "picture")];
  for (let i = 0; i < 3; i++) { await page.clock.fastForward(75_000); await page.waitForTimeout(150); }
  expect([calls(service, "waiting"), calls(service, "picture")]).toEqual([waiting, pictures]);
});

for (const [skin, mode] of LOOKS) {
  for (const [w, h] of [[320, 568], [375, 812], [1440, 900]]) {
    test(`${skin} ${mode}, ${w} by ${h}: the picture is whole, everything fits, and axe finds nothing`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, reducedMotion: "reduce" });
      const page = await context.newPage();
      await asVisitor(page);
      await page.addInitScript(([s, m]) => { localStorage.setItem("arrakisSurvey.skin", s); localStorage.setItem("arrakisSurvey.mode", m); }, [skin, mode]);
      await open(page, { prepare: (s) => { wait(2)(s); s.loseFile(named("b")); } });
      const sound = async (screen) => {
        expect(await panel(page).locator(".fiefs-body").evaluate((b) => b.scrollWidth - b.clientWidth), screen).toBeLessThanOrEqual(1);
        for (const b of await panel(page).locator(".fiefs-foot .btn").all()) {
          expect(await b.evaluate((e) => e.scrollWidth - e.clientWidth), screen).toBeLessThanOrEqual(1);
          expect((await b.boundingBox()).height, screen).toBeGreaterThanOrEqual(44);
        }
        await page.evaluate(() => { document.querySelector("#table").style.visibility = "hidden"; }); // axe cannot judge the contrast over a canvas
        const { violations } = await new AxeBuilder({ page }).include(".fiefs").analyze();
        await page.evaluate(() => { document.querySelector("#table").style.visibility = ""; });
        expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}: ${n.failureSummary}`)), screen).toEqual([]);
      };
      await opener(page).click();
      await expect(entry(page)).toBeVisible();
      await sound("list");
      await entry(page).click();
      await up(page, "Example Tower");
      const img = panel(page).getByRole("img");
      await img.scrollIntoViewIfNeeded();
      const [a, b] = [await img.boundingBox(), await panel(page).locator(".fiefs-body").boundingBox()];
      expect([a.width >= Math.min(w, 300) * 0.85, a.height <= b.height], "large, and never higher than what shows it").toEqual([true, true]);
      await sound("picture");
      await press(page, "Don't approve");
      await sound("question");
      await press(page, "Approve");
      await expect(panel(page).getByText("This picture can't be loaded.")).toBeVisible();
      await sound("lost");
      await context.close();
    });
  }
}

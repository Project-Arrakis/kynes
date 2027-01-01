// A member's picture waits for approval (#509), the owner's side: the panel says so before and after it is saved, shows the member what became of it, and the map
// shows them what everybody else sees. The service behind it is a stand-in in memory (register.js); every member, character and base is invented.

import AxeBuilder from "@axe-core/playwright";
import { asVisitor, test, expect, hideHint, ready, toastGone } from "./fixtures.js";
import { withRegister } from "./register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const ORIGIN = "http://127.0.0.1:8081";
const SIETCH = "Sietch Tabr"; // the second one of its Hagga Basin, and the one that is shown
const FILE = { name: "example.webp", mimeType: "image/webp", buffer: FAKE_PICTURE };
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const named = (c) => `${c.repeat(32)}.webp`;
const CAMP = { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Example Camp", character: "Example Pilot", x: -120000, y: 60000 };
const camp = (more) => (service) => service.add("one", { ...CAMP, ...more });
const three = (service) => {
  camp({ waiting: named("a") })(service);
  service.add("one", { ...CAMP, id: "a2", name: "Example Tower", x: 60000, y: 40000, picture: named("b") });
  service.add("one", { ...CAMP, id: "a3", name: "Example Hold", x: -60000, y: -90000, refused: true });
};

// `who`: the member who is signed in.
async function open(page, { prepare = () => {}, who = "one", approval = true, clock = false, ...options } = {}) {
  if (clock) await page.clock.install();
  const service = await withRegister(page, { origin: ORIGIN, sietch: SIETCH, approval, ...options });
  prepare(service);
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin-1&fief-token=${service.token(who)}`);
  await ready(page);
  await toastGone(page);
  return service;
}
const panel = (page) => page.getByRole("region", { name: "My sub-fiefs" });
const press = (page, name) => panel(page).getByRole("button", { name, exact: true }).click();
const heading = (page, name) => expect(panel(page).getByRole("heading", { level: 3 })).toHaveText(name);
const narrow = (page) => page.viewportSize().width <= 900;
const openPanel = (page) => page.getByRole("button", { name: narrow(page) ? "Sub-fiefs" : "My sub-fiefs", exact: true }).click();
const text = (page, words) => expect(panel(page).getByText(words, { exact: true })).toBeVisible();
const choose = async (page, hint = "When it's approved, other members will see it like this.") => {
  await panel(page).locator('input[type="file"]').setInputFiles(FILE);
  await expect(panel(page).getByText(hint)).toBeAttached();
};
const row = (page, name) => panel(page).locator("li", { hasText: name });
const state = (page, name) => row(page, name).locator(".fiefs-state");
const loaded = (image) => expect.poll(() => image.evaluate((i) => i.naturalWidth).catch(() => 0)).toBe(320); // and not the empty one that holds its place
const said = (page) => panel(page).getByRole("alert").filter({ hasText: /\S/ });
async function toPreview(page, hint) {
  await openPanel(page);
  await press(page, "Add a sub-fief");
  await press(page, "Next");
  await panel(page).getByLabel("Base name").fill("Example Camp");
  await choose(page, hint);
  await press(page, "Next");
  await heading(page, "Show where your base is");
  const { width, height } = page.viewportSize();
  const box = await panel(page).boundingBox();
  await page.mouse.click(...(box.x > width * 0.3 ? [(narrow(page) ? box.x : 364 + box.x) / 2, height * 0.45] : [width / 2 + 10, box.y * 0.7]).map(Math.round));
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
}
async function toReplace(page, name = "Replace picture of Example Camp") {
  await openPanel(page);
  await press(page, name);
  await choose(page);
}
async function saveAnother(page) {
  await press(page, "Replace picture of Example Camp");
  await choose(page);
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
}
// The card of the map, by way of the search.
async function mapCard(page, name = "Example Camp") {
  await page.fill("#q", name);
  await page.locator("#results button", { hasText: name }).click();
  await expect(page.locator("#dossier h3")).toHaveText(name);
  return page.locator("#dossier img[data-member]");
}

test("before it is saved: the picture is seen when it's approved, and the sub-fief at once", async ({ page }) => {
  await open(page);
  await toPreview(page);
  await text(page, "Every signed-in member will see this: your base, your character and Discord name, and the place. They will see your picture when it's approved.");
  await text(page, "Nothing is published until you confirm.");
});

test("saved: the sub-fief is on the map without its picture, and only the panel shows the one that waits", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  await press(page, "Confirm");
  await heading(page, "Your sub-fief is on the map");
  await expect(panel(page).locator(".fiefs-state")).toHaveText("Picture waiting for approval. Other members will see it when it's approved.");
  await text(page, "Other members will see your sub-fief in about a minute.");
  await loaded(panel(page).locator(".fief-card img"));
  const [fief] = service.list().fiefs;
  expect(Object.keys(fief)).not.toContain("picture");
  expect(Object.keys(fief)).not.toContain("waiting");
  await press(page, "Done");
  await expect(state(page, "Example Camp")).toHaveText("Picture waiting for approval. Other members will see it when it's approved.");
  await loaded(row(page, "Example Camp").locator("img"));
  await expect(row(page, "Example Camp").getByRole("button", { name: "Replace picture of Example Camp", exact: true })).toBeVisible();
  await press(page, "Close my sub-fiefs");
  await expect(await mapCard(page)).toHaveCount(0);
});

test("saved with the panel closed: the line says that the picture waits", async ({ page }) => {
  await open(page, { slow: { claim: 1500, replace: 1500 } });
  await toPreview(page);
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("Example Camp was saved. Its picture is waiting for approval.");
  await toastGone(page);
  await toReplace(page);
  await press(page, "Save");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("The new picture of Example Camp was saved. It's waiting for approval.");
});

test("the list after the page was loaded: one that waits, one approved and one not approved", async ({ page }) => {
  await open(page, { prepare: three });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toHaveText("Picture waiting for approval. Other members will see it when it's approved.");
  await loaded(row(page, "Example Camp").locator("img"));
  await expect(state(page, "Example Tower")).toHaveCount(0);
  await expect(state(page, "Example Hold")).toHaveText("Picture not approved. You can add another one.");
  await expect(row(page, "Example Hold").locator("img")).toHaveCount(0);
  for (const name of ["Replace picture of Example Camp", "Replace picture of Example Tower", "Add a picture to Example Hold"]) await expect(panel(page).getByRole("button", { name, exact: true })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /picture/ })).toHaveCount(3);
});

test("approved or not, the list says so when it is opened again, and the map has the picture only then", async ({ page }) => {
  const service = await open(page, { prepare: camp({ waiting: named("a") }) });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  await press(page, "Close my sub-fiefs");
  service.decide("a1", true);
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(state(page, "Example Camp")).toHaveCount(0);
  await loaded(row(page, "Example Camp").locator("img"));
  await saveAnother(page);
  await expect(panel(page).locator(".fiefs-state")).toHaveText("New picture waiting for approval. The old one stays on the map until then.");
  await press(page, "Close my sub-fiefs");
  service.decide("a1", false);
  await openPanel(page);
  await expect(state(page, "Example Camp")).toHaveText("New picture not approved. The old one is still on the map. You can choose another one.");
});

test("a new picture for an approved one: the old one stays on the map, and the page says how to take it off now", async ({ page }) => {
  const service = await open(page, { prepare: camp({ picture: named("b") }) });
  await openPanel(page);
  await press(page, "Replace picture of Example Camp");
  await text(page, "The picture on the map stays until the new one is approved. To take it off now, remove the sub-fief.");
  await choose(page);
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  await expect(panel(page).locator(".fiefs-state")).toHaveText("New picture waiting for approval. The old one stays on the map until then.");
  await expect(panel(page).getByText(/Other members will see/)).toHaveCount(0);
  await press(page, "Done");
  await expect(state(page, "Example Camp")).toHaveText("New picture waiting for approval. The old one stays on the map until then.");
  const mine = await row(page, "Example Camp").locator("img").getAttribute("src");
  await press(page, "Close my sub-fiefs");
  const shown = await mapCard(page);
  await loaded(shown);
  expect(await shown.getAttribute("src")).not.toBe(mine); // the old one, not the one that waits
  expect(service.list().fiefs[0].picture).toBe(named("b"));
});

for (const [what, has, words, button] of [
  ["that waits", { waiting: named("a") }, "The new picture replaces the one that is waiting for approval. Your new picture goes on the map when it's approved.", "Replace picture of Example Camp"],
  ["that waits, beside an approved one", { picture: named("b"), waiting: named("a") }, "The new picture replaces the one that is waiting for approval. The picture on the map stays until the new one is approved. To take it off now, remove the sub-fief.", "Replace picture of Example Camp"],
  ["that was not approved", { refused: true }, "Your new picture goes on the map when it's approved.", "Add a picture to Example Camp"]
]) {
  test(`another picture after one ${what}`, async ({ page }) => {
    await open(page, { prepare: camp(has) });
    await openPanel(page);
    await press(page, button);
    await text(page, words);
    await press(page, "Back");
    await press(page, "Remove Example Camp");
    await text(page, `This removes the sub-fief and its ${has.picture ? "pictures" : "picture"}. It can't be undone.`);
  });
}

for (const [what, has] of [["with an approved one", { picture: named("b") }], ["with none", {}], ["with one that waits", { waiting: named("a") }]]) {
  test(`the answer to a new picture is lost, for a sub-fief ${what}: the list shows that it was saved`, async ({ page }) => {
    const service = await open(page, { prepare: camp(has) });
    await toReplace(page, has.picture || has.waiting ? undefined : "Add a picture to Example Camp");
    service.fail("replace", "lost");
    await press(page, "Save");
    await press(page, "Check my list");
    await heading(page, "1 of 30 sub-fiefs");
    await text(page, "Example Camp has a new picture now. It's waiting for approval.");
  });
}

test("the answer is lost and the picture was not approved meanwhile: the page does not say that it has it, and Save tells what came of it", async ({ page }) => {
  const service = await open(page, { prepare: camp({ picture: named("b") }) });
  await toReplace(page);
  const sent = await panel(page).getByAltText("Your picture", { exact: true }).getAttribute("src");
  service.fail("replace", "lost");
  await press(page, "Save");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.decide("a1", false);
  await press(page, "Check my list");
  await expect(said(page)).toHaveText("This sub-fief doesn't have your new picture. Press Save to try again.");
  await press(page, "Save");
  await heading(page, "Your new picture wasn't approved");
  await expect(panel(page).locator(".fiefs-state")).toHaveText("New picture not approved. The old one is still on the map. You can choose another one.");
  await press(page, "Done");
  const thumb = row(page, "Example Camp").locator("img");
  await loaded(thumb);
  expect(await thumb.getAttribute("src")).not.toBe(sent); // the old one
});

const nextList = (page) => page.clock.fastForward(75_000); // the page reads everybody's list about once a minute
const lookAgain = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the tab is looked at again: everybody's list is read, and the member's own when it is up
test("approved while the panel is open: the list follows, by one more reading, and the picture is there", async ({ page }) => {
  const service = await open(page, { clock: true, prepare: camp({ waiting: named("a") }) });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  await loaded(row(page, "Example Camp").locator("img")); // the clock goes on by more than a minute, and a picture still on its way would be given up
  const own = () => service.calls.filter((c) => c.route === "mine").length;
  const before = own();
  service.decide("a1", true);
  await nextList(page);
  await expect(state(page, "Example Camp")).toHaveCount(0);
  await text(page, "Your list has changed.");
  await loaded(row(page, "Example Camp").locator("img"));
  expect(own()).toBe(before + 1);
});

test("approved while the panel is open, and the member's own list can't be read at first: the next list brings it", async ({ page }) => {
  const service = await open(page, { clock: true, prepare: camp({ waiting: named("a") }) });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  await loaded(row(page, "Example Camp").locator("img")); // the clock goes on by more than a minute, and a picture still on its way would be given up
  const own = () => service.calls.filter((c) => c.route === "mine").length;
  const before = own();
  service.decide("a1", true);
  service.fail("mine", "lost");
  await nextList(page);
  await expect.poll(own).toBe(before + 1);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  await nextList(page);
  await expect(state(page, "Example Camp")).toHaveCount(0);
  await loaded(row(page, "Example Camp").locator("img"));
});

test("approved while the screen after saving is up: it does not go on saying that the picture waits", async ({ page }) => {
  const service = await open(page, { clock: true, prepare: camp({ picture: named("b") }) });
  await toReplace(page);
  await press(page, "Save");
  await expect(panel(page).locator(".fiefs-state")).toBeVisible();
  service.decide("a1", true);
  await nextList(page);
  await expect(panel(page).locator(".fiefs-state")).toHaveCount(0);
  await heading(page, "Your new picture is saved");
  await loaded(panel(page).locator(".fief-card img"));
});

test("everybody's list has the name, and the member's own still says that it waits: it is asked for once, and not with every list", async ({ page }) => {
  const service = await open(page, { clock: true, prepare: (s) => { camp({ waiting: named("a") })(s); s.add("two", { ...CAMP, id: "b1", name: "Example Tower", x: 1000, picture: named("a") }); } });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  const count = (route) => service.calls.filter((c) => c.route === route).length;
  const own = count("mine");
  for (let i = 0; i < 3; i++) {
    const lists = count("list");
    service.change("b1", { name: `Example Tower ${i}` });
    const read = i === 0 && page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/fief-register/mine"));
    await nextList(page);
    await expect.poll(() => count("list")).toBeGreaterThan(lists);
    if (read) { await read; await page.waitForTimeout(150); } // and the page has read it: the clock goes on by more than a minute, and an answer still on its way would be given up and asked for again
  }
  await expect.poll(() => count("mine")).toBe(own + 1);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
});

test("not approved while the list is up: it says that the list has changed", async ({ page }) => {
  const service = await open(page, { prepare: camp({ waiting: named("a") }) });
  await openPanel(page);
  await expect(state(page, "Example Camp")).toContainText("Picture waiting for approval.");
  service.decide("a1", false);
  await lookAgain(page);
  await text(page, "Your list has changed.");
  await expect(state(page, "Example Camp")).toHaveText("Picture not approved. You can add another one.");
});

test("the answer to a claim is lost and its picture approved meanwhile: the picture is read from the service, so that it goes when it is taken off the map", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const sent = await panel(page).locator(".fief-card img").getAttribute("src");
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.decide(service.list().fiefs[0].id, true);
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Done", exact: true })).toBeVisible();
  const card = panel(page).locator(".fief-card img");
  await loaded(card);
  expect(await card.getAttribute("src")).not.toBe(sent);
  await expect(panel(page).locator(".fiefs-state")).toHaveCount(0);
});

test("the panel is closed while the list is checked, and the new picture was not approved: it does not say that it was not saved", async ({ page }) => {
  const slow = {};
  const service = await open(page, { prepare: camp({ picture: named("b") }), slow });
  await toReplace(page);
  service.fail("replace", "lost");
  await press(page, "Save");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.decide("a1", false);
  slow.mine = 1500;
  await press(page, "Check my list");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(said(page)).toHaveText("Example Camp doesn't have your new picture.");
});

test("saved again after a lost answer, not approved meanwhile, and the panel closed: the line says so", async ({ page }) => {
  const slow = {};
  const service = await open(page, { slow });
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  const { id } = service.list().fiefs[0];
  service.decide(id, false);
  slow.mine = 1500; slow.claim = 1500;
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("Example Camp was saved. Its picture wasn't approved.");
  await toastGone(page);
  slow.mine = 0; slow.claim = 0;
  await toReplace(page, "Add a picture to Example Camp");
  service.fail("replace", "lost");
  await press(page, "Save");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.decide(id, false);
  slow.replace = 1500;
  await press(page, "Save");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("The new picture of Example Camp wasn't approved.");
});

test("the session is renewed while a picture waits: the list still says so and shows it, and the map has none", async ({ page }) => {
  const service = await open(page, { prepare: camp({ waiting: named("a") }) });
  await openPanel(page);
  await loaded(row(page, "Example Camp").locator("img"));
  service.endSessions();
  await lookAgain(page);
  await heading(page, "You're signed out");
  await expect(panel(page)).not.toContainText("approval");
  await page.evaluate((token) => { location.replace(`#fief-token=${token}`); }, service.token("one"));
  await heading(page, "1 of 30 sub-fiefs");
  await expect(state(page, "Example Camp")).toHaveText("Picture waiting for approval. Other members will see it when it's approved.");
  await loaded(row(page, "Example Camp").locator("img"));
  await press(page, "Close my sub-fiefs");
  await expect(await mapCard(page)).toHaveCount(0);
});

// How far apart two colours look: the CIE 1976 difference.
const lab = (css) => {
  const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
test("waiting and not approved are marked in colours that clearly differ, in every look", async ({ page }) => {
  await open(page, { prepare: three });
  await openPanel(page);
  await expect(panel(page).locator(".fiefs-state")).toHaveCount(2);
  for (const [skin, mode] of LOOKS) {
    const colours = await page.evaluate(([s, m]) => {
      for (const one of ["survey", "thumper"]) document.body.classList.toggle(`skin-${one}`, one === s);
      for (const one of ["light", "dark"]) document.body.classList.toggle(`lk-${one}`, one === m);
      return [...document.querySelectorAll(".fiefs-state")].map((p) => getComputedStyle(p).borderLeftColor);
    }, [skin, mode]);
    const [waiting, refused] = colours.map(lab);
    expect(Math.hypot(...waiting.map((v, i) => v - refused[i])), `${skin} ${mode}`).toBeGreaterThan(40);
  }
});

test("another member gets no hint: no words, no picture, and the waiting one is not given out", async ({ page }) => {
  const service = await open(page, { who: "two", prepare: camp({ waiting: named("a") }) });
  await expect(await mapCard(page)).toHaveCount(0);
  expect(JSON.stringify(service.list())).not.toMatch(/waiting|refused|aaaa/);
  expect(await page.evaluate(() => /approv|aaaaaaaa/i.test(document.querySelector("#dossier").outerHTML))).toBe(false);
});

test("a service that has no approval: the words of before, and the picture is there for everybody", async ({ page }) => {
  const service = await open(page, { approval: false });
  await toPreview(page, "This is how other members will see it.");
  await text(page, "Every signed-in member will see this: your base, your character and Discord name, the place and the picture.");
  await press(page, "Confirm");
  await text(page, "Other members will see it in about a minute.");
  await press(page, "Done");
  await press(page, "Replace picture of Example Camp");
  await choose(page, "This is how other members will see it.");
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  await expect(panel(page).getByText(/approv/i)).toHaveCount(0);
  expect(service.list().fiefs[0].picture).toMatch(/^[0-9a-f]{32}\.webp$/);
});

for (const [skin, mode] of LOOKS) {
  for (const [w, h] of [[320, 568], [375, 812], [1440, 900]]) {
    test(`${skin} ${mode}, ${w} by ${h}: the lines on a picture fit, can be read, and axe finds nothing`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, reducedMotion: "reduce" });
      const page = await context.newPage();
      await asVisitor(page);
      await page.addInitScript(([s, m]) => { localStorage.setItem("arrakisSurvey.skin", s); localStorage.setItem("arrakisSurvey.mode", m); }, [skin, mode]);
      await open(page, { prepare: three });
      const sound = async (screen) => {
        expect(await panel(page).locator(".fiefs-body").evaluate((b) => b.scrollWidth - b.clientWidth), screen).toBeLessThanOrEqual(1);
        await page.evaluate(() => { document.querySelector("#table").style.visibility = "hidden"; }); // axe cannot judge the contrast over a canvas
        const { violations } = await new AxeBuilder({ page }).include(".fiefs").analyze();
        await page.evaluate(() => { document.querySelector("#table").style.visibility = ""; });
        expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}: ${n.failureSummary}`)), screen).toEqual([]);
      };
      await openPanel(page);
      await expect(panel(page).locator(".fiefs-state")).toHaveCount(2);
      await sound("list");
      await press(page, "Replace picture of Example Tower");
      await choose(page);
      await sound("replace");
      await press(page, "Save");
      await expect(panel(page).locator(".fiefs-state")).toBeVisible();
      await sound("saved");
      await context.close();
    });
  }
}

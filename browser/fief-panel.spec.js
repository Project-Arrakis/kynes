// "My sub-fiefs" (#482): a member claims a sub-fief, gives it a new picture and removes it, without leaving the map. The service behind it is a stand-in in memory
// (register.js); every member, character and base is invented. The sentences of the client's own faults are in fief-register.spec.js.

import AxeBuilder from "@axe-core/playwright";
import { asVisitor, test, expect, hideHint, ready, toastGone } from "./fixtures.js";
import { withRegister } from "./register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const ORIGIN = "http://127.0.0.1:8081"; // the second server of playwright.config.js: its Hagga Basin has two sietches
const SIETCH = "Sietch Tabr";
const PICTURE = { name: "example.webp", mimeType: "image/webp", buffer: FAKE_PICTURE };
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const ONE = { one: { name: "example-one", characters: [{ name: "Example Pilot", slot: 0, found: true }] } };

// `signed`: false for a page that was handed no token. The rest goes to the stand-in.
async function open(page, { map = "HaggaBasin", signed = true, prepare = () => {}, ...options } = {}) {
  const service = await withRegister(page, { origin: ORIGIN, sietch: SIETCH, ...options });
  prepare(service);
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=${map}${signed ? `&fief-token=${service.token()}` : ""}`);
  await ready(page);
  await toastGone(page);
  return service;
}
const panel = (page) => page.getByRole("region", { name: "My sub-fiefs" });
const press = (page, name) => panel(page).getByRole("button", { name, exact: true }).click();
const heading = (page, name) => expect(panel(page).getByRole("heading", { level: 3 })).toHaveText(name);
const narrow = (page) => page.viewportSize().width <= 900;
const openPanel = (page) => page.getByRole("button", { name: narrow(page) ? "Sub-fiefs" : "My sub-fiefs", exact: true }).click();
const choose = (page, file = PICTURE) => panel(page).locator('input[type="file"]').setInputFiles(file);
const claims = (service) => service.calls.filter((c) => c.route === "claim").map((c) => JSON.parse(Buffer.from(c.body).toString("utf8")));
const OPEN_AGAIN = "Make sure you're signed in on the website this map belongs to, then open the map again.";
const KEPT = "What you entered is kept in this tab, except the picture.";
const routes = (service) => service.calls.map((c) => c.route);

// Another map, chosen with the map button.
async function goTo(page, map) {
  await page.locator("#map-btn").click();
  await page.locator(`#map-list [data-map="${map}"]`).first().click();
  await expect.poll(() => page.url()).toContain(`map=${map}`);
}
async function toDetails(page) {
  await openPanel(page);
  await press(page, "Add a sub-fief");
  await press(page, "Next");
  await heading(page, "Name your base and add a picture");
}
async function fill(page, name = "Example Camp") {
  await panel(page).getByLabel("Base name").fill(name);
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeAttached();
}
async function toPin(page) {
  await toDetails(page);
  await fill(page);
  await press(page, "Next");
  await heading(page, "Show where your base is");
}
// A place of the map that no panel covers, inside the whole map's picture.
async function freeSpot(page) {
  const { width, height } = page.viewportSize();
  const box = await panel(page).boundingBox();
  if (box.x > width * 0.3) return [Math.round(narrow(page) ? box.x / 2 : (364 + box.x) / 2), Math.round(height * 0.45)]; // the panel is at the right
  return [Math.round(width / 2) + 10, Math.round(box.y * 0.7)];
}
// `aside`: so far beside that spot, in pixels. A second press on the same spot within 0.6 seconds counts as a double press, and a check is that fast.
const setPin = async (page, aside = 0) => { const [x, y] = await freeSpot(page); await page.mouse.click(x + aside, y); await expect(panel(page).getByText(/^Pin set\./)).toBeVisible(); };
async function toPreview(page) {
  await toPin(page);
  await setPin(page);
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
}
const confirm = async (page) => { await press(page, "Confirm"); await heading(page, "Your sub-fief is on the map"); };
const filled = async (page) => { await expect(panel(page).getByLabel("Base name")).toHaveValue("Example Camp"); };

// ---- a page with no register, and where the button is ---------------------------------------------------------------------------------

test("a page that is not marked has no button, no panel, and loads none of it", async ({ page }) => {
  const asked = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin`);
  await ready(page);
  await expect(page.getByText(/sub-fiefs/i)).toHaveCount(0);
  await expect(page.locator("#mobile-nav button")).toHaveCount(2);
  expect(asked.filter((p) => /fiefPanel|pointPicker|fiefRegister|fief-register/.test(p))).toEqual([]);
});

test("the button is on the Hagga Basin and the Polar Sink, and on no other map", async ({ page }) => {
  await open(page);
  const button = page.getByRole("button", { name: "My sub-fiefs", exact: true });
  await expect(button).toBeVisible();
  for (const [map, there] of [["DeepDesert", false], ["PolarCap", true], ["HaggaBasin", true]]) {
    await goTo(page, map);
    await expect(button).toBeVisible({ visible: there });
    await expect(page.locator('#mobile-nav [data-sheet="fiefs"]')).toHaveJSProperty("hidden", !there);
  }
});

// ---- a whole claim --------------------------------------------------------------------------------------------------------------------

for (const [map, where, sietch] of [["HaggaBasin", "in Hagga Basin, Sietch Tabr", SIETCH], ["PolarCap", "at the Polar Sink", undefined]]) {
  test(`with the mouse: a claim on ${map}; its pin is there within a second`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    const service = await open(page, { map });
    await openPanel(page);
    await heading(page, "You have no sub-fiefs yet");
    await expect(panel(page).getByText("Signed in as example-one")).toBeVisible();
    await press(page, "Add a sub-fief");
    await expect(panel(page).getByRole("button", { name: "Example Pilot" })).toHaveAttribute("aria-pressed", "true"); // the only one that can be used is chosen
    await expect(panel(page).getByRole("button", { name: /^Example Smith/ })).toBeDisabled();
    await press(page, "Next");
    await fill(page);
    await press(page, "Next");
    await expect(panel(page).getByText(`Your sub-fief will be ${where}.`)).toBeVisible();
    await setPin(page);
    await press(page, "Next");
    await expect(panel(page).locator(".fief-card")).toContainText("Example Camp");
    await expect(panel(page).locator(".fief-card")).toContainText("Example Pilot (example-one)");
    await expect(panel(page).getByText(`It will be ${where}, at the pin.`)).toBeVisible();
    expect(claims(service)).toEqual([]); // nothing is published before Confirm
    await confirm(page);
    const [claim] = claims(service);
    expect(claim).toMatchObject({ character: "Example Pilot", name: "Example Camp", map });
    expect([claim.x, claim.y].every(Number.isInteger)).toBe(true);
    const [fief] = service.list().fiefs;
    expect(fief).toMatchObject({ map, x: claim.x, y: claim.y });
    expect(fief.sietch).toBe(sietch);
    // the marker stands in the middle of what the panel leaves free
    await expect.poll(async () => { const [x, y] = await middle(page); await page.mouse.move(x + 3, y); await page.mouse.move(x, y); return page.locator("#tip.tip-fief").isVisible(); }, { timeout: 1000, intervals: [50] }).toBe(true);
    await expect(page.locator("#tip")).toContainText("Example Camp");
    await press(page, "Done");
    await heading(page, "1 of 30 sub-fiefs");
    expect(errors).toEqual([]);
  });
}
async function middle(page) {
  const { height } = page.viewportSize();
  const [rail, box, bar] = await Promise.all([page.locator("#atlas").boundingBox(), panel(page).boundingBox(), page.locator("#bar").boundingBox()]);
  return [Math.round((rail.x + rail.width + box.x) / 2), Math.round((bar.y + bar.height + height - 24) / 2) - 8];
}

for (const scale of [1, 2, 3]) {
  test(`the place that is sent is the place under the pointer, at a screen scale of ${scale}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale, reducedMotion: "reduce" });
    const page = await context.newPage();
    await asVisitor(page);
    const service = await open(page);
    await toPin(page);
    await setPin(page); // the first click takes the view in
    const [x, y] = await freeSpot(page);
    await page.mouse.move(x + 37, y - 21);
    const read = (await page.locator("#cursor").textContent()).replace(/^.* · /, "").split(", ").map((v) => Number(v.replaceAll(",", "")));
    await page.mouse.click(x + 37, y - 21);
    await press(page, "Next");
    await confirm(page);
    const [claim] = claims(service);
    expect([claim.x, claim.y]).toEqual(read);
    await context.close();
  });
}

test("by touch alone, on a phone: every control is a finger's size, and a drag moves the map, not the pin", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await asVisitor(page);
  const service = await open(page);
  const tap = (name) => panel(page).getByRole("button", { name, exact: true }).tap();
  const sizes = async (screen) => {
    const small = await panel(page).locator("button:visible:not(.link), input[type=text]:visible").evaluateAll((all) => all.filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map((b) => b.textContent));
    expect(small, screen).toEqual([]);
  };
  await page.getByRole("button", { name: "Sub-fiefs", exact: true }).tap();
  await heading(page, "You have no sub-fiefs yet"); await sizes("list");
  await tap("Add a sub-fief"); await sizes("character");
  await tap("Next");
  await fill(page); await sizes("details");
  await tap("Next");
  await heading(page, "Show where your base is"); await sizes("pin");
  const [x, y] = await freeSpot(page);
  await page.touchscreen.tap(x, y);
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  const kept = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")).pin);
  const pin = await kept();
  const touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 5; i++) { // at a hand's pace: without the waits the browser takes it for a fling, and the next tap only stops that
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + i * 8, y: y - i * 4 }] });
    await page.waitForTimeout(30);
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await kept()).toEqual(pin);
  await tap("Next"); await sizes("check");
  await tap("Confirm");
  await heading(page, "Your sub-fief is on the map"); await sizes("saved");
  await tap("Done"); await sizes("list with one");
  expect(claims(service)).toHaveLength(1);
  await context.close();
});

test("with the keyboard alone", async ({ page }) => {
  page.on("filechooser", () => {}); // from the start: a key is faster than the browser learns that somebody waits for the file window
  const service = await open(page);
  const key = (k) => page.keyboard.press(k);
  const at = (name) => expect(panel(page).getByRole("button", { name, exact: true })).toBeFocused();
  const tabTo = async (name) => { for (let i = 0; i < 25 && !(await panel(page).getByRole("button", { name, exact: true }).evaluate((b) => b === document.activeElement)); i++) await key("Tab"); await at(name); };
  await page.getByRole("button", { name: "My sub-fiefs", exact: true }).focus();
  await key("Enter");
  await heading(page, "You have no sub-fiefs yet");
  await tabTo("Add a sub-fief"); await key("Enter");
  await tabTo("Next"); await key("Enter");
  await heading(page, "Name your base and add a picture");
  await key("Tab");
  await expect(panel(page).getByLabel("Base name")).toBeFocused();
  await page.keyboard.type("Example Camp");
  await tabTo("Choose a picture");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), key("Enter")]);
  await chooser.setFiles(PICTURE);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  await tabTo("Next"); await key("Enter");
  await heading(page, "Show where your base is");
  await expect(page.locator("#table")).toBeFocused(); // the map has the keyboard, and the arrows are the pin's
  await expect(page.locator("#table")).toHaveAttribute("aria-label", "Map. Arrow keys move the mark, with Shift in small steps. Enter sets the pin. Tab goes to the panel, Escape goes back.");
  await expect(panel(page).getByText("Step 3 of 3. Show where your base is.")).toBeAttached(); // said, as the heading does not get the keyboard here
  await key("ArrowRight"); await key("ArrowUp"); await key("Enter");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  const kept = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")).pin);
  const before = await kept();
  await key("Shift+ArrowRight"); await key(" ");
  const after = await kept();
  expect(after.x).toBeGreaterThan(before.x);
  expect(after.y).toBe(before.y);
  await key("Tab"); await at("Next"); await key("Enter");
  await heading(page, "Check your sub-fief");
  await tabTo("Confirm"); await key("Enter");
  await heading(page, "Your sub-fief is on the map");
  expect(claims(service)[0]).toMatchObject({ x: after.x, y: after.y });
  await tabTo("Done"); await key("Enter");
  await key("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "My sub-fiefs", exact: true })).toBeFocused();
});

test("with motion, the first click flies in, and Next waits until the place has been seen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await context.newPage();
  await asVisitor(page);
  await open(page);
  await toPin(page);
  await page.mouse.click(...await freeSpot(page));
  await panel(page).getByRole("button", { name: "Next", exact: true }).evaluate((b) => b.click()); // at once, while the view is on its way
  await expect(panel(page).getByRole("alert")).toContainText("The map is still zooming in.");
  await heading(page, "Show where your base is");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
  await context.close();
});

test("a double press on Confirm sends one claim", async ({ page }) => {
  const service = await open(page, { slow: { claim: 600 } });
  await toPreview(page);
  await panel(page).getByRole("button", { name: "Confirm", exact: true }).dblclick();
  await expect(panel(page).getByRole("button", { name: "Saving…" })).toHaveAttribute("aria-disabled", "true");
  await heading(page, "Your sub-fief is on the map");
  expect(claims(service)).toHaveLength(1);
});

test("the switch for sub-fiefs was off and a search was on: what was just saved is shown all the same", async ({ page }) => {
  await open(page);
  await toPreview(page);
  await confirm(page);
  await press(page, "Done");
  const own = page.locator("#atlas").getByRole("checkbox", { name: "Member sub-fiefs" });
  await own.click();
  await expect(own).not.toBeChecked();
  await page.fill("#q", "nothing like this");
  await press(page, "Add a sub-fief");
  await press(page, "Next");
  await fill(page, "Example Hold");
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await setPin(page, 60);
  await press(page, "Next");
  await confirm(page);
  await expect(page.locator("#q")).toHaveValue("");
  await expect(own).toBeChecked();
});

test("the map says what its keys do: its own words come back in every way out of the pin step", async ({ page }) => {
  await open(page);
  const map = page.locator("#table");
  const usual = await map.getAttribute("aria-label");
  expect(usual).toContain("Enter steps through the places");
  await toPin(page);
  const pinned = () => expect(map).toHaveAttribute("aria-label", /Enter sets the pin\./);
  const normal = () => expect(map).toHaveAttribute("aria-label", usual);
  await pinned();
  await press(page, "Back"); await normal();
  await press(page, "Next"); await pinned();
  await map.press("Escape"); await heading(page, "Name your base and add a picture"); await normal();
  await press(page, "Next"); await pinned();
  await press(page, "Close my sub-fiefs"); await normal();
  await openPanel(page); await pinned();
  await goTo(page, "DeepDesert"); await normal();
  await goTo(page, "HaggaBasin"); await openPanel(page); await pinned();
  await setPin(page);
  await press(page, "Next"); await heading(page, "Check your sub-fief"); await normal();
  await press(page, "Back"); await pinned();
});

// ---- who, and where -------------------------------------------------------------------------------------------------------------------

const people = (...characters) => ({ one: { name: "example-one", characters } });
test("two characters that can be used: none is chosen for the member", async ({ page }) => {
  await open(page, { members: people({ name: "Example Pilot", slot: 0, found: true }, { name: "Example Smith", slot: 1, found: true }) });
  await openPanel(page);
  await press(page, "Add a sub-fief");
  await expect(panel(page).locator('.look-opt[aria-pressed="true"]')).toHaveCount(0);
  await press(page, "Next");
  await expect(panel(page).getByRole("alert")).toHaveText("Choose a character.");
  await press(page, "Example Smith");
  await press(page, "Next");
  await heading(page, "Name your base and add a picture");
});
for (const [what, characters, words] of [["none", [], /^You haven't registered a character yet\. Register one on the website this map belongs to, then open the map again\.$/], ["none that is found", [{ name: "Example Pilot", slot: 0, found: false }], /^None of your characters were found on the game server\./]]) {
  test(`characters: ${what}`, async ({ page }) => {
    await open(page, { members: people(...characters) });
    await openPanel(page);
    await expect(panel(page).getByText(words)).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Add a sub-fief" })).toHaveCount(0);
  });
}
test("characters: none, and the site says in its own words where one is registered", async ({ page }) => {
  await open(page, { members: people(), hint: "Register your character with the example bot, then open the map again." });
  await openPanel(page);
  await expect(panel(page).getByText("You haven't registered a character yet. Register your character with the example bot, then open the map again.")).toBeVisible();
});

test("while the service takes the Hagga Basin only, the Polar Sink says so and leads there; the preview shows the Discord name alone", async ({ page }) => {
  await open(page, { list: 1, map: "PolarCap", members: ONE });
  await openPanel(page);
  await expect(panel(page).getByText("Sub-fiefs can only be added in Hagga Basin right now.")).toBeVisible();
  await press(page, "Go to Hagga Basin");
  await expect(page).toHaveURL(/map=HaggaBasin/);
  await press(page, "Add a sub-fief");
  await press(page, "Next");
  await fill(page);
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await setPin(page);
  await press(page, "Next");
  const card = panel(page).locator(".fief-card");
  await expect(card).toContainText("example-one");
  await expect(card).not.toContainText("Example Pilot");
  await expect(panel(page).getByText("Every signed-in member will see this: your base, your Discord name, the place and the picture.")).toBeVisible();
  await confirm(page);
  await expect(card).not.toContainText("Example Pilot");
});

test("another map in the middle: the entries are kept and the pin is asked for again; a map without sub-fiefs closes the panel", async ({ page }) => {
  await open(page);
  await toPin(page);
  await setPin(page);
  await goTo(page, "PolarCap");
  await expect(panel(page).getByText("You changed the map, so set your pin again at the Polar Sink.")).toBeVisible();
  await expect(panel(page).getByText("Your sub-fief will be at the Polar Sink.")).toBeVisible();
  await press(page, "Next");
  await expect(panel(page).getByRole("alert")).toHaveText("Set the pin on the map first.");
  await goTo(page, "DeepDesert");
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#toast")).toHaveText("What you entered is kept. Open Hagga Basin or the Polar Sink to continue.");
  await goTo(page, "HaggaBasin");
  await openPanel(page);
  await expect(panel(page).getByText(`Your sub-fief will be in Hagga Basin, ${SIETCH}.`)).toBeVisible();
  await setPin(page);
  await press(page, "Next");
  await expect(panel(page).locator(".fief-card")).toContainText("Example Camp");
});

test("at the pin step, a map that takes no sub-fiefs: there is no pin to set, and the keyboard is at the heading, by the way out", async ({ page }) => {
  await open(page, { list: 1, members: ONE });
  await toPin(page);
  await goTo(page, "PolarCap");
  await expect(panel(page).getByText("Sub-fiefs can only be added in Hagga Basin right now.")).toBeVisible();
  await expect(panel(page).getByRole("heading", { level: 3 })).toBeFocused();
  await expect(page.locator("#table")).toHaveAttribute("aria-label", /Enter steps through the places/);
  await press(page, "Go to Hagga Basin");
  await expect(panel(page).getByText(/^Click or tap the map/)).toBeVisible();
  await expect(page.locator("#table")).toBeFocused();
});
test("another map at an earlier step: the pin is gone, and a line says so", async ({ page }) => {
  await open(page);
  await toPin(page);
  await setPin(page);
  await press(page, "Back");
  await goTo(page, "PolarCap");
  await expect(page.locator("#toast")).toHaveText("You changed the map, so your pin was removed. Set it again in step 3.");
  await filled(page);
  await press(page, "Next");
  await expect(panel(page).getByText("Your sub-fief will be at the Polar Sink.")).toBeVisible();
  await expect(panel(page).getByText(/^Click or tap the map/)).toBeVisible();
});
test("another map is chosen while the pin's own map is still opening: the pin is set on the one that is shown, within its bounds", async ({ page }) => {
  await open(page);
  await toPin(page);
  await setPin(page);
  await page.goto("about:blank");
  let come;
  const held = new Promise((done) => { come = done; });
  const service = await withRegister(page, { origin: ORIGIN, sietch: SIETCH });
  await page.route(/\/api\/map\/data\?map=HaggaBasin/, async (route) => { await held; await route.continue().catch(() => {}); });
  await page.goto(`${ORIGIN}/#map=PolarCap&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await filled(page);
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeAttached();
  await press(page, "Next");
  await expect.poll(() => page.url()).toContain("map=HaggaBasin");
  await goTo(page, "PolarCap");
  come();
  await heading(page, "Show where your base is");
  await expect(panel(page).getByText("Your sub-fief will be at the Polar Sink.")).toBeVisible();
  await setPin(page);
  await press(page, "Next");
  await confirm(page);
  const [claim] = claims(service);
  expect(claim.map).toBe("PolarCap");
  expect(Math.max(Math.abs(claim.x), Math.abs(claim.y))).toBeLessThan(203200);
});
test("the pin is on a map that the service does not take any more: it is set anew on the map that is shown", async ({ page }) => {
  await open(page, { map: "PolarCap" });
  await toPin(page);
  await setPin(page);
  await page.goto("about:blank");
  await open(page, { list: 1 });
  await openPanel(page);
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeAttached();
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await setPin(page);
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
});

test("a place outside the map is refused", async ({ page }) => {
  await open(page, { members: ONE });
  await toPin(page);
  const box = await panel(page).boundingBox();
  await page.mouse.click(box.x - 30, page.viewportSize().height - 60); // beside the picture of the map
  await expect(panel(page).getByRole("alert")).toHaveText("That's outside the map. Choose a place on the map.");
  await setPin(page);
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
});

// ---- nothing that was entered is lost -------------------------------------------------------------------------------------------------

test("the page is loaded anew in the middle: everything but the picture is still there, and storage holds the entries only", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")));
  expect(Object.keys(stored).sort()).toEqual(["character", "name", "pin", "step"]);
  const pin = stored.pin;
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await heading(page, "Name your base and add a picture");
  await expect(panel(page).getByText("What you entered is still here. Choose your picture again.")).toBeVisible();
  await filled(page);
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  await press(page, "Next");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await press(page, "Next");
  await confirm(page);
  expect(claims(service)[0]).toMatchObject(pin);
  expect(await page.evaluate(() => sessionStorage.getItem("kynes.fief-entry"))).toBeNull();
});

// Each refusal of a claim: the step where it can be put right, its words, and the entries.
const REFUSED = [
  ["character", "Which character owns this base?"], ["name", "Name your base and add a picture", { why: "long" }], ["draft", "Name your base and add a picture"], ["place", "Show where your base is"], ["map", "Show where your base is"],
  ["limit", "Check your sub-fief"], ["full", "Check your sub-fief"], ["busy", "Check your sub-fief", { retryAfter: 30 }], ["storage", "Check your sub-fief"], ["slow-down", "Check your sub-fief", { retryAfter: 60 }]
];
for (const [code, step, more] of REFUSED) {
  test(`Confirm is refused (${code}): the member is at the right step, with words and the entries`, async ({ page }) => {
    const service = await open(page);
    await toPreview(page);
    service.fail("claim", { error: code, ...more });
    await press(page, "Confirm");
    await heading(page, step);
    await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
    expect((await page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")))).name).toBe("Example Camp");
    if (step === "Name your base and add a picture") await filled(page);
    if (step === "Check your sub-fief") { await expect(panel(page).locator(".fief-card")).toContainText("Example Camp"); await confirm(page); }
  });
}
for (const [how, words] of [["offline", /./], ["page", /./]]) {
  test(`Confirm does not get through (${how}): the second press saves it once`, async ({ page }) => {
    const service = await open(page);
    await toPreview(page);
    service.fail("claim", how);
    await press(page, "Confirm");
    await expect(panel(page).getByRole("alert").filter({ hasText: words }).first()).toBeVisible();
    await confirm(page);
    expect(service.list().fiefs).toHaveLength(1);
  });
}
for (const way of ["Check my list", "Confirm"]) {
  test(`the answer to Confirm is lost: "${way}" finds the sub-fief, and it is there once`, async ({ page }) => {
    const service = await open(page);
    await toPreview(page);
    service.fail("claim", "lost");
    await press(page, "Confirm");
    await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
    await press(page, way);
    await heading(page, "Your sub-fief is saved"); // whether others see it yet is not known
    expect(service.list().fiefs).toHaveLength(1);
    expect(claims(service)).toHaveLength(1);
  });
}

test("the answer to Confirm is lost and the page is loaded anew: the list says that it was saved, and nothing is asked again", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(panel(page).getByText("Example Camp was saved.")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Add a sub-fief" })).toBeVisible();
  expect(claims(service)).toHaveLength(1);
});
test("closed and opened again while the list is checked: a sub-fief that was saved is not called lost", async ({ page }) => {
  const service = await open(page, { slow: { mine: 1500 } });
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await press(page, "Check my list");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "Your sub-fief is saved");
  expect(claims(service)).toHaveLength(1);
});

const lostClaim = async (page, service) => {
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
};
const without = (what) => `Example Camp was already saved, without your latest changes. To change its ${what}, remove it and add it again.`;
const WITHOUT_PICTURE = "Example Camp was already saved, without your latest changes. To change its picture, use Replace picture.";
const another = (page) => expect(panel(page).locator(".fiefs-frame img")).toBeVisible();
for (const [what, change] of [
  ["the name", async (page) => { await press(page, "Back"); await press(page, "Back"); await panel(page).getByLabel("Base name").fill("Example Hold"); await press(page, "Next"); await expect(panel(page).getByText(/^Pin set\./)).toBeVisible(); }],
  ["the pin", async (page) => { await press(page, "Back"); await expect(panel(page).getByText(/^Pin set\./)).toBeVisible(); await setPin(page, 60); }],
  ["the picture", async (page) => { await press(page, "Back"); await press(page, "Back"); const old = await panel(page).locator(".fiefs-frame img").getAttribute("src"); await choose(page); await expect(panel(page).locator(".fiefs-frame img")).not.toHaveAttribute("src", old); await another(page); await press(page, "Next"); await expect(panel(page).getByText(/^Pin set\./)).toBeVisible(); }]
]) {
  test(`the answer to Confirm is lost, then ${what} is changed: it says that it was saved without the change`, async ({ page }) => {
    const service = await open(page);
    await lostClaim(page, service);
    const [was] = service.list().fiefs;
    await change(page);
    await press(page, "Next");
    await heading(page, "Check your sub-fief");
    await press(page, "Confirm");
    await heading(page, "1 of 30 sub-fiefs");
    await expect(panel(page).getByText(what === "the picture" ? WITHOUT_PICTURE : without(what.replace("the pin", "the place").replace("the ", "")))).toBeVisible();
    await expect.poll(() => routes(service)).toContain("picture"); // the one in the list is asked for, and is not the one from this page that was never saved
    expect(service.list().fiefs).toEqual([was]);
    expect(claims(service)).toHaveLength(1);
    expect(await page.evaluate(() => sessionStorage.getItem("kynes.fief-entry"))).toBeNull();
  });
}
test("that nothing is published until Confirm is said before the first Confirm, and not after it", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const line = panel(page).getByText("Nothing is published until you confirm.");
  await expect(line).toBeVisible();
  service.fail("claim", { error: "busy", retryAfter: 30 });
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  await expect(line).toHaveCount(0);
  await press(page, "Back");
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
  await expect(line).toHaveCount(0);
});
test("the list cannot be read at Confirm: nothing is sent, and the next press saves it", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("mine", "page");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Your sub-fiefs can't be loaded right now. Try again in a few minutes.");
  expect(claims(service)).toHaveLength(0);
  await confirm(page);
});
test("blocked at Confirm: it says so, and there is nothing to confirm any more", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("claim", { error: "blocked" });
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Your sub-fief wasn't saved. You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin.");
  await expect(panel(page).getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await nothingOf(page);
  expect(await stored(page)).toBeNull(); // at once, and not only at the next load
});
for (const [route, go, name] of [
  ["pictures", async (page) => { await choose(page); }, "a picture for it is chosen"],
  ["replace", async (page) => { await press(page, "Back"); await press(page, "Back"); await press(page, "Add a picture to Example Camp"); await choose(page); await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible(); await press(page, "Save"); }, "another one gets a new picture"],
  ["relinquish", async (page) => { await press(page, "Back"); await press(page, "Back"); await press(page, "Remove Example Camp"); await press(page, "Remove"); }, "another one is removed"]
]) {
  test(`blocked while ${name}: nothing that was entered stays in the tab's storage`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo });
    await toDetails(page);
    await panel(page).getByLabel("Base name").fill("Example Hold");
    expect(await stored(page)).toContain("Example Hold");
    service.fail(route, { error: "blocked" });
    await go(page);
    await heading(page, "You can't add sub-fiefs");
    await nothingOf(page);
    expect(await stored(page)).toBeNull();
  });
}
for (const [what, go] of [
  ["the list is checked", async (page, service) => { await lostClaim(page, service); service.fail("mine", { error: "blocked" }); await press(page, "Check my list"); }],
  ["the characters are read again", async (page, service) => { await toPreview(page); await page.route("**/api/fief-register/claim", async (route) => { service.fail("mine", { error: "blocked" }); await route.fallback(); }); service.fail("claim", { error: "character" }); await press(page, "Confirm"); }]
]) {
  test(`blocked while ${what}: nothing of the entries stays, on the screen or in the tab's storage`, async ({ page }) => {
    const service = await open(page);
    await go(page, service);
    await heading(page, "You can't add sub-fiefs");
    await nothingOf(page);
    await expect(panel(page).getByRole("button", { name: "Check my list" })).toHaveCount(0); // there is none to check
    expect(await stored(page)).toBeNull();
  });
}
test("the preview says who will see it: every signed-in member, and nobody else is named", async ({ page }) => {
  await open(page);
  await toPreview(page);
  await expect(panel(page).getByText("Every signed-in member will see this: your base, your character and Discord name, the place and the picture.")).toBeVisible();
  await expect(panel(page)).not.toContainText(/everyone|other people/i);
});
test("blocked at Confirm, and the panel is closed before the answer comes: nothing that was entered stays in the tab's storage", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1000 } });
  await toPreview(page);
  service.fail("claim", { error: "blocked" });
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await expect.poll(() => stored(page)).toBeNull();
});
test("the answer to Confirm is lost, the name is changed and the page is loaded anew: it does not say that the change was saved", async ({ page }) => {
  const service = await open(page);
  await lostClaim(page, service);
  await press(page, "Back"); await press(page, "Back");
  await panel(page).getByLabel("Base name").fill("Example Hold");
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(panel(page).getByText(without("name"))).toBeVisible();
});
test("the answer to Confirm is lost, then the character is changed, and then the name too: the advice names just that", async ({ page }) => {
  const both = { one: { name: "example-one", characters: [{ name: "Example Pilot", slot: 0, found: true }, { name: "Example Smith", slot: 1, found: true }] } };
  for (const [what, name] of [["character", "Example Camp"], ["character and name", "Example Hold"]]) {
    await page.goto("about:blank");
    const service = await open(page, { members: both });
    await openPanel(page);
    await press(page, "Add a sub-fief");
    await press(page, "Example Pilot");
    await press(page, "Next");
    await fill(page);
    await press(page, "Next");
    await heading(page, "Show where your base is");
    await setPin(page);
    await press(page, "Next");
    service.fail("claim", "lost");
    await press(page, "Confirm");
    await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
    await press(page, "Back"); await press(page, "Back"); await press(page, "Back");
    await press(page, "Example Smith");
    await press(page, "Next");
    await panel(page).getByLabel("Base name").fill(name);
    await press(page, "Next");
    await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
    await press(page, "Next");
    await press(page, "Confirm");
    await expect(panel(page).getByText(without(what))).toBeVisible();
    expect(claims(service)).toHaveLength(1);
  }
});
test("a claim does not arrive, and another device adds one with the same name: it is not taken for this one", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("claim", "page");
  await press(page, "Confirm");
  service.add("one", { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Example Camp", character: "Example Pilot", x: 1000, y: 2000 });
  await press(page, "Check my list");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Your list has no sub-fief with this name at this place. Press Confirm to try again.");
  await confirm(page);
  expect(service.list().fiefs).toHaveLength(2);
});
test("another tab has saved the same sub-fief: Confirm asks once before it adds a second one", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const { x, y } = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")).pin);
  service.add("one", { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Example Camp", character: "Example Pilot", x, y });
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("You already have a sub-fief with this name at this place. To add another one, press Confirm again.");
  expect(claims(service)).toHaveLength(0);
  await confirm(page);
  expect(service.list().fiefs).toHaveLength(2);
});
test("saved, but not in the list that others get yet: it does not say that it is on the map", async ({ page }) => {
  const service = await open(page);
  service.holdList();
  await toPreview(page);
  await press(page, "Confirm");
  await heading(page, "Your sub-fief is saved");
  await expect(panel(page).getByText("It may take a few minutes before other members see it.")).toBeVisible();
  await press(page, "Done");
  await press(page, "Remove Example Camp");
  await press(page, "Remove");
  await expect(panel(page).getByText("Example Camp was removed. Other members may still see it for a few minutes.")).toBeVisible(); // the list is not written yet either
});

// ---- closed while something is under way ----------------------------------------------------------------------------------------------

test("closed while it is saved: a line says so, and the map and the search stay as they are", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1500 } });
  await toPreview(page);
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await page.fill("#q", "nothing like this");
  await page.mouse.move(700, 400); await page.mouse.wheel(0, 600); // the member looks at something else
  await page.waitForTimeout(700);
  const view = page.url();
  await expect(page.locator("#toast")).toHaveText("Example Camp was saved.");
  await page.waitForTimeout(700); // the link is written half a second after the view has moved
  expect(page.url()).toBe(view);
  await expect(page.locator("#q")).toHaveValue("nothing like this");
  expect(service.list().fiefs).toHaveLength(1);
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
});
test("closed while it is saved, and it is refused: a line says so, and the panel says why when it is opened", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1500 } });
  await toPreview(page);
  service.fail("claim", { error: "full" });
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("Example Camp wasn't saved. Open My sub-fiefs to see why.");
  await openPanel(page);
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Example Camp wasn't saved. The map has no room for more sub-fiefs right now. Tell an admin, or try again later.");
});
const said = (page) => panel(page).getByRole("alert").filter({ hasText: /\S/ });
for (const [what, how, words] of [
  ["refused", { error: "full" }, "Example Camp wasn't saved. The map has no room for more sub-fiefs right now. Tell an admin, or try again later."],
  ["without an answer", "page", "It isn't clear whether Example Camp was saved. Check your list before you try again.Check my list"]
]) {
  test(`closed and opened again while it is saved, and that is ${what}: it says so with the name`, async ({ page }) => {
    const service = await open(page, { slow: { claim: 2500 } });
    await toPreview(page);
    service.fail("claim", how);
    await press(page, "Confirm");
    await press(page, "Close my sub-fiefs");
    await openPanel(page);
    await heading(page, "Saving…");
    await heading(page, "Show where your base is");
    await expect(said(page)).toHaveText(words);
  });
}
for (const [route, words, go] of [
  ["claim", "Your sub-fief wasn't saved.", async (page) => { await fill(page); await press(page, "Next"); await heading(page, "Show where your base is"); await setPin(page); await press(page, "Next"); await press(page, "Confirm"); }],
  ["replace", "Your new picture wasn't saved.", async (page) => { await press(page, "Back"); await press(page, "Back"); await press(page, "Add a picture to Example Camp"); await choose(page); await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible(); await press(page, "Save"); }],
  ["relinquish", "Your sub-fief wasn't removed.", async (page) => { await press(page, "Back"); await press(page, "Back"); await press(page, "Remove Example Camp"); await press(page, "Remove"); }]
]) {
  test(`closed and opened again, and the session ends during it (${route}): it says what was not done, and shows no name`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo, slow: { [route]: 2500 } });
    await toDetails(page);
    service.fail(route, { error: "session" });
    await go(page);
    await press(page, "Close my sub-fiefs");
    await openPanel(page);
    await heading(page, "You're signed out");
    await expect(said(page)).toContainText(/^Your (sub-fief|new picture) wasn't (saved|removed)\. Your session has ended\./);
    await expect(said(page)).toContainText(words);
    await nothingOf(page);
    await press(page, "Close");
    await openPanel(page);
    await heading(page, "You're signed out");
    await expect(said(page)).not.toContainText(words); // said once
  });
}
// #501: the session ends, or the member is blocked, while something is being saved. Its answer comes all the same: the member is told of it, without a name, and then
// nothing of theirs stays, in sight or out of it.
const OWN = { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Example Camp", member: "example-one", character: "Example Pilot", x: -120000, y: 60000, picture: `${"c".repeat(32)}.webp` };
const SAVES = {
  claim: { done: { status: 201, body: { fief: { ...OWN, id: "a9" }, published: true } }, words: ["Your sub-fief was saved.", "Your sub-fief wasn't saved."], prepare: () => {}, go: async (page) => { await toPreview(page); return "Confirm"; } },
  replace: { done: { status: 200, body: { fief: OWN, published: true } }, words: ["Your new picture was saved.", "Your new picture wasn't saved."], prepare: (s) => ownTwo(s), go: async (page) => { await openPanel(page); await press(page, "Add a picture to Example Camp"); await choose(page); await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible(); return "Save"; } },
  relinquish: { done: { status: 200, body: { removed: "a1", published: true } }, words: ["Your sub-fief was removed.", "Your sub-fief wasn't removed."], prepare: (s) => ownTwo(s), go: async (page) => { await openPanel(page); await press(page, "Remove Example Camp"); return "Remove"; } }
};
const ENDS = {
  "the session ends": { end: (service) => service.endSessions(), title: "You're signed out", why: (kept) => `Your session has ended. ${kept ? `${KEPT} ` : ""}${OPEN_AGAIN}` },
  "the member is blocked": { end: (service) => service.block("one"), title: "You can't add sub-fiefs", why: () => "You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin." }
};
const lookAgain = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
// The addresses of pictures in memory that the page has not let go of.
const countBlobs = (page) => page.addInitScript(() => {
  window.blobs = new Set();
  const { createObjectURL: make, revokeObjectURL: drop } = URL;
  URL.createObjectURL = (blob) => { const url = make.call(URL, blob); window.blobs.add(url); return url; };
  URL.revokeObjectURL = (url) => { window.blobs.delete(url); drop.call(URL, url); };
});
for (const [route, { done, words, prepare, go }] of Object.entries(SAVES)) for (const [what, { end, title, why }] of Object.entries(ENDS)) {
  for (const closed of [false, true]) for (const [i, how] of [done, { error: "busy", retryAfter: 30 }].entries()) {
    test(`${what} while a ${route} is on its way, the panel is ${closed ? "closed" : "open"}, and it is ${i ? "refused" : "done"}: it says so without a name, and nothing of the member stays`, async ({ page }) => {
      await countBlobs(page);
      const service = await open(page, { prepare, slow: { [route]: 2000 } });
      const button = await go(page);
      service.fail(route, how);
      const sent = page.waitForRequest((r) => r.url().endsWith(`/${route}`));
      await press(page, button);
      await sent;
      if (closed) await press(page, "Close my sub-fiefs");
      end(service);
      await lookAgain(page);
      await expect(page.locator("#layers .grp", { hasText: "Member sub-fiefs" })).toContainText("not shown"); // the page knows, and the answer is still on its way
      if (closed) await expect(page.locator("#toast")).toHaveText(words[i]);
      else {
        await heading(page, title);
        await expect(said(page)).toHaveText(`${words[i]} ${why(route === "claim" && i)}`);
      }
      const nothing = async () => {
        expect(await page.evaluate(() => /Example (Camp|Ice Camp|Pilot|Smith)|example-one/.test(document.documentElement.outerHTML))).toBe(false);
        await expect(page.locator("img[data-member]")).toHaveCount(0);
        expect(await page.evaluate(() => [...window.blobs])).toEqual([]);
      };
      await nothing();
      if (closed) { await openPanel(page); await heading(page, title); }
      await nothingOf(page);
      await nothing();
    });
  }
}
test("the list is refused without a reason while a claim is on its way: what came of it is said, and stays said when the list can be read again", async ({ page }) => {
  const service = await open(page, { slow: { claim: 2000 } });
  await toPreview(page);
  const sent = page.waitForRequest((r) => r.url().endsWith("/claim"));
  await press(page, "Confirm");
  await sent;
  service.fail("list", { status: 403, body: "<html>" });
  await lookAgain(page);
  await heading(page, "Your sub-fiefs can't be shown");
  await expect(said(page)).toHaveText("Your sub-fief was saved. Your sub-fiefs can't be loaded right now. Try again in a few minutes.");
  await nothingOf(page);
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("1 of 30 sub-fiefs", { timeout: 15_000 }); // it asks again by itself
  await expect(panel(page).getByText("Your sub-fief was saved.")).toBeVisible();
});
for (const [when, wait] of [["at once", false], ["later", true]]) {
  test(`the answer to a removal is lost, and the panel is closed and opened again ${when}: the list does not have it, and says that it was removed`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo, slow: { relinquish: wait ? 0 : 2500 } });
    await openPanel(page);
    await press(page, "Remove Example Camp");
    service.fail("relinquish", "lost");
    if (wait) await page.evaluate(() => { const box = document.querySelector(".fiefs"); [...box.querySelectorAll("button")].find((b) => b.textContent === "Remove").click(); box.querySelector(".close").click(); });
    else { await press(page, "Remove"); await press(page, "Close my sub-fiefs"); }
    if (wait) await expect(page.locator("#toast")).toHaveText("It isn't clear whether Example Camp was removed. Open My sub-fiefs to check.");
    await openPanel(page);
    await heading(page, "1 of 30 sub-fiefs");
    await expect(panel(page).getByText("Example Camp was removed. Other members may still see it for a few minutes.")).toBeVisible();
    await expect(said(page)).toHaveCount(0);
  });
}
test("the answer to a removal is lost and it was not done: the list still has it, and nothing says that it was removed", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { relinquish: 2500 } });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  service.fail("relinquish", "page");
  await press(page, "Remove");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await expect(said(page)).toHaveText("It isn't clear whether Example Camp was removed. Check your list.");
});
test("the answer to a new picture is lost, and the panel is closed and opened again: the list has a new one, and the panel says that and no more", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { replace: 2500 } });
  await openPanel(page);
  await press(page, "Add a picture to Example Camp");
  await choose(page);
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  service.fail("replace", "lost");
  await press(page, "Save");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await expect(panel(page).getByText("Example Camp has a new picture now.")).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});
test("the service says that a sub-fief is gone, and its list still has it: the sentence has its name", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { relinquish: 2500 } });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  service.fail("relinquish", { error: "fief" });
  await press(page, "Remove");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await expect(said(page)).toHaveText("Example Camp doesn't exist any more. Check your list.");
});
test("Escape closes the panel while something is saved, as the close button does", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1500 } });
  await toPreview(page);
  await press(page, "Confirm");
  await panel(page).getByRole("heading", { level: 3 }).press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#toast")).toHaveText("Example Camp was saved.");
  expect(claims(service)).toHaveLength(1);
});
test("what was said to a screen reader on one screen is not left standing on the next", async ({ page }) => {
  const slow = {};
  const service = await open(page, { slow });
  const live = panel(page).locator('.sr[role="status"]');
  await toDetails(page);
  await fill(page);
  await expect(live).toHaveText("Your picture is ready.");
  await press(page, "Back"); await press(page, "Back");
  await heading(page, "You have no sub-fiefs yet");
  await expect(live).toBeEmpty();
  await press(page, "Continue"); await press(page, "Next");
  await choose(page);
  await expect(live).toHaveText("Your picture is ready.");
  await press(page, "Close my sub-fiefs");
  slow.mine = 1500;
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  await expect(live).toBeEmpty();
  await heading(page, "Name your base and add a picture");
  await choose(page);
  await expect(live).toHaveText("Your picture is ready.");
  await press(page, "Close my sub-fiefs");
  slow.mine = 0;
  service.fail("mine", "lost");
  await openPanel(page);
  await heading(page, "Your sub-fiefs can't be shown");
  await expect(live).toBeEmpty();
});
test("refused after the panel was closed: a click on the map is a click on the map, and sets no pin", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1500 } });
  await toPreview(page);
  const spot = await freeSpot(page);
  service.fail("claim", { error: "place" });
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  const pin = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry")).pin);
  await expect.poll(pin).toBeNull(); // the answer is here
  await page.mouse.click(spot[0] + 60, spot[1]);
  await page.waitForTimeout(300); // fixed (#522): the press must set nothing, so there is nothing to wait for
  expect(await pin()).toBeNull();
  await openPanel(page);
  await heading(page, "Show where your base is");
  await setPin(page);
});
test("a large picture is made smaller before it is sent", async ({ page }) => {
  await open(page);
  const got = await page.evaluate(async () => {
    const { shrinkPicture } = await import("/js/fiefPanel.js");
    const canvas = Object.assign(document.createElement("canvas"), { width: 2400, height: 1200 });
    const ctx = canvas.getContext("2d");
    const noise = ctx.createImageData(2400, 1200);
    for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.floor(Math.random() * 256); // nothing a PNG could pack
    ctx.putImageData(noise, 0, 0);
    const large = await new Promise((done) => { canvas.toBlob(done, "image/png"); });
    const small = await shrinkPicture(large);
    const { width, height } = await createImageBitmap(small);
    return { large: large.size, smaller: small.size < large.size, type: small.type, width, height };
  });
  expect(got.large).toBeGreaterThan(3 * 1024 * 1024);
  expect(got).toMatchObject({ smaller: true, type: "image/webp", width: 1600, height: 800 });
});

test("the picture: how far it is, cancelled, refused, sent again", async ({ page }) => {
  const service = await open(page, { slow: { pictures: 3000 } });
  await toDetails(page);
  await panel(page).getByLabel("Base name").fill("Example Camp");
  await choose(page);
  await expect(panel(page).getByText(/^(Uploading… \d+%|Getting your picture ready…)$/)).toBeVisible({ timeout: 2000 });
  await press(page, "Next");
  await expect(panel(page).getByText("Your picture is still uploading. Wait until it's ready, then press Next.")).toBeVisible();
  await press(page, "Cancel");
  await expect(panel(page).getByRole("button", { name: "Choose a picture" })).toBeFocused();
  service.fail("pictures", { error: "picture-damaged" });
  await choose(page);
  await expect(panel(page).getByText("This picture is damaged and can't be opened. Choose another one.")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Try again" })).toBeHidden(); // the same file would be refused again
  service.fail("pictures", { error: "busy", retryAfter: 1 });
  await choose(page);
  await press(page, "Try again");
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  await filled(page);
});

test("the picture: all of it is sent and the answer takes long: it says so and something moves; what is shown is the service's own picture", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => { // a request that the check answers tells the page nothing of how much was sent
    const { send } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.send = function (body) { send.call(this, body); setTimeout(() => this.upload.onload?.(), 50); };
  });
  await open(page, { slow: { pictures: 2500 } });
  await toDetails(page);
  const file = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
    canvas.getContext("2d").fillRect(0, 0, 64, 64);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await choose(page, { name: "example.png", mimeType: "image/png", buffer: Buffer.from(file, "base64") });
  await expect(panel(page).getByText("This can take about 20 seconds.")).toBeVisible();
  await expect(panel(page).getByRole("status")).toHaveText("Your picture has been sent. It can take about 20 seconds to be ready.");
  const moving = () => panel(page).locator(".fiefs-bar i").evaluate((i) => i.getAnimations().some((a) => a.animationName === "sweep"));
  expect(await moving()).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await moving()).toBe(false);
  const shown = panel(page).getByRole("img", { name: "Your picture, as other members will see it" });
  await expect(shown).toBeVisible();
  expect(await shown.evaluate((i) => i.naturalWidth)).toBe(320); // not the 64 of the member's file
});

test("a name that cannot be used, or none: said at the field, and the keyboard is there", async ({ page }) => {
  const service = await open(page);
  await toDetails(page);
  await press(page, "Next");
  await expect(panel(page).getByText("Enter a base name.")).toBeVisible();
  await expect(panel(page).getByText("Choose a picture.", { exact: true })).toBeVisible();
  const name = panel(page).getByLabel("Base name");
  await expect(name).toBeFocused();
  await name.fill("Example <Camp>");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill("Example Camp");
  await expect(name).toHaveAttribute("aria-invalid", "false");
  expect(routes(service)).not.toContain("claim");
});

// ---- the member's list ----------------------------------------------------------------------------------------------------------------

const ownTwo = (service) => {
  service.add("one", { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Example Camp", character: "Example Pilot", x: -120000, y: 60000 });
  service.add("one", { id: "a2", map: "PolarCap", name: "Example Ice Camp", x: 20000, y: -31000 });
};
test("the list: shown on its map, a new picture, and removed after a question", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await press(page, "Show Example Ice Camp on the map");
  await expect(page).toHaveURL(/map=PolarCap/);
  await press(page, "Add a picture to Example Camp");
  await press(page, "Save");
  await expect(panel(page).getByText("Choose a picture.", { exact: true })).toBeVisible();
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  await press(page, "Done");
  await expect(panel(page).getByRole("button", { name: "Replace picture of Example Camp" })).toBeVisible();
  await press(page, "Remove Example Camp");
  await heading(page, "Remove Example Camp?");
  await press(page, "Back");
  expect(service.list().fiefs).toHaveLength(2);
  await press(page, "Remove Example Camp");
  await press(page, "Remove");
  await expect(panel(page).getByText("Example Camp was removed. Other members may still see it for about a minute.")).toBeVisible();
  await heading(page, "1 of 30 sub-fiefs");
  expect(service.list().fiefs.map((f) => f.id)).toEqual(["a2"]);
});
for (const [what, how] of [["was done", "lost"], ["was not done", "page"]]) {
  test(`the answer to a removal and to a new picture is lost, and it ${what}: "Check my list" says so`, async ({ page }) => {
    const done = how === "lost";
    const service = await open(page, { prepare: ownTwo });
    await openPanel(page);
    await press(page, "Add a picture to Example Camp");
    await choose(page);
    await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
    service.fail("replace", how);
    await press(page, "Save");
    await press(page, "Check my list");
    if (!done) { await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("This sub-fief doesn't have your new picture. Press Save to try again."); await press(page, "Save"); }
    if (done) { await heading(page, "2 of 30 sub-fiefs"); await expect(panel(page).getByText("Example Camp has a new picture now.")).toBeVisible(); } else { await heading(page, "Your new picture is saved"); await press(page, "Done"); }
    await press(page, "Remove Example Camp");
    service.fail("relinquish", how);
    await press(page, "Remove");
    await press(page, "Check my list");
    if (!done) { await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Example Camp wasn't removed. Press Remove to try again."); await press(page, "Remove"); }
    await heading(page, "1 of 30 sub-fiefs");
    await expect(panel(page).getByText(`Example Camp was removed. Other members may still see it for ${done ? "a few minutes" : "about a minute"}.`)).toBeVisible();
  });
}
// Every picture the service took, by its draft, in the order they came.
function drafts(page) {
  const all = [];
  page.on("response", (r) => { const draft = r.headers()["x-fief-draft"]; if (draft) all.push(draft); });
  return all;
}
const PICTURE_ALT = "Your picture, as other members will see it";
for (const [way, back] of [["Back", async (page) => { await press(page, "Back"); await press(page, "Continue"); }], ["the close button", async (page) => { await press(page, "Close my sub-fiefs"); await openPanel(page); }]]) {
  test(`a picture chosen for one sub-fief and left with ${way} is not the picture of another that is not saved yet`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo });
    await toDetails(page);
    await panel(page).getByLabel("Base name").fill("Example Hold");
    await press(page, "Next"); // without a picture it stays at this step
    await press(page, "Back");
    await press(page, "Back");
    await press(page, "Add a picture to Example Camp");
    await choose(page);
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
    await back(page);
    await expect(panel(page).getByRole("heading", { level: 3 })).not.toHaveText("Loading your sub-fiefs…");
    if (await panel(page).getByRole("heading", { level: 3 }).textContent() === "Which character owns this base?") await press(page, "Next");
    await heading(page, "Name your base and add a picture");
    await expect(panel(page).getByLabel("Base name")).toHaveValue("Example Hold");
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toHaveCount(0);
    await expect(panel(page).getByRole("button", { name: "Choose a picture" })).toBeVisible();
    await press(page, "Next");
    await expect(panel(page).getByText("Choose a picture.", { exact: true })).toBeVisible();
    expect(claims(service)).toHaveLength(0);
  });
}
for (const [what, end] of [["left with Back", (page) => press(page, "Back")], ["saved", async (page) => { await press(page, "Save"); await heading(page, "Your new picture is saved"); await press(page, "Done"); }]]) {
  test(`a new picture for one sub-fief, ${what}: another that is not saved yet keeps its own picture, name and pin`, async ({ page }) => {
    const taken = drafts(page);
    const service = await open(page, { prepare: ownTwo });
    await toDetails(page);
    await fill(page, "Example Hold");
    const own = await panel(page).getByRole("img", { name: PICTURE_ALT }).getAttribute("src");
    await press(page, "Next");
    await heading(page, "Show where your base is");
    await setPin(page);
    await press(page, "Back"); await press(page, "Back"); await press(page, "Back");
    await press(page, "Add a picture to Example Camp");
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toHaveCount(0); // and the other way round
    await choose(page);
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
    await end(page);
    await press(page, "Continue");
    await press(page, "Next");
    await expect(panel(page).getByLabel("Base name")).toHaveValue("Example Hold");
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toHaveAttribute("src", own);
    await press(page, "Next");
    await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
    await press(page, "Next");
    await confirm(page);
    expect(taken).toHaveLength(2);
    expect(claims(service).map((c) => c.draft)).toEqual([taken[0]]);
  });
}
test("a picture still on its way for one sub-fief stays with it while another one gets a new picture", async ({ page }) => {
  const taken = drafts(page);
  const service = await open(page, { prepare: ownTwo, slow: { pictures: 1500 } });
  await toDetails(page);
  await panel(page).getByLabel("Base name").fill("Example Hold");
  await choose(page);
  await press(page, "Back"); await press(page, "Back");
  await press(page, "Add a picture to Example Camp");
  await choose(page);
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  await press(page, "Done");
  await press(page, "Continue"); await press(page, "Next");
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await setPin(page);
  await press(page, "Next");
  await confirm(page);
  expect(claims(service).map((c) => c.draft)).toEqual([taken[0]]);
});
test("the panel is closed while a new picture is saved: it is saved for its sub-fief, and the one that is not saved yet has none", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { replace: 1200 } });
  await toDetails(page);
  await panel(page).getByLabel("Base name").fill("Example Hold");
  await press(page, "Back"); await press(page, "Back");
  await press(page, "Add a picture to Example Camp");
  await choose(page);
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  await press(page, "Save");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("The new picture of Example Camp was saved.");
  await openPanel(page);
  await press(page, "Next");
  await expect(panel(page).getByLabel("Base name")).toHaveValue("Example Hold");
  await expect(panel(page).getByRole("button", { name: "Choose a picture" })).toBeVisible();
  expect(service.list().fiefs.find((f) => f.id === "a1").picture).toBeTruthy();
});

for (const [what, how, end] of [
  ["saved", null, async (page) => { await heading(page, "Your new picture is saved"); await expect(panel(page).locator(".fief-card")).toContainText("Example Camp"); await press(page, "Done"); }],
  ["refused", { error: "busy", retryAfter: 30 }, (page) => expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("The new picture of Example Camp wasn't saved. Too many people are saving sub-fiefs right now. Try again in 30 seconds.")]
]) {
  test(`closed and opened again while a new picture is saved, and it is ${what}: that is said of its own sub-fief, and another one has a picture of its own`, async ({ page }) => {
    const taken = drafts(page);
    const service = await open(page, { prepare: ownTwo, slow: { replace: 2500 } });
    await openPanel(page);
    await press(page, "Add a picture to Example Camp");
    await choose(page);
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
    if (how) service.fail("replace", how);
    await press(page, "Save");
    await press(page, "Close my sub-fiefs");
    await openPanel(page);
    await heading(page, "Saving…");
    await end(page);
    await press(page, "Add a picture to Example Ice Camp");
    await heading(page, "Add a picture to Example Ice Camp");
    await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toHaveCount(0);
    await choose(page);
    await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
    await press(page, "Save");
    await heading(page, "Your new picture is saved");
    await expect(panel(page).locator(".fief-card")).toContainText("Example Ice Camp");
    expect(service.calls.filter((c) => c.route === "replace").map((c) => JSON.parse(Buffer.from(c.body).toString("utf8")))).toEqual([...(how ? [] : [{ id: "a1", draft: taken[0] }]), { id: "a2", draft: taken[1] }]); // one that is to fail does not reach the service
  });
}
test("closed and opened again while one is removed: another one is not open to change before that is over, and then keeps its own new picture", async ({ page }) => {
  const taken = drafts(page);
  const service = await open(page, { prepare: ownTwo, slow: { relinquish: 2500 } });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  await press(page, "Remove");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "Removing…");
  await expect(panel(page).getByRole("button", { name: /picture/ })).toHaveCount(0);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(panel(page).getByText("Example Camp was removed. Other members may still see it for about a minute.")).toBeVisible();
  await press(page, "Add a picture to Example Ice Camp");
  await choose(page);
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  expect(service.calls.filter((c) => c.route === "replace").map((c) => JSON.parse(Buffer.from(c.body).toString("utf8")))).toEqual([{ id: "a2", draft: taken[0] }]);
});
test("closed and opened again while one is removed, and that is refused: the list says so", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { relinquish: 2500 } });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  service.fail("relinquish", { error: "busy", retryAfter: 30 });
  await press(page, "Remove");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "Removing…");
  await heading(page, "2 of 30 sub-fiefs");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Example Camp wasn't removed. Too many people are saving sub-fiefs right now. Try again in 30 seconds.");
});
test("a claim is found in the list while a new picture is chosen for another sub-fief: that screen stays", async ({ page }) => {
  const slow = {};
  const service = await open(page, { prepare: ownTwo, slow });
  await lostClaim(page, service);
  slow.mine = 1500;
  await press(page, "Back"); await press(page, "Back"); await press(page, "Back"); await press(page, "Back");
  await press(page, "Add a picture to Example Ice Camp");
  await choose(page);
  await page.waitForTimeout(2000);
  await heading(page, "Add a picture to Example Ice Camp");
  await expect(panel(page).getByRole("img", { name: PICTURE_ALT })).toBeVisible();
  await press(page, "Back");
  await expect(panel(page).getByText("Example Camp was saved.")).toBeVisible();
});

// ---- another map chosen while the panel's own is still opening -------------------------------------------------------------------------

// Holds a map's places back until the returned function is called. `map`: as the page asks for it, a sietch with its number ("HaggaBasin-1").
async function hold(page, map) {
  let come;
  const held = new Promise((done) => { come = done; });
  await page.route((url) => url.pathname === "/api/map/data" && url.searchParams.get("map") === map, async (route) => { await held; await route.continue().catch(() => {}); });
  return come;
}
for (const [map, shown] of [["DeepDesert", false], ["HaggaBasin", true]]) {
  test(`Show, and then ${map} is chosen while the sub-fief's map is still opening: the view stays where the member put it, and the panel ${shown ? "stays" : "closes"}`, async ({ page }) => {
    await open(page, { prepare: ownTwo });
    await openPanel(page);
    await heading(page, "2 of 30 sub-fiefs");
    const come = await hold(page, "PolarCap");
    await press(page, "Show Example Ice Camp on the map");
    await goTo(page, map);
    await page.waitForTimeout(800); // the link is written half a second after the view has moved
    const view = page.url();
    come();
    await page.waitForTimeout(1200);
    expect(page.url()).toBe(view);
    await expect(panel(page)).toBeVisible({ visible: shown });
    if (shown) await heading(page, "2 of 30 sub-fiefs");
  });
}
test("Show, and then another sietch of the same map is chosen while it is opening: the view stays where the member put it", async ({ page }) => {
  const come = await hold(page, "HaggaBasin-1"); // before the page is opened: it reads the other maps ahead
  await open(page, { map: "PolarCap", prepare: ownTwo });
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await press(page, "Show Example Camp on the map");
  await toSietch(page, SIETCH_2);
  await page.waitForTimeout(800);
  const view = page.url();
  come();
  await page.waitForTimeout(1200);
  expect(page.url()).toBe(view);
  await heading(page, "2 of 30 sub-fiefs");
});
test("on a phone: Show, and then Remove is pressed while the map is opening: the question stays", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await asVisitor(page);
  await open(page, { prepare: ownTwo });
  await openPanel(page);
  const come = await hold(page, "PolarCap");
  await press(page, "Show Example Ice Camp on the map");
  await press(page, "Remove Example Camp");
  come();
  await page.waitForTimeout(1000);
  await heading(page, "Remove Example Camp?");
  await context.close();
});
test("another map is chosen while a claim is saved: it is saved where the pin was, and the view of the other map stays", async ({ page }) => {
  const service = await open(page, { slow: { claim: 2500 } });
  await toPreview(page);
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/fief-register/claim"));
  await press(page, "Confirm");
  await sent; // the member's own list is read before that
  await goTo(page, "PolarCap");
  await page.waitForTimeout(900);
  const view = page.url();
  await heading(page, "Your sub-fief is on the map");
  await page.waitForTimeout(900);
  expect(page.url()).toBe(view);
  expect(claims(service).map((c) => c.map)).toEqual(["HaggaBasin"]);
});
test("another map is chosen after Confirm and before the claim is sent: nothing is published, and the pin is asked for again", async ({ page }) => {
  const slow = {};
  const service = await open(page, { slow });
  await toPreview(page);
  slow.mine = 1500;
  await press(page, "Confirm");
  await goTo(page, "PolarCap");
  await page.waitForTimeout(2200);
  await heading(page, "Show where your base is");
  await expect(panel(page).getByText("You changed the map, so set your pin again at the Polar Sink.")).toBeVisible();
  expect(claims(service)).toHaveLength(0);
});
for (const [map, shown] of [["DeepDesert", false], ["PolarCap", true]]) {
  test(`Go to Hagga Basin, and then ${map} is chosen while it is still opening: the panel ${shown ? "says again where sub-fiefs go" : "closes"}`, async ({ page }) => {
    await open(page, { list: 1, map: "PolarCap", members: ONE });
    await openPanel(page);
    const come = await hold(page, "HaggaBasin-1");
    await press(page, "Go to Hagga Basin");
    await goTo(page, map);
    come();
    await page.waitForTimeout(800);
    await expect(panel(page)).toBeVisible({ visible: shown });
    expect(page.url()).toContain(`map=${map}`);
    if (shown) await expect(panel(page).getByRole("button", { name: "Go to Hagga Basin" })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Add a sub-fief" })).toHaveCount(0);
  });
}
test("closed at the preview and opened again on another map: the pin is shown again first, on its own map", async ({ page }) => {
  await open(page);
  await toPreview(page);
  await press(page, "Close my sub-fiefs");
  await goTo(page, "PolarCap");
  await openPanel(page);
  await heading(page, "Show where your base is");
  await expect.poll(() => page.url()).toContain("map=HaggaBasin");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await press(page, "Next");
  await confirm(page);
});
test("the map was moved while the panel was closed, and the pin is behind it now: it is brought into sight", async ({ page }) => {
  await open(page);
  await toPin(page);
  await setPin(page);
  const right = (await panel(page).boundingBox()).x + 100;
  const [x] = await freeSpot(page);
  await press(page, "Close my sub-fiefs");
  await page.mouse.move(500, 250);
  await page.mouse.down();
  await page.mouse.move(500 + right - x, 250, { steps: 8 });
  await page.mouse.up();
  await openPanel(page);
  await heading(page, "Show where your base is");
  await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
});
test("a sub-fief on a sietch that is not running: Show says so", async ({ page }) => {
  await open(page, { prepare: (s) => s.add("one", { id: "a1", map: "HaggaBasin", sietch: "Sietch Example", name: "Example Camp", character: "Example Pilot", x: 0, y: 0 }) });
  await openPanel(page);
  await press(page, "Show Example Camp on the map");
  await expect(panel(page).getByRole("alert")).toHaveText("Sietch Example isn't running right now. The map will show this sub-fief when it's back.");
});
test("removed elsewhere in the meantime: the list is read again and says so", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  service.remove("a1");
  await press(page, "Remove");
  await expect(panel(page).getByText("Example Camp was already removed.")).toBeVisible();
  await heading(page, "1 of 30 sub-fiefs");
});
test("changed by an admin while the panel is closed: the old list is never shown", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo, slow: { mine: 1500 } });
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  await press(page, "Close my sub-fiefs");
  service.remove("a1");
  service.change("a2", { name: "Example Hold" });
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  await expect(panel(page).getByText("Example Camp")).toHaveCount(0);
  await heading(page, "1 of 30 sub-fiefs");
  await expect(panel(page).getByText("Example Hold")).toBeVisible();
});
test("removed by an admin while the panel says that it is saved: the list does not have it, and says that it changed", async ({ page }) => {
  const service = await open(page);
  service.holdList();
  await toPreview(page);
  await press(page, "Confirm");
  await heading(page, "Your sub-fief is saved");
  service.remove(service.list().fiefs[0].id);
  await press(page, "Done");
  await heading(page, "You have no sub-fiefs yet");
  await expect(panel(page).getByText("Your list has changed.")).toBeVisible();
});
test("the character is gone while its entries are open: back to the list, which says so", async ({ page }) => {
  const members = { one: { name: "example-one", characters: [{ name: "Example Pilot", slot: 0, found: true }] } };
  const service = await open(page, { members, slow: { mine: 1000 } });
  await toDetails(page);
  await press(page, "Close my sub-fiefs");
  members.one.characters = [{ name: "Example Smith", slot: 1, found: true }];
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  await heading(page, "You have no sub-fiefs yet");
  await expect(panel(page).getByText("The character you chose can't be used any more.")).toBeVisible();
  expect(routes(service)).not.toContain("claim");
});
test("the list is looked at again after a while: it is read again", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await heading(page, "2 of 30 sub-fiefs");
  service.change("a1", { name: "Example Hold" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(panel(page).getByText("Example Hold")).toBeVisible();
  await expect(panel(page).getByText("Your list has changed.")).toBeVisible();
});
test("back at the list with nothing changed: it does not say that it has", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await press(page, "Add a picture to Example Camp");
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
  const asked = routes(service).filter((r) => r === "mine").length;
  await press(page, "Done");
  await expect.poll(() => routes(service).filter((r) => r === "mine").length).toBeGreaterThan(asked);
  await page.waitForTimeout(200);
  await heading(page, "2 of 30 sub-fiefs");
  await expect(panel(page).getByText("Your list has changed.")).toHaveCount(0);
});
test("the answer to a new picture is lost, and an admin took the sub-fief or its picture away: it is not called saved", async ({ page }) => {
  const service = await open(page, { prepare: (s) => { ownTwo(s); s.change("a1", { picture: `${"ab".repeat(16)}.webp` }); } });
  await openPanel(page);
  await press(page, "Replace picture of Example Camp");
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  service.fail("replace", "lost");
  await press(page, "Save");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.change("a1", { picture: undefined });
  await press(page, "Check my list");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("This sub-fief doesn't have your new picture. Press Save to try again.");
  service.fail("replace", "page");
  await press(page, "Save");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  service.remove("a1");
  await press(page, "Check my list");
  await expect(panel(page).getByText("Example Camp was already removed.")).toBeVisible();
  await heading(page, "1 of 30 sub-fiefs");
});
// #501: an answer was lost, and a second tab changed the same sub-fief meanwhile. Every new picture has a name of its own, so the list cannot say whose it is.
test("the answer to a new picture is lost, it never arrived, and a second tab saved another one: it is not called the one that was sent", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await press(page, "Add a picture to Example Camp");
  await choose(page);
  await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible();
  service.fail("replace", "page");
  await press(page, "Save");
  service.change("a1", { picture: `${"ab".repeat(16)}.webp` });
  await press(page, "Check my list");
  await heading(page, "2 of 30 sub-fiefs");
  await expect(panel(page).getByText("Example Camp has a new picture now.")).toBeVisible();
  await expect(panel(page)).not.toContainText("saved");
});
// #501: the first try was done and its answer lost, and what comes after it is refused, or the session is over.
const first = {
  replace: async (page, service) => { await press(page, "Add a picture to Example Camp"); await choose(page); await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible(); service.fail("replace", "lost"); await press(page, "Save"); await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible(); return "Save"; },
  relinquish: async (page, service) => { await press(page, "Remove Example Camp"); service.fail("relinquish", "lost"); await press(page, "Remove"); await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible(); return "Remove"; }
};
for (const [route, words] of [["replace", "Example Camp has a new picture now."], ["relinquish", "Example Camp was removed. Other members may still see it for a few minutes."]]) {
  test(`${route}: done, its answer lost, and the next try is refused: the page does not say that it was not done, and the list settles it`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo, slow: { [route]: 300 } });
    await openPanel(page);
    const again = await first[route](page, service);
    service.fail(route, { error: "busy", retryAfter: 30 });
    await press(page, again);
    const alert = panel(page).getByRole("alert").filter({ hasText: /\S/ });
    await expect(alert).toContainText("Too many people are saving sub-fiefs right now.");
    await expect(alert).not.toContainText("wasn't");
    service.fail(route, { error: "busy", retryAfter: 30 }); // and once more, with the panel closed during it
    await press(page, again);
    await press(page, "Close my sub-fiefs");
    await openPanel(page);
    await expect(panel(page).getByText(words)).toBeVisible();
    await expect(panel(page)).not.toContainText("wasn't");
  });
  test(`${route}: done, its answer lost, and the session ends at the next try: the page does not say that it was not done`, async ({ page }) => {
    const service = await open(page, { prepare: ownTwo, slow: { [route]: 2500 } });
    await openPanel(page);
    const again = await first[route](page, service);
    service.fail(route, { error: "session" });
    await press(page, again);
    await press(page, "Close my sub-fiefs");
    await openPanel(page);
    await heading(page, "You're signed out");
    await expect(said(page)).toHaveText(`It isn't clear whether your ${route === "replace" ? "new picture was saved" : "sub-fief was removed"}. Your session has ended. ${OPEN_AGAIN}`);
  });
}
// #503: and the session ends when the answer has been lost for a while: both are said.
for (const [route, what] of [["claim", "sub-fief was saved"], ["replace", "new picture was saved"], ["relinquish", "sub-fief was removed"]]) {
  test(`${route}: its answer is lost, and then the session ends: it says that, and still that the outcome isn't clear`, async ({ page }) => {
    const service = await open(page, { prepare: route === "claim" ? () => {} : ownTwo });
    if (route === "claim") await lostClaim(page, service); else { await openPanel(page); await first[route](page, service); }
    service.endSessions();
    await lookAgain(page);
    await heading(page, "You're signed out");
    await expect(said(page)).toHaveText(`It isn't clear whether your ${what}. Your session has ended. ${route === "claim" ? `${KEPT} ` : ""}${OPEN_AGAIN}`);
    await nothingOf(page);
  });
}
test("the answer to a claim is lost with the panel closed, and then the session ends: both are said when it is opened again", async ({ page }) => {
  const service = await open(page, { slow: { claim: 1000 } });
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await press(page, "Close my sub-fiefs");
  await expect(page.locator("#toast")).toHaveText("It isn't clear whether Example Camp was saved. Open My sub-fiefs to check.");
  service.endSessions();
  await lookAgain(page);
  await expect(page.locator("#toast")).toHaveText("It isn't clear whether your sub-fief was saved.");
  await openPanel(page);
  await heading(page, "You're signed out");
  await expect(said(page)).toHaveText(`It isn't clear whether your sub-fief was saved. Your session has ended. ${KEPT} ${OPEN_AGAIN}`);
  await nothingOf(page);
});
test("a lost answer that the list has settled is not brought up when the session ends", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await first.relinquish(page, service);
  await press(page, "Check my list");
  await heading(page, "1 of 30 sub-fiefs");
  service.endSessions();
  await lookAgain(page);
  await heading(page, "You're signed out");
  await expect(said(page)).toHaveText(`Your session has ended. ${OPEN_AGAIN}`);
});
test("a claim is refused with a 429 that is not in the service's words: it says that there were too many requests, and the next try saves it", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("claim", { status: 429, body: { success: false } });
  await press(page, "Confirm");
  await expect(said(page)).toHaveText("Too many requests from your network right now. Try again in a few minutes.");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toHaveCount(0); // nothing was done, so there is nothing to check
  await confirm(page);
  expect(service.list().fiefs).toHaveLength(1);
});
// The longest message of a screen that has little else, and as much again, as a wider font or a larger one may need more lines: none of it is cut, and the line above the button keeps its distance.
for (const [width, height] of [[1440, 900], [375, 812], [1280, 560]]) {
  test(`the message of a lost answer and an ended session has its room at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const service = await open(page);
    await lostClaim(page, service);
    service.endSessions();
    await lookAgain(page);
    await heading(page, "You're signed out");
    await page.setViewportSize({ width, height });
    await said(page).evaluate((box) => { box.append(` ${box.textContent}`); });
    await expect.poll(() => panel(page).evaluate((box) => {
      const part = (name) => box.querySelector(name).getBoundingClientRect();
      const told = box.querySelector(".fiefs-told");
      return { cut: told.scrollHeight - told.clientHeight, above: Math.round(part(".fiefs-foot").top - part(".fiefs-trouble").bottom), below: Math.round(box.getBoundingClientRect().bottom - part(".fiefs-foot").bottom) };
    })).toEqual({ cut: 0, above: 10, below: 1 });
  });
}
// #503: something before the service refuses a save. Whether the member may still see the sub-fiefs is for the list to say, and it is asked at once.
test("a claim is refused with a 403 that gives no reason: the list is read right after it, and the member can check", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const before = routes(service).filter((r) => r === "list").length;
  service.fail("claim", { status: 403, body: "<html><body>Forbidden</body></html>" });
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  await expect.poll(() => routes(service).filter((r) => r === "list").length).toBe(before + 1);
  await page.waitForTimeout(500);
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible(); // a good list takes nothing from the screen
});
test("a claim and then the list are refused with a 403 that gives no reason: everything goes, and it says what isn't clear", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const no = { status: 403, body: "<html><body>Forbidden</body></html>" };
  service.fail("claim", no); service.fail("list", no);
  await press(page, "Confirm");
  await heading(page, "Your sub-fiefs can't be shown");
  await expect(said(page)).toHaveText("It isn't clear whether your sub-fief was saved. Your sub-fiefs can't be loaded right now. Try again in a few minutes.");
  await nothingOf(page);
});
test("the answer to a new picture is lost, and another one is chosen: the first is not shown as the second", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  const again = async () => { await choose(page); await expect(panel(page).getByText("This is how other members will see it.")).toBeVisible(); };
  const lose = async (how) => { service.fail("replace", how); await press(page, "Save"); await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible(); };
  const says = (words) => expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText(words);
  await openPanel(page);
  await press(page, "Add a picture to Example Camp");
  await again();
  await lose("lost"); // saved, but the page does not know
  await again();
  await press(page, "Check my list");
  await says("Example Camp has a new picture now. Press Save to use this one instead.");
  await lose("page"); // this one is not saved, and the list has the first one
  await press(page, "Check my list");
  await says("This sub-fief doesn't have your new picture. Press Save to try again.");
  await lose("lost");
  await again();
  await lose("page"); // without a look at the list in between
  await press(page, "Check my list");
  await says("This sub-fief doesn't have your new picture. Press Save to try again.");
  await press(page, "Save");
  await heading(page, "Your new picture is saved");
});
test("a link to a place, and the panel is opened before the places are there: it stays open", async ({ page }) => {
  let send;
  const held = new Promise((done) => { send = done; });
  await page.route("**/api/map/data?*", async (route) => { await held; await route.continue().catch(() => {}); });
  const service = await withRegister(page, { origin: ORIGIN, sietch: SIETCH });
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}&sel=s%3Apoi%3Apoi-0`);
  await openPanel(page);
  await heading(page, "You have no sub-fiefs yet");
  send();
  await ready(page);
  await page.waitForTimeout(500);
  await expect(panel(page)).toBeVisible();
});
test("the answer to Confirm is lost, and an admin changed or removed the sub-fief: what the panel says is still true", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  const [{ id }] = service.list().fiefs;
  service.remove(id);
  await press(page, "Check my list");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Your list has no sub-fief with this name at this place. Press Confirm to try again.");
  await press(page, "Confirm"); // its picture went with it
  await heading(page, "Name your base and add a picture");
  await expect(panel(page).getByText("The picture you uploaded is no longer available. Choose it again.")).toBeVisible();
  await filled(page);
});
test("the limit: no more can be added, and it says what to do", async ({ page }) => {
  await open(page, { prepare: (s) => { for (let i = 0; i < 30; i++) s.add("one", { id: `b${i}`, map: "HaggaBasin", sietch: SIETCH, name: `Example Camp ${i}`, character: "Example Pilot", x: i * 1000, y: 0 }); } });
  await openPanel(page);
  await expect(panel(page).getByText("You've reached your limit of 30 sub-fiefs. Remove one before you add another.")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Add a sub-fief" })).toHaveCount(0);
});

// ---- when it cannot be shown ----------------------------------------------------------------------------------------------------------

test("signed out: it says so, and closes", async ({ page }) => {
  await open(page, { signed: false });
  await openPanel(page);
  await heading(page, "You're signed out");
  await press(page, "Close");
  await expect(panel(page)).toBeHidden();
});
// A page may be left open at a step, and who sits down at it next must not read there what the member before them entered.
const nothingOf = async (page) => {
  const shown = await panel(page).evaluate((box) => [box.textContent, ...[...box.querySelectorAll("input")].map((i) => i.value)].join(" "));
  expect(shown).not.toMatch(/Example Camp|Example Pilot|example-one/);
  await expect(panel(page).locator("img")).toHaveCount(0);
};
const stored = (page) => page.evaluate(() => sessionStorage.getItem("kynes.fief-entry"));
for (const [step, go] of [["the name", async (page) => { await toDetails(page); await fill(page); }], ["the pin", async (page) => { await toPin(page); await setPin(page); }], ["the preview", toPreview]]) {
  test(`the session ends while the panel is closed at ${step}: opened again, it shows nothing of the member before`, async ({ page }) => {
    const service = await open(page);
    await go(page);
    await press(page, "Close my sub-fiefs");
    service.endSessions();
    await openPanel(page);
    await heading(page, "You're signed out");
    await nothingOf(page);
    await expect(page.locator("#table")).not.toHaveClass(/picking/);
    await press(page, "Close");
    await openPanel(page);
    await heading(page, "You're signed out");
    await nothingOf(page);
  });
}
// Another map, or another sietch of the same one, shown while the panel is closed: the pin's own map has to open first, and that takes longer than the answer.
const SIETCH_2 = "Sietch Jacurutu";
const toSietch = async (page, name) => { await page.locator("#map-btn").click(); await page.locator('#map-list [data-map="HaggaBasin"]', { hasText: name }).click(); await expect(page.locator("#map-btn")).toContainText(name); };
for (const [step, go] of [["the pin", async (page) => { await toPin(page); await setPin(page); }], ["the preview", toPreview]]) {
  for (const [where, leave] of [["another map", (page) => goTo(page, "PolarCap")], ["another sietch", (page) => toSietch(page, SIETCH_2)]]) {
    test(`the session ends while the panel is closed at ${step} and ${where} is shown: no pin of the member before, and a click sets none`, async ({ page }) => {
      const service = await open(page);
      await go(page);
      await press(page, "Close my sub-fiefs");
      await leave(page);
      const before = await stored(page);
      const come = await hold(page, "HaggaBasin-1");
      service.endSessions();
      await openPanel(page);
      await heading(page, "You're signed out");
      come();
      await page.waitForTimeout(1000);
      await heading(page, "You're signed out");
      await nothingOf(page);
      await expect(page.locator("#table")).not.toHaveClass(/picking/);
      await page.mouse.click(...await freeSpot(page));
      await page.waitForTimeout(300); // fixed (#522): the press must set nothing, so there is nothing to wait for
      expect(await stored(page)).toBe(before);
    });
  }
}
for (const [what, { end, title }] of Object.entries(ENDS)) {
  test(`${what} while the pin's own map is still loading: it says so at once, and the pin does not come up`, async ({ page }) => {
    const service = await open(page);
    await toPin(page);
    await setPin(page);
    await press(page, "Close my sub-fiefs");
    await goTo(page, "PolarCap");
    const come = await hold(page, "HaggaBasin-1");
    await openPanel(page);
    await heading(page, "Loading Hagga Basin…"); // the member's list is there by now, and nothing of theirs is being read
    end(service);
    await lookAgain(page);
    await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText(title, { timeout: 2500 }); // the map is given up after some seconds, and the pin would come up then
    await nothingOf(page);
    come();
    await page.waitForTimeout(1000);
    await heading(page, title);
    await nothingOf(page);
    await expect(page.locator("#table")).not.toHaveClass(/picking/);
  });
}
for (const [step, go] of [["the pin", async (page) => { await toPin(page); await setPin(page); }], ["the preview", toPreview]]) {
  test(`closed at ${step}, and the pin's own map does not load: after a few seconds it goes on, and says nothing that is not true`, async ({ page }) => {
    await open(page);
    await go(page);
    await press(page, "Close my sub-fiefs");
    await goTo(page, "PolarCap");
    const come = await hold(page, "HaggaBasin-1");
    await openPanel(page);
    await heading(page, "Loading Hagga Basin…"); // the list is there by now: it is the map that is waited for
    await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Show where your base is", { timeout: 9000 });
    await expect(panel(page).getByText(/^Pin set\./)).toBeVisible();
    await press(page, "Next");
    await heading(page, "Check your sub-fief");
    come();
  });
}
for (const [step, go, next] of [["the name", async (page) => { await toDetails(page); await fill(page); }, "Name your base and add a picture"], ["the preview", toPreview, "Show where your base is"]]) {
  test(`opened again at ${step}: until the service has answered there is no name and no pin, and when it does not answer neither`, async ({ page }) => {
    const slow = {};
    const service = await open(page, { slow });
    await go(page);
    await press(page, "Close my sub-fiefs");
    slow.mine = 1500;
    await openPanel(page);
    await heading(page, "Loading your sub-fiefs…");
    await nothingOf(page);
    await expect(page.locator("#table")).not.toHaveClass(/picking/);
    await heading(page, next);
    await press(page, "Close my sub-fiefs");
    slow.mine = 0;
    service.fail("mine", "lost");
    await openPanel(page);
    await heading(page, "Your sub-fiefs can't be shown");
    await nothingOf(page);
    await expect(page.locator("#table")).not.toHaveClass(/picking/);
    await press(page, "Try again");
    await heading(page, next); // and nothing is lost
  });
}
test("opened again, and the answer is quick: the panel keeps its size, and no word of loading flashes up", async ({ page }) => {
  await open(page);
  await toDetails(page);
  await fill(page);
  const { height } = await panel(page).boundingBox();
  await press(page, "Close my sub-fiefs");
  const first = await page.evaluate(() => {
    document.querySelector(".fiefs-open").click();
    const box = document.querySelector(".fiefs");
    return { heading: box.querySelector("h3").textContent, seen: getComputedStyle(box.querySelector("h3")).opacity, height: box.getBoundingClientRect().height };
  });
  expect(first).toEqual({ heading: "Loading your sub-fiefs…", seen: "0", height });
  await filled(page);
});
test("blocked while the panel is closed at a step: opened again, it says so, and nothing is left in the tab's storage", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  await press(page, "Close my sub-fiefs");
  expect(await stored(page)).toContain("Example Camp");
  service.block("one");
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await expect.poll(() => stored(page)).toBeNull(); // before the panel is even opened
  await openPanel(page);
  await heading(page, "You can't add sub-fiefs");
  await nothingOf(page);
});
test("blocked without a new sign-in, while the panel is closed at a step", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  await press(page, "Close my sub-fiefs");
  service.fail("mine", { error: "blocked" });
  await openPanel(page);
  await heading(page, "You can't add sub-fiefs");
  await nothingOf(page);
  expect(await stored(page)).toBeNull();
});
test("a token that is refused: the panel shows nothing of what the tab's storage keeps, and only the same member gets it back", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  const again = async (who) => { await page.goto("about:blank"); await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token(who)}`); await ready(page); };
  service.fail("session", { error: "sign-in" });
  await again("one");
  await openPanel(page);
  await heading(page, "You're signed out");
  await nothingOf(page);
  expect(await stored(page)).toContain("Example Camp"); // a token is refused when it is too old too: what the member typed is not lost for that
  await again("one");
  await openPanel(page);
  await filled(page);
  await again("two");
  await expect.poll(() => stored(page)).toBeNull();
});
test("the map is opened without a token: what was typed is deleted, and the same member does not get it back either", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  expect(await stored(page)).toContain("Example Camp");
  const again = async (token) => { await page.goto("about:blank"); await page.goto(`${ORIGIN}/#map=HaggaBasin${token}`); await ready(page); };
  await again("");
  await expect.poll(() => stored(page)).toBeNull();
  await openPanel(page);
  await nothingOf(page);
  await again(`&fief-token=${service.token("one")}`);
  await openPanel(page);
  await expect(panel(page)).toContainText("You have no sub-fiefs yet"); // the list, and not the step that was left
  await expect(panel(page)).not.toContainText("Example Camp");
  await panel(page).getByRole("button", { name: "Add a sub-fief" }).click();
  await panel(page).getByRole("button", { name: "Next" }).click();
  await expect(panel(page).getByLabel("Base name")).toHaveValue("");
});
test("blocked in the middle: it says so at once, nothing that was entered stays, and the next sign-in says the same", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.block("one");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Your sub-fief wasn't saved. You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin.");
  await heading(page, "You can't add sub-fiefs");
  await nothingOf(page);
  expect(await stored(page)).toBeNull();
  expect(service.list().fiefs).toHaveLength(0);
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await heading(page, "You can't add sub-fiefs");
  await expect(panel(page).getByText("You can't see members' sub-fiefs, and you can't add or change your own. If you think this is a mistake, contact an admin.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("kynes.fief-entry"))).toBeNull(); // nothing of this member is left for the next one
});
test("blocked, and then unblocked: the old session has ended, and after the next sign-in everything works again", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.block("one");
  await press(page, "Confirm");
  await heading(page, "You can't add sub-fiefs");
  service.unblock("one");
  await press(page, "Close");
  await openPanel(page);
  await heading(page, "You're signed out");
  await nothingOf(page);
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await heading(page, "You have no sub-fiefs yet");
});
test("the session ends at the preview: nothing to confirm any more, and after the next sign-in the entries are there", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.endSessions();
  await press(page, "Confirm");
  await expect(panel(page).getByRole("alert").filter({ hasText: /\S/ })).toHaveText(`Your sub-fief wasn't saved. Your session has ended. ${KEPT} ${OPEN_AGAIN}`);
  await expect(panel(page).getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await expect(panel(page).getByRole("heading", { level: 3 })).toBeFocused();
  await nothingOf(page);
  await press(page, "Close");
  await openPanel(page);
  await heading(page, "You're signed out");
  await expect(panel(page).getByText(KEPT)).toBeVisible();
  await page.goto("about:blank");
  await page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token()}`);
  await ready(page);
  await openPanel(page);
  await filled(page);
});
// #503: the member does what the sentence says, in its order, and is signed out of the website too. The map that is opened before the sign-in there gets no token.
test("the session ends, and the member does what the panel says: what it said is kept is there", async ({ page }) => {
  const service = await open(page);
  await toPreview(page);
  service.endSessions();
  await lookAgain(page);
  await heading(page, "You're signed out");
  const words = await said(page).textContent();
  expect(words).toContain("What you entered is kept");
  const go = async (token) => { await page.goto("about:blank"); await page.goto(`${ORIGIN}/#map=HaggaBasin${token}`); await ready(page); await page.waitForTimeout(500); };
  if (words.search(/Reload|open the map/) < words.search(/sign(ed)? in/)) await go("");
  await go(`&fief-token=${service.token()}`);
  await openPanel(page);
  await filled(page);
});
for (const [who, next] of [["another member signs in", (page, service) => page.goto(`${ORIGIN}/#map=HaggaBasin&fief-token=${service.token("two")}`)], ["the map is opened signed out", (page) => page.goto(`${ORIGIN}/#map=HaggaBasin`)]]) {
  test(`${who} in the same tab: what was entered before is deleted, before the panel is even opened`, async ({ page }) => {
    const service = await open(page);
    await toPreview(page);
    await page.goto("about:blank");
    await next(page, service);
    await ready(page);
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("kynes.fief-entry"))).toBeNull();
  });
}
test("the session ends while the list is up: what may be out of date is not left standing", async ({ page }) => {
  const service = await open(page, { prepare: ownTwo });
  await openPanel(page);
  await press(page, "Remove Example Camp");
  service.endSessions();
  await press(page, "Back");
  await heading(page, "You're signed out");
  await expect(panel(page).getByText("Example Camp")).toHaveCount(0);
});
test("a token that is refused, as after a restore: it says to wait and to open the map again", async ({ page }) => {
  await open(page, { prepare: (s) => s.fail("session", { error: "sign-in" }) });
  await openPanel(page);
  await heading(page, "You're signed out");
  await expect(panel(page).getByText(`You couldn't be signed in. Wait a minute. ${OPEN_AGAIN}`)).toBeVisible();
});
test("a service that is down: Try again reads the list", async ({ page }) => {
  const service = await open(page);
  service.fail("mine", "page"); // the sign-in at the start gave the list; reading it again fails
  await openPanel(page);
  await heading(page, "Your sub-fiefs can't be shown");
  await press(page, "Try again");
  await heading(page, "You have no sub-fiefs yet");
});
test("closed and opened again while the first answer is still on its way: the list comes, and nothing breaks", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await open(page, { slow: { session: 4000 }, prepare: ownTwo });
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  await press(page, "Close my sub-fiefs");
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  await heading(page, "2 of 30 sub-fiefs");
  expect(errors).toEqual([]);
});
test("opened before the client's file is there: one client signs in, once", async ({ page }) => {
  let come;
  const held = new Promise((done) => { come = done; });
  await page.route("**/js/fiefRegister.js*", async (route) => { await held; await route.continue(); });
  const service = await open(page);
  await openPanel(page);
  await heading(page, "Loading your sub-fiefs…");
  come();
  await heading(page, "You have no sub-fiefs yet");
  await press(page, "Add a sub-fief");
  await press(page, "Next");
  await fill(page); // and the session it got is the one that is used
  expect(routes(service).filter((r) => r === "session")).toHaveLength(1);
});
test("the client's file does not come: it says so, and the next try gets it", async ({ page }) => {
  let refuse = true;
  await page.route("**/js/fiefRegister.js*", (route) => (refuse ? route.abort() : route.continue()));
  await open(page);
  await openPanel(page);
  await expect(panel(page).getByText("This panel couldn't be loaded. Check your internet connection, then try again.")).toBeVisible();
  refuse = false;
  await press(page, "Try again");
  await heading(page, "You have no sub-fiefs yet");
});

// ---- what an error covers -------------------------------------------------------------------------------------------------------------

test("on a phone an error takes room, and the pin, the heading and the words stay in sight", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await asVisitor(page);
  const service = await open(page);
  // the place of the map that is under a point of the window, as the page itself says it
  const under = async (x, y) => { await page.mouse.move(x, y); return (await page.locator("#cursor").textContent()).replace(/^.* · /, "").split(", ").map((v) => Number(v.replaceAll(",", ""))); };
  const seen = async (screen) => {
    const pin = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kynes.fief-entry"))?.pin);
    const box = await panel(page).boundingBox();
    const bar = await page.locator("#bar").boundingBox();
    if (pin) {
      const [[, y1], [, y2]] = [await under(60, 112), await under(60, 136)];
      const tip = 112 + ((pin.y - y1) / (y2 - y1)) * 24;
      expect(tip, `${screen}: the tip of the pin`).toBeLessThan(box.y - 4);
      expect(tip, `${screen}: the head of the pin`).toBeGreaterThan(bar.y + bar.height + 40);
    }
    const head = await panel(page).getByRole("heading", { level: 3 }).boundingBox();
    const body = await panel(page).locator(".fiefs-body").boundingBox();
    expect(head.y, `${screen}: the heading`).toBeGreaterThanOrEqual(body.y);
    const words = await panel(page).getByRole("alert").filter({ hasText: /\S/ }).first().boundingBox();
    expect(words.y >= body.y && words.y + words.height <= box.y + box.height, `${screen}: the words`).toBe(true);
  };
  await toDetails(page);
  service.fail("pictures", { error: "picture-damaged" });
  await panel(page).getByLabel("Base name").fill("Example Camp");
  await choose(page);
  await expect(panel(page).getByText(/This picture is damaged/)).toBeVisible();
  await seen("the picture");
  await fill(page);
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await press(page, "Next");
  await seen("no pin");
  await setPin(page);
  await press(page, "Next");
  service.fail("claim", { error: "busy", retryAfter: 30 });
  await press(page, "Confirm");
  await seen("busy");
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  await seen("the answer is lost");
  service.endSessions();
  await press(page, "Confirm");
  await expect(panel(page).getByText(/^It isn't clear whether your sub-fief was saved\. Your session has ended\./)).toBeVisible();
  await seen("the session is over");
  await context.close();
});
test("on a phone, text that goes on below the edge fades out there, and at its end nothing does", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await asVisitor(page);
  const service = await open(page);
  // what lies across the lower edge of what scrolls, and whether that edge fades
  const edge = async (screen) => {
    const got = await panel(page).locator(".fiefs-body").evaluate((body) => {
      const end = body.getBoundingClientRect().bottom;
      const cut = [...body.querySelectorAll("p, h3, button, .fief-card, .fiefs-frame")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > end + 1; });
      const style = getComputedStyle(body);
      return { cut: cut.length > 0, fades: style.maskImage !== "none" && style.getPropertyValue("--below") !== "" };
    });
    expect(got.fades, `${screen}: the edge fades where something goes on below it`).toBe(got.cut);
    return got.cut;
  };
  const seen = [];
  await toDetails(page);
  service.fail("pictures", { error: "picture-damaged" });
  await panel(page).getByLabel("Base name").fill("Example Camp");
  await choose(page);
  await expect(panel(page).getByText(/This picture is damaged/)).toBeVisible();
  seen.push(await edge("the picture"));
  await expect(panel(page).getByRole("button", { name: "Choose another picture" })).toBeInViewport({ ratio: 1 }); // the way on is in sight, and whole
  await fill(page);
  await press(page, "Next");
  await heading(page, "Show where your base is");
  await press(page, "Next");
  seen.push(await edge("no pin"));
  await setPin(page);
  await press(page, "Next");
  await heading(page, "Check your sub-fief");
  service.fail("claim", "lost");
  await press(page, "Confirm");
  await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible();
  seen.push(await edge("the answer is lost"));
  expect(seen).toContain(true); // or this check looks at nothing
  await panel(page).locator(".fiefs-body").evaluate((body) => { body.scrollTop = body.scrollHeight; });
  await expect.poll(() => panel(page).locator(".fiefs-body").evaluate((body) => getComputedStyle(body).getPropertyValue("--above"))).not.toBe(""); // now it goes on above
  expect(await edge("the end of it")).toBe(false);
  await context.close();
});
test("on a phone the line that says what came of it does not lie over the map's own buttons", async ({ browser }) => {
  for (const [width, height] of [[375, 812], [320, 568], [812, 375]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await asVisitor(page);
    const service = await open(page, { slow: { claim: 900 } });
    await toPreview(page);
    service.fail("claim", "lost");
    await press(page, "Confirm");
    await press(page, "Close my sub-fiefs");
    await expect(page.locator("#toast")).toHaveText("It isn't clear whether Example Camp was saved. Open My sub-fiefs to check."); // the longest of them
    const [line, tools] = [await page.locator("#toast").boundingBox(), await page.locator("#maptools").boundingBox()];
    const apart = line.y + line.height <= tools.y || line.x + line.width <= tools.x;
    expect(apart, `${width} by ${height}: ${JSON.stringify({ line, tools })}`).toBe(true);
    expect(line.y).toBeGreaterThan(0);
    await context.close();
  }
});

// ---- the fonts ------------------------------------------------------------------------------------------------------------------------

test("a step title is in the heading face, a name in it as it was written, and a screen reader gets the words as written", async ({ page }) => {
  await asVisitor(page);
  const service = await open(page);
  service.add("one", { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: "Éxample Camp", character: "Example Pilot", x: -120000, y: 60000 });
  const face = (where) => where.evaluate((el) => {
    const s = getComputedStyle(el);
    return { face: s.fontFamily.split(",")[0].replaceAll('"', ""), size: parseFloat(s.fontSize), weight: s.fontWeight, capitals: s.textTransform, spacing: (parseFloat(s.letterSpacing) || 0) / parseFloat(s.fontSize) };
  });
  const title = panel(page).getByRole("heading", { level: 3 });
  const cdp = await page.context().newCDPSession(page);
  const spoken = async () => (await cdp.send("Accessibility.getFullAXTree")).nodes.filter((n) => n.role?.value === "heading").map((n) => n.name?.value); // what the browser itself hands on
  if (!narrow(page)) expect((await face(page.locator(".fiefs-open"))).weight, "the button on the map").toBe("400");
  await openPanel(page);
  await heading(page, "1 of 30 sub-fiefs");
  const plain = await face(panel(page).locator(".fiefs-body p, .fiefs-body li").first());
  const head = { face: "Dune Rise", size: 12.25, weight: "400", capitals: "uppercase", spacing: expect.closeTo(0.02, 3) };
  expect(await face(title)).toEqual(head);
  expect(await spoken()).toContain("1 of 30 sub-fiefs");
  expect((await face(panel(page).locator(".fiefs-item b"))).weight, "a name in the list").toBe("600");
  expect((await face(panel(page).getByRole("button", { name: "Add a sub-fief" }))).spacing, "the main button").toBeCloseTo(0.04, 3);
  for (const [button, words] of [["Add a picture to Éxample Camp", "Add a picture to Éxample Camp"], ["Remove Éxample Camp", "Remove Éxample Camp?"]]) {
    await press(page, button);
    await heading(page, words);
    expect(await face(title), words).toEqual(head);
    expect(await face(title.getByText("Éxample Camp", { exact: true })), words).toMatchObject({ face: plain.face, capitals: "none", spacing: 0 });
    expect(await spoken(), words).toContain(words);
    await press(page, "Back");
  }
});

test("a title of more than one line leaves the buttons in sight on a phone, with larger text too", async ({ browser }) => {
  for (const [height, text] of [[812, 16], [812, 24], [568, 24]]) {
    const context = await browser.newContext({ viewport: { width: 375, height }, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await asVisitor(page);
    const service = await open(page);
    await page.evaluate((px) => { document.documentElement.style.fontSize = `${px * 0.875}px`; }, text); // as the browser's own text size does: every size follows it
    const long = "Example Camp With A Name Of Forty Letter";
    service.add("one", { id: "a1", map: "HaggaBasin", sietch: SIETCH, name: long, character: "Example Pilot", x: -120000, y: 60000 });
    await openPanel(page);
    for (const button of [`Add a picture to ${long}`, `Remove ${long}`]) {
      await press(page, button);
      const at = `${height} high, text of ${text} px: ${button}`;
      const title = panel(page).getByRole("heading", { level: 3 });
      expect(await title.evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)), at).toBeGreaterThan(1.8);
      const [box, body, words] = [await panel(page).boundingBox(), await panel(page).locator(".fiefs-body").boundingBox(), await title.boundingBox()];
      expect(words.y >= body.y && words.y + words.height <= body.y + body.height, `${at}: the title`).toBe(true);
      for (const b of await panel(page).locator(".fiefs-foot button").all()) {
        const q = await b.boundingBox();
        expect(q.y >= body.y + body.height - 1 && q.y + q.height <= Math.min(box.y + box.height, height) + 0.5 && q.x >= 0 && q.x + q.width <= 375, `${at}: ${await b.textContent()}`).toBe(true);
      }
      await press(page, "Back");
    }
    await context.close();
  }
});

// ---- every window and every look ------------------------------------------------------------------------------------------------------

for (const [theme, mode] of LOOKS) {
  for (const [w, h] of [[320, 568], [375, 812], [768, 1024], [1440, 900], [375, 320], [812, 375]]) {
    test(`${theme} ${mode}, ${w} by ${h}: every step is in the window, its buttons too, and axe finds nothing`, async ({ browser }) => {
      test.slow();
      const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, reducedMotion: "reduce" });
      const page = await context.newPage();
      await asVisitor(page);
      await page.addInitScript(([t, m]) => { localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
      const service = await open(page);
      const sound = async (screen) => {
        const wrong = await panel(page).evaluate((box, least) => {
          const r = box.getBoundingClientRect();
          const out = [];
          if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push("panel outside the window");
          for (const b of box.querySelectorAll(".fiefs-foot button, .close")) { const q = b.getBoundingClientRect(); if (q.left < r.left || q.right > r.right + 0.5 || q.bottom > r.bottom + 0.5 || q.width < least || q.height < least) out.push(`button ${b.textContent}`); }
          const body = box.querySelector(".fiefs-body");
          if (body.scrollWidth > body.clientWidth + 1) out.push("sideways scrolling");
          if (body.clientHeight < 60) out.push("no room for the words");
          if (document.documentElement.scrollWidth > innerWidth) out.push("the page scrolls sideways");
          return out;
        }, w > 900 ? 32 : 44); // a finger's size wherever a finger is likely, and the page's own size for a mouse
        expect(wrong, screen).toEqual([]);
        // the canvas is out of sight for axe: it cannot judge the contrast of a panel that lies over one
        await page.evaluate(() => { document.querySelector("#table").style.visibility = "hidden"; });
        const { violations } = await new AxeBuilder({ page }).include(".fiefs").analyze();
        await page.evaluate(() => { document.querySelector("#table").style.visibility = ""; });
        expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}: ${n.failureSummary}`)), screen).toEqual([]);
      };
      await openPanel(page); await heading(page, "You have no sub-fiefs yet"); await sound("empty");
      await press(page, "Add a sub-fief"); await sound("character");
      await press(page, "Next"); await sound("details");
      await press(page, "Next"); await sound("details, with faults");
      await fill(page); await sound("details, filled");
      await press(page, "Next"); await heading(page, "Show where your base is"); await sound("pin");
      await press(page, "Next"); await sound("pin, missing");
      await setPin(page); await sound("pin set");
      await press(page, "Next"); await sound("check");
      service.fail("claim", "page"); await press(page, "Confirm"); await expect(panel(page).getByRole("button", { name: "Check my list" })).toBeVisible(); await sound("check, failed");
      await confirm(page); await sound("saved");
      await press(page, "Done"); await heading(page, "1 of 30 sub-fiefs"); await sound("list");
      await press(page, "Remove Example Camp"); await sound("remove");
      await context.close();
    });
  }
}

// The client of a sub-fief register (#479) in the real page, against a stand-in of the service in memory (scripts/fake-register.js). There is no screen for it yet.

import { test, expect, hideHint, ready } from "./fixtures.js";
import { createFakeRegister } from "../scripts/fake-register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const ORIGIN = "http://127.0.0.1:8083"; // the fourth server of playwright.config.js: it has a list of sub-fiefs

// The page as a site with a register serves it: marked, and with the service beside it. `calls`: the ones the service answers, if not all.
async function withRegister(page, calls = "**") {
  const service = createFakeRegister({ origin: ORIGIN });
  await page.route(`${ORIGIN}/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('<html lang="en"', '<html lang="en" data-fief-register="1"') });
  });
  await page.route(`**/api/fief-register/${calls}`, async (route) => {
    const request = route.request();
    const headers = await request.allHeaders();
    const upload = request.url().endsWith("/pictures");
    const body = request.postDataBuffer() ?? (upload ? FAKE_PICTURE : undefined); // a browser may not tell a check the bytes of a file it sends
    await route.fulfill(service.answer({ method: request.method(), path: new URL(request.url()).pathname, headers: { ...headers, ...(upload ? { "content-length": String(body.length) } : {}) }, body }));
  });
  return service;
}

test("the token leaves the address before the map writes its link, and is nowhere afterwards", async ({ page }) => {
  const service = await withRegister(page);
  const token = service.token();
  const seen = [];
  page.on("console", (m) => seen.push(m.text()));
  page.on("request", (r) => seen.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ""}`));
  await page.addInitScript(() => {
    window.written = [];
    const replace = history.replaceState;
    history.replaceState = function (...a) { replace.apply(this, a); window.written.push(location.href); };
  });
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6&fief-token=${token}&sel=m%3A1`);
  await ready(page);
  await expect(page.locator("#dossier h3")).toHaveText("Sandstone Hold"); // the rest of the link still counts
  await page.locator("#dossier").getByRole("button", { name: "Copy link" }).click();
  const written = await page.evaluate(() => window.written);
  expect(written[0]).toBe(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6&sel=m%3A1`);
  expect(written.join()).not.toContain("fief-token");
  expect(page.url()).not.toContain("fief-token");
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state, document.documentElement.outerHTML]));
  for (const text of [kept, ...seen]) expect(text).not.toContain(token);
  expect(service.calls).toEqual([]); // nothing asks the register yet
});

test("the client works under the page's own policy: sign in, a picture, claim, a new picture, remove", async ({ page }) => {
  const service = await withRegister(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin`);
  await ready(page);
  const got = await page.evaluate(async ({ token, bytes }) => {
    const { createRegister, signInWith } = await import("/js/fiefRegister.js");
    const register = createRegister({ signIn: signInWith(token), maps: () => ["HaggaBasin", "DeepDesert", "PolarCap"] });
    const file = new File([new Uint8Array(bytes)], "example.webp");
    const mine = await register.mine();
    const { draft, picture } = await register.picture(file);
    const image = await createImageBitmap(picture);
    const ask = { character: "Example Pilot", name: "Example Camp", map: "HaggaBasin", x: -95000, y: -70000, draft };
    const claimed = await register.claim(ask);
    const again = await register.claim(ask);
    const next = await register.picture(file);
    const replaced = await register.replace({ id: claimed.fief.id, draft: next.draft });
    const own = (await register.mine()).fiefs;
    const removed = await register.relinquish(claimed.fief.id);
    const refused = await register.replace({ id: claimed.fief.id, draft: "0".repeat(32) }).catch((e) => e.text);
    return { member: mine.member.name, width: image.width, claimed, again, replaced, own, removed, refused };
  }, { token: service.token(), bytes: [...FAKE_PICTURE] });
  expect(got.member).toBe("example-one");
  expect(got.width).toBe(320);
  expect(got.claimed.fief.name).toBe("Example Camp");
  expect(got.again).toEqual(got.claimed);
  expect(got.own).toEqual([got.replaced.fief]);
  expect(got.removed).toEqual({ removed: got.claimed.fief.id, published: true });
  expect(got.refused).toBe("The picture you uploaded is no longer available. Choose it again.");
  expect(service.list().fiefs).toEqual([]);
  expect(errors.filter((e) => !/404/.test(e))).toEqual([]); // the one refusal above
});

test("an upload says how much has been sent", async ({ page }) => {
  // The picture goes over the network to the map itself, which has no such address: what a check answers in a service's place is never sent, and has no progress.
  const service = await withRegister(page, "session");
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin`);
  await ready(page);
  const got = await page.evaluate(async (token) => {
    const { createRegister, signInWith } = await import("/js/fiefRegister.js");
    const register = createRegister({ signIn: signInWith(token), maps: () => ["HaggaBasin", "PolarCap"] });
    const sent = [];
    const name = await register.picture(new Blob([new Uint8Array(200_000)]), { onProgress: (share) => sent.push(share) }).then(() => "none", (e) => e.name);
    return { sent, name };
  }, service.token());
  expect(got.name).toBe("RegisterError");
  expect(got.sent.at(-1)).toBe(1);
  expect([...got.sent].sort((a, b) => a - b)).toEqual(got.sent);
});

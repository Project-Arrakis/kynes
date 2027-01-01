// The client of a sub-fief register (#479) in the real page, against a stand-in of the service in memory (scripts/fake-register.js). There is no screen for it yet.

import { test, expect, hideHint, ready } from "./fixtures.js";
import { createFakeRegister } from "../scripts/fake-register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";

const ORIGIN = "http://127.0.0.1:8083"; // the fourth server of playwright.config.js: it has a list of sub-fiefs
const HOST_ORIGIN = "http://127.0.0.1:8082"; // the third one: a page around the map may add layers
const marked = (html) => html.replace('<html lang="en"', '<html lang="en" data-fief-register="1"');

// Every address the page writes for itself, in window.written: the map soon writes a link of its own, so the last one alone says little.
const noteWritten = (page) => page.addInitScript(() => {
  window.written = [];
  const replace = history.replaceState;
  history.replaceState = function (...a) { replace.apply(this, a); window.written.push(location.href); };
});

// The page as a site with a register serves it: marked, and with the service beside it. `calls`: the ones the service answers, if not all.
async function withRegister(page, calls = "**", origin = ORIGIN) {
  const service = createFakeRegister({ origin });
  await page.route(`${origin}/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: marked(await response.text()) });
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
  const signIns = []; // the one place where the token belongs: the body of the one request that signs in
  page.on("request", (r) => {
    const signsIn = r.method() === "POST" && r.url() === `${ORIGIN}/api/fief-register/session`;
    if (signsIn) signIns.push(r.postData());
    seen.push(`${r.url()} ${JSON.stringify(r.headers())} ${signsIn ? "" : r.postData() ?? ""}`);
  });
  await noteWritten(page);
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6&fief-token=${token}&sel=m%3A1`);
  await ready(page);
  await expect(page.locator("#dossier h3")).toHaveText("Sandstone Hold"); // the rest of the link still counts
  await page.locator("#dossier").getByRole("button", { name: "Copy link" }).click();
  await expect.poll(() => service.calls.map((c) => c.route)).toEqual(["session"]); // soon after the page loads: a token does not live long
  const written = await page.evaluate(() => window.written);
  expect(written[0]).toBe(`${ORIGIN}/#map=HaggaBasin&x=-95000&y=-70000&z=6&sel=m%3A1`);
  expect(written.join()).not.toContain("fief-token");
  expect(page.url()).not.toContain("fief-token");
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state, document.documentElement.outerHTML]));
  for (const text of [kept, ...seen]) expect(text).not.toContain(token);
  expect(signIns).toEqual([JSON.stringify({ token })]);
});

test("an unmarked page takes a token out of its address too, and does nothing with it", async ({ page }) => {
  const asked = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await hideHint(page);
  await noteWritten(page);
  const link = "#map=HaggaBasin&x=-95000&y=-70000&z=6";
  await page.goto(`${ORIGIN}/${link}&fief-token=example.token`);
  await ready(page);
  expect((await page.evaluate(() => window.written))[0]).toBe(`${ORIGIN}/${link}`); // taken out first, not only when the map wrote its own link
  // In a frame whose page may add layers the map writes no link of its own, so nothing else would ever take it out.
  await page.route(`${HOST_ORIGIN}/host.html`, (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><iframe src="/${link}&fief-token=example.token" style="width:900px;height:600px"></iframe>` }));
  await page.goto(`${HOST_ORIGIN}/host.html`);
  await expect.poll(() => page.frames()[1]?.url()).toBe(`${HOST_ORIGIN}/${link}`);
  await expect(page.frames()[1].locator("#status")).toHaveText(/^Live ·/, { timeout: 15_000 });
  expect(page.frames()[1].url()).toBe(`${HOST_ORIGIN}/${link}`);
  expect(asked.filter((path) => /fief-register|fiefRegister/.test(path))).toEqual([]);
});

// A site with a name that is not local, an invented one: every request to it is answered by the server whose page may be framed. Each case has a page of its own
// and ends only when what it passed on is answered.
const SITE = "http://map.example.test";
async function withSite(page, body) {
  const service = await withRegister(page, "**", SITE);
  const token = service.token();
  await page.route(`${SITE}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/host.html") { await route.fulfill({ contentType: "text/html", body: body(token) }); return; }
    if (url.pathname.startsWith("/api/fief-register/")) { await route.fallback(); return; }
    if (url.pathname === "/api/map/stream") { await route.abort(); return; } // a stream that does not end cannot be passed on
    const response = await route.fetch({ url: `${HOST_ORIGIN}${url.pathname}${url.search}` });
    await route.fulfill(url.pathname === "/" ? { response, body: marked(await response.text()) } : { response });
  });
  await hideHint(page);
  return { service, token };
}

test("in a frame of a site, whose own address is not local, the token signs in", async ({ page }) => {
  const { service } = await withSite(page, (token) => `<!doctype html><iframe src="/#map=HaggaBasin&fief-token=${token}" style="width:900px;height:600px"></iframe>`);
  const answered = page.waitForResponse(`${SITE}/api/fief-register/session`);
  await page.goto(`${SITE}/host.html`);
  expect((await answered).status()).toBe(200);
  expect(service.calls.map((c) => c.route)).toEqual(["session"]);
  expect(page.frames()[1].url()).not.toContain("fief-token");
  await page.unrouteAll({ behavior: "wait" });
});

test("the same address by itself, in no frame, does not sign in: a link must not", async ({ page }) => {
  const { service, token } = await withSite(page, () => "");
  await page.goto(`${SITE}/#map=HaggaBasin&fief-token=${token}`);
  await expect.poll(() => page.url()).toContain("&x="); // the map is up and has written its link
  expect(page.url()).not.toContain("fief-token");
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType("resource").some((r) => r.name.endsWith("/js/fiefRegister.js")))).toBe(true);
  await page.waitForTimeout(500); // the client is there, and has had its chance to sign in
  expect(service.calls).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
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
    const { createRegister } = await import("/js/fiefRegister.js");
    const register = createRegister({ signIn: async () => token, maps: () => ["HaggaBasin", "DeepDesert", "PolarCap"] });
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
    const { createRegister } = await import("/js/fiefRegister.js");
    const register = createRegister({ signIn: async () => token, maps: () => ["HaggaBasin", "PolarCap"] });
    const sent = [];
    const name = await register.picture(new Blob([new Uint8Array(200_000)]), { onProgress: (share) => sent.push(share) }).then(() => "none", (e) => e.name);
    return { sent, name };
  }, service.token());
  expect(got.name).toBe("RegisterError");
  expect(got.sent.at(-1)).toBe(1);
  expect([...got.sent].sort((a, b) => a - b)).toEqual(got.sent);
});

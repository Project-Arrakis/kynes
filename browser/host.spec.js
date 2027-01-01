// The map in a frame with KYNES_HOST_LAYERS=1 (#445): a page of the same origin around it sends layers. What is drawn is read from the canvas's
// own pixels, by a colour nothing else on the page has. The unit tests (test/map-host-layers.test.js) hold every refusal; here is the real frame.

import { test, expect, hideHint } from "./fixtures.js";
import { withRegister } from "./register.js";

const ORIGIN = "http://127.0.0.1:8082"; // the third server of playwright.config.js
const COLOR = "#ff00ff";
const CENTRE = { x: -51000, y: -48400 };

// The page around the map: it keeps every message the map sends. Listening starts before the frame loads.
const HOST_PAGE = `<!doctype html><title>Host</title><style>html,body{margin:0;height:100%}#map{border:0;width:100%;height:100%;display:block}</style>
<script>window.got = []; addEventListener("message", (e) => got.push({ data: e.data, origin: e.origin, fromMap: e.source === document.getElementById("map").contentWindow }));</script>
<iframe id="map" src="/#map=HaggaBasin&skin=thumper"></iframe>`;

async function openHost(page) {
  await hideHint(page);
  await page.route(`${ORIGIN}/host.html`, (route) => route.fulfill({ contentType: "text/html", body: HOST_PAGE }));
  await page.goto(`${ORIGIN}/host.html`);
  await expect.poll(() => mapFrame(page)?.url() ?? "").toContain("#map=HaggaBasin");
  const frame = mapFrame(page);
  await expect(frame.locator("#status")).toHaveText(/^Live ·/, { timeout: 15_000 });
  await expect(frame.locator("#map-loading")).toBeHidden({ timeout: 15_000 });
  return frame;
}
const mapFrame = (page) => page.frames().find((f) => f !== page.mainFrame());
const got = (page, type) => page.evaluate((t) => window.got.filter((m) => m.data?.type === t), type);
const copyShown = async (page) => {
  await expect.poll(async () => (await got(page, "view")).at(-1)?.data.partition ?? null).toBeGreaterThan(0);
  return (await got(page, "view")).at(-1).data.partition;
};
const layers = (partition, over = {}) => ({
  kynes: 1, type: "layers", map: "HaggaBasin", partition, paused: false,
  layers: [{ id: "host-layer-id", group: "Host group", label: "Host players", color: COLOR, icon: "player", points: [{ id: "host-point-id", ...CENTRE, name: "Host point name", note: "" }] }], ...over
});
// readAt is the page's own clock, `age` ms ago
const send = (page, msg, age = 0) => page.evaluate(([m, a]) => document.getElementById("map").contentWindow.postMessage({ readAt: Date.now() - a, ...m }, location.origin), [msg, age]);
const painted = (frame) => frame.evaluate(() => {
  const c = document.getElementById("table");
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255) n += 1;
  return n;
});
const isDrawn = (frame) => expect.poll(() => painted(frame)).toBeGreaterThan(20);
const isNotDrawn = (frame) => expect.poll(() => painted(frame)).toBe(0);

test("ready, then the view; layers are drawn, listed and switched, and neither the link nor storage holds anything of them", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  const all = await page.evaluate(() => window.got);
  expect(all[0].data).toEqual({ kynes: 1, type: "ready" });
  expect(all.every((m) => m.fromMap && m.origin === ORIGIN)).toBe(true);
  expect(all.at(-1).data).toEqual({ kynes: 1, type: "view", map: "HaggaBasin", partition });

  await isNotDrawn(frame);
  await send(page, layers(partition, { paused: true }));
  await isDrawn(frame);
  const row = frame.locator("label", { hasText: "Host players" }).locator("input");
  await expect(row).toBeChecked();
  await expect(frame.getByText(/Auto refresh is off\. Read at/)).toBeVisible();

  const link = frame.url();
  await row.click();
  await isNotDrawn(frame);
  await row.click();
  await isDrawn(frame);
  // the map's own buttons switch the host's rows too, and moving the view would write a link on a page of its own
  await frame.locator("#hide-all").click();
  await isNotDrawn(frame);
  await frame.locator("#show-all").click();
  await frame.locator("#zoom-in").click();
  await page.waitForTimeout(900); // the link is written 500 ms after the view stops changing
  expect(frame.url()).toBe(link);
  const kept = await frame.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
  expect(kept).not.toMatch(/host-layer-id|host-point-id|Host players|Host group|Host point name|ff00ff/i);
  expect(await got(page, "refused")).toEqual([]);
});

test("a place's card has no Copy link button in a host's frame", async ({ page }) => {
  const frame = await openHost(page);
  await frame.locator("#q").fill("Sietch");
  await frame.locator("#results button").first().click();
  await expect(frame.locator("#dossier")).toBeVisible();
  await expect(frame.locator("#dossier").getByRole("button", { name: "Set origin" })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Copy link" })).toHaveCount(0);
});

test("another copy, no copy number and a refused message draw nothing; the refusal is answered", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  for (const wrong of [partition + 1, null]) {
    await send(page, layers(wrong));
    await page.waitForTimeout(300);
    expect(await painted(frame)).toBe(0);
  }
  await send(page, layers(partition, { layers: [{ ...layers(partition).layers[0], icon: "https://example.org/a.png" }] }));
  await expect.poll(async () => (await got(page, "refused")).map((m) => m.data)).toEqual([{ kynes: 1, type: "refused", reason: "icon" }]);
  expect(await painted(frame)).toBe(0);
  await send(page, layers(partition));
  await isDrawn(frame);
});

test("only the parent window is heard: not the map's own window, not another frame of the same origin", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  const msg = layers(partition);
  await frame.evaluate((m) => window.postMessage({ readAt: Date.now(), ...m }, location.origin), msg);
  await page.evaluate((m) => {
    const other = document.createElement("iframe");
    other.srcdoc = "<!doctype html>";
    document.body.append(other);
    return new Promise((ok) => { other.onload = () => {
      const s = other.contentDocument.createElement("script");
      s.textContent = `parent.document.getElementById("map").contentWindow.postMessage({ readAt: Date.now(), ...${JSON.stringify(m)} }, "${location.origin}"); window.done = true;`;
      other.contentDocument.body.append(s);
      ok(other.contentWindow.done);
    }; });
  }, msg);
  await page.waitForTimeout(500);
  expect(await painted(frame)).toBe(0);
  expect(await got(page, "refused")).toEqual([]);
  await send(page, msg);
  await isDrawn(frame);
});

test("layers run out by the read time, with no message in between, and an empty message clears at once", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  await send(page, layers(partition), 26_000);
  await isDrawn(frame);
  await expect.poll(() => painted(frame), { timeout: 10_000 }).toBe(0);
  await expect(frame.getByText("This site's layers are out of date and are not shown.")).toBeVisible();
  await send(page, layers(partition));
  await isDrawn(frame);
  await send(page, layers(partition, { layers: [] }));
  await isNotDrawn(frame);
  await expect(frame.getByText("Host players")).toHaveCount(0);
});

// Every "message" listener that is added in any frame is noted before the page's own scripts run.
const noteListeners = (page) => page.addInitScript(() => {
  window.messageListeners = 0;
  const add = window.addEventListener.bind(window);
  window.addEventListener = (type, ...rest) => { if (type === "message") window.messageListeners += 1; return add(type, ...rest); };
});

test("with the switch off a framed page adds no listener and says nothing", async ({ page }) => {
  await noteListeners(page);
  await page.route("**/api/map/config", async (route) => {
    const response = await route.fetch();
    const { hostLayers, ...rest } = await response.json();
    expect(hostLayers).toBe(true);
    await route.fulfill({ response, json: rest });
  });
  const frame = await openHost(page);
  expect(await frame.evaluate(() => window.messageListeners)).toBe(0);
  await send(page, layers(1));
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.got)).toEqual([]);
  expect(await painted(frame)).toBe(0);
});

test("with the switch on but no frame the page is as ever: no listener, and it writes its link", async ({ page }) => {
  await noteListeners(page);
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin`);
  await expect(page.locator("#status")).toHaveText(/^Live ·/, { timeout: 15_000 });
  expect(await page.evaluate(() => window.messageListeners)).toBe(0);
  await expect.poll(() => page.url()).toContain("&z=");
});

test("another map: a new view is sent and the host's marks and rows are gone, until the first map is back", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  await send(page, layers(partition, { paused: true })); // paused, so running out cannot be what takes them away
  await isDrawn(frame);
  const pick = async (map) => { await frame.locator("#map-btn").click(); await frame.locator(`#map-list [data-map="${map}"]`).click(); };
  const last = async () => (await got(page, "view")).at(-1).data;
  await pick("DeepDesert");
  await expect.poll(async () => { const v = await last(); return v.map === "DeepDesert" && v.partition > 0 && v.partition !== partition; }).toBe(true);
  await expect(frame.locator("#map-loading")).toBeHidden({ timeout: 15_000 });
  await isNotDrawn(frame);
  await expect(frame.getByText("Host players")).toHaveCount(0);
  await pick("HaggaBasin");
  await expect.poll(last).toEqual({ kynes: 1, type: "view", map: "HaggaBasin", partition });
  await isDrawn(frame);
});

// Where the host's mark is drawn: the middle of the pixels of its colour, in the canvas's CSS pixels.
const markAt = (frame) => frame.evaluate(() => {
  const c = document.getElementById("table");
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  let n = 0, x = 0, y = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255) { n += 1; x += (i / 4) % c.width; y += Math.floor(i / 4 / c.width); }
  const box = c.getBoundingClientRect();
  return { x: (x / n) * (box.width / c.width), y: (y / n) * (box.height / c.height) };
});
const say = (page, msg) => page.evaluate((m) => document.getElementById("map").contentWindow.postMessage({ kynes: 1, ...m }, location.origin), msg);
const data = async (page, type) => (await got(page, type)).map((m) => m.data);
const selected = { kynes: 1, type: "select", layer: "host-layer-id", id: "host-point-id" };

test("focus moves to a mark; a click on it, the search and the keyboard each select it for the host", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  await send(page, layers(partition, { paused: true }));
  await isDrawn(frame);
  await say(page, { type: "focus", layer: "host-layer-id", id: "host-point-id" });
  await page.waitForTimeout(400);
  expect(await data(page, "select")).toEqual([]);
  await frame.locator("#table").click({ position: await markAt(frame) });
  await expect.poll(() => data(page, "select")).toEqual([selected]);

  await frame.locator("#q").fill("host point");
  await frame.locator("#results button", { hasText: "Host point name" }).click();
  await expect.poll(async () => (await data(page, "select")).length).toBe(2);

  // the search leaves only the matches on the chart, so the first step is the host's mark
  await frame.locator("#table").focus();
  await frame.locator("#table").press("Enter");
  await frame.locator("#table").press("Enter");
  await expect.poll(async () => (await data(page, "select")).length).toBe(3);
  expect((await data(page, "select")).at(-1)).toEqual(selected);
  expect(await data(page, "refused")).toEqual([]);
});

test("pick: a member who opens My sub-fiefs ends it, and the host is told: the next click is the member's own (#482)", async ({ page }) => {
  await withRegister(page, { origin: ORIGIN });
  const frame = await openHost(page);
  await copyShown(page);
  await say(page, { type: "pick", on: true });
  await expect(frame.locator("#table")).toHaveClass(/picking/);
  await frame.getByRole("button", { name: "My sub-fiefs", exact: true }).click();
  await expect.poll(() => data(page, "pick")).toEqual([{ kynes: 1, type: "pick", on: false }]);
  await expect(frame.locator("#table")).not.toHaveClass(/picking/);
});
test("pick: one click gives the point and ends the mode; Escape ends it without one", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  const table = frame.locator("#table");
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  const box = await table.boundingBox();
  await table.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect.poll(() => data(page, "pick")).toEqual([{ kynes: 1, type: "pick", on: false }]);
  const [point] = await data(page, "point");
  expect(point).toMatchObject({ map: "HaggaBasin", partition });
  expect(Number.isInteger(point.x) && Number.isInteger(point.y)).toBe(true);
  await expect(table).not.toHaveClass(/picking/);

  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  await page.keyboard.press("Escape"); // the click before left the keyboard in the frame
  await expect.poll(async () => (await data(page, "pick")).length).toBe(2);
  await expect(table).not.toHaveClass(/picking/);
  await table.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await page.waitForTimeout(300);
  expect(await data(page, "point")).toHaveLength(1);

  // while stepping through the markers one Escape ends the pick
  await table.focus();
  await table.press("Enter");
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  await table.press("Escape");
  await expect(table).not.toHaveClass(/picking/);

  // typing in the search box: the first Escape ends the pick and keeps the words, the second clears them
  const search = frame.locator("#q");
  await search.fill("sietch");
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  await search.press("Escape");
  await expect(table).not.toHaveClass(/picking/);
  await expect(search).toHaveValue("sietch");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  expect(await data(page, "refused")).toEqual([]);
});

// One pick at a place of the chart: the point the map sends for it.
async function pickAt(page, frame, position) {
  const n = (await data(page, "point")).length;
  await say(page, { type: "pick", on: true });
  await expect(frame.locator("#table")).toHaveClass(/picking/);
  await frame.locator("#table").click({ position });
  await expect.poll(async () => (await data(page, "point")).length).toBe(n + 1);
  return (await data(page, "point")).at(-1);
}
const withPoints = (partition, points) => layers(partition, { paused: true, layers: [{ ...layers(partition).layers[0], points }] });
const NEAR = { id: "near", ...CENTRE, name: "Near point", note: "" };
const FAR = { id: "far", x: CENTRE.x + 250000, y: CENTRE.y + 150000, name: "Far point", note: "" };
const focus = (page, id) => say(page, { type: "focus", layer: "host-layer-id", id });
// Where the middle of the free part of the chart is, on screen: a mark that was focused is there.
async function middleOf(page, frame, partition) {
  await send(page, withPoints(partition, [NEAR]));
  await isDrawn(frame);
  await focus(page, "near");
  await page.waitForTimeout(1500);
  return markAt(frame);
}

test("pick: the point is the place that was clicked, and a drag gives none", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  await send(page, layers(partition, { paused: true }));
  await isDrawn(frame);
  const at = await markAt(frame);
  const on = await pickAt(page, frame, at);
  const right = await pickAt(page, frame, { x: at.x + 100, y: at.y });
  const below = await pickAt(page, frame, { x: at.x, y: at.y + 100 });
  const unit = (right.x - on.x) / 100; // world units in one pixel of the screen
  expect(unit).toBeGreaterThan(0);
  expect(Math.abs(on.x - CENTRE.x)).toBeLessThan(6 * unit);
  expect(Math.abs(on.y - CENTRE.y)).toBeLessThan(6 * unit);
  expect(Math.abs(right.y - on.y)).toBeLessThan(2 * unit);
  expect(Math.abs(below.x - on.x)).toBeLessThan(2 * unit);
  expect(Math.abs(below.y - on.y - 100 * unit)).toBeLessThan(3 * unit);

  const table = frame.locator("#table");
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  const box = await table.boundingBox();
  await page.mouse.move(box.x + at.x, box.y + at.y);
  await page.mouse.down();
  await page.mouse.move(box.x + at.x + 80, box.y + at.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await data(page, "point")).toHaveLength(3);
  await expect(table).toHaveClass(/picking/);
});

test("while picking, the search and the keyboard select nothing for the host, and a double click gives one point and does nothing more", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  await send(page, layers(partition, { paused: true }));
  await isDrawn(frame);
  const table = frame.locator("#table");
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  await frame.locator("#q").fill("host point");
  await frame.locator("#results button", { hasText: "Host point name" }).click();
  await table.focus();
  await table.press("Enter");
  await table.press("Enter");
  await page.waitForTimeout(300);
  expect(await data(page, "select")).toEqual([]);
  await expect(table).toHaveClass(/picking/);

  await table.dblclick({ position: await markAt(frame) }); // the second click is on the mark
  await page.waitForTimeout(700);
  expect(await data(page, "point")).toHaveLength(1);
  expect(await data(page, "select")).toEqual([]);

  const still = await markAt(frame);
  await say(page, { type: "pick", on: true });
  await expect(table).toHaveClass(/picking/);
  await table.dblclick({ position: { x: still.x + 100, y: still.y } }); // off the mark: a zoom would move it
  await page.waitForTimeout(700);
  expect(await data(page, "point")).toHaveLength(2);
  const after = await markAt(frame);
  expect(Math.hypot(after.x - still.x, after.y - still.y)).toBeLessThan(3);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("while picking, a long press sets no origin, and lifting the finger gives the point", async ({ page }) => {
    const frame = await openHost(page);
    await copyShown(page);
    const table = frame.locator("#table");
    await say(page, { type: "pick", on: true });
    await expect(table).toHaveClass(/picking/);
    const box = await table.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await page.waitForTimeout(1200);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => data(page, "point")).toHaveLength(1);
    await expect(frame.locator("#toast")).not.toContainText("Origin set");
  });
});

test("focus moves the view: a mark that is off the screen comes to the middle", async ({ page }) => {
  const frame = await openHost(page);
  const partition = await copyShown(page);
  const middle = await middleOf(page, frame, partition);
  for (let i = 0; i < 6; i += 1) await frame.locator("#zoom-in").click();
  await send(page, withPoints(partition, [FAR]));
  await isNotDrawn(frame);
  await focus(page, "far");
  await isDrawn(frame);
  await expect.poll(async () => { const at = await markAt(frame); return Math.hypot(at.x - middle.x, at.y - middle.y); }).toBeLessThan(12);
});

test.describe("while the view is on its way", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("focus asked again keeps the zoom", async ({ page }) => {
    const frame = await openHost(page);
    const partition = await copyShown(page);
    const middle = await middleOf(page, frame, partition);
    await send(page, withPoints(partition, [NEAR, FAR]));
    const scale = async () => {
      const a = await pickAt(page, frame, middle);
      const b = await pickAt(page, frame, { x: middle.x + 100, y: middle.y });
      return (b.x - a.x) / 100;
    };
    const before = await scale();
    for (const id of ["far", "near", "far", "near"]) { await focus(page, id); await page.waitForTimeout(500); }
    await page.waitForTimeout(1500);
    expect(Math.abs((await scale()) / before - 1)).toBeLessThan(0.02);
  });

  test("while picking, a press stops the move, so the point is what was under the pointer", async ({ page }) => {
    const frame = await openHost(page);
    const partition = await copyShown(page);
    const middle = await middleOf(page, frame, partition);
    await send(page, withPoints(partition, [NEAR, FAR]));
    const table = frame.locator("#table");
    await say(page, { type: "pick", on: true });
    await expect(table).toHaveClass(/picking/);
    const box = await table.boundingBox();
    await page.mouse.move(box.x + middle.x, box.y + middle.y);
    await focus(page, "far"); // a move of 1.1 s
    await page.waitForTimeout(150); // under way
    await page.mouse.down();
    await page.waitForTimeout(1500);
    await page.mouse.up();
    await expect.poll(() => data(page, "point")).toHaveLength(1);
    const [point] = await data(page, "point");
    expect(Math.hypot(point.x - FAR.x, point.y - FAR.y)).toBeGreaterThan(100000);
  });
});

// What these guard: a change in the order of the cost, such as every point drawn or grouped anew in each frame. Measured is the time the page spends
// in a frame, with the drawing flushed so that it is counted, not the gap between two frames: the gap comes in steps of a whole screen frame, which
// left no room under its bound (#456). It says nothing about the frame rate on a visitor's machine.
// Each case has its own bound on what the points add, about two and a half times the most that CI's machines (no graphics card, speeds that differ
// by two to one) have measured: whole map 6 ms, grouped 9 ms, one by one 39 ms, with names 66 ms. Every point drawn or named one by one where it
// should be grouped, or 10,000 grouped anew where the cache should hold, lands above these.
const timeFrames = (page) => page.addInitScript(() => {
  const next = window.requestAnimationFrame.bind(window);
  window.frameCost = new Map(); // time spent, by frame
  window.requestAnimationFrame = (callback) => next((t) => {
    const from = performance.now();
    callback(t);
    if (!window.timing) return;
    document.getElementById("table")?.getContext("2d").getImageData(0, 0, 1, 1);
    window.frameCost.set(t, (window.frameCost.get(t) || 0) + performance.now() - from);
  });
});

test.describe("frame time", () => {
  test.describe.configure({ timeout: 90_000 }); // a slow frame then fails the bound below, with its time logged, rather than the clock
  test.use({ contextOptions: { reducedMotion: "no-preference" } }); // then every frame is drawn, not only a changed one
  const COUNT = 9984; // 32 layers of 312
  const median = (frame) => frame.evaluate(() => new Promise((ok) => {
    window.frameCost.clear();
    window.timing = true;
    const wait = () => {
      if (window.frameCost.size < 41) { setTimeout(wait, 50); return; }
      window.timing = false;
      ok([...window.frameCost.values()].slice(1, 41).sort((a, b) => a - b)[20]);
    };
    wait();
  }));
  const field = (at) => Array.from({ length: 32 }, (_, i) => ({
    id: `l${i}`, group: "Host group", label: `Layer ${i}`, color: COLOR, icon: ["player", "vehicle", "base", "storage"][i % 4],
    points: Array.from({ length: 312 }, (_, j) => ({ id: `p${j}`, ...at(i * 312 + j), name: `P ${j}` }))
  }));
  const across = (n) => ({ x: -440000 + (n * 7919) % 780000, y: -440000 + (n * 104729) % 780000 });
  const near = (n) => ({ x: CENTRE.x - 15000 + (n * 7919) % 30000, y: CENTRE.y - 15000 + (n * 104729) % 30000 });

  const some = (n) => (n % 312 < 75 ? near(n) : { x: -440000 + (n % 312) * 100, y: -440000 });
  for (const [name, bound, clicks, at, labels] of [
    ["the whole map, points everywhere", 30, 0, across],
    ["close up, all points in view (grouped again)", 30, 6, near],
    ["close up, 2,400 points in view (drawn one by one)", 100, 6, some],
    ["close up, 2,400 points in view, Labels on", 170, 6, some, true]
  ]) {
    test(`10,000 points in 32 layers add little to a frame: ${name}`, async ({ page }) => {
      await timeFrames(page);
      const frame = await openHost(page);
      const partition = await copyShown(page);
      if (labels) {
        await frame.locator("#display-fold summary").click(); // the switch is in a fold that starts closed
        await frame.locator("#display label", { hasText: "Labels" }).locator("input").check();
      }
      for (let i = 0; i < clicks; i += 1) await frame.locator("#zoom-in").click();
      const before = await median(frame);
      await send(page, layers(partition, { paused: true, layers: field(at) }));
      await isDrawn(frame);
      const after = await median(frame);
      console.log(`frame time, ${name}: median ${before.toFixed(1)} ms without, ${after.toFixed(1)} ms with ${COUNT} points`);
      expect(before, "the drawing itself is what is timed").toBeGreaterThan(1);
      expect(after - before).toBeLessThan(bound);
    });
  }
});

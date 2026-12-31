// The hazard areas (#460) in a real browser, from an invented places file (browser/server.js --hazards, scripts/fake-hazards.js): the rows and their
// counts, the name under the pointer, the switch, the pixels in both themes, and what 600 areas add to a frame. test/map-hazards.test.js holds the rest.

import { test, expect, hideHint, ready } from "./fixtures.js";
import { SPOT } from "../scripts/fake-hazards.js";

const ORIGIN = "http://127.0.0.1:8084"; // the server of playwright.config.js with --hazards
const ONLY = "&f=c&only=hazard-hazarddrumsand,hazard-hazardquicksand,hazard-hazardradiation";

async function open(page, extra = "", z = 10) {
  await hideHint(page);
  await page.goto(`${ORIGIN}/#map=HaggaBasin&x=${SPOT.x}&y=${SPOT.y}&z=${z}${extra}`);
  await ready(page);
}

// Where a world point is on the screen, found from the status bar's own readout at two pointer positions.
async function screenOf(page, point) {
  const read = async (x, y) => {
    await page.mouse.move(x, y);
    const text = await page.locator("#cursor").textContent();
    const [wx, wy] = text.split("·").at(-1).split(", ").map((s) => Number(s.replace(/[^\d-]/g, "").trim()));
    return { wx, wy };
  };
  const a = await read(700, 400);
  const b = await read(900, 600);
  const zoom = 200 / (b.wx - a.wx);
  return { x: 700 + (point.x - a.wx) * zoom, y: 400 + (point.y - a.wy) * zoom };
}
const pixel = (page, at) => page.evaluate(([x, y]) => {
  const c = document.getElementById("table");
  const k = c.width / c.clientWidth;
  return [...c.getContext("2d").getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].join(",");
}, [at.x, at.y]);

test("the Hazards rows count the areas, which stand for their dots", async ({ page }) => {
  await open(page);
  const group = page.locator("#layers .grp", { has: page.getByRole("checkbox", { name: "Hazards", exact: true }) });
  await expect(group.locator(".head .n")).toHaveText("600"); // neither the file's drumsand dot nor the Console's hazard dots are counted
});

test("the area under the pointer is named; with its kind switched off it is not", async ({ page }) => {
  await open(page, ONLY);
  const at = await screenOf(page, SPOT);
  await page.mouse.move(at.x, at.y);
  await expect(page.locator("#tip")).toContainText("Drumsand");
  await expect(page.locator("#tip")).toContainText("Hazard area");
  await page.locator("#hide-all").click();
  await page.mouse.move(at.x + 1, at.y);
  await expect(page.locator("#tip")).toBeHidden();
});

for (const skin of ["survey", "thumper"]) {
  test(`the area changes the picture in the ${skin} theme, and goes with its switch`, async ({ page }) => {
    await open(page, `${ONLY}&skin=${skin}`);
    const at = await screenOf(page, { x: SPOT.x + 4000, y: SPOT.y }); // inside the area, clear of the place its dot would be
    await page.mouse.move(5, 5);
    const shown = await pixel(page, at);
    await page.locator("#hide-all").click();
    await expect.poll(() => pixel(page, at)).not.toBe(shown);
  });
}

// As in host.spec.js: the time the page spends in a frame, with the drawing flushed so that it is counted.
const timeFrames = (page) => page.addInitScript(() => {
  const next = window.requestAnimationFrame.bind(window);
  window.frameCost = new Map();
  window.requestAnimationFrame = (callback) => next((t) => {
    const from = performance.now();
    callback(t);
    if (!window.timing) return;
    document.getElementById("table")?.getContext("2d").getImageData(0, 0, 1, 1);
    window.frameCost.set(t, (window.frameCost.get(t) || 0) + performance.now() - from);
  });
});

test.describe("frame time with 600 areas", () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ contextOptions: { reducedMotion: "no-preference" } }); // then every frame is drawn
  const median = (page) => page.evaluate(() => new Promise((ok) => {
    window.frameCost.clear();
    window.timing = true;
    const wait = () => {
      if (window.frameCost.size < 41) { setTimeout(wait, 50); return; }
      window.timing = false;
      ok([...window.frameCost.values()].slice(1, 41).sort((a, b) => a - b)[20]);
    };
    wait();
  }));

  // CI's machines have no graphics card: the bound guards the order of the cost (the outlines worked out again in every frame, or one draw for each shape).
  for (const [name, z] of [["the whole map", 1], ["close up", 10]]) {
    test(`they add little to a frame: ${name}`, async ({ page }) => {
      await timeFrames(page);
      await open(page, "", z);
      const hazards = page.getByRole("checkbox", { name: "Hazards", exact: true });
      await hazards.uncheck();
      const before = await median(page);
      await hazards.check();
      const after = await median(page);
      console.log(`frame time, ${name}: median ${before.toFixed(1)} ms without, ${after.toFixed(1)} ms with 600 hazard areas`);
      expect(before, "the drawing itself is what is timed").toBeGreaterThan(1);
      expect(after - before).toBeLessThan(40);
    });
  }
});

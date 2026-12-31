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

// How much of the middle of a picture is red, and how much yellow-green (the rim of the disc, which every danger has, is left out).
const inks = (icon) => icon.evaluate((c) => {
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const out = { red: 0, yellowGreen: 0 };
  for (let y = 0; y < c.height; y += 1) {
    for (let x = 0; x < c.width; x += 1) {
      if (Math.hypot(x + 0.5 - c.width / 2, y + 0.5 - c.height / 2) > c.width * 0.37) continue;
      const [r, g, b] = d.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3);
      if (r > 1.6 * g && r > 1.6 * b) out.red += 1;
      else if (g > 1.6 * b && r > 0.7 * g && r < 1.15 * g) out.yellowGreen += 1;
    }
  }
  return out;
});
const ink = async (icon) => { const { red, yellowGreen } = await inks(icon); return red > 4 && red > yellowGreen ? "red" : yellowGreen > 4 && yellowGreen > red ? "yellow-green" : "none"; };
const HAZARD_ROWS = [["hazard-hazardquicksand", "red"], ["hazard-hazarddrumsand", "red"], ["hazard-hazardradiation", "yellow-green"]];

for (const [theme, mode] of [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]]) {
  test(`each hazard row has the game's own picture in the colour of its area, ${theme} ${mode}`, async ({ page }, info) => {
    await open(page);
    await page.evaluate(([t, m]) => { document.getElementById(`skin-${t}`).click(); document.querySelector(`[data-mode="${m}"]`).click(); }, [theme, mode]);
    const group = page.locator("#layers .grp", { has: page.getByRole("checkbox", { name: "Hazards", exact: true }) });
    await group.getByRole("button", { name: "Expand Hazards" }).click();
    for (const [kind, colour] of HAZARD_ROWS) {
      const icon = group.locator(`label.sub canvas.ico[data-icon="${kind}"]`);
      await expect(icon).toHaveCount(1);
      await expect(icon).toBeVisible();
      await expect.poll(() => ink(icon), { message: kind }).toBe(colour);
    }
    await info.attach(`hazard-rows-${theme}-${mode}`, { body: await group.screenshot(), contentType: "image/png" });
  });
}

test("the card of an area wears the picture of its row", async ({ page }) => {
  await open(page, ONLY);
  const at = await screenOf(page, SPOT);
  await page.mouse.move(at.x, at.y);
  const icon = page.locator('#tip canvas.ico[data-icon="hazard-hazarddrumsand"]');
  await expect(icon).toBeVisible();
  await expect.poll(() => ink(icon)).toBe("red");
});

test("the area under the pointer is named; with its kind switched off it is not", async ({ page }) => {
  await open(page, ONLY);
  const at = await screenOf(page, SPOT);
  await page.mouse.move(at.x, at.y);
  await expect(page.locator("#tip")).toContainText("Drumsand");
  await expect(page.locator("#tip")).toContainText("Hazard area");
  await page.getByRole("checkbox", { name: "Hazards", exact: true }).setChecked(false);
  await page.mouse.move(at.x + 1, at.y);
  await expect(page.locator("#tip")).toBeHidden();
});

for (const skin of ["survey", "thumper"]) {
  test(`the area changes the picture in the ${skin} theme, and goes with its switch`, async ({ page }) => {
    await open(page, `${ONLY}&skin=${skin}`);
    const at = await screenOf(page, { x: SPOT.x + 4000, y: SPOT.y }); // inside the area, clear of the place its dot would be
    await page.mouse.move(5, 5);
    const shown = await pixel(page, at);
    await page.getByRole("checkbox", { name: "Hazards", exact: true }).setChecked(false);
    await expect.poll(() => pixel(page, at)).not.toBe(shown);
  });
}

// As in host.spec.js: the time the page spends in a frame, with the drawing flushed so that it is counted. Also counted, frame by frame: the fills
// and strokes of ready paths on a picture that is not on the page, which is how the areas are painted.
const timeFrames = (page) => page.addInitScript(() => {
  const next = window.requestAnimationFrame.bind(window);
  window.frameCost = new Map();
  window.framePaints = new Map();
  let frame = 0;
  for (const name of ["fill", "stroke"]) {
    const real = CanvasRenderingContext2D.prototype[name];
    CanvasRenderingContext2D.prototype[name] = function (...args) {
      if (window.timing && args[0] instanceof Path2D && !this.canvas.isConnected && this.canvas.width >= 400) window.framePaints.set(frame, (window.framePaints.get(frame) || 0) + 1);
      return real.apply(this, args);
    };
  }
  window.requestAnimationFrame = (callback) => next((t) => {
    const from = performance.now();
    frame = t;
    callback(t);
    if (!window.timing) return;
    document.getElementById("table")?.getContext("2d").getImageData(0, 0, 1, 1);
    window.frameCost.set(t, (window.frameCost.get(t) || 0) + performance.now() - from);
  });
});

test.describe("frame time with 600 areas", () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ contextOptions: { reducedMotion: "no-preference" } }); // then every frame is drawn
  const median = (page) => page.evaluate(() => new Promise((ok) => {
    window.frameCost.clear();
    window.framePaints.clear();
    window.timing = true;
    const wait = () => {
      if (window.frameCost.size < 41) { setTimeout(wait, 50); return; }
      window.timing = false;
      ok({ ms: [...window.frameCost.values()].slice(1, 41).sort((a, b) => a - b)[20], paints: Math.max(0, ...window.framePaints.values()) });
    };
    wait();
  }));
  // The same while the map moves in every frame: an arrow key left, then right.
  const panned = async (page) => {
    await page.evaluate(() => {
      let n = 0;
      window.panning = true;
      const step = () => {
        if (!window.panning) return;
        n += 1;
        document.dispatchEvent(new KeyboardEvent("keydown", { key: n % 2 ? "ArrowLeft" : "ArrowRight", bubbles: true }));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const cost = await median(page);
    await page.evaluate(() => { window.panning = false; });
    return cost;
  };

  // CI's machines have no graphics card. A still frame copies the areas' own picture; a moving one paints them again. The work of a frame is counted,
  // which is the same on every machine: none in a still frame, and in a moving one one paint of each look, so that a paint done twice fails. The
  // times are in the log, with a ceiling only for the order of cost: how much the areas add against the ground differs between CI's machines by more
  // than a factor of two (0.4 to 1.0 of the ground's own frame).
  for (const [name, z] of [["the whole map", 1], ["close up", 10], ["the largest zoom", 30]]) {
    test(`they add little to a frame: ${name}`, async ({ page }) => {
      await timeFrames(page);
      await open(page, "", z);
      const hazards = page.getByRole("checkbox", { name: "Hazards", exact: true });
      // Without and with, twice each: the lower of two medians is the run a busy machine disturbed least.
      const still = { without: [], with: [] };
      const moving = { without: [], with: [] };
      for (let round = 0; round < 2; round += 1) {
        for (const state of ["without", "with"]) {
          await hazards.setChecked(state === "with");
          await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))); // the repaint the switch asks for is not a still frame
          still[state].push(await median(page));
          moving[state].push(await panned(page));
        }
      }
      const [before, after, movingBefore, movingAfter] = [still.without, still.with, moving.without, moving.with].map((m) => Math.min(...m.map((run) => run.ms)));
      const [stillPaints, movingPaints] = [still, moving].map((of) => Math.max(...of.with.map((run) => run.paints)));
      const without = Math.max(...[...still.without, ...moving.without].map((run) => run.paints));
      console.log(`frame time, ${name}: still ${before.toFixed(1)} ms without, ${after.toFixed(1)} ms with 600 hazard areas; moving ${movingBefore.toFixed(1)} ms without, ${movingAfter.toFixed(1)} ms with`);
      expect(before, "the drawing itself is what is timed").toBeGreaterThan(0);
      expect.soft(after - before, "a still frame").toBeLessThan(20);
      expect.soft(movingAfter - movingBefore, "a moving frame").toBeLessThan(2.5 * movingBefore);
      expect.soft(without, "with the areas off nothing of theirs is painted").toBe(0);
      expect.soft(stillPaints, "a still frame paints no area").toBe(0);
      // quicksand: its colour and its stripes; drumsand: its colour, its dots where they can be seen, and its outline
      expect.soft(movingPaints, "a moving frame paints the areas").toBeGreaterThanOrEqual(4);
      expect.soft(movingPaints, "and paints them once").toBeLessThanOrEqual(5);
    });
  }
});

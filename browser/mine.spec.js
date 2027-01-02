// A signed-in player's bases on the map (#467): their own and co-owned are the claim plate (with a pip beside members' sub-fiefs), one shared with them has its own mark, and the panel, the
// tooltip and the card say which is which. Pictured in each look, beside a member's sub-fief and a resource node. Everything here is invented; the
// sign-in and the list are answered by the check itself.

import { test, expect, hideHint, ready, startServer, toastGone } from "./fixtures.js";

const CLOCK = "2026-01-15T12:00:05Z";
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "light"], ["thumper", "dark"]];
const FIEF = { x: -95000, y: -70000 }; // the invented sub-fief of scripts/fake-fiefs.js
const row = (kind, id, name, dx, access) => ({ kind, id, name, map: "HaggaBasin", x: FIEF.x + dx, y: FIEF.y, z: 0, access });
const points = (gap, sharedDx = -gap, ownDx = gap) => [row("base", "s", "Invented Neighbour Hold", sharedDx, "shared"), row("base", "o", "Invented Home", ownDx, "owner"), row("base", "c", "Invented Co-hold", 2 * gap, "co-owner"), row("vehicle", "v", "Invented Thopter", 3 * gap, "owner")];

async function open(page, [theme, mode], [w, h], url, { gap, z, sharedDx, ownDx }) {
  await page.setViewportSize({ width: w, height: h });
  await page.clock.setFixedTime(new Date(CLOCK));
  await hideHint(page);
  await page.addInitScript(([t, m]) => { Math.random = () => 0.5; localStorage.setItem("arrakisSurvey.skin", t); localStorage.setItem("arrakisSurvey.mode", m); }, [theme, mode]);
  await page.route("**/api/map/config", async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, json: { ...(await r.json()), signIn: true } }); });
  await page.route("**/api/map/me", (route) => route.fulfill({ json: { enabled: true, signedIn: true, csrf: "invented" } }));
  await page.route("**/api/map/owned*", (route) => route.fulfill({ json: { found: true, truncated: false, points: points(gap, sharedDx, ownDx) } }));
  await page.route("**/auth/logout", (route) => route.fulfill({ status: 204, body: "" }));
  await page.goto(`${url}#map=HaggaBasin&x=${FIEF.x}&y=${FIEF.y}&z=${z}`);
  await ready(page);
  await expect(page.locator("#signout")).toContainText("4 places");
}

// Where on the screen a place of the world is, read from the cursor line at two points.
async function screenAt(page, place, [w, h]) {
  const read = async (x, y) => {
    await page.mouse.move(x, y);
    const text = await page.locator("#cursor").textContent();
    const [wx, wy] = text.split("·").at(-1).split(", ").map((s) => Number(s.replace(/[^\d-]/g, "").trim()));
    return { wx, wy };
  };
  const [ax, ay] = [Math.round(w * 0.55), Math.round(h * 0.4)];
  const a = await read(ax, ay);
  const b = await read(ax + 200, ay + 200);
  const zoom = 200 / (b.wx - a.wx);
  return { x: ax + (place.x - a.wx) * zoom, y: ay + (place.y - a.wy) * zoom };
}

// The card of a sub-fief under the pointer, with its picture loaded (#533).
async function cardUnderPointer(page, at, picture) {
  await page.mouse.move(at.x, at.y);
  await expect(page.locator("#tip")).toContainText("Member sub-fief");
  await expect.poll(() => page.locator("#tip img").evaluateAll((all) => all.every((img) => img.complete))).toBe(true);
  await expect(page.locator("#tip")).toHaveScreenshot(picture, { maxDiffPixelRatio: 0.002 });
}

for (const look of LOOKS) {
  const name = look.join("-");
  for (const [view, gap, z] of [["near", 9000, 12], ["far", 110000, 1]]) {
    test(`the marks on the map, ${view}, ${name}`, async ({ page }, testInfo) => {
      const server = await startServer(8190 + testInfo.parallelIndex, CLOCK, "--fiefs");
      try {
        await open(page, look, [1440, 900], server.url, { gap, z });
        await toastGone(page);
        await expect(page.locator("#mine-key")).toContainText("Shared with you");
        await page.mouse.move(2, 890);
        const at = await screenAt(page, FIEF, [1440, 900]);
        await page.mouse.move(2, 890);
        await expect(page).toHaveScreenshot(`mine-${view}-${name}.png`, { clip: { x: Math.max(0, at.x - 145), y: Math.max(0, at.y - 70), width: 500, height: 140 }, maxDiffPixelRatio: 0.002, timeout: 15_000 });
      } finally {
        server.stop();
      }
    });
  }

  // The usual overlap: a member's sub-fief marks their own base, so a base shared with the player stands on the same spot.
  test(`a shared base over a sub-fief, ${name}`, async ({ page }, testInfo) => {
    const server = await startServer(8310 + testInfo.parallelIndex, CLOCK, "--fiefs");
    try {
      await open(page, look, [1440, 900], server.url, { gap: 9000, z: 12, sharedDx: 0 });
      await toastGone(page);
      await page.mouse.move(2, 890);
      const at = await screenAt(page, FIEF, [1440, 900]);
      await page.mouse.move(2, 890);
      await expect(page).toHaveScreenshot(`mine-over-fief-${name}.png`, { clip: { x: Math.max(0, at.x - 60), y: Math.max(0, at.y - 60), width: 120, height: 100 }, maxDiffPixelRatio: 0.002, timeout: 15_000 });
    } finally {
      server.stop();
    }
  });

  // An own base under a member's sub-fief: the sub-fief's card says that the base is there too (#533). Signed out, the same card is as it was.
  test(`an own base under a sub-fief, ${name}`, async ({ page }, testInfo) => {
    const server = await startServer(8340 + testInfo.parallelIndex, CLOCK, "--fiefs");
    try {
      await open(page, look, [1440, 900], server.url, { gap: 9000, z: 12, ownDx: 0 });
      await toastGone(page);
      const at = await screenAt(page, FIEF, [1440, 900]);
      await cardUnderPointer(page, at, `mine-own-fief-tip-${name}.png`);
      await expect(page.locator("#tip")).toContainText("Your base");
      await page.click("#signout");
      await expect(page.locator("#mine-key")).toBeHidden();
      await cardUnderPointer(page, at, `mine-fief-tip-${name}.png`);
      await expect(page.locator("#tip")).not.toContainText("Your base");
    } finally {
      server.stop();
    }
  });

  test(`the marks side by side at their far and near sizes, ${name}`, async ({ page }, testInfo) => {
    const server = await startServer(8220 + testInfo.parallelIndex, CLOCK);
    try {
      await open(page, look, [1440, 900], server.url, { gap: 9000, z: 12 });
      await toastGone(page);
      // the page's own painter draws them on a sheet: far (top) and near (bottom): a vehicle, a shared base, an own base beside members' sub-fiefs, a sub-fief, three resource nodes
      await page.evaluate(async () => {
        const { icons } = await import("/js/iconPaint.js");
        const css = getComputedStyle(document.body);
        const sheet = document.createElement("canvas");
        sheet.id = "sheet";
        sheet.width = 420; sheet.height = 120;
        Object.assign(sheet.style, { position: "fixed", left: "0", top: "0", zIndex: "50", background: css.getPropertyValue("--bg") });
        document.body.append(sheet);
        const g = sheet.getContext("2d");
        const draw = (now) => {
          g.clearRect(0, 0, 420, 120);
          let missing = 0;
          [[30, 30, 22], [90, 40, 30]].forEach(([y, plate, node]) => {
            g.fillStyle = css.getPropertyValue("--accent"); g.strokeStyle = css.getPropertyValue("--ink"); g.lineWidth = 2;
            g.beginPath(); g.moveTo(30, y - 9); g.lineTo(38, y); g.lineTo(30, y + 9); g.lineTo(22, y); g.closePath(); g.fill(); g.stroke();
            [["mine-shared", 36], ["mine-claim", plate], ["fief-member", plate], ["res-azurite", node], ["res-titanium", node], ["res-basalt", node]].forEach(([kk, px], i) => {
              const pic = now.bitmap(kk, undefined, 128);
              if (pic) g.drawImage(pic, 90 + i * 56 - px / 2, y - px / 2, px, px); else missing += 1;
            });
          });
          return missing;
        };
        for (let i = 0; i < 100 && draw(icons()); i += 1) await new Promise((done) => setTimeout(done, 50));
      });
      await expect(page.locator("#sheet")).toHaveScreenshot(`mine-sheet-${name}.png`, { maxDiffPixelRatio: 0.002 });
    } finally {
      server.stop();
    }
  });

  test(`the legend, the tooltip and the card say which it is, ${name}`, async ({ page }, testInfo) => {
    const server = await startServer(8250 + testInfo.parallelIndex, CLOCK);
    try {
      await open(page, look, [1440, 900], server.url, { gap: 9000, z: 12 });
      await toastGone(page);
      const shared = await screenAt(page, { x: FIEF.x - 9000, y: FIEF.y }, [1440, 900]);
      await page.mouse.move(shared.x, shared.y);
      await expect(page.locator("#tip")).toContainText("Invented Neighbour Hold");
      await expect(page.locator("#tip")).toContainText("Shared with you");
      await page.mouse.click(shared.x, shared.y);
      await expect(page.locator("#dossier .kind")).toHaveText("Shared with you");
      await page.mouse.move(2, 890);
      await page.waitForTimeout(700); // the link is written after the view stops
      expect(await page.evaluate(() => location.hash)).not.toContain("sel=");
      await expect(page.locator("#dossier")).toHaveScreenshot(`mine-card-${name}.png`, { maxDiffPixelRatio: 0.002, timeout: 15_000 });
      // signing out takes the marks, the legend and the card with it
      await page.click("#signout");
      await expect(page.locator("#dossier")).toBeHidden();
      await expect(page.locator("#mine-key")).toBeHidden();
    } finally {
      server.stop();
    }
  });

  test(`the legend on a phone, ${name}`, async ({ page }, testInfo) => {
    const server = await startServer(8280 + testInfo.parallelIndex, CLOCK);
    try {
      await open(page, look, [375, 812], server.url, { gap: 9000, z: 12 });
      await toastGone(page);
      await page.click("[data-sheet=atlas]");
      const key = page.locator("#mine-key");
      await expect(key).toContainText("Your base (co-owner)");
      await expect(key).toBeInViewport();
      await expect(page).toHaveScreenshot(`mine-phone-${name}.png`, { mask: [page.locator("#ver")], maxDiffPixelRatio: 0.002, timeout: 15_000 });
    } finally {
      server.stop();
    }
  });
}

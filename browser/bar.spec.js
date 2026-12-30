// The bottom bar check (#154), the assertions of scripts/map-bar-check.py: what shows in the status bar and on the
// zoom card, read from the page as a visitor gets it.

import { test, expect, hideHint, ready } from "./fixtures.js";

const W = 1280;
const H = 800;
const LOOKS = [["survey", "light"], ["survey", "dark"], ["thumper", "dark"], ["thumper", "light"]];
const MIN_CONTRAST = 4.5; // the bar's text is 12 px: normal text under WCAG 1.4.3
const ZOOM_NAMES = [["zoom-in", "Zoom in", "+"], ["zoom-out", "Zoom out", "-"], ["zoom-fit", "Fit the whole map", "0"]];
const DASH = "—";

test.use({ viewport: { width: W, height: H } });

const cells = (page) => page.evaluate(() => ({ cursor: document.getElementById("cursor").textContent, sector: document.getElementById("sector-read").textContent }));
const topId = (page, point) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id || "", point);
async function pointAt(page, x, y) { await page.mouse.move(x, y); await page.waitForTimeout(200); }

// "A1 · -1,268,450, 5,000" or "-1,268,450, 5,000" -> { square, x, y }, or null when it is not that shape.
function numbers(text) {
  let square = null;
  let rest = text;
  if (rest.includes(" · ")) {
    [square, rest] = rest.split(" · ");
    if (!/^[A-I][1-9]$/.test(square)) return null;
  }
  const parts = rest.split(", ").map((p) => p.replaceAll(",", ""));
  if (parts.length !== 2 || !parts.every((p) => /^-?\d+$/.test(p))) return null;
  return { square, x: Number(parts[0]), y: Number(parts[1]) };
}

async function open(page, hash) {
  await hideHint(page);
  await page.goto(hash);
  await ready(page);
}

async function mapsByKey(page) {
  const res = await page.request.get("api/map/config");
  expect(res.ok()).toBeTruthy();
  return Object.fromEntries((await res.json()).maps.map((m) => [m.key, m]));
}

test("names of the zoom card and the status bar", async ({ page }) => {
  await open(page, "#map=DeepDesert");
  const card = page.getByRole("group", { name: "Zoom", exact: true });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("id", "maptools");
  for (const [id, name, key] of ZOOM_NAMES) {
    const button = card.getByRole("button", { name, exact: true });
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAttribute("id", id);
    await expect(button).toHaveAttribute("title", `${name} (${key})`);
  }
  const strip = page.locator("#strip");
  expect(await strip.getAttribute("role")).toBeNull();
  expect(await strip.getAttribute("aria-label")).toBeNull();
  await expect(strip).toContainText(/Cursor/i, { useInnerText: true }); // drawn text only
  await expect(strip).toContainText(/Sector/i, { useInnerText: true });
});

test("the Cursor and Sector cells on a map with a grid", async ({ page }) => {
  await open(page, "#map=DeepDesert");
  const map = (await mapsByKey(page)).DeepDesert;
  expect(map?.grid).toBeTruthy();
  const bounds = map.bounds ?? map;

  await pointAt(page, W * 0.6, H * 0.5);
  expect(await topId(page, [W * 0.6, H * 0.5])).toBe("table");
  const first = await cells(page);
  const got = numbers(first.cursor);
  expect(got?.square, `on the map with a grid the Cursor cell is a square, then x and y, not '${first.cursor}'`).toBeTruthy();
  expect(got.x).toBeGreaterThanOrEqual(bounds.minX);
  expect(got.x).toBeLessThanOrEqual(bounds.maxX);
  expect(got.y).toBeGreaterThanOrEqual(bounds.minY);
  expect(got.y).toBeLessThanOrEqual(bounds.maxY);
  expect(first.sector.startsWith(`${got.square}:`), `the Sector cell names the same square (${got.square}), not '${first.sector}'`).toBeTruthy();

  await pointAt(page, W * 0.62, H * 0.52);
  expect((await cells(page)).cursor).not.toBe(first.cursor);

  // the pointer on the canvas but off the map: zoom out until the map is small, then look for a point outside it
  for (let i = 0; i < 5; i += 1) await page.click("#zoom-out");
  await page.waitForTimeout(300);
  let off = null;
  for (const fx of [0.97, 0.94, 0.9, 0.85, 0.8]) {
    for (const fy of [0.12, 0.2, 0.3, 0.5, 0.7, 0.8]) {
      const point = [Math.round(W * fx), Math.round(H * fy)];
      if ((await topId(page, point)) !== "table") continue;
      await page.mouse.move(...point);
      await page.waitForTimeout(120);
      if (numbers((await cells(page)).cursor) === null) { off = point; break; }
    }
    if (off) break;
  }
  expect(off, "a point of the canvas off the map gives a dash in the Cursor cell").not.toBeNull();
  expect(await cells(page)).toEqual({ cursor: DASH, sector: DASH });

  await page.click("#zoom-fit");
  await page.waitForTimeout(200);
  await pointAt(page, W * 0.6, H * 0.5);
  expect(numbers((await cells(page)).cursor)).not.toBeNull();
  const box = await page.locator("#maptools").boundingBox();
  const card = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  await pointAt(page, ...card); // over the zoom card: the pointer has left the canvas
  expect(await topId(page, card)).not.toBe("table");
  expect(await cells(page)).toEqual({ cursor: DASH, sector: DASH });
});

test("the Cursor and Sector cells on a map with no grid", async ({ page }) => {
  await open(page, "#map=DeepDesert");
  const map = (await mapsByKey(page)).HaggaBasin;
  expect(map).toBeTruthy();
  expect(map.grid).toBeFalsy();
  await page.click("#map-btn");
  await page.locator('#map-list [data-map="HaggaBasin"]').first().click();
  await page.waitForTimeout(1500);
  await ready(page);
  await pointAt(page, W * 0.6, H * 0.5);
  const now = await cells(page);
  const got = numbers(now.cursor);
  expect(got, `the Cursor cell is x and y, not '${now.cursor}'`).not.toBeNull();
  expect(got.square).toBeNull();
  expect(now.sector).toBe(DASH);
});

// The view as it shows: the scale bar's pixels per metre, the zoom percent (null while the map has no picture), and z from the page's link.
async function view(page) {
  await page.waitForTimeout(800); // the page writes its link half a second after the view stops
  return page.evaluate(() => {
    const bar = document.querySelector("#scale .scale-bar");
    const m = /^([0-9.]+) (m|km)$/.exec((document.querySelector("#scale .scale-label")?.textContent || "").trim());
    const metres = m ? Number(m[1]) * (m[2] === "km" ? 1000 : 1) : 0;
    const pct = /^([0-9]+)%$/.exec(document.getElementById("zoom-read").textContent.trim());
    const z = new URLSearchParams(location.hash.slice(1)).get("z");
    return { pxPerM: metres ? bar.getBoundingClientRect().width / metres : 0, pct: pct ? Number(pct[1]) : null, z: z === null ? null : Number(z) };
  });
}

test("the zoom card zooms in, out and back to the fitted view", async ({ page }) => {
  await open(page, "#map=DeepDesert");
  await page.click("#zoom-fit");
  const fit = await view(page);
  expect(fit.z).not.toBeNull();
  expect(fit.pxPerM).toBeGreaterThan(0);

  await page.click("#zoom-in");
  const a = await view(page);
  expect(a.z).toBeGreaterThan(fit.z * 1.2);
  expect(a.pxPerM).toBeGreaterThan(fit.pxPerM * 1.2);
  if (fit.pct !== null) expect(a.pct).toBeGreaterThan(fit.pct);

  await page.click("#zoom-in");
  const a2 = await view(page);
  await page.click("#zoom-out");
  const b = await view(page);
  expect(b.z).toBeLessThan(a2.z / 1.2);
  expect(b.pxPerM).toBeLessThan(a2.pxPerM / 1.2);
  if (a2.pct !== null) expect(b.pct).toBeLessThan(a2.pct);

  await page.click("#zoom-fit");
  const again = await view(page);
  expect(again.z).toBe(fit.z);
  expect(Math.abs(again.pxPerM - fit.pxPerM)).toBeLessThan(fit.pxPerM * 0.01);
});

const rgba = (s) => {
  const v = s.slice(s.indexOf("(") + 1, s.indexOf(")")).split(/[\s,/]+/).filter(Boolean).map(Number);
  return v.length === 3 ? [...v, 1] : v.slice(0, 4);
};
const luminance = (c) => {
  const ch = (x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
};
const contrast = (fg, bg, opacity) => {
  const alpha = fg[3] * opacity;
  const mixed = [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
  const [hi, lo] = [luminance(mixed), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// every text node shown in the status bar, its colour, and the bar's (opaque) background
function barColours() {
  const bar = document.getElementById("strip");
  const out = { bg: getComputedStyle(bar).backgroundColor, text: [] };
  const walk = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; const t = n.textContent.trim();
    if (!t) continue;
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || e.closest('[aria-hidden="true"]')) continue;
    let hidden = false; let opacity = 1;
    for (let p = e; p; p = p === bar ? null : p.parentElement) { const ps = getComputedStyle(p); if (ps.display === "none") hidden = true; opacity *= Number(ps.opacity); }
    if (!hidden) out.text.push({ text: t.slice(0, 24), color: cs.color, opacity });
  }
  return out;
}

test("the status bar's text has contrast in each look", async ({ page }) => {
  await open(page, "#map=DeepDesert");
  await pointAt(page, W * 0.6, H * 0.5); // the cells hold their pointer text
  for (const [theme, mode] of LOOKS) {
    await page.evaluate(([t, m]) => { document.getElementById(`skin-${t}`).click(); document.querySelector(`[data-mode="${m}"]`).click(); }, [theme, mode]);
    await page.waitForTimeout(200);
    const got = await page.evaluate(barColours);
    const bg = rgba(got.bg);
    expect(bg[3], `${theme} ${mode}: the status bar's background is opaque (${got.bg})`).toBeGreaterThanOrEqual(0.99);
    expect(got.text.length, `${theme} ${mode}: the status bar shows its text`).toBeGreaterThanOrEqual(4);
    for (const t of got.text) expect.soft(contrast(rgba(t.color), bg, t.opacity), `${theme} ${mode}: '${t.text}' on the status bar`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
});

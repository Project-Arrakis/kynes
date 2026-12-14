// Fixes from the beta.2 UI review (kynes#32 to #38): source-level checks, because the page is plain files with no browser in the suite.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const web = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8");
const phoneBlock = (css) => css.slice(css.indexOf("@media (max-width: 900px)"));

test("#32 first-time hint: a slim card on a phone, gone on the first drag, tap or scroll on the map", () => {
  const main = web("js/main.js");
  assert.match(main, /canvas\.addEventListener\("pointerdown", \(e\) => \{\n  if \(!\$\("hint"\)\.hidden\) hideHint\(\);/);
  assert.match(main, /canvas\.addEventListener\("wheel", \(e\) => \{\n  e\.preventDefault\(\);\n  if \(!\$\("hint"\)\.hidden\) hideHint\(\);/);
  const phone = phoneBlock(web("map.css"));
  assert.match(phone, /\.hint \{[^}]*padding: 8px 12px/);
  assert.match(phone, /\.hint p \{[^}]*font-size: 0\.8125rem/);
  assert.match(phone, /\.hint-actions \.btn \{[^}]*min-height: 44px/, "the buttons keep a 44px target");
});

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("#33 Survey skin: the muted ink, the layout note, the zero-count row and the countdown meet 4.5:1 on the darkest Survey background", () => {
  const css = web("map.css");
  const ink2 = /\.skin-survey \{[^}]*--ink-2: (#[0-9a-f]{6})/s.exec(css)[1];
  const bg = /\.skin-survey \{[^}]*--bg: (#[0-9a-f]{6})/s.exec(css)[1];
  assert.ok(ratio(ink2, bg) >= 4.5, "muted ink on the page background: " + ratio(ink2, bg).toFixed(2));
  const count = /\.skin-survey \.future b \{ color: (#[0-9a-f]{6})/.exec(css)[1];
  assert.ok(ratio(count, bg) >= 4.5, "the countdown: " + ratio(count, bg).toFixed(2));
  assert.doesNotMatch(css, /\.tab-layout \{[^}]*opacity/, "the layout note is not faded");
  assert.doesNotMatch(css, /\.layers \.sub\.empty \.name[^{]*\{[^}]*opacity/, "a zero-count name is not faded");
});

test("#34 count plates: a plate more than a fifth under a bigger one moves to another corner of its marker; it is dropped only if it would lie half under one wherever it goes", () => {
  const src = web("js/render.js");
  assert.match(src, /const PLATE_NUDGE_SHARE = 0\.2;/);
  assert.match(src, /for \(const \[sx, sy\] of \[\[-1, -1\], \[1, 1\], \[-1, 1\]\]\)/);
  assert.match(src, /hide = clashes\(p, 0\.5\)/, "the old drop rule is the last resort");
  assert.match(src, /p\.n === 1 \? Math\.abs\(p\.ax - o\.ax\) < 1/, "the lone-place rule is unchanged");
});

test("#35 text size: the stylesheet sets type in rem, so the browser's text-size setting applies", () => {
  const css = web("map.css");
  assert.doesNotMatch(css, /font-size:\s*[\d.]+px/, "no font-size in px");
  assert.match(css, /html, body \{[^}]*font: 0\.875rem\/1\.4/);
});

test("#36 first skin: a stored choice wins, otherwise a dark system scheme starts in Thumper; only a click or the S key is remembered", () => {
  const main = web("js/main.js");
  assert.match(main, /const DARK = matchMedia\("\(prefers-color-scheme: dark\)"\);/);
  assert.match(main, /skin: startingTheme\(\{ stored: choice\.theme, systemDark: DARK\.matches \}\)/, "the rule itself is tested in map-look.test.js");
  assert.match(main, /function setSkin\(skin, remember = true\) \{\n  view\.skin = skin; if \(remember\) lsSet\(STORAGE\.theme, skin\)/);
  assert.match(main, /setSkin\(view\.skin, false\);/, "the starting skin is not stored as a choice");
});

test("#37 touch targets: on a coarse pointer at any width the tabs, skin buttons, help button and row arrows are 44px", () => {
  const css = web("map.css");
  const touch = css.slice(css.indexOf("@media (pointer: coarse)"));
  assert.match(touch, /--tap: 44px/);
  for (const sel of [".tabs button", ".look-btn", ".look-opt", ".icon-btn", ".chev-btn"]) {
    assert.match(touch, new RegExp(`${sel.replace(".", "\\.")} \\{[^}]*(min-height|height): 44px`), sel);
  }
  assert.match(touch, /\.rail-tab \{[^}]*width: 44px/);
});

test("#38 wording: the status pill names its unit, the legend says how a spice field shows its size, the missing picture is said plainly, the layout name is a deliberate second line on a phone", () => {
  const panels = web("js/panels.js");
  assert.match(panels, /Live · \$\{st\.objects\} \$\{st\.objects === 1 \? "object" : "objects"\}/);
  assert.doesNotMatch(web("index.html"), /<b>L<\/b>, <b>M<\/b>/, "no size letters are explained: there are none");
  assert.match(web("js/notice.js"), /Map picture not available/);
  assert.doesNotMatch(web("js/notice.js"), /No map picture loaded/);
  assert.match(phoneBlock(web("map.css")), /\.tabs \.tab-layout \{[^}]*display: block/);
});

test("#35 text size: the bars grow with the text (heights in rem), so a larger setting is not clipped", () => {
  const css = web("map.css");
  assert.match(css, /:root \{ --bar-h: 3\.25rem; --dock-h: 3\.875rem;/);
  assert.match(phoneBlock(css), /#status \{[^}]*white-space: normal/, "the status pill wraps instead of being cut");
  assert.match(phoneBlock(css), /:root \{ --bar-h: 6\.25rem; --dock-h: calc\(6\.75rem/);
});
test("#31 chips: a square's corner is the smaller screen x and y of its two corners, and A is the bottom row, the chip names it letter then number", () => {
  const src = web("js/render.js");
  assert.match(src, /const l = Math\.min\(ax, bx\); const rr = Math\.max\(ax, bx\); const t = Math\.min\(ay, by\); const bb = Math\.max\(ay, by\);/);
  assert.match(src, /String\.fromCharCode\(65 \+ r\)\}\$\{c \+ 1\}/);
});

test("grid chips: sized at the 12 px floor, one per square from 64 px wide, only the first square of each block of nine below that, none below 34 px, sliding along the square's edges and never out of it", () => {
  const src = web("js/render.js");
  assert.match(src, /const CHIP_W = 30; const CHIP_H = 16;/);
  assert.match(src, /ctx\.font = \`700 12px/);
  assert.match(src, /if \(cellPx < 34\) return;/);
  assert.match(src, /const all = cellPx >= 64;/);
  assert.match(src, /if \(!all && \(r % 3 !== 0 \|\| c % 3 !== 0\)\) continue;/);
  assert.match(src, /Math\.min\(Math\.max\(l, vl\) \+ 1, rr - CHIP_W - 1\)/);
  assert.match(src, /Math\.min\(Math\.max\(t, vt\) \+ 1, bb - CHIP_H - 1\)/);
});

test("#31 grid: the nine blocks of 3 by 3 sectors have darker, heavier edges than the sector lines, in both skins", () => {
  const src = web("js/render.js");
  assert.match(src, /gridMajor: "rgba\(58,42,20,\.5\)"/);
  assert.match(src, /gridMajor: "rgba\(80,255,190,\.45\)"/);
  assert.match(src, /const block = \(i\) => divisions % 3 === 0 && i % 3 === 0;/);
  assert.match(src, /ctx\.strokeStyle = S\.gridMajor; ctx\.lineWidth = 2; lines\(block\);/);
});

test("icons: plants, water and the scrap pictures are framed badges like the ores, not bare glyphs on a disc", () => {
  const src = web("js/icons.js");
  for (const [kind, file] of [["res-plantfiber", "plantfiber.webp"], ["res-brittlebush", "plantfiber.webp"], ["res-primrose", "primrosefield.webp"], ["res-saguaro", "saguaroseed.webp"], ["res-salvagedplastic", "salvagedplastic.webp"], ["res-glacialice", "glacialice.webp"], ["res-irradiatedparts", "irradiatedparts.webp"]]) {
    assert.match(src, new RegExp(`"${kind}": "${file}"`), kind);
  }
});

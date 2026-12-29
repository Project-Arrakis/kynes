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

test("#33 Survey skin: the muted ink, the layout note, the zero-count row and the full ink meet 4.5:1 on the darkest Survey background", () => {
  const css = web("map.css");
  const ink2 = /\.skin-survey \{[^}]*--ink-2: (#[0-9a-f]{6})/s.exec(css)[1];
  const bg = /\.skin-survey \{[^}]*--bg: (#[0-9a-f]{6})/s.exec(css)[1];
  assert.ok(ratio(ink2, bg) >= 4.5, "muted ink on the page background: " + ratio(ink2, bg).toFixed(2));
  const ink = /\.skin-survey \{[^}]*--ink: (#[0-9a-f]{6})/s.exec(css)[1];
  assert.ok(ratio(ink, bg) >= 4.5, "the full ink: " + ratio(ink, bg).toFixed(2));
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

test("#37 touch targets: on a coarse pointer at any width the map picker, skin buttons, help button and row arrows are 44px", () => {
  const css = web("map.css");
  const touch = css.slice(css.indexOf("@media (pointer: coarse)"));
  assert.match(touch, /--tap: 44px/);
  for (const sel of [".map-btn", ".map-opt", ".look-btn", ".look-opt", ".icon-btn", ".chev-btn"]) {
    assert.match(touch, new RegExp(`${sel.replace(".", "\\.")} \\{[^}]*(min-height|height): 44px`), sel);
  }
  assert.match(touch, /\.rail-tab \{[^}]*width: 44px/);
});

test("#38 wording: the status pill names its unit, the legend says how a spice field shows its size, the missing picture is said plainly, the layout number stays beside the map name", () => {
  const panels = web("js/panels.js");
  assert.match(panels, /el\.replaceChildren\(h\("span", null, `Live · \$\{st\.objects\}`, h\("span", \{ class: "unit" \}, st\.objects === 1 \? " object" : " objects"\)\)\)/); // one element: the pill lays its children out side by side
  assert.doesNotMatch(web("index.html"), /<b>L<\/b>, <b>M<\/b>/, "no size letters are explained: there are none");
  assert.match(web("js/notice.js"), /Map picture not available/);
  assert.doesNotMatch(web("js/notice.js"), /No map picture loaded/);
  assert.match(web("map.css"), /\.tabs \.tab-layout \{ margin-left: 8px;/);
  assert.doesNotMatch(web("map.css"), /\.tab-layout \{[^}]*display: block/, "beside the name, not under it (#321)");
});

test("#35 text size: the bars grow with the text (heights in rem), so a larger setting is not clipped", () => {
  const css = web("map.css");
  assert.match(css, /:root \{ --bar-h: 3\.25rem; --dock-h: 0px; --strip-h: 1\.75rem;/);
  assert.match(phoneBlock(css), /#status \{[^}]*white-space: normal/, "the status pill wraps instead of being cut");
  assert.match(phoneBlock(css), /:root \{ --bar-h: 6\.25rem; --dock-h: calc\(3\.5rem/);
});
test("#31 grid names (#130): a square's name is its letter then its number, A is the bottom row", () => {
  const g = web("js/gridLabels.js");
  assert.match(g, /String\.fromCharCode\(65 \+ r\)/);
  assert.match(g, /squareName = \(r, c\) => `\$\{rowLetter\(r\)\}\$\{c \+ 1\}`/);
});

test("grid names (#130): drawn in plain outlined text at the reference map's 11 px floor, from the pure geometry, one weight of line, no heavier block lines, a line colour per skin", () => {
  const src = web("js/render.js");
  assert.match(src, /ctx\.lineWidth = 1; ctx\.strokeStyle = S\.gridEdge;/);
  assert.match(src, /ctx\.font = `bold \$\{n\.size\.toFixed\(1\)\}px system-ui, sans-serif`;/);
  assert.doesNotMatch(src, /gridMajor|const block = /, "the nine heavier block edges are gone");
  assert.match(src, /gridEdge: "rgba\(58,42,20,\.59\)"/, "Survey: dark line on the parchment");
  assert.match(src, /gridEdge: "rgba\(255,255,255,\.59\)"/, "the dark skins: the reference's white line");
  assert.match(web("js/gridLabels.js"), /NAME_MIN_PX = 11;/);
});

test("icons: plants, water and the scrap pictures are framed badges like the ores, not bare glyphs on a disc", () => {
  const src = web("js/icons.js");
  for (const [kind, file] of [["res-plantfiber", "plantfiber.webp"], ["res-brittlebush", "plantfiber.webp"], ["res-primrose", "primrosefield.webp"], ["res-saguaro", "saguaroseed.webp"], ["res-salvagedplastic", "salvagedplastic.webp"], ["res-glacialice", "glacialice.webp"], ["res-irradiatedparts", "irradiatedparts.webp"]]) {
    assert.match(src, new RegExp(`"${kind}": "${file}"`), kind);
  }
});

// Mode and theme as two choices (issue 39): mode = light, dark or follow the device; theme = Survey or Thumper. One "Look" control at every width.
// A visitor who has chosen nothing keeps today's look (Survey light, Thumper dark); a saved choice always beats the device.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAP_TREATMENT, MODES, PAINT_KEYS, STORAGE, THEMES, THEME_COLOR, paintKey, readChoice, resolveLook, startingTheme, treatPixel } from "../src/map/web/js/look.js";
import { SKINS } from "../src/map/web/js/render.js";
import { PAINT } from "../src/map/web/js/icons.js";

const web = (p) => readFileSync(new URL(`../src/map/web/${p}`, import.meta.url), "utf8");
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const lumRgb = (c) => lum(`#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);

test("look: the four paints, and which theme and mode make each", () => {
  assert.deepEqual(THEMES, ["survey", "thumper"]);
  assert.deepEqual(MODES, ["system", "light", "dark"]);
  assert.equal(paintKey("survey", false), "survey"); assert.equal(paintKey("survey", true), "survey-dark");
  assert.equal(paintKey("thumper", true), "thumper"); assert.equal(paintKey("thumper", false), "thumper-light");
  assert.deepEqual([...PAINT_KEYS].sort(), ["survey", "survey-dark", "thumper", "thumper-light"]);
});

test("look: with no mode chosen both themes are dark, whatever the device says (#333: the default is Survey, dark)", () => {
  for (const systemDark of [false, true]) {
    assert.deepEqual(resolveLook({ theme: "survey", mode: null, systemDark }), { theme: "survey", dark: true, paint: "survey-dark", mode: "dark", saved: false });
    assert.deepEqual(resolveLook({ theme: startingTheme({ stored: null, systemDark }), mode: null, systemDark }).paint, "survey-dark", "a first visit");
    assert.deepEqual(resolveLook({ theme: "thumper", mode: null, systemDark }), { theme: "thumper", dark: true, paint: "thumper", mode: "dark", saved: false });
  }
});

test("look: a saved mode always beats the device; Auto follows the device and follows it again when it changes", () => {
  for (const theme of THEMES) {
    for (const systemDark of [false, true]) {
      assert.equal(resolveLook({ theme, mode: "light", systemDark }).dark, false, `${theme} light on a ${systemDark ? "dark" : "light"} device`);
      assert.equal(resolveLook({ theme, mode: "dark", systemDark }).dark, true);
      assert.equal(resolveLook({ theme, mode: "system", systemDark }).dark, systemDark);
    }
  }
  assert.equal(resolveLook({ theme: "thumper", mode: "light", systemDark: true }).paint, "thumper-light");
  assert.equal(resolveLook({ theme: "survey", mode: "dark", systemDark: false }).paint, "survey-dark");
  assert.equal(resolveLook({ theme: "survey", mode: "system", systemDark: true }).mode, "system", "the choice stays Auto while the paint follows the device");
  assert.equal(resolveLook({ theme: "survey", mode: "system", systemDark: true }).saved, true);
});

test("look: what a browser remembers is read safely; a stored theme wins, else the page starts in Survey on any device (#333)", () => {
  const store = (o) => (k) => (k in o ? o[k] : null);
  assert.deepEqual(readChoice(store({})), { theme: null, mode: null });
  assert.deepEqual(readChoice(store({ [STORAGE.theme]: "thumper", [STORAGE.mode]: "dark" })), { theme: "thumper", mode: "dark" });
  assert.deepEqual(readChoice(store({ [STORAGE.theme]: "neon", [STORAGE.mode]: "purple" })), { theme: null, mode: null }, "unknown values are ignored");
  assert.equal(STORAGE.theme, "arrakisSurvey.skin", "the theme keeps its old key, so an existing visitor's choice survives");
  assert.equal(startingTheme({ stored: "survey", systemDark: true }), "survey");
  assert.equal(startingTheme({ stored: null, systemDark: true }), "survey");
  assert.equal(startingTheme({ stored: "thumper", systemDark: false }), "thumper");
  assert.equal(startingTheme({ stored: null, systemDark: false }), "survey");
  assert.deepEqual(readChoice(() => { throw new Error("storage blocked"); }), { theme: null, mode: null }, "a browser that blocks its storage remembers nothing, and the page still opens");
});

test("paints: every paint has the full set of colours, in step with the icon paint, and the text on its chips reads at 4.5:1", () => {
  const need = ["base", "ink", "faint", "accent", "accentInk", "label", "labelHalo", "gridLine", "gridEdge", "chipBg", "chipInk", "chipEdge", "font", "wash", "stormA", "stormB", "sand", "worm", "ripple", "mapBack", "frame", "shadow", "desk", "sweep", "vignette", "scan"];
  for (const k of PAINT_KEYS) {
    const S = SKINS[k];
    assert.ok(S && PAINT[k], `${k}: SKINS and PAINT`);
    for (const f of need) assert.ok(S[f] !== undefined, `${k}: ${f}`);
    assert.equal(PAINT[k].backing, S.chipBg, `${k}: backing`); assert.equal(PAINT[k].ink, S.ink, `${k}: ink`);
    assert.ok(contrast(S.chipInk, S.chipBg) >= 4.5, `${k}: chip text`);
    assert.ok(contrast(S.accentInk, S.accent) >= 4.5, `${k}: accent chip text`);
    assert.ok(contrast(PAINT[k].ink, PAINT[k].backing) >= 7 && contrast(PAINT[k].ring, PAINT[k].backing) >= 4.5 && contrast(PAINT[k].hostile, PAINT[k].backing) >= 4.5, `${k}: glyph, ring and danger colour`);
    assert.match(THEME_COLOR[k], /^#[0-9a-f]{6}$/i);
  }
  assert.equal(PAINT["survey-dark"].mono, false, "Survey keeps its badge colours in the dark");
  assert.equal(PAINT["thumper-light"].mono, true, "Thumper stays one colour in the light");
});

test("paints: the page's colours for the two new looks (CSS) read at 4.5:1 for text and for the accent chip, and are separate from the native two", () => {
  const css = web("map.css");
  for (const [sel, paper] of [[".skin-survey.lk-dark", "dark"], [".skin-thumper.lk-light", "light"]]) {
    const at = css.indexOf(`${sel} {`);
    assert.ok(at >= 0, `${sel} is defined`);
    const body = css.slice(at, css.indexOf("}", at));
    const v = (n) => { const k = body.indexOf(`--${n}: #`); return k < 0 ? undefined : body.slice(k + n.length + 4, k + n.length + 11); };
    for (const n of ["bg", "solid", "solid-2", "ink", "ink-2", "accent", "accent-ink"]) assert.ok(v(n), `${sel} --${n}`);
    for (const bg of [v("solid"), v("solid-2"), v("bg")]) { assert.ok(contrast(v("ink"), bg) >= 4.5, `${sel}: ink on ${bg}`); assert.ok(contrast(v("ink-2"), bg) >= 4.5, `${sel}: ink-2 on ${bg}`); }
    assert.ok(contrast(v("accent-ink"), v("accent")) >= 4.5, `${sel}: text on the accent`);
    assert.ok(contrast(v("accent"), v("solid")) >= 3, `${sel}: the accent against the panel (a control, 3:1)`);
    assert.equal(lum(v("solid")) < 0.2, paper === "dark", `${sel} is a ${paper} paper`);
  }
});

test("map picture: the dark Survey is a dimmed parchment and the light Thumper a pale relief; the native two are unchanged", () => {
  assert.deepEqual(Object.keys(MAP_TREATMENT).sort(), ["survey", "survey-dark", "thumper", "thumper-light"]);
  const nativeSurvey = MAP_TREATMENT.survey; const nativeThumper = MAP_TREATMENT.thumper;
  assert.deepEqual(nativeSurvey, [{ op: "saturation", fill: "hsl(36,22%,52%)" }, { op: "multiply", fill: "#e3c88d" }], "as before");
  assert.deepEqual(nativeThumper, [{ op: "saturation", fill: "hsl(0,0%,50%)" }, { op: "multiply", fill: "#0e3b2c" }, { op: "lighten", fill: "#031a12" }], "as before");
  // what a bright, a middle and a dark pixel of the picture become
  const out = (k, v) => lumRgb(treatPixel([v, v, v], MAP_TREATMENT[k]));
  assert.ok(out("survey-dark", 255) < 0.3, "the brightest sand is dimmed: " + out("survey-dark", 255).toFixed(2));
  assert.ok(out("survey-dark", 255) > out("survey-dark", 0) + 0.03, "but the relief still shows");
  assert.ok(out("survey-dark", 255) < out("survey", 255) * 0.55, "clearly darker than the light Survey");
  assert.ok(out("thumper-light", 0) > 0.45 && out("thumper-light", 255) > 0.75, "a light map, even where the picture is dark");
  assert.ok(out("thumper-light", 255) > out("thumper-light", 0) + 0.12, "with the relief still showing");
  assert.ok(out("thumper-light", 255) > out("thumper", 255) * 4, "clearly lighter than the dark radar");
  // the first step still desaturates, so the picture is one colour, as in the native looks
  assert.equal(MAP_TREATMENT["thumper-light"][0].op, "saturation");
});

test("page: one Look button in the bar at every width, with the two choices in a sheet; Auto says it follows the device; the old switch ids live in the sheet", () => {
  const html = web("index.html");
  const barEnd = /<div class="bar-end">([\s\S]*?)<\/div>\s*<\/header>/.exec(html)[1];
  assert.match(barEnd, /<button[^>]*id="look-btn"[^>]*aria-expanded="false"[^>]*aria-controls="look"/);
  assert.doesNotMatch(barEnd, /id="skin-survey"|id="skin-thumper"/, "the Survey/Thumper switch is not in the bar any more");
  const sheet = /<div class="look" id="look"[^>]*hidden[^>]*>([\s\S]*?)\n<\/div>/.exec(html)?.[1] || "";
  assert.match(sheet, /id="skin-survey"/); assert.match(sheet, /id="skin-thumper"/);
  for (const m of MODES) assert.ok(sheet.includes(`data-mode="${m}"`), m);
  assert.match(sheet, />Auto \(follows device\)</);
  assert.match(sheet, /Kept in this browser/);
  const css = web("map.css");
  assert.doesNotMatch(css, /\.seg \{ grid-area: 1 \/ 3; \}/, "the phone bar no longer reserves a cell for the switch");
  assert.match(css, /\.look-btn \{[^}]*grid-area: 1 \/ 3/, "the Look button takes the switch's cell on the phone bar");
});

test("page: the look is applied from main.js: stored theme and mode, Auto follows the device live, Escape and an outside tap close the sheet, the page link carries the theme only", () => {
  const main = web("js/main.js");
  assert.match(main, /import \{[^}]*resolveLook[^}]*\} from "\.\/look\.js"/);
  assert.match(main, /function applyLook\(/); assert.match(main, /function setMode\(/);
  assert.match(main, /DARK\.addEventListener\?\.\("change"/, "a device that switches while the page is open is followed in Auto");
  assert.match(main, /lsSet\(STORAGE\.mode, /);
  assert.match(main, /Escape/); assert.match(main, /look-btn/);
  assert.match(main, /classList\.toggle\("lk-dark"/); assert.match(main, /classList\.toggle\("lk-light"/);
  assert.doesNotMatch(main, /p\.set\("mode"/, "the mode is not in the page link");
  assert.match(main, /if \(view\.skin !== "survey"\) p\.set\("skin", view\.skin\)/, "the theme still is");
  const r = web("js/render.js");
  assert.match(r, /const S = SKINS\[paintOf\(\)\]/, "the chart's colours are the paint's");
  assert.match(r, /const paintOf = \(\) => \(SKINS\[view\.paint\] \? view\.paint : view\.skin\)/, "a view with no paint is the theme's own");
  assert.doesNotMatch(r, /ctx\.fillStyle = skin === "survey" \? "#bfa570" : "#06241b"/, "no colour chosen by the theme name any more");
  assert.match(r, /const stormSkin = \(\) => \(paintOf\(\) === "thumper" \? "thumper" : "survey"\)/, "dark glass storms only on the dark radar; additive glow is invisible on a light map");
});

// ---- review of the first version (Copilot, PR 101) ------------------------------------------------------------------------------------------------
test("look sheet: the Live status keeps its own contrast on the two new looks, the sheet scrolls on a short screen, and its close button is 44px on touch and on a phone", () => {
  const css = web("map.css");
  // the accent on the bar's translucent chip is 3.9 to 4.2:1 at worst on the two new looks: the text takes the ink, the border and the dot keep the accent
  assert.ok(css.includes(".skin-survey.lk-dark .pill.live, .skin-thumper.lk-light .pill.live { color: var(--ink); }"), "Live status text is the ink on both");
  assert.ok(!css.includes(".skin-survey.lk-dark .pill.live, .skin-survey.lk-dark .link"), "the dark Survey's Live status is not set to the accent any more");
  const at = css.indexOf("\n.look {"); const look = css.slice(at, css.indexOf("}", at));
  assert.ok(look.includes("max-height: calc(100vh - var(--bar-h) - var(--strip-h) - var(--dock-h) - 2 * var(--gap))") && look.includes("overflow-y: auto") && look.includes("overscroll-behavior: contain"), "a short screen (568 by 320) scrolls the sheet");
  const touch = css.slice(css.indexOf("@media (pointer: coarse)"));
  assert.ok(touch.includes(".look-head .sheet-close { width: 44px; height: 44px; }"), "44px on a coarse pointer");
  const phone = css.slice(css.indexOf("@media (max-width: 900px)"), css.indexOf("@media (max-width: 380px)"));
  assert.ok(phone.includes(".look-head .sheet-close { width: 44px; height: 44px; }"), "44px on a phone");
});

test("nav rows: a row's name is never clipped to an ellipsis, in any look (the monospace Thumper is wider than the serif Survey): it wraps instead", () => {
  const css = web("map.css");
  const at = css.indexOf("\n.layers .sub .name, .items > label .name {");
  assert.ok(at > 0, "the rule for a row's name is there");
  const rule = css.slice(at, css.indexOf("}", at));
  assert.ok(!rule.includes("text-overflow: ellipsis"), "no ellipsis on a row name: " + rule);
  assert.ok(!rule.includes("white-space: nowrap"), "no single line forced: " + rule);
  assert.ok(rule.includes("overflow-wrap: anywhere"), "a long name breaks rather than spills: " + rule);
  assert.ok(!rule.includes("overflow: hidden"), "nothing hidden: " + rule);
  // the count beside it stays on one line and keeps its width, so the name is what gives way
  assert.ok(css.includes(".layers .head .n, .layers .sub .n { flex: none;"), "the count does not shrink");
});

test("look: the markup is already in the default look, so a first visit does not flash light before the script runs (#333)", () => {
  const html = readFileSync(new URL("../src/map/web/index.html", import.meta.url), "utf8");
  assert.match(html, /<body class="skin-survey lk-dark">/);
  assert.equal(/<meta name="theme-color" content="(#[0-9a-f]{6})">/.exec(html)?.[1], THEME_COLOR["survey-dark"], "the address bar matches too");
});

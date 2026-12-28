// look.js -- the look of the page is two choices (issue 39): the THEME (Survey, a cartographer's chart, or Thumper, a seismic radar: how the
// chart is drawn) and the MODE (light, dark, or follow the device: how bright it is). Pure, no DOM: main.js applies what this decides.
//
// Four paints come out of it. Survey light and Thumper dark are the two the page always had; Survey dark (a dimmed parchment) and
// Thumper light (a pale relief) are the two the choice adds. Someone who has chosen no mode keeps today's look, whatever the device says:
// Survey is light and Thumper is dark until they pick one. A saved choice always beats the device; "Auto" follows it, live.
export const THEMES = Object.freeze(["survey", "thumper"]);
export const MODES = Object.freeze(["system", "light", "dark"]);
export const PAINT_KEYS = Object.freeze(["survey", "survey-dark", "thumper", "thumper-light"]);
// The theme keeps its old key, so an existing visitor's choice carries over unchanged.
export const STORAGE = Object.freeze({ theme: "arrakisSurvey.skin", mode: "arrakisSurvey.mode" });
export const NATIVE_DARK = Object.freeze({ survey: false, thumper: true });
// The browser's address-bar colour for each paint.
export const THEME_COLOR = Object.freeze({ survey: "#cdb685", "survey-dark": "#1d1610", thumper: "#03100c", "thumper-light": "#e1efe8" });

// The style in plain words, for the bar button: the theme, then how bright it is. An unknown paint reads as the page's default look.
export const styleName = (paint) => {
  const p = PAINT_KEYS.includes(paint) ? paint : "survey";
  return `${p.startsWith("survey") ? "Survey" : "Thumper"}, ${p === "survey" || p === "thumper-light" ? "light" : "dark"}`;
};

export const paintKey = (theme, dark) => {
  if (theme === "survey") return dark ? "survey-dark" : "survey";
  return dark ? "thumper" : "thumper-light";
};

// mode: the saved choice (null: none). Returns the paint, and the mode the controls show (the saved one, else the theme's own brightness).
export function resolveLook({ theme, mode, systemDark }) {
  const t = THEMES.includes(theme) ? theme : "survey";
  const saved = MODES.includes(mode);
  const dark = !saved ? NATIVE_DARK[t] : mode === "system" ? Boolean(systemDark) : mode === "dark";
  return { theme: t, dark, paint: paintKey(t, dark), mode: saved ? mode : dark ? "dark" : "light", saved };
}

// What this browser remembered. A blocked storage remembers nothing and the page still opens.
export function readChoice(get) {
  let theme = null; let mode = null;
  try {
    const t = get(STORAGE.theme); const m = get(STORAGE.mode);
    theme = THEMES.includes(t) ? t : null; mode = MODES.includes(m) ? m : null;
  } catch { /* storage blocked */ }
  return { theme, mode };
}

// A theme chosen before wins; with none yet, a dark device starts in Thumper (dark glass), otherwise Survey.
export const startingTheme = ({ stored, systemDark }) => (THEMES.includes(stored) ? stored : systemDark ? "thumper" : "survey");

// What is done to the map picture for each paint: the canvas blend steps, in order, over the picture once. The first two paints are exactly what
// the page always did. Survey dark dims the sepia parchment; Thumper light lifts the desaturated picture to a pale relief (every pixel at least the
// floor of the last step), so the markers and the grid, which are dark here, read on it.
export const MAP_TREATMENT = Object.freeze({
  survey: [{ op: "saturation", fill: "hsl(36,22%,52%)" }, { op: "multiply", fill: "#e3c88d" }],
  "survey-dark": [{ op: "saturation", fill: "hsl(36,22%,52%)" }, { op: "multiply", fill: "#e3c88d" }, { op: "multiply", fill: "#6a5a42" }],
  thumper: [{ op: "saturation", fill: "hsl(0,0%,50%)" }, { op: "multiply", fill: "#0e3b2c" }, { op: "lighten", fill: "#031a12" }],
  "thumper-light": [{ op: "saturation", fill: "hsl(0,0%,50%)" }, { op: "multiply", fill: "#dff1e8" }, { op: "lighten", fill: "#a8cbbb" }]
});

// #137: an embedder's style sheet can change the steps. For the paint P and step N (counted from 1) the page may set --map-treat-P-N-fill (a plain colour) and --map-treat-P-N-op (a blend
// from TREATMENT_OPS, or `none` to drop the step). A value that is not valid is ignored, so no value gives today's table exactly. A step past the table's own needs both its op and its fill; at
// most six steps. Only blends that keep the picture are allowed (nothing that erases or copies it).
export const TREATMENT_OPS = Object.freeze(["saturation", "multiply", "lighten", "darken", "screen", "overlay", "color", "luminosity", "source-over"]);
export const TREATMENT_MAX_STEPS = 6;
export const treatmentVar = (paint, step, part) => `--map-treat-${paint}-${step}-${part}`;
const FILL = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla)\([0-9a-z.,%\s/-]{1,60}\))$/i;
const clean = (value) => String(value ?? "").trim();
// `read(name)` gives the value of a custom property ("" when unset); the page passes its computed style.
export function treatmentFor(paint, read = () => "") {
  const key = Object.hasOwn(MAP_TREATMENT, paint) ? paint : "survey";
  const base = MAP_TREATMENT[key];
  const steps = [];
  for (let n = 1; n <= TREATMENT_MAX_STEPS; n += 1) {
    const def = base[n - 1] || null;
    const opRaw = clean(read(treatmentVar(key, n, "op"))).toLowerCase();
    const fillRaw = clean(read(treatmentVar(key, n, "fill")));
    if (opRaw === "none") continue;
    const op = TREATMENT_OPS.includes(opRaw) ? opRaw : null;
    const fill = FILL.test(fillRaw) ? fillRaw : null;
    if (def) steps.push({ op: op || def.op, fill: fill || def.fill });
    else if (op && fill) steps.push({ op, fill });
  }
  return steps;
}

// The treatment applied to one pixel (0..255 each), so a test can say what a bright or a dark pixel becomes. Saturation is modelled as going to
// the pixel's grey, which is what these steps do to a picture that is already nearly grey.
export function treatPixel(rgb, steps) {
  let c = [...rgb];
  for (const s of steps) {
    if (s.op === "saturation") { const g = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; c = [g, g, g]; continue; }
    const f = fillRgb(s.fill);
    if (s.op === "multiply") c = c.map((v, i) => (v * f[i]) / 255);
    else if (s.op === "lighten") c = c.map((v, i) => Math.max(v, f[i]));
  }
  return c;
}
function fillRgb(fill) {
  if (fill.startsWith("#")) { const n = Number.parseInt(fill.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  throw new Error(`no colour for ${fill}`);
}

// The sietch button has the Map button's shape (operator, 2026-12-28): a small caption "Sietch" with the sietch's name under it, so it reads as the choice it is.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const html = read("src/map/web/index.html");
const css = read("src/map/web/map.css");
const rule = (sel) => { const line = css.split("\n").find((l) => l.startsWith(`${sel} {`)); assert.ok(line, `a rule for ${sel}`); return line.slice(line.indexOf("{") + 1, line.indexOf("}")); };

test("markup: the caption says Sietch and the name is under it", () => {
  const button = /<button type="button" class="sietch-btn" id="sietch-btn"[\s\S]*?<\/button>/.exec(html)[0];
  assert.match(button, /<span class="sietch-label">Sietch<\/span><span class="sietch-now" id="sietch-now"><\/span>/);
});

test("style: the same shape and type sizes as the Map button", () => {
  const map = rule(".map-btn"); const sietch = rule(".sietch-btn");
  for (const part of [/flex-direction: column/, /border-radius: 22px/, /border: 1px solid var\(--line\)/, /font-size: 0\.75rem/, /line-height: 1\.15/, /padding: 2px 16px/]) {
    assert.match(map, part, `the Map button: ${part}`);
    assert.match(sietch, part, `the sietch button: ${part}`);
  }
  assert.match(css, /^\.sietch-label \{[^}]*text-transform: uppercase;[^}]*letter-spacing: \.06em;[^}]*font-weight: 600/m);
  assert.match(rule(".sietch-now"), /font-size: 0\.8125rem/);
  assert.match(rule(".sietch-now"), /max-width: 100%/, "a long name still ends in an ellipsis inside the button");
});

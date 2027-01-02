// Two small faults of the page: a Prescience line under the pointer in light Survey was under 4.5:1 (kynes#493), and a page on a site
// without the map's own sign-in asked /api/map/me at each opening (kynes#511).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createMapApp } from "../src/map/server.js";
import { DEFAULT_PUBLIC_KINDS } from "../src/map/config.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const css = read("src/map/web/map.css");
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// the colour of a hovered Prescience line for a body of these classes: the most specific rule wins, the later one on a tie
function hoverColor(classes) {
  let best = null;
  for (const [, list, body] of css.matchAll(/^([^{}\n]+)\{([^}]*)\}/gm)) {
    const color = /(?:^|;)\s*color: ([^;]+)/.exec(body)?.[1].trim();
    if (!color) continue;
    for (const sel of list.split(",").map((s) => s.trim())) {
      const m = /^((?:\.[\w-]+)*) ?\.presc-list li\.go:hover$/.exec(sel);
      if (!m) continue;
      const need = m[1].split(".").filter(Boolean);
      if (!need.every((c) => classes.includes(c))) continue;
      if (!best || need.length >= best.weight) best = { weight: need.length, color };
    }
  }
  return best?.color ?? "";
}

test("#493: a Prescience line under the pointer in light Survey is at least 4.5:1 on the card; the dark look keeps its accent", () => {
  const light = hoverColor(["skin-survey"]);
  assert.match(light, /^#[0-9a-f]{6}$/i, `a colour of its own, not ${light}`);
  for (const card of ["#ecdeb8", "#decca0"]) assert.ok(contrast(light, card) >= 4.5, `${light} on ${card}: ${contrast(light, card).toFixed(2)}:1`);
  assert.equal(hoverColor(["skin-survey", "lk-dark"]), "var(--accent)");
  assert.equal(hoverColor(["skin-thumper"]), "var(--accent)");
});

async function configOf(t, extra) {
  const config = { publicKinds: DEFAULT_PUBLIC_KINDS, publicTypes: [], pushHz: 2, stormRadiusUu: 1, wormRingUu: 1, maxViewers: 1, maxViewersPerIp: 1, ...extra };
  const app = createMapApp({ config, hub: { status: () => ({}), instances: () => [] }, store: {} });
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/map/config`);
  assert.equal(res.status, 200);
  return res.json();
}

test("#511: the config says whether the map has its own sign-in", async (t) => {
  assert.equal((await configOf(t, {})).signIn, false);
});

async function signIn(cfg) {
  const main = read("src/map/web/js/main.js");
  const source = /^async function initSignIn\(\) \{\n[\s\S]*?\n\}/m.exec(main)[0];
  const asked = [];
  const els = new Proxy({}, { get: (o, id) => (o[id] ||= { hidden: true }) });
  const fetch = async (url) => { asked.push(url); return { json: async () => ({ enabled: true, signedIn: false }) }; };
  const signedOut = [];
  await new Function("store", "$", "fetch", "at", "location", "history", "app", "view", "setSignedOut", "loadMine", `${source}\nreturn initSignIn;`)(
    { s: { config: cfg } }, (id) => els[id], fetch, (p) => p, { search: "", pathname: "/", hash: "" }, {}, { toast() {} }, {}, () => signedOut.push(1), async () => {})();
  return { asked, shown: els.auth.hidden === false };
}

test("#511: a page set up without the map's own sign-in does not ask who is signed in; one with it, or a service that does not say, works as before", async () => {
  assert.deepEqual(await signIn({ signIn: false }), { asked: [], shown: false });
  assert.deepEqual(await signIn({ signIn: true }), { asked: ["/api/map/me"], shown: true });
  assert.deepEqual(await signIn({}), { asked: ["/api/map/me"], shown: true });
});

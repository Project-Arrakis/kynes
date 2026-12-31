// The fixed-sizes layout check (#127), the assertions of scripts/map-layout-check.py: at a fixed list of window sizes
// and text sizes (the three projects in playwright.config.js), no panel covers another and none leaves the window.
// What each rule is for is written in that script's header.

import { test, expect, hideHint, ready, toastGone } from "./fixtures.js";

const SIZES = [
  ["desktop-2560x1440", 2560, 1440], ["desktop-1920x1080", 1920, 1080], ["desktop-1440x900", 1440, 900], ["desktop-1366x768", 1366, 768],
  ["desktop-1280x720", 1280, 720], ["desktop-1024x768", 1024, 768], ["desktop-1000x600", 1000, 600], ["narrow-920x700", 920, 700],
  ["tablet-768x1024", 768, 1024], ["tablet-1024x768", 1024, 768],
  ["phone-412x915", 412, 915], ["phone-390x844", 390, 844], ["phone-375x667", 375, 667], ["phone-360x640", 360, 640], ["phone-320x568", 320, 568],
  ["phone-landscape-844x390", 844, 390], ["phone-landscape-667x375", 667, 375], ["phone-landscape-640x360", 640, 360],
  // A phone with a notch held wide (#155): the browser is told the safe-area insets such a phone reports.
  ["phone-landscape-844x390-notch", 844, 390, "notch"], ["phone-landscape-667x375-notch", 667, 375, "notch"], ["phone-landscape-640x360-notch", 640, 360, "notch"]
];
const NOTCH = { top: 0, left: 47, right: 47, bottom: 21 };
const STATES = [
  ["default", []], ["map-open", ["map"]], ["map-open-long-name", ["longname", "map"]], ["sietch-long-name", ["longname"]], ["prescience-sheet-open", ["presc"]],
  ["atlas-shut", ["atlas-shut"]], ["look-open", ["look"]], ["prescience-sheet-open-and-look-open", ["presc", "look"]], ["dossier-open", ["dossier"]],
  ["atlas-sheet-open", ["atlas"]], ["hint-shown", ["hint"]]
];
const PANELS = {
  tools: "#maptools", strip: "#strip", rail: ".dossier:not([hidden])", presc: "#prescience", atlas: "#atlas", filters: "#filters", look: ".look", bar: "#bar", dock: "#dock",
  alerts: "#alerts", home: "#home", brand: ".brand", tabs: "#tabs", auth: "#auth", pill: "#status", lookbtn: "#look-btn", help: "#help-btn", hint: "#hint", maplist: "#map-list"
};
const NO_OVERLAP = [
  ["tools", "presc"], ["tools", "atlas"], ["tools", "bar"], ["tools", "dock"], ["tools", "strip"], ["tools", "rail"], ["strip", "atlas"], ["strip", "dock"], ["presc", "bar"],
  ["presc", "dock"], ["atlas", "dock"], ["look", "presc"], ["strip", "presc"], ["strip", "rail"], ["strip", "look"], ["alerts", "tools"], ["alerts", "strip"], ["alerts", "atlas"],
  ["alerts", "presc"], ["alerts", "rail"], ["alerts", "look"], ["alerts", "bar"], ["alerts", "dock"], ["alerts", "lookbtn"], ["alerts", "hint"], ["tools", "hint"]
];
const BAR_ITEMS = ["home", "brand", "tabs", "auth", "pill", "lookbtn", "help"];
const TWO_SIETCHES = "http://127.0.0.1:8081/#map=HaggaBasin"; // the second server of playwright.config.js
const MIN_FILTERS_PX = 120; // a wide window: the filters keep at least this much height beside the Prescience card
const PRESC_NAME_MIN_PX = 60;
const PRESC_NAME_MAX_LINES = 3.2;
const PRESC_ICON_COLUMN_PX = 20; // the first column of a row is the icon; the name starts to its right
const PHONE_QUERY = "(max-width: 900px), (max-width: 56.25em)";

// A known defect with an open issue: on a narrow window at 100 % text the Map button overlaps the two buttons of the row
// above it by 2 px (#420). Exactly these findings are expected there, and the check fails when they stop happening,
// so the entry goes when the defect does.
const KNOWN_420 = /^bar: tabs over (lookbtn|help) by \d+x2$/;

// ---- run in the page ----------------------------------------------------------------------------------------------

function readInsets() {
  const d = document.createElement("div");
  d.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
  document.body.append(d);
  const cs = getComputedStyle(d);
  const out = { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) };
  d.remove();
  return out;
}

// What must lie inside the safe area across (#155, #204): a background may run under the notch, what is drawn on it may not.
function safeItems() {
  const out = [];
  const vis = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 1 && r.height > 1; };
  const t = document.getElementById("maptools");
  if (t && vis(t)) { const r = t.getBoundingClientRect(); out.push(["the zoom card", r.left, r.right]); }
  for (const c of document.querySelectorAll("#strip .sg")) if (vis(c)) { const r = c.getBoundingClientRect(); out.push([`the status bar cell "${c.textContent.trim().slice(0, 24)}"`, r.left, r.right]); }
  const lab = (e) => (e.getAttribute("aria-label") || e.textContent || e.id || "").trim().replace(/\s+/g, " ").slice(0, 24);
  const add = (what, sel) => { for (const e of document.querySelectorAll(sel)) if (vis(e)) { const r = e.getBoundingClientRect(); out.push([`${what} "${lab(e)}"`, r.left, r.right]); } };
  add("the top bar item", "#bar .brand, #tabs button, #status, #look-btn, #help-btn, #auth > *");
  add("the Alerts strip", "#alerts .alert");
  add("the first-visit card", "#hint");
  add("the Map style panel", ".look");
  add("the dock button", "#dock .mobile-nav button");
  for (const p of document.querySelectorAll(".panel")) {
    if (!vis(p)) continue;
    for (const c of p.children) {
      if (!vis(c)) continue;
      const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
      out.push([`the open sheet "${p.id || p.className}", its part "${lab(c)}"`, r.left + parseFloat(cs.paddingLeft), r.right - parseFloat(cs.paddingRight)]);
    }
  }
  return out;
}

// The Alerts strip (#175) is hidden unless a field in the feed has a time: every state is measured with it showing its longest sentence.
function showAlert() {
  const box = document.getElementById("alerts");
  if (!box) return false;
  if (box.hidden) {
    box.hidden = false;
    const ico = document.getElementById("alert-ico");
    if (ico && !ico.firstChild) { const c = document.createElement("canvas"); c.className = "ico"; c.width = 20; c.height = 20; ico.append(c); }
  }
  document.getElementById("alert-text").textContent = "Spice field in H4 erupts in 5 min";
  return true;
}

// Can the Alerts strip be pressed: is it on top at its own middle and at both ends? The strip is there only while a spice
// field is about to erupt, and the fake feed's fields move on during a run, so it is shown and measured in ONE step: no
// update of the page's data can come in between (#439).
function alertReach() {
  const box = document.getElementById("alerts");
  const b = document.getElementById("alert-go");
  if (!box || !b) return "it is not in the page";
  const was = box.hidden;
  const text = document.getElementById("alert-text");
  box.hidden = false;
  if (!text.textContent) text.textContent = "Spice field in H4 erupting now";
  const r = b.getBoundingClientRect();
  let problem = "";
  if (r.width < 1 || r.height < 1) problem = "it takes no room";
  else {
    for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) {
      const hit = document.elementFromPoint(x, r.top + r.height / 2);
      if (!hit || !b.contains(hit)) { problem = `${hit ? hit.id || hit.className || hit.tagName : "nothing"} takes the press`; break; }
    }
  }
  box.hidden = was;
  return problem;
}

// The top bar (#126): its items sit in one row inside the bar, overlap nothing, and none is squeezed or wraps.
function barFit() {
  const out = [];
  const q = (x) => document.querySelector(x);
  const phone = matchMedia("(max-width: 900px), (max-width: 56.25em)").matches;
  const lineHeight = (e) => parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.2;
  const bar = q("#bar");
  if (bar && bar.scrollWidth > bar.clientWidth + 1) out.push(`the top bar is wider than the window (${bar.scrollWidth - bar.clientWidth} px over)`);
  for (const [name, x] of [["status pill", "#status"], ["Map style button", "#look-btn"]]) {
    const e = q(x);
    if (!e || getComputedStyle(e).display === "none") continue;
    if (e.scrollWidth > e.clientWidth + 1) out.push(`${name} is squeezed: its text needs ${e.scrollWidth} px and it has ${e.clientWidth}`);
  }
  const tabs = q("#tabs");
  if (tabs && getComputedStyle(tabs).display !== "none") {
    const tr = tabs.getBoundingClientRect();
    if (q("#map-list")?.hidden !== false && tabs.scrollWidth > tabs.clientWidth + 1) out.push(`the map button is wider than its box by ${tabs.scrollWidth - tabs.clientWidth} px (a label is cut off or out of reach)`);
    for (const t of tabs.querySelectorAll("#map-btn")) {
      const r = t.getBoundingClientRect();
      if (r.left < tr.left - 1 || r.right > tr.right + 1) out.push("the map button is not wholly inside its box");
      if (t.scrollWidth > t.clientWidth + 1) out.push(`the map button "${t.textContent}" is cut: its text needs ${t.scrollWidth} px and it has ${t.clientWidth}`);
      const now = t.querySelector(".map-btn-now");
      if (now.getBoundingClientRect().height > lineHeight(now) * 2.6) out.push(`the map name "${now.textContent}" wraps to ${Math.round(now.getBoundingClientRect().height / lineHeight(now))} lines`);
    }
    if (!q("#map-btn")) out.push("the map button is not in the bar");
  }
  const ml = q("#map-list");
  if (ml && !ml.hidden) { // the open list (#321): inside the window, every map whole and pressable
    const lr = ml.getBoundingClientRect();
    if (lr.left < -1 || lr.right > innerWidth + 1 || lr.bottom > innerHeight + 1) out.push("the open list of maps is not wholly inside the window");
    for (const o of ml.querySelectorAll("button")) {
      const r = o.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (o.scrollWidth > o.clientWidth + 1) out.push(`the list entry "${o.textContent}" is cut`);
      const nm = o.querySelector(".name");
      if (nm && !phone && nm.getBoundingClientRect().height > lineHeight(nm) * 1.6) out.push(`the list entry "${o.textContent}" wraps in the list on a wide screen`);
      if (!hit || !o.contains(hit)) out.push(`the list entry "${o.textContent}" is under something else`);
      if (phone && r.height < 43.5) out.push(`the list entry "${o.textContent}" is under 44 px tall`);
    }
  }
  const sn = q("#map-btn .map-btn-sietch");
  if (sn) {
    if (sn.clientWidth < 24) out.push(`the sietch name has no room on the map button (${sn.clientWidth} px)`);
    const mn = q("#map-btn .map-btn-name");
    if (mn && mn.scrollWidth > mn.clientWidth + 1) out.push("the name of the map is cut on the button");
  }
  const b = q("#look-btn");
  if (b && getComputedStyle(b).display !== "none") {
    for (const c of b.querySelectorAll("span")) {
      if (getComputedStyle(c).display === "none") continue;
      const h = c.getBoundingClientRect().height;
      if (h > lineHeight(c) * 1.6) out.push(`the Map style button text "${c.textContent}" wraps to ${Math.round(h / lineHeight(c))} lines`);
    }
  }
  return out;
}

// The status pill with a long count, as on a busy server: no word broken or cut, at most two lines. The page's words are put back.
function pillFit() {
  const out = [];
  const st = document.getElementById("status");
  if (!st || getComputedStyle(st).display === "none") return out;
  const kept = [...st.childNodes];
  const unit = Object.assign(document.createElement("span"), { className: "unit", textContent: " objects" });
  const words = document.createElement("span");
  words.append("Live · 1234", unit);
  st.replaceChildren(words);
  const nodes = [words.firstChild].concat(getComputedStyle(unit).position === "absolute" ? [] : [unit.firstChild]);
  const tops = new Set();
  for (const n of nodes) {
    for (const m of n.data.matchAll(/\S+/g)) {
      const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
      const rs = rg.getClientRects();
      if (rs.length > 1) out.push(`the status pill breaks the word "${m[0]}"`);
      for (const r of rs) tops.add(Math.round(r.top));
    }
  }
  if (tops.size > 2) out.push(`the status pill wraps to ${tops.size} lines`);
  if (st.scrollWidth > st.clientWidth + 1) out.push(`the status pill is cut: its text needs ${st.scrollWidth} px and it has ${st.clientWidth}`);
  st.replaceChildren(...kept);
  return out;
}

function rectsOf(sel) {
  const out = {};
  for (const [k, s] of Object.entries(sel)) {
    const e = document.querySelector(s);
    if (!e) continue;
    const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
    if (e.hidden || cs.display === "none" || cs.visibility === "hidden" || r.width < 2 || r.height < 2) continue;
    out[k] = [r.left, r.top, r.right, r.bottom];
  }
  return out;
}

// Two rows of the Prescience card (one with a place, one without, the shapes panels.js builds) are put in for a moment and measured (issue 159).
function prescRows() {
  const list = document.getElementById("presc-list");
  if (!list) return null;
  const keep = [...list.childNodes]; const wasHidden = list.hidden;
  const cells = (name, place, left) => `<canvas class="ico" width="20" height="20"></canvas><span class="pname">${name}</span><span class="pplace">${place}</span><span class="pleft">${left}</span>`;
  list.innerHTML = `<li class="go"><button type="button" class="presc-go">${cells("Spice field erupts", "centre", "12 min")}</button></li><li>${cells("Coriolis storm", "", "3 h 17 min")}</li>`;
  list.hidden = false;
  const out = [...list.querySelectorAll(".pname")].map((e) => {
    const r = e.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(e).lineHeight) || 16; const box = e.parentElement;
    return { text: e.textContent, width: r.width, lines: r.height / lh, display: getComputedStyle(box).display, offset: r.left - box.getBoundingClientRect().left };
  });
  list.replaceChildren(...keep); list.hidden = wasHidden;
  return out;
}

// ---- driving the page ---------------------------------------------------------------------------------------------

async function openState(page, narrow, acts) {
  for (const act of acts) {
    await page.evaluate(([what, isNarrow]) => {
      const click = (sel) => document.querySelector(sel)?.click();
      if (what === "presc" && isNarrow) click("[data-sheet=presc]");
      else if (what === "atlas" && isNarrow) click("[data-sheet=atlas]");
      else if (what === "look") click("#look-btn");
      else if (what === "map") click("#map-btn");
      else if (what === "atlas-shut") click("#atlas-tab");
      else if (what === "hint") document.getElementById("hint").hidden = false;
      else if (what === "dossier") {
        const d = document.getElementById("dossier"); d.hidden = false;
        const f = document.createElement("div"); f.style.height = "2000px"; d.appendChild(f);
        if (matchMedia("(max-width: 900px), (max-width: 56.25em)").matches) document.body.classList.add("sheet-dossier");
      } else if (what === "longname") {
        // a long sietch name (#218): the button must cut that name, never the map's, and keep the bar's other items whole
        for (const n of [document.querySelector("#map-btn .map-btn-sietch"), document.querySelector("#map-list .map-btn-sietch")]) if (n) n.textContent = "\u00a0·\u00a0Sietch of the Deep Southern Wind Rock";
      }
    }, [act, narrow]);
  }
  await page.waitForTimeout(500); // the sheets slide in
}

const overlap = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]); const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 1 && h > 1 ? [Math.round(w), Math.round(h)] : null;
};

async function findings(page, { w, h, state, acts, inset }) {
  const narrow = await page.evaluate((q) => matchMedia(q).matches, PHONE_QUERY);
  await openState(page, narrow, acts);
  await page.mouse.move(w * 0.6, h * 0.5); // the pointer over the map fills the Cursor and Sector cells: the bar is measured with its longest text
  await page.waitForTimeout(100);
  const bad = [];
  if (!(await page.evaluate(showAlert))) bad.push("the Alerts strip is not in the page");
  const rects = await page.evaluate(rectsOf, PANELS);
  const height = (k) => (rects[k] ? rects[k][3] - rects[k][1] : 0);
  const chrome = height("bar") + height("dock") + height("strip");
  if (chrome > h - 60) bad.push(`the top bar, the status bar and the dock alone fill the window (${Math.round(chrome)} of ${h} px)`);
  // a state that did not open would pass every overlap rule
  if (acts.includes("look") && !rects.look) bad.push("the Map style panel did not open");
  if (acts.includes("map") && !rects.maplist) bad.push("the list of maps did not open");
  if (acts.includes("dossier") && !rects.rail) bad.push("the dossier did not open");
  if (narrow && acts.includes("atlas") && !rects.atlas) bad.push("the Atlas sheet did not open");
  if (narrow && acts.includes("presc") && !acts.includes("look") && !rects.presc) bad.push("the Prescience sheet did not open");
  if (acts.includes("longname") && !(await page.evaluate(() => Boolean(document.querySelector("#map-btn .map-btn-sietch"))))) bad.push("the Map button has no sietch name to lengthen");

  const prescInAtlas = await page.evaluate(() => Boolean(document.getElementById("prescience")?.closest("#atlas")));
  if (prescInAtlas === narrow) bad.push("the Prescience is not where this layout puts it (a card in the Atlas on a wide window, a sheet on a narrow one)");
  if (prescInAtlas && rects.presc && rects.atlas) {
    const c = rects.presc; const a = rects.atlas;
    if (c[0] < a[0] - 1 || c[2] > a[2] + 1 || c[1] < a[1] - 1 || c[3] > a[3] + 1) bad.push("the Prescience card is not inside the Atlas");
  }
  if (!narrow && state !== "atlas-shut") {
    if (!rects.presc) bad.push("the Prescience card is missing (it is always there on a wide window)");
    if (rects.filters && height("filters") < MIN_FILTERS_PX) bad.push(`the filters have only ${Math.round(height("filters"))} px beside the Prescience card`);
  }
  if (rects.presc) {
    for (const row of (await page.evaluate(prescRows)) || []) {
      if (row.width < PRESC_NAME_MIN_PX || row.lines > PRESC_NAME_MAX_LINES) bad.push(`the Prescience row '${row.text}' has its name ${Math.round(row.width)} px wide and ${row.lines.toFixed(1)} lines tall`);
      if (row.display !== "grid" || row.offset < PRESC_ICON_COLUMN_PX) bad.push(`the Prescience row '${row.text}' is not laid out as icon, name, place, time (its box is display ${row.display}, its name starts ${Math.round(row.offset)} px from the left)`);
    }
  }
  const over = await page.evaluate(() => { const e = document.getElementById("strip"); if (getComputedStyle(e).display === "none") return null; return [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]; });
  if (over && (over[0] > 1 || over[1] > 1)) bad.push(`the status bar's cells do not fit in it (over by ${over[0]} px across, ${over[1]} px down)`);
  for (const [a, b] of NO_OVERLAP) {
    if (!rects[a] || !rects[b]) continue;
    const o = overlap(rects[a], rects[b]);
    if (!o) continue;
    // The Alerts strip lies under an open Look popup and under an open sheet or dossier on a narrow window, by design.
    if (a === "alerts" && (b === "look" || (narrow && ["rail", "presc", "atlas"].includes(b)))) continue;
    bad.push(`${a} over ${b} by ${o[0]}x${o[1]}`);
  }
  if (rects.alerts && narrow && h >= w) {
    const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--gap")) || 8);
    const width = rects.alerts[2] - rects.alerts[0];
    if (width < w - 2 * gap - 2) bad.push(`the Alerts strip is squeezed on a portrait window (${Math.round(width)} px wide of ${Math.round(w - 2 * gap)})`);
  }
  if (acts.includes("hint")) {
    if (!rects.hint) bad.push("the first-run card is not shown in the state hint-shown");
    else {
      await toastGone(page);
      const problem = await page.evaluate(alertReach);
      if (problem) bad.push(`the Alerts strip cannot be pressed while the first-run card is shown: ${problem}`);
    }
  }
  if (inset) {
    const got = await page.evaluate(readInsets);
    if (Object.keys(inset).some((k) => Math.abs(got[k] - inset[k]) > 0.5)) bad.push(`the simulated safe area did not reach the page (env() gave ${JSON.stringify(got)})`);
    for (const [what, left, right] of await page.evaluate(safeItems)) {
      if (left < inset.left - 1) bad.push(`${what} lies under the notch at the left (${Math.round(inset.left - left)} px into the ${inset.left} px inset)`);
      if (right > w - inset.right + 1) bad.push(`${what} lies under the notch at the right (${Math.round(right - (w - inset.right))} px into the ${inset.right} px inset)`);
    }
  }
  for (const msg of [...(await page.evaluate(barFit)), ...(await page.evaluate(pillFit))]) bad.push(`bar: ${msg}`);
  const items = BAR_ITEMS.filter((k) => rects[k]);
  if (rects.bar) {
    for (const k of items) {
      const r = rects[k]; const b = rects.bar;
      if (r[1] < b[1] - 1 || r[3] > b[3] + 1) bad.push(`bar: ${k} leaves the top bar (its row is ${Math.round(b[1])} to ${Math.round(b[3])}, the item ${Math.round(r[1])} to ${Math.round(r[3])})`);
    }
  }
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1)) { const o = overlap(rects[a], rects[b]); if (o) bad.push(`bar: ${a} over ${b} by ${o[0]}x${o[1]}`); }
  });
  for (const [k, r] of Object.entries(rects)) {
    if (k === "filters") continue;
    if (r[0] < -1 || r[1] < -1 || r[2] > w + 1 || r[3] > h + 1) bad.push(`${k} leaves the window`);
  }
  return { bad, narrow };
}

for (const [name, w, h, notch] of SIZES) {
  for (const [state, acts] of STATES) {
    test(`${name} ${state}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: w, height: h });
      const inset = notch ? NOTCH : null;
      if (inset) await (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: inset });
      if (!acts.includes("hint")) await hideHint(page); // it appears on a timer: present or not would depend on the runner's speed
      await page.goto(acts.includes("longname") ? TWO_SIETCHES : "#map=DeepDesert");
      await ready(page);
      const result = await findings(page, { w, h, state, acts, inset });
      const expected = testInfo.project.metadata.text === 16 && result.narrow;
      let bad = result.bad;
      if (expected) {
        // with a sietch's name on the button (the long name states) the overlap shows at some sizes only: allowed, not required
        if (!acts.includes("longname")) expect(bad.filter((m) => KNOWN_420.test(m)), "#420 no longer happens here: remove KNOWN_420").not.toEqual([]);
        bad = bad.filter((m) => !KNOWN_420.test(m));
      }
      expect(bad).toEqual([]);
    });
  }
}

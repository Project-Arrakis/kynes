// main.js -- boots the survey table and wires input, camera, panels and store.

import { createStore } from "./store.js";
import { createCamera } from "./camera.js";
import { createRenderer } from "./render.js";
import { createPanels, fmtDist, h } from "./panels.js";
import { SPENT_WORDS, tokensOf } from "./names.js";
import { compassWord, readoutText, sectorForWorldPoint } from "./place.js";
import { RULER_STRIP } from "./gridRulers.js";
import { icons } from "./iconPaint.js";
import { describeMark, markIconKind } from "./describe.js";
import { createStepper } from "./stepper.js";
import { OPT_DEFAULTS, decodeFilters, encodeFilters } from "./filters.js";
import { DEFAULT_OFF } from "./kinds.js";
import { MODES, STORAGE, THEMES, THEME_COLOR, readChoice, resolveLook, startingTheme } from "./look.js";

const $ = (id) => document.getElementById(id);
const canvas = $("table");
const store = createStore();
const cam = createCamera();
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

const PHONE = matchMedia("(max-width: 900px), (max-width: 56.25em)"); // the same two widths as the stylesheet: a larger text size gets the sheets earlier
// The look is two choices: the theme (Survey or Thumper, view.skin) and the mode (Auto, Light or Dark, view.mode; null until one is chosen). A
// theme the visitor chose before wins; with none yet, a dark system scheme starts in Thumper (dark glass), otherwise Survey. A visitor who has
// chosen no mode keeps today's look: Survey is light and Thumper is dark (look.js).
const DARK = matchMedia("(prefers-color-scheme: dark)");
const choice = readChoice(lsGet);
const view = {
  skin: startingTheme({ stored: choice.theme, systemDark: DARK.matches }), mode: choice.mode, paint: "survey",
  layers: { ...OPT_DEFAULTS }, off: new Set(DEFAULT_OFF), open: new Set(["live", "creatures", "weather", "spice"]), hoverKind: null,
  mine: [], tokens: [], query: "", selectedUid: null, hoverUid: null, followUid: null, origin: null, gridPoint: null, // gridPoint: where the pointer (or the last tap) is, which marks a grid square
  reduced: motion.matches, selectedWorld: null, selectedItem: null
};
motion.addEventListener?.("change", () => { view.reduced = motion.matches; dirty = true; });

let dirty = true;
let panels = null;
let renderer = null;
let pendingSel = null;
let pendingFilters = null;
let toastTimer = null;

const app = {
  store, view, cam,
  invalidate() { dirty = true; },
  // The filters changed: draw again and put them in the page link.
  filtersChanged() { dirty = true; syncStrip(); scheduleHash(); },
  toast(text) {
    const el = $("toast"); el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
  },
  copy(text, message) { navigator.clipboard?.writeText(text).then(() => app.toast(message), () => app.toast("Copy blocked by the browser")); },
  copyLink() { writeHash(); app.copy(location.href, "Link copied"); },
  select(uid) {
    view.selectedUid = uid; view.selectedWorld = null;
    if (!uid) { view.followUid = null; panels.showDossier(null); } else {
      const item = store.s.byUid.get(uid) || [...store.s.live.values()].find((o) => o.uid === uid);
      if (item) panels.showDossier(item);
    }
    dirty = true;
  },
  selectItem(item, { fly = false } = {}) {
    view.selectedUid = item.uid; view.selectedWorld = null;
    panels.showDossier(item);
    if (fly) {
      const live = item.live ? store.s.live.get(item.id) : null;
      app.flyTo(live ? live.x : item.x, live ? live.y : item.y, item);
    }
    if (PHONE.matches) closeSheets();
    dirty = true;
  },
  flyTo(x, y, item, { zoomBoost } = {}) {
    const target = Math.max(cam.zoom, cam.fitZoom * (zoomBoost || (item?.live ? 5 : 9)));
    cam.flyTo(x, y, target, { reduced: view.reduced });
    dirty = true;
  },
  follow(item) { view.followUid = item ? item.uid : null; if (item) store.followTrail(item.id, true); dirty = true; },
  setOrigin(pt) { view.origin = pt; app.toast("Origin set. Distances now measure from here."); panels.refreshResults(); dirty = true; }
};

// ---- hash state ---------------------------------------------------------------------
function readHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ""));
  return { map: p.get("map"), x: Number(p.get("x")), y: Number(p.get("y")), z: Number(p.get("z")), sel: p.get("sel"), skin: p.get("skin"), q: p.get("q"), filters: decodeFilters((k) => p.get(k)) };
}
let hashTimer = null;
function writeHash() {
  const p = new URLSearchParams();
  if (!store.s.mapKey) return;
  p.set("map", store.s.mapKey);
  p.set("x", Math.round(cam.cx)); p.set("y", Math.round(cam.cy)); p.set("z", (cam.zoom / cam.fitZoom).toFixed(2));
  if (view.selectedUid && !view.selectedUid.startsWith("l:")) p.set("sel", view.selectedUid);
  if (view.skin !== "survey") p.set("skin", view.skin);
  if (view.query) p.set("q", view.query);
  // The filter state: which kinds are off and which display options changed. Nothing about a person.
  // The short form names only the kinds shown, so it is written only once the map's own kinds are all known (before the data has loaded, or when it failed to load, the list is incomplete).
  const enc = encodeFilters({ off: view.off, opts: view.layers }, view.pendingOnly || !store.s.loadedStaticOnce ? null : view.allKinds);
  // A short link (only=) that the map's kinds have not resolved yet is written back as it came, never as the default view.
  if (view.pendingOnly) { enc.f = "c"; delete enc.hide; delete enc.show; enc.only = view.pendingOnly.size ? [...view.pendingOnly].sort().join(",") : "-"; }
  for (const [k, v] of Object.entries(enc)) p.set(k, v);
  history.replaceState(null, "", `#${p}`);
}
// After the view stops changing: the link is written and, if the map has keyboard focus, the view is described to a screen reader.
const scheduleHash = () => { clearTimeout(hashTimer); hashTimer = setTimeout(() => { writeHash(); if (document.activeElement === canvas && stepper.fromKeyboard()) stepper.announceView(); }, 500); };

// ---- skin ------------------------------------------------------------------------------
// The paint (one of four) comes from the theme and the mode together; every colour of the page and of the chart follows it.
function applyLook() {
  const look = resolveLook({ theme: view.skin, mode: view.mode, systemDark: DARK.matches });
  view.paint = look.paint;
  document.body.classList.toggle("skin-survey", view.skin === "survey");
  document.body.classList.toggle("skin-thumper", view.skin === "thumper");
  document.body.classList.toggle("lk-dark", look.paint === "survey-dark");
  document.body.classList.toggle("lk-light", look.paint === "thumper-light");
  for (const t of THEMES) $(`skin-${t}`).setAttribute("aria-pressed", String(view.skin === t));
  for (const m of MODES) document.querySelector(`[data-mode="${m}"]`).setAttribute("aria-pressed", String(look.mode === m));
  document.querySelector('meta[name="theme-color"]').content = THEME_COLOR[look.paint];
  icons().setSkin(look.paint); // every picture of the page is repainted: the paint changes the colour, never the shape
  dirty = true;
}
function setSkin(skin, remember = true) {
  view.skin = skin; if (remember) lsSet(STORAGE.theme, skin); // the starting theme is not a choice: only a click or the S key is remembered
  applyLook(); scheduleHash();
}
function setMode(mode) { view.mode = mode; lsSet(STORAGE.mode, mode); applyLook(); }
// Auto follows the device while the page is open; a saved Light or Dark does not.
DARK.addEventListener?.("change", () => { if (view.mode === "system") applyLook(); });
// The Look sheet: one button in the bar at every width. Escape and a tap outside close it.
const lookBtn = $("look-btn"); const lookSheet = $("look");
function setLookOpen(open) {
  lookSheet.hidden = !open; lookBtn.setAttribute("aria-expanded", String(open));
  if (open) { closeSheets(); setChron(false, true); lookSheet.querySelector('[aria-pressed="true"]')?.focus(); } // the Look panel and the Chronicle never cover each other (#127); folding it here does not change the saved choice
}
lookBtn.addEventListener("click", () => setLookOpen(lookSheet.hidden));
$("look-close").addEventListener("click", () => { setLookOpen(false); lookBtn.focus(); });
document.addEventListener("pointerdown", (e) => { if (!lookSheet.hidden && !lookSheet.contains(e.target) && !lookBtn.contains(e.target)) setLookOpen(false); });
for (const m of MODES) document.querySelector(`[data-mode="${m}"]`).addEventListener("click", () => setMode(m));

// ---- maps ---------------------------------------------------------------------------------
function buildTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren(...store.s.config.maps.map((m) => h("button", { type: "button", role: "tab", dataset: null, "aria-selected": "false", id: `tab-${m.key}`, onclick: () => switchMap(m.key) }, m.label, Number.isInteger(m.layout) && h("span", { class: "tab-layout" }, `Layout ${m.layout}`))));
}
async function switchMap(key, { keepView = false } = {}) {
  const def = store.s.config.maps.find((m) => m.key === key) || store.s.config.maps[0];
  for (const b of $("tabs").children) {
    const on = b.id === `tab-${def.key}`;
    b.setAttribute("aria-selected", String(on));
    if (on) $("tabs").scrollLeft = Math.max(0, b.offsetLeft - 12);
  }
  view.selectedUid = null; view.followUid = null; panels?.showDossier(null);
  // This map's own filters: the page link (first load only), its default saved filter, what this browser remembered.
  panels.openMap(def.key, pendingFilters); pendingFilters = null;
  cam.setBounds(def.bounds);
  if (!keepView) cam.fit();
  const opening = store.openMap(def.key);
  syncStrip(); // the new map's grid (or none) decides whether the rulers' strip is part of the free area
  panels.refreshAll();
  if (!def.image && !app.warnedNoArt) { app.warnedNoArt = true; app.toast("Map pictures are not installed on this server. Showing places on a blank chart."); }
  dirty = true;
  await opening;
  panels.refreshAll();
  scheduleHash();
}

// ---- pointer input ---------------------------------------------------------------------------
const pointers = new Map();
let drag = null;
let pinch = null;
let press = null;

// A fingertip is about 44 px across; a marker is 20 to 36 px. A touch counts as on a marker 8 px further out than a pointer does.
const TOUCH_SLACK = 13;

function localXY(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

canvas.addEventListener("pointerdown", (e) => {
  if (!$("hint").hidden) hideHint(); // the first drag, tap or pinch on the map is the answer to "drag the map": the hint is done
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = localXY(e);
  pointers.set(e.pointerId, { x, y });
  if (pointers.size === 1) {
    drag = { x, y, sx: x, sy: y, moved: false };
    if (e.pointerType === "touch") press = setTimeout(() => { if (drag && !drag.moved) { const [wx, wy] = cam.toWorld(x, y); app.setOrigin({ x: wx, y: wy }); drag = null; } }, 600);
  } else if (pointers.size === 2) {
    clearTimeout(press); drag = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  stepper.pointer();
  canvas.focus({ preventScroll: true });
  hideHint();
});

canvas.addEventListener("pointermove", (e) => {
  const [x, y] = localXY(e);
  const p = pointers.get(e.pointerId);
  if (p) { p.x = x; p.y = y; }
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    cam.zoomAt(d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch.d = d; view.followUid = null; dirty = true; scheduleHash();
    return;
  }
  if (drag) {
    if (Math.hypot(x - drag.sx, y - drag.sy) > 4) { drag.moved = true; clearTimeout(press); canvas.classList.add("dragging"); hideTip(); }
    if (drag.moved) { cam.panBy(x - drag.x, y - drag.y); view.followUid = null; if (e.pointerType !== "touch") view.gridPoint = { x, y }; dirty = true; scheduleHash(); }
    drag.x = x; drag.y = y;
    return;
  }
  hover(x, y, e);
});

function endPointer(e) {
  const [x, y] = localXY(e);
  clearTimeout(press);
  const wasClick = drag && !drag.moved && pointers.size === 1;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  canvas.classList.remove("dragging");
  if (wasClick) {
    const touch = e.pointerType === "touch";
    const hit = renderer.pick(x, y, touch ? TOUCH_SLACK : 5);
    if (touch) { const [wx, wy] = cam.toWorld(x, y); view.gridPoint = { wx, wy }; dirty = true; } // a finger has no hover: the tap marks the square it touched, wherever the map then moves
    if (hit?.cluster) {
      // A finger has no hover: say what the group was, then zoom into it.
      if (touch) app.toast(describeMark(hit, nearWords(hit.x, hit.y)).spoken);
      app.flyTo(hit.x, hit.y, null, { zoomBoost: Math.max(cam.zoom / cam.fitZoom * 2.2, 2.6) }); hideHint();
    } else if (hit) app.selectItem(hit.item); else if (view.selectedUid) app.select(null);
  }
  drag = pointers.size === 1 ? { ...[...pointers.values()][0], sx: 0, sy: 0, moved: true } : null;
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", (e) => { clearTimeout(press); pointers.delete(e.pointerId); pinch = null; drag = null; canvas.classList.remove("dragging"); });
canvas.addEventListener("pointerleave", (e) => { hideTip(); if (view.hoverUid) { view.hoverUid = null; dirty = true; } if (e.pointerType !== "touch" && view.gridPoint) { view.gridPoint = null; dirty = true; } });
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (!$("hint").hidden) hideHint();
  const [x, y] = localXY(e);
  cam.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), x, y);
  view.followUid = null; dirty = true; scheduleHash();
}, { passive: false });
canvas.addEventListener("dblclick", (e) => { const [x, y] = localXY(e); cam.zoomAt(2, x, y); dirty = true; scheduleHash(); });
canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); const [x, y] = localXY(e); const [wx, wy] = cam.toWorld(x, y); app.setOrigin({ x: wx, y: wy }); });

// ---- hover, tooltip, readout ---------------------------------------------------------------------
const tip = $("tip");
function hideTip() { tip.hidden = true; }
// Where a group of places is, in words: its grid square when the map has one, else a point of the compass.
function nearWords(wx, wy) {
  const def = store.s.mapDef;
  const sector = def?.grid ? sectorForWorldPoint(wx, wy) : null;
  if (sector) return `around sector ${sector}`;
  const w = def?.bounds ? compassWord(def.bounds, wx, wy) : "";
  return w ? `in the ${w} of ${def.label}` : `near the centre of ${def?.label || "the map"}`;
}
function hover(x, y, e) {
  const [wx, wy] = cam.toWorld(x, y);
  const b = store.s.mapDef?.bounds;
  const inside = b && wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY;
  const sector = store.s.mapDef?.grid ? sectorForWorldPoint(wx, wy) : null;
  if (e.pointerType !== "touch") { const g = view.gridPoint; const before = g ? sectorForWorldPoint(...(g.wx !== undefined ? [g.wx, g.wy] : cam.toWorld(g.x, g.y))) : null; view.gridPoint = { x, y }; if (before !== sector) dirty = true; }
  // always two lines, so the box above the map never changes height: the sector (or a dash) over the position
  $("readout").textContent = readoutText(inside, sector, wx, wy);
  const hit = renderer?.pick(x, y, e.pointerType === "touch" ? TOUCH_SLACK : 5);
  const uid = hit?.item?.uid || null;
  if (uid !== view.hoverUid) { view.hoverUid = uid; dirty = true; }
  canvas.classList.toggle("pick", Boolean(hit));
  if (hit && e.pointerType !== "touch") {
    // The card wears the same picture as the marker and the filter row.
    const d = describeMark(hit, hit.cluster ? nearWords(hit.x, hit.y) : "");
    if (hit.cluster) tip.replaceChildren(icons().node(markIconKind(hit), 20), h("div", {}, h("b", {}, d.title), `${d.detail} · click to zoom in`));
    else tip.replaceChildren(icons().node(markIconKind(hit), 20), h("div", {}, h("b", {}, d.title), d.detail, ...(hit.item.spent ? [h("br"), SPENT_WORDS] : [])));
    say(d.spoken);
    tip.hidden = false;
    tip.style.left = `${Math.min(window.innerWidth - 270, e.clientX + 14)}px`;
    tip.style.top = `${Math.min(window.innerHeight - 60, e.clientY + 14)}px`;
  } else hideTip();
}

// ---- the map for a keyboard or a screen reader ------------------------------------------------------------
// The chart is one canvas, so its markers have no elements of their own. Instead (js/stepper.js): Tab leaves the map as it does any
// control; Enter on the map starts stepping through the markers in view (nearest the centre first), Tab and Shift+Tab step, a ring marks
// the one the keyboard is on, a hidden live region says what it is ("38 x Azurite, around sector E4"), Enter zooms to a group or opens a
// place, and Escape leaves for the search box. The same region describes the view when it stops changing, for the keyboard only.
const chartSr = $("chart-sr");
function say(text) { if (chartSr.textContent !== text) chartSr.textContent = text; }
const stepper = createStepper({ renderer: () => renderer, view, cam, app, say, where: nearWords, markDirty: () => { dirty = true; }, leave: () => $("q").focus() });
canvas.addEventListener("focus", stepper.focus);
canvas.addEventListener("blur", stepper.blur);
canvas.addEventListener("keydown", stepper.keydown);

// ---- keyboard ---------------------------------------------------------------------------------------
document.addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLElement && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
  if (e.key === "Escape") {
    if (!lookSheet.hidden) { setLookOpen(false); lookBtn.focus(); return; }
    if (!$("hint").hidden) hideHint();
    if (typing) { $("q").value = ""; setQuery(""); $("q").blur(); }
    else if (view.selectedUid) app.select(null);
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  const step = 60;
  const cx = cam.ox; const cy = cam.oy;
  switch (e.key) {
    case "ArrowLeft": cam.panBy(step, 0); break;
    case "ArrowRight": cam.panBy(-step, 0); break;
    case "ArrowUp": cam.panBy(0, step); break;
    case "ArrowDown": cam.panBy(0, -step); break;
    case "+": case "=": cam.zoomAt(1.4, cx, cy); break;
    case "-": case "_": cam.zoomAt(1 / 1.4, cx, cy); break;
    case "0": cam.fit(); break;
    case "/": e.preventDefault(); $("q").focus(); return;
    case "s": case "S": setSkin(view.skin === "survey" ? "thumper" : "survey"); return;
    case "l": case "L": panels.setLive(); return;
    case "?": openHelp(); return;
    case "[": case "]": {
      const keys = store.s.config.maps.map((m) => m.key);
      const i = keys.indexOf(store.s.mapKey);
      switchMap(keys[(i + (e.key === "]" ? 1 : keys.length - 1)) % keys.length]);
      return;
    }
    default: return;
  }
  view.followUid = null; dirty = true; scheduleHash();
});

// The x button shows whenever the box holds text, including text restored from a shared link or a reload.
const syncQueryClear = () => { $("q-clear").hidden = !$("q").value; };
function setQuery(q) {
  syncQueryClear();
  view.query = q.trim().slice(0, 60); view.tokens = tokensOf(view.query); jumpAt = -1;
  panels.refreshResults(); dirty = true; scheduleHash();
}
let qTimer = null;
$("q").addEventListener("input", (e) => { syncQueryClear(); clearTimeout(qTimer); qTimer = setTimeout(() => setQuery(e.target.value), 120); });
$("q-clear").addEventListener("click", () => { $("q").value = ""; setQuery(""); $("q").focus(); });
$("search-clear").addEventListener("click", () => { $("q").value = ""; setQuery(""); $("q").focus(); });
// Enter goes to the nearest match; Enter again to the next one (the list is nearest first, the switched-off kinds last).
let jumpAt = -1;
$("q").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !view.query) return;
  const rows = panels.resultButtons();
  if (!rows.length) return;
  e.preventDefault();
  jumpAt = (jumpAt + 1) % rows.length;
  rows[jumpAt].click();
});
$("skin-survey").addEventListener("click", () => setSkin("survey"));
$("skin-thumper").addEventListener("click", () => setSkin("thumper"));
// The source note: fixed places come from the game's files; the Deep Desert's are those of the named layout.
function sourceNote() {
  const layout = store.s.config?.maps?.find((m) => m.key === "DeepDesert")?.layout;
  return Number.isInteger(layout)
    ? `Fixed places come from the game's files; Deep Desert places are those of layout ${layout}.`
    : "Fixed places come from the game's files; Deep Desert places are shown only when the layout is known.";
}
function openHelp() { hideHint(); $("help-source").textContent = sourceNote(); $("help").showModal(); }
$("help-btn").addEventListener("click", openHelp);

// ---- first-visit hint ---------------------------------------------------------------------------------
const HINT_KEY = "arrakisSurvey.hint";
function hideHint() { $("hint").hidden = true; }
function maybeHint() {
  if (lsGet(HINT_KEY)) return;
  setTimeout(() => { if (!$("help").open) { $("hint").hidden = false; lsSet(HINT_KEY, "1"); } }, 1800);
}
$("hint-ok").addEventListener("click", hideHint);
$("hint-help").addEventListener("click", openHelp);

// ---- zoom buttons -----------------------------------------------------------------------------------------
function zoomBy(f) { cam.zoomAt(f, cam.ox, cam.oy); view.followUid = null; dirty = true; scheduleHash(); }
$("zoom-in").addEventListener("click", () => zoomBy(1.4));
$("zoom-out").addEventListener("click", () => zoomBy(1 / 1.4));
$("zoom-fit").addEventListener("click", () => { cam.fit(); view.followUid = null; dirty = true; scheduleHash(); });

// ---- desktop: the Chronicle folds down to one line ----------------------------------------------------------
const CHRON_KEY = "arrakisSurvey.chron";
function setChron(open, keepChoice = false) {
  $("chron").classList.toggle("collapsed", !open);
  $("chron-toggle").setAttribute("aria-expanded", String(open));
  if (!keepChoice) lsSet(CHRON_KEY, open ? "open" : "closed");
}
$("chron-toggle").addEventListener("click", () => setChron($("chron").classList.contains("collapsed")));
if (lsGet(CHRON_KEY) === "open") setChron(true);

// ---- phone: sheets above the dock (peek, full, closed) ------------------------------------------------------
function visibleSheet() {
  const b = document.body.classList;
  if (b.contains("sheet-dossier") && !$("dossier").hidden) return $("dossier");
  if (b.contains("sheet-atlas")) return $("atlas");
  if (b.contains("sheet-chron")) return $("chron");
  return null;
}
// The camera centres on what the open sheet leaves visible, and the picture does not jump.
function syncSheetInset() {
  const el = PHONE.matches ? visibleSheet() : null;
  cam.setSheet(el ? el.offsetHeight : 0);
  dirty = true;
}
function syncNav() {
  for (const b of document.querySelectorAll("#mobile-nav button")) b.setAttribute("aria-expanded", String(document.body.classList.contains(`sheet-${b.dataset.sheet}`)));
  $("atlas-handle").setAttribute("aria-expanded", String(document.body.classList.contains("sheet-full")));
}
function closeSheets() {
  document.body.classList.remove("sheet-atlas", "sheet-chron", "sheet-full");
  syncNav(); syncSheetInset();
}
function toggleSheet(name) {
  const cls = `sheet-${name}`;
  const open = document.body.classList.contains(cls);
  document.body.classList.remove("sheet-atlas", "sheet-chron", "sheet-full");
  if (!open) { setLookOpen(false); if (view.selectedUid) app.select(null); document.body.classList.add(cls); }
  syncNav(); syncSheetInset();
}
for (const b of document.querySelectorAll("#mobile-nav button")) b.addEventListener("click", () => { hideHint(); toggleSheet(b.dataset.sheet); });
for (const b of document.querySelectorAll(".sheet-close")) b.addEventListener("click", closeSheets);
let swiped = false;
$("atlas-handle").addEventListener("click", () => { if (swiped) return; document.body.classList.toggle("sheet-full"); syncNav(); syncSheetInset(); });
// A swipe on the handle: up for more, down for less (and a second swipe down closes).
{
  let y0 = null;
  const head = document.querySelector("#atlas .sheet-head");
  head.addEventListener("pointerdown", (e) => { y0 = e.clientY; });
  head.addEventListener("pointerup", (e) => {
    if (y0 === null) return;
    const dy = e.clientY - y0; y0 = null;
    if (Math.abs(dy) < 24) return;
    swiped = true; setTimeout(() => { swiped = false; }, 400);
    const full = document.body.classList.contains("sheet-full");
    if (dy < 0 && !full) document.body.classList.add("sheet-full");
    else if (dy > 0 && full) document.body.classList.remove("sheet-full");
    else if (dy > 0) { closeSheets(); return; }
    syncNav(); syncSheetInset();
  });
  head.addEventListener("pointercancel", () => { y0 = null; });
}
if (typeof ResizeObserver === "function") { const ro = new ResizeObserver(syncSheetInset); for (const id of ["atlas", "chron", "dossier"]) ro.observe($(id)); }
PHONE.addEventListener?.("change", () => { closeSheets(); if (renderer) resize(); });

// ---- desktop: the side panel folds into its tab at the left edge ------------------------------------------------
$("atlas-tab").addEventListener("click", () => {
  const shut = !document.body.classList.contains("atlas-shut");
  document.body.classList.toggle("atlas-shut", shut);
  const tab = $("atlas-tab");
  tab.setAttribute("aria-expanded", String(!shut));
  const words = shut ? "Show the side panel" : "Hide the side panel";
  tab.setAttribute("aria-label", words); tab.title = words;
  if (renderer) resize();
});

// ---- HUD: scale bar + compass ---------------------------------------------------------------------------
const NICE = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
let lastScaleZoom = 0;
function updateScale() {
  if (cam.zoom === lastScaleZoom) return;
  lastScaleZoom = cam.zoom;
  const pxPerM = cam.zoom * 100;
  let pick = NICE[0];
  for (const m of NICE) if (m * pxPerM <= 140) pick = m;
  $("scale-bar").style.width = `${Math.max(8, pick * pxPerM)}px`;
  $("scale-label").textContent = fmtDist(pick * 100);
}
const NS = "http://www.w3.org/2000/svg";
function buildCompass() {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "-38 -38 76 76"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Compass");
  const mk = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); svg.append(el); return el; };
  mk("circle", { r: 22, fill: "none", stroke: "currentColor", "stroke-width": 1.5 });
  // the degree ring: a tick every 10 degrees, longer every 30 and longest at the four points; N, E, S and W outside it
  for (let deg = 0; deg < 360; deg += 10) {
    const len = deg % 90 === 0 ? 5 : deg % 30 === 0 ? 3.5 : 2; const a = (deg * Math.PI) / 180;
    mk("line", { x1: (22 * Math.sin(a)).toFixed(2), y1: (-22 * Math.cos(a)).toFixed(2), x2: ((22 + len) * Math.sin(a)).toFixed(2), y2: (-(22 + len) * Math.cos(a)).toFixed(2), stroke: "currentColor", "stroke-width": deg % 90 === 0 ? 1.6 : 1 });
  }
  for (const [txt, x, y] of [["N", 0, -32], ["E", 32, 0], ["S", 0, 32], ["W", -32, 0]]) {
    const t = mk("text", { x, y, "text-anchor": "middle", "dominant-baseline": "central", fill: "currentColor", class: txt === "N" ? "pt north" : "pt" });
    t.textContent = txt;
  }
  mk("circle", { r: 17, fill: "none", stroke: "currentColor", "stroke-width": .5, "stroke-dasharray": "2 3" });
  mk("path", { d: "M0,-19 L3.5,0 L0,3.5 L-3.5,0 Z", fill: "currentColor" });
  const wind = mk("path", { d: "M0,-16 L4.5,-6 L0,-8.5 L-4.5,-6 Z", fill: "var(--accent)", id: "wind" });
  wind.style.display = "none";
  $("compass").replaceChildren(svg);
  $("compass").style.color = "var(--ink)";
}
function updateCompass() {
  const storm = [...store.s.live.values()].find((o) => o.cat === "storm" || o.cat === "coriolis");
  const arrow = document.getElementById("wind");
  if (!arrow) return;
  const pts = storm ? store.trail(storm.id) : [];
  if (pts.length < 2) { arrow.style.display = "none"; return; }
  const a = pts[Math.max(0, pts.length - 6)]; const z = pts[pts.length - 1];
  if (Math.hypot(z[0] - a[0], z[1] - a[1]) < 50) { arrow.style.display = "none"; return; }
  arrow.style.display = "";
  arrow.style.transformOrigin = "0 0";
  arrow.style.transform = `rotate(${(Math.atan2(z[1] - a[1], z[0] - a[0]) * 180) / Math.PI + 90}deg)`;
  $("compass").title = "North is up. The orange arrow shows the way the storm drifts.";
}

// ---- frame loop -----------------------------------------------------------------------------------------------
function frame(perf) {
  requestAnimationFrame(frame);
  if (document.hidden || !renderer) return;
  const moving = cam.step(perf);
  if (view.followUid) {
    const o = [...store.s.live.values()].find((l) => l.uid === view.followUid);
    if (o && !cam.anim && store.s.scrub === null) {
      const [x, y] = store.livePos(o, Date.now());
      cam.cx += (x - cam.cx) * 0.14; cam.cy += (y - cam.cy) * 0.14; dirty = true;
    }
  }
  if (view.reduced && !dirty && !moving && !renderer.animating()) return;
  dirty = false;
  renderer.draw(perf, store.s.scrub ?? Date.now());
  updateScale();
  if (moving) scheduleHash();
}

// The grid's rulers ride a strip above and left of the free area, so no tab lies over the map's first row or under the Atlas.
let stripNow = 0;
const rulerStrip = () => (store.s.mapDef?.grid && view.layers.grid ? RULER_STRIP : 0);
function syncStrip() { if (renderer && rulerStrip() !== stripNow) { const kept = cam.keptZoom(); resize(); cam.restoreZoom(kept); } } // the strip changes the fit: a restored zoom keeps its relation to it

// The free area of the window: what is left when the bars, the dock and the Atlas panel are taken away.
function freeInsets() {
  stripNow = rulerStrip();
  const bar = $("bar").getBoundingClientRect();
  const dock = $("dock").getBoundingClientRect();
  const top = Math.round(bar.bottom); const bottom = Math.round(window.innerHeight - dock.top);
  // On a phone the map is as wide as the screen, so the strip under it is free: the zoom card lives there.
  const strip = rulerStrip();
  if (PHONE.matches) return { l: 6 + strip, t: top + 6 + strip, r: 6, b: bottom + 6 + $("hud").offsetHeight + 8 };
  const atlas = $("atlas").getBoundingClientRect();
  // The side panel folds into its tab: the map takes the room.
  if (document.body.classList.contains("atlas-shut")) return { l: 44 + strip, t: top + 12 + strip, r: 12, b: bottom + 12 };
  return { l: Math.round(atlas.right) + 12 + strip, t: top + 12 + strip, r: 12, b: bottom + 12 };
}
function resize() {
  renderer.resize(window.innerWidth, window.innerHeight, Math.min(2, window.devicePixelRatio || 1), freeInsets());
  syncSheetInset();
  lastScaleZoom = 0; dirty = true;
  panels?.updateFade();
}

// ---- sign-in: the player's own bases and vehicles (private; only when the server offers it) ------
let csrf = "";
let mineTimer = null;
async function loadMine() {
  try {
    const r = await fetch("/api/map/owned", { cache: "no-store", credentials: "same-origin" });
    if (r.status === 401) { setSignedOut(); return; }
    if (!r.ok) return;
    const body = await r.json();
    view.mine = Array.isArray(body.points) ? body.points : [];
    const n = view.mine.length;
    $("signout").textContent = n ? `Sign out · ${n} place${n === 1 ? "" : "s"}` : "Sign out";
    dirty = true;
  } catch { /* try again on the next tick */ }
}
function setSignedOut() {
  view.mine = []; csrf = ""; clearInterval(mineTimer); mineTimer = null;
  $("signin").hidden = false; $("signout").hidden = true; dirty = true;
}
async function initSignIn() {
  const q = new URLSearchParams(location.search);
  if (q.has("signin")) {
    const failed = q.get("signin") === "failed";
    history.replaceState(null, "", location.pathname + location.hash);
    setTimeout(() => app.toast(failed ? "Steam sign-in did not complete. Nothing was saved." : "Signed in. Your own bases and vehicles are marked."), 600);
  }
  let me;
  try { me = await (await fetch("/api/map/me", { cache: "no-store", credentials: "same-origin" })).json(); } catch { return; }
  if (!me.enabled) return;
  $("auth").hidden = false;
  if (!me.signedIn) { setSignedOut(); return; }
  csrf = me.csrf;
  $("signin").hidden = true; $("signout").hidden = false; $("signout").textContent = "Sign out";
  await loadMine();
  mineTimer = setInterval(loadMine, 60000);
}
$("signout").addEventListener("click", async () => {
  let ok = false;
  try { ok = (await fetch("/auth/logout", { method: "POST", credentials: "same-origin", headers: { "x-kynes-csrf": csrf } })).ok; } catch { ok = false; }
  // Say "signed out" only when the server said so: a refused request leaves the session cookie valid.
  if (!ok) { app.toast("Could not sign out. Reload the page and try again."); return; }
  setSignedOut(); app.toast("Signed out.");
});

// ---- boot -------------------------------------------------------------------------------------------------------------
async function boot() {
  try { await store.loadConfig(); } catch {
    $("status").textContent = "The table could not be lit. Try again shortly."; return;
  }
  const cfg = store.s.config;
  if (cfg.homeUrl) { const home = $("home"); home.href = cfg.homeUrl; home.hidden = false; }
  renderer = createRenderer({ canvas, cam, store, view, onNeedFrame: () => { dirty = true; } });
  panels = createPanels(app);
  buildTabs(); buildCompass();
  const hs = readHash();
  if (hs.skin === "thumper" || hs.skin === "survey") view.skin = hs.skin;
  setSkin(view.skin, false);
  if (hs.q) { $("q").value = hs.q; view.query = hs.q.slice(0, 60); view.tokens = tokensOf(view.query); syncQueryClear(); }
  new ResizeObserver(resize).observe(document.body);
  const start = cfg.maps.find((m) => m.key === hs.map) ? hs.map : cfg.maps[0].key;
  const def = cfg.maps.find((m) => m.key === start);
  cam.setBounds(def.bounds);
  resize();
  const keep = Number.isFinite(hs.x) && Number.isFinite(hs.y) && Number.isFinite(hs.z) && hs.z > 0;
  if (keep) { cam.cx = hs.x; cam.cy = hs.y; cam.zoom = cam.fitZoom * hs.z; cam.zoom = Math.min(cam.maxZoom, Math.max(cam.minZoom, cam.zoom)); cam.fitted = false; }
  pendingSel = hs.sel; pendingFilters = hs.filters;

  store.on("static", () => {
    panels.refreshResults(); panels.refreshLayers(); dirty = true;
    if (pendingSel && store.s.byUid.has(pendingSel)) { const item = store.s.byUid.get(pendingSel); pendingSel = null; app.selectItem(item); }
  });
  let liveTimer = null;
  store.on("live", () => { dirty = true; if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = null; panels.refreshLayers(); panels.refreshResults(); }, 2500); });
  store.on("status", () => { panels.refreshStatus(); dirty = true; });
  store.on("chron", (e) => panels.refreshChronicle(Boolean(e)));
  store.on("history", () => panels.refreshDock());
  store.on("bloom", (item) => { renderer.erupt(item.x, item.y, performance.now()); dirty = true; });
  store.on("scrub", () => { dirty = true; });
  setInterval(() => { panels.refreshDock(); panels.refreshChronicle(false); updateCompass(); }, 1000);

  requestAnimationFrame(frame);
  initSignIn();
  await switchMap(start, { keepView: keep });
  if (keep) { cam.cx = hs.x; cam.cy = hs.y; cam.fitted = false; }
  maybeHint();
}

boot();

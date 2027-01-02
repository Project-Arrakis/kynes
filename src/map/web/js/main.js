// main.js -- boots the survey table and wires input, camera, panels and store.

import { at, setBase } from "./base.js";
import { createStore, LOAD_LIMIT_MS } from "./store.js";
import { askAgain } from "./startConfig.js";
import { liveInterval } from "./live.js";
import { createCamera } from "./camera.js";
import { middleOf } from "./cluster.js";
import { createRenderer } from "./render.js";
import { createPanels, dropOwnPictures, fiefCard, fmtDist, h, usePictures } from "./panels.js";
import { SPENT_WORDS, tokensOf } from "./names.js";
import { compassWord, sectorForWorldPoint } from "./place.js";
import { cursorText, sectorTally, sectorText, zoomPercent } from "./strip.js";
import { icons } from "./iconPaint.js";
import { hintMayShow } from "./hint.js";
import { stormLook } from "./stormZones.js";
import { describeMark, markIconKind } from "./describe.js";
import { minePlaces } from "./mine.js";
import { createStepper } from "./stepper.js";
import { OPT_DEFAULTS, decodeFilters, encodeFilters, itemShown, linkedPlace, nodesWanted, startOff } from "./filters.js";
import { DEFAULT_OFF } from "./kinds.js";
import { MODES, STORAGE, THEMES, THEME_COLOR, readChoice, resolveLook, startingTheme, styleName } from "./look.js";
import { afterStop, afterRefused, defaultPartition, heldNotice, defaultMovedNotice, instancesOf, linkMapKey, mapChoices, resolveStart, shownWords } from "./sietch.js";
import { setupNotes } from "./notes.js";
import { eachOf, FIEF_KIND, FIEF_NOTES, sameName } from "./fiefs.js";
import { signInWith, takeToken, watchTokens } from "./fiefToken.js";
import { createMapPicker } from "./mapPicker.js";
import { connectHost } from "./hostLayers.js";
import { createHostPanel } from "./hostPanel.js";
import { shapeNode } from "./hostShapes.js";
import { areaRowKey, areasOf, dotShownBeside } from "./hazards.js";

const $ = (id) => document.getElementById(id);
const canvas = $("table");
setBase(document.documentElement.dataset.base); // the path prefix the server put on <html> (KYNES_BASE_PATH), before anything asks for an address
const fiefToken = takeToken(window); // #479: a sign-in token leaves the address first, before anything below reads or writes the link; only a page with a register uses it
const hasRegister = document.documentElement.dataset.fiefRegister === "1";
if (hasRegister) watchTokens(window, (token) => { newToken(token); scheduleHash(); }); // #501: the ones that come later
let earlyToken = null; // one that came before the register's files were here
let fiefFeed = null; // #501: on a page with a register the members' sub-fiefs are read through it, and only for who is signed in: startRegister()
const store = createStore({ liveMs: liveInterval(document.documentElement.dataset.live), fiefs: hasRegister || document.documentElement.dataset.fiefs === "1", readFiefList: hasRegister ? async (tag) => { const got = await fiefFeed.read(tag); void app.fiefs.listed(got.list); return got; } : null, isHidden: () => document.hidden }); // #384: a page behind a shared cache says data-live="poll"
document.addEventListener("visibilitychange", () => { if (!document.hidden) { store.wake(); void fiefFeed?.wake(); } }); // a shared picture is not asked for while hidden
if (hasRegister) for (const back of ["pageshow", "focus"]) window.addEventListener(back, () => void fiefFeed?.wake(5000)); // after Back, and after sleep: nothing was hidden then
const cam = createCamera();
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

const PHONE = matchMedia("(max-width: 900px), (max-width: 56.25em)"); // the same two widths as the stylesheet: a larger text size gets the sheets earlier
// The look is two choices: the theme (Survey or Thumper, view.skin) and the mode (Auto, Light or Dark, view.mode; null until one is chosen). A
// theme the visitor chose before wins; with none yet the page starts in Survey. With no mode chosen it is dark: the default is Survey, dark (look.js).
const DARK = matchMedia("(prefers-color-scheme: dark)");
const choice = readChoice(lsGet);
const view = {
  skin: startingTheme({ stored: choice.theme }), mode: choice.mode, paint: "survey",
  layers: { ...OPT_DEFAULTS }, off: new Set(DEFAULT_OFF), open: new Set(["live", "creatures", "weather", "ships", "spice"]), hoverKind: null,
  mine: [], mineTruncated: false, tokens: [], query: "", selectedUid: null, selectedRow: null, hoverUid: null, followUid: null, origin: null,
  reduced: motion.matches, selectedWorld: null, selectedItem: null,
  host: null, // the link with the page that frames the map (#445), when the install allows one
  fiefNote: hasRegister ? FIEF_NOTES.loading : "" // #501: why no member's sub-fief is shown, on a page with a register
};
motion.addEventListener?.("change", () => { view.reduced = motion.matches; dirty = true; });

let dirty = true;
let panels = null;
let fiefPictures = null; // #501: the pictures of the members' sub-fiefs, on a page with a register
let renderer = null;
let pendingSel = null;
let pendingFilters = null;
let toastTimer = null;

const app = {
  store, view, cam,
  fiefs: null, // the panel of a sub-fief register (#482), on a page that has one: startRegister()
  invalidate() { dirty = true; },
  // The filters changed: draw again and put them in the page link.
  filtersChanged() { dirty = true; scheduleHash(); store.ensureNodes(); },
  toast(text) {
    const el = $("toast"); el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
  },
  copy(text, message) { navigator.clipboard?.writeText(text).then(() => app.toast(message), () => app.toast("Copy blocked by the browser")); },
  copyLink() { writeHash(); app.copy(location.href, "Link copied"); },
  select(uid) {
    view.host?.select(null); // #445: one thing is picked at a time, the map's or the framing page's
    if (uid) app.fiefs?.close({ quiet: true }); // #482: and one thing is open at the right
    view.selectedRow = uid && (store.s.byUid.has(uid) ? uid : store.rowOf(uid)); // the place picked, so the selection and the link outlive a bloom (#377)
    uid = store.s.covered.get(uid)?.uid ?? uid; // a field the live feed shows: its card, not the row's
    view.selectedUid = uid; view.selectedWorld = null;
    if (!uid) { view.followUid = null; panels.showDossier(null); } else {
      const item = store.s.byUid.get(uid) || [...store.s.live.values()].find((o) => o.uid === uid);
      if (item) panels.showDossier(item);
      store.ensureNodes(); // a card counts what is around it (#346)
    }
    dirty = true;
  },
  selectItem(item, { fly = false } = {}) {
    if (item.host) { // #445: a mark of the framing page: ringed here, and told to that page, which has its card
      app.select(null);
      const mark = view.host.select(item);
      if (mark && fly) app.flyTo(mark.x, mark.y, mark);
      if (PHONE.matches) closeSheets();
      dirty = true;
      return;
    }
    view.host?.select(null);
    app.fiefs?.close({ quiet: true });
    view.selectedRow = store.s.byUid.has(item.uid) ? item.uid : store.rowOf(item.uid); // #377, as in select()
    item = store.s.covered.get(item.uid) || item;
    view.selectedUid = item.uid; view.selectedWorld = null;
    panels.showDossier(item);
    store.ensureNodes();
    if (fly) {
      const live = item.live ? store.s.live.get(item.id) : null;
      app.flyTo(live ? live.x : item.x, live ? live.y : item.y, item);
    }
    if (PHONE.matches) closeSheets();
    dirty = true;
  },
  flyTo(x, y, item, { zoomBoost } = {}) {
    const target = Math.max(cam.zoom, cam.fitZoom * (zoomBoost || (item?.live ? 5 : 9)));
    cam.flyTo(x, y, target, { reduced: view.reduced, secret: Boolean(item?.mine) });
    dirty = true;
  },
  follow(item) { view.followUid = item ? item.uid : null; if (item) store.followTrail(item.id, true); dirty = true; },
  setOrigin(pt) { if (store.s.mapDef?.chart) return; view.origin = pt; app.toast("Origin set. Distances now measure from here."); panels.refreshResults(); dirty = true; }
};

// ---- hash state ---------------------------------------------------------------------
function readHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ""));
  return { map: p.get("map"), x: Number(p.get("x")), y: Number(p.get("y")), z: Number(p.get("z")), sel: p.get("sel"), skin: p.get("skin"), q: p.get("q"), filters: decodeFilters((k) => p.get(k)) };
}
let hashTimer = null;
function writeHash() {
  const p = new URLSearchParams();
  if (!store.s.mapKey || view.host) return; // #445: with a host the page writes no link
  if (hasRegister) newToken(takeToken(window)); // #501: one may have come a moment ago, and its event is still on its way
  // the sietch is named in the link only where the map has two or more running (#213); an older link (a map type) still opens the default one
  p.set("map", linkMapKey({ instances: { [store.s.mapKey]: sietchList() } }, store.s.mapKey, store.s.instance)); // a copy only when one was picked: a map-type link stays the type (review H1)
  const at = cam.linkView(); // never the middle of a fly to a private place
  p.set("x", Math.round(at.x)); p.set("y", Math.round(at.y)); p.set("z", at.z.toFixed(2));
  const sel = view.selectedUid && (view.selectedRow || view.selectedUid); // #377: a live field on a listed place keeps the place in the link
  if (sel && !sel.startsWith("l:") && !sel.startsWith("o:")) p.set("sel", sel); // "o:": the signed-in player's own or shared place, never in a link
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
const scheduleHash = () => { clearTimeout(hashTimer); hashTimer = setTimeout(() => { writeHash(); if (document.activeElement === canvas && stepper.fromKeyboard() && !view.pick?.active()) stepper.announceView(); }, 500); };

// ---- skin ------------------------------------------------------------------------------
// The paint (one of four) comes from the theme and the mode together; every colour of the page and of the chart follows it.
function applyLook() {
  const look = resolveLook({ theme: view.skin, mode: view.mode, systemDark: DARK.matches });
  view.paint = look.paint;
  $("look-now").textContent = styleName(look.paint); // the button says which style is in use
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
  if (open) { closeSheets(); if (PHONE.matches) app.fiefs?.close({ quiet: true }); lookSheet.querySelector('[aria-pressed="true"]')?.focus(); } // the Look panel and a sheet are never open together (#127)
}
lookBtn.addEventListener("click", () => setLookOpen(lookSheet.hidden));
$("look-close").addEventListener("click", () => { setLookOpen(false); lookBtn.focus(); });
document.addEventListener("pointerdown", (e) => { if (!lookSheet.hidden && !lookSheet.contains(e.target) && !lookBtn.contains(e.target)) setLookOpen(false); });
for (const m of MODES) document.querySelector(`[data-mode="${m}"]`).addEventListener("click", () => setMode(m));

// ---- maps ---------------------------------------------------------------------------------
let picker = null; // the map button and its list (#321), built once the maps are known
function buildMapPicker() {
  picker = createMapPicker({ root: $("tabs"), onPick: (key, partition) => { void pickMap(key, partition); }, onOpen: () => { void reloadChoices(); } });
}
document.addEventListener("pointerdown", (e) => { if (picker?.isOpen() && !$("tabs").contains(e.target)) picker.close(); });
// ---- the sietch: which running instance of the map is shown (#213) -----------------------------------------------------------
// The one Map list has an entry per running copy (#330), named by the sietch name the Console reports. Exactly one is shown at a time. The shown
// map's copies follow the server (each snapshot carries them); the other maps' are as the page last read them.
function sietchList() { return store.s.instances ?? instancesOf(store.s.config, store.s.mapKey); }
const currentSietch = () => store.s.instance ?? store.s.shown;
let warnedStopped = false;
let lastShown = { map: null, pt: null }; // the copy a map-type view showed last (review M3: a change is said once)
function showChoices() {
  const choices = mapChoices(store.s.config.maps, (key) => (key === store.s.mapKey ? sietchList() : instancesOf(store.s.config, key)));
  picker.show({ choices, key: store.s.mapKey, partition: currentSietch() });
}
// a sietch of another map may have started or stopped since the page read it: the list is read again when it is opened
async function reloadChoices() {
  try { await store.loadConfig(); } catch { return; } // the list stays as it was
  // #447: the picture read now may lie on another rectangle: the camera's limits and the link's zoom follow it
  if (store.s.mapDef && cam.followBounds(store.s.mapDef.bounds)) scheduleHash();
  showChoices();
  panels.refreshLayers(); // #460: the hazard areas' rows follow what was just read
  dirty = true; // the picture of a new layout is drawn (#345)
}
function refreshSietch() {
  const list = sietchList();
  // A copy the page is pinned to that left the list (it stopped, or one copy is left): say so, whatever the list's length, and go back to the
  // type key, the server's default copy (review M2). Only on the server's own list (a snapshot's), not the config's at start.
  const gone = store.s.instances ? afterStop(list, store.s.instance) : null;
  if (gone) { app.toast(gone.notice); void switchMap(store.s.mapKey, { keepView: true, partition: null }); return; }
  // The copy shown is down (the server holds a map-type view's default for a while, review M3): said once. Never on an empty list (N2).
  if (store.s.instances) {
    const held = heldNotice(list, store.s.instance, store.s.shown);
    if (held && !warnedStopped) { warnedStopped = true; app.toast(held); } else if (!held) warnedStopped = false;
    // a map-type view whose copy changed (the hold gave way, or the default came back) says so once
    const moved = lastShown.map === store.s.mapKey ? defaultMovedNotice(list, store.s.instance, lastShown.pt, store.s.shown) : "";
    if (moved) app.toast(moved);
    lastShown = { map: store.s.mapKey, pt: store.s.shown };
  }
  showChoices();
}
async function pickMap(key, partition) {
  const name = (key === store.s.mapKey ? sietchList() : instancesOf(store.s.config, key)).find((i) => i.partition === partition)?.name || "";
  const label = store.s.config.maps.find((m) => m.key === key)?.label || "";
  await switchMap(key, { keepView: key === store.s.mapKey, partition });
  const words = shownWords({ key, partition, name, label }, store.s);
  if (words) $("status").textContent = words; // said once through the status line (a live region); the next status replaces it
}

// #328: a map not read yet says so, rather than showing itself half loaded.
function paintLoading() {
  const s = store.s;
  const box = $("map-loading");
  if (!box) return; // a site's own copy of an older page has no such element: it works, without the words
  const late = s.ready && !s.loadedStaticOnce && !s.noStatic; // the time limit passed: the live layers are shown, the places are still coming
  // #346: once the live objects are on the screen the words say what is still to come, and move out of the middle of the map
  const text = !s.ready ? (s.snapSeen ? "Places are still loading…" : `Loading ${s.mapDef?.label || "the map"}…`) : late ? "Places are still loading…" : s.nodesLoading ? "Resources are still loading…" : "";
  box.className = s.snapSeen ? "map-loading quiet" : "map-loading";
  box.hidden = text === "";
  if (box.textContent !== text) box.textContent = text;
}

// #328: once a map is up, the other maps' places are read quietly, so their first switch is instant; not where data or memory is short.
// Those limits are only what a browser says (#348): Safari and Firefox report neither the connection nor the memory, so there it always reads ahead.
let prefetched = false;
function prefetchSoon() {
  const line = navigator.connection;
  const dear = Boolean(line?.saveData) || /^(slow-2g|2g|3g)$/.test(line?.effectiveType || "") || navigator.deviceMemory < 4;
  if (prefetched || dear) return;
  prefetched = true;
  setTimeout(() => { void store.prefetch(); }, 2000);
}

let openedMap = null; // the map the page showed before this call (null: none yet, so a link that carries a search term keeps it)
let switches = 0; // how many times the map was switched: who waits for one sees that another came after it (#497)
async function switchMap(key, { keepView = false, partition = null } = {}) {
  switches++;
  const def = store.s.config.maps.find((m) => m.key === key) || store.s.config.maps[0];
  // A search term does not follow the visitor to another map (#9): it would hide every mark there. A sietch switch inside one map keeps it.
  if (openedMap !== null && openedMap !== def.key && view.query) { $("q").value = ""; setQuery(""); }
  if (openedMap !== def.key) cam.forget(); // another map: the private places of the one before are not on it
  openedMap = def.key;
  view.selectedUid = null; view.followUid = null; panels?.showDossier(null);
  // This map's own filters: the page link (first load only), its default saved filter, what this browser remembered.
  panels.openMap(def.key, pendingFilters); pendingFilters = null;
  icons().setLook(stormLook(def.key)); // the Polar Sink draws its storm as a blizzard (#234)
  cam.setBounds(def.bounds);
  if (!keepView) cam.fit();
  $("scale").hidden = Boolean(def.chart); // no distances on a chart (#326)
  warnedStopped = false;
  const opening = store.openMap(def.key, partition);
  refreshSietch();
  app.fiefs?.mapChanged();
  panels.refreshAll();
  paintLoading();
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
let fingerDown = false; // the last press was a finger's
// #445: where and when a point was just given: the rest of a double click there picks nothing and zooms nothing.
let spent = null;
const spentAt = (x, y) => spent !== null && performance.now() - spent.t < 600 && Math.hypot(x - spent.x, y - spent.y) < 24;

// A fingertip is about 44 px across; a marker is 20 to 36 px. A touch counts as on a marker 8 px further out than a pointer does.
const TOUCH_SLACK = 13;

function localXY(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

canvas.addEventListener("pointerdown", (e) => {
  if (!$("hint").hidden) hideHint(); // the first drag, tap or pinch on the map is the answer to "drag the map": the hint is done
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = localXY(e);
  pointers.set(e.pointerId, { x, y });
  fingerDown = e.pointerType === "touch";
  // #445: a press while picking stops a move of the view, so the point is what was under the pointer
  const picking = Boolean(view.host?.picking() || view.pick?.active()); // #482: or a member sets the pin of a sub-fief
  if (picking) { cam.anim = null; view.followUid = null; }
  if (pointers.size === 1) {
    drag = { x, y, sx: x, sy: y, moved: false };
    if (e.pointerType === "touch" && !picking) press = setTimeout(() => { if (drag && !drag.moved) { const [wx, wy] = cam.toWorld(x, y); app.setOrigin({ x: wx, y: wy }); drag = null; } }, 600);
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
    if (drag.moved) { cam.panBy(x - drag.x, y - drag.y); view.followUid = null; dirty = true; scheduleHash(); }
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
  if (wasClick && view.pick?.active()) { // #482: a tap sets the pin, a drag only moves the map
    if (!(e.button > 0) && !spentAt(x, y)) { spent = { x, y, t: performance.now() }; app.fiefs.tap(x, y); dirty = true; }
  } else if (wasClick && view.host?.picking()) { // #445: the click the framing page asked for, before anything is selected
    const [wx, wy] = cam.toWorld(x, y);
    const gave = e.button > 0 ? null : view.host.point(wx, wy);
    if (gave === "sent") spent = { x, y, t: performance.now() };
    if (gave === "outside") app.toast("That is outside the map. Click or tap on the map, or press Esc to cancel.");
  } else if (wasClick && !spentAt(x, y)) {
    const touch = e.pointerType === "touch";
    const hit = renderer.pick(x, y, touch ? TOUCH_SLACK : 5);
    if (hit?.cluster) {
      // A finger has no hover: say what the group was, then zoom into it.
      if (touch) app.toast(describeMark(hit, nearWords(hit.x, hit.y)).spoken);
      app.flyTo(...middleOf(hit), null, { zoomBoost: Math.max(cam.zoom / cam.fitZoom * 2.2, 2.6) }); hideHint();
    } else if (hit) {
      if (hit.item.cat === "fief") hideTip();
      // #445: a finger has no hover and the framing page's mark has no card here: say what was tapped
      if (touch && hit.host) app.toast(describeMark(hit, "").spoken);
      app.selectItem(hit.item);
    } else if (view.selectedUid || view.host?.hasSelection()) app.select(null);
  }
  drag = pointers.size === 1 ? { ...[...pointers.values()][0], sx: 0, sy: 0, moved: true } : null;
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", (e) => { clearTimeout(press); pointers.delete(e.pointerId); pinch = null; drag = null; canvas.classList.remove("dragging"); });
canvas.addEventListener("pointerleave", (e) => { hideTip(); $("cursor").textContent = cursorText(false); $("sector-read").textContent = "—"; $("sector-read").title = ""; if (view.hoverUid) { view.hoverUid = null; dirty = true; } });
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (!$("hint").hidden) hideHint();
  const [x, y] = localXY(e);
  cam.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), x, y);
  view.followUid = null; dirty = true; scheduleHash();
}, { passive: false });
canvas.addEventListener("dblclick", (e) => { const [x, y] = localXY(e); if (spentAt(x, y) || view.pick?.active()) return; cam.zoomAt(2, x, y); dirty = true; scheduleHash(); });
canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); if (view.pick?.active() || (fingerDown && view.host?.picking())) return; const [x, y] = localXY(e); const [wx, wy] = cam.toWorld(x, y); app.setOrigin({ x: wx, y: wy }); });

// ---- hover, tooltip, status bar ---------------------------------------------------------------------
const tip = $("tip");
function hideTip() { tip.hidden = true; tipOf = null; fiefPictures?.look(); }
let tipAlso; // and the line it was built with about the player's own base (#533)
let tipOf = null; // the sub-fief whose card is up: it is built once, not again at every move, so its picture does not blink
// Where a group of places is, in words: its grid square when the map has one, else a point of the compass.
function nearWords(wx, wy) {
  const def = store.s.mapDef;
  const sector = def?.grid ? sectorForWorldPoint(wx, wy) : null;
  if (sector) return `around sector ${sector}`;
  const w = def?.bounds ? compassWord(def.bounds, wx, wy) : "";
  return w ? `in the ${w} of ${def.label}` : `near the centre of ${def?.label || "the map"}`;
}
// What is shown in each square, rebuilt only when the places or what hides them change (a move of the pointer inside a square costs nothing).
let tallySig = "";
let tallyAreas = null;
let tally = new Map();
function sectorTable() {
  const areas = areasOf(store.s.config, store.s.mapKey, store.s.mapDef?.bounds); // #460: a dot that an area stands for is not on the map, so it is not counted
  const sig = `${store.s.mapKey}|${store.s.items.length}|${store.s.moves}|${[...view.off].join(",")}|${view.tokens.join(" ")}`;
  if (sig !== tallySig || areas !== tallyAreas) {
    tallySig = sig;
    tallyAreas = areas;
    const beside = dotShownBeside(areas);
    tally = sectorTally(store.s.items, (item) => beside(item) && itemShown(item, view.off, view.tokens));
  }
  return tally;
}
function hover(x, y, e) {
  const [wx, wy] = cam.toWorld(x, y);
  const b = store.s.mapDef?.bounds;
  const inside = b && !store.s.mapDef.chart && wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY;
  const sector = store.s.mapDef?.grid ? sectorForWorldPoint(wx, wy) : null;
  // the status bar under the map: the Cursor (the square first), and the Sector (what the map shows in that square)
  $("cursor").textContent = cursorText(inside, sector, wx, wy);
  const line = inside && sector ? sectorText(sector, sectorTable()) : "—";
  const cell = $("sector-read");
  if (cell.textContent !== line) { cell.textContent = line; cell.title = line === "—" ? "" : line; }
  if (view.pick?.active()) { if (view.hoverUid) { view.hoverUid = null; dirty = true; } hideTip(); canvas.classList.remove("pick"); return; } // #482: nothing under the pointer is to be opened now
  const hit = renderer?.pick(x, y, e.pointerType === "touch" ? TOUCH_SLACK : 5);
  const uid = hit?.item?.uid || null;
  if (uid !== view.hoverUid) { view.hoverUid = uid; dirty = true; }
  canvas.classList.toggle("pick", Boolean(hit));
  const area = !hit && e.pointerType !== "touch" ? renderer?.areaAt(x, y) : null; // #460: no marker here, so the hazard area is named
  const carded = hit?.item?.cat === "fief" && hit.item.uid === view.selectedUid; // #449: its details card is open and says the same, with the picture
  if (hit && !carded && e.pointerType !== "touch") {
    // The card wears the same picture as the marker and the filter row.
    const d = describeMark(hit, hit.cluster ? nearWords(hit.x, hit.y) : "");
    const picture = hit.host ? shapeNode(hit.layer || hit.item.layer) : hit.mine ? panels.mineIcon(hit.item.shape) : icons().node(markIconKind(hit), 20);
    if (hit.cluster) tip.replaceChildren(picture, h("div", {}, h("b", {}, d.title), `${d.detail} · click to zoom in`));
    else if (hit.item.cat === "fief") { if (tipOf !== hit.item || tipAlso !== hit.also) tip.replaceChildren(fiefCard(hit.item, icons().node(hit.item.kk, 28), hit.also)); tipAlso = hit.also; } // #449
    else tip.replaceChildren(picture, h("div", {}, h("b", {}, d.title), d.detail, ...(hit.item.spent ? [h("br"), SPENT_WORDS] : [])));
    tipOf = hit.item || null;
    tip.classList.toggle("tip-fief", hit.item?.cat === "fief");
    say(d.spoken);
    placeTip(e);
  } else if (area) {
    tip.replaceChildren(icons().node(areaRowKey(area.kind), 20), h("div", {}, h("b", {}, area.title), area.detail));
    tipOf = null;
    tip.classList.remove("tip-fief");
    say(`${area.title}, ${area.detail.toLowerCase()}`);
    placeTip(e);
  } else hideTip();
}
function placeTip(e) {
  tip.hidden = false;
  tip.style.left = `${Math.min(window.innerWidth - 270, e.clientX + 14)}px`;
  tip.style.top = `${Math.max(8, Math.min(window.innerHeight - Math.max(60, tip.offsetHeight + 8), e.clientY + 14))}px`;
}

// ---- the map for a keyboard or a screen reader ------------------------------------------------------------
// The chart is one canvas, so its markers have no elements of their own. Instead (js/stepper.js): Tab leaves the map as it does any
// control; Enter on the map starts stepping through the markers in view (nearest the centre first), Tab and Shift+Tab step, a ring marks
// the one the keyboard is on, a hidden live region says what it is ("38 x Azurite, around sector E4"), Enter zooms to a group or opens a
// place, and Escape leaves for the search box. The same region describes the view when it stops changing, for the keyboard only.
const chartSr = $("chart-sr");
function say(text) { if (chartSr.textContent !== text) chartSr.textContent = text; }
const stepper = createStepper({ renderer: () => renderer, view, cam, app, say, where: nearWords, markDirty: () => { dirty = true; }, leave: () => $("q").focus() });
canvas.addEventListener("focus", () => { if (!view.pick?.active()) stepper.focus(); });
canvas.addEventListener("blur", stepper.blur);
canvas.addEventListener("keydown", (e) => {
  if (!view.pick?.active()) { stepper.keydown(e); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || !app.fiefs.key(e)) return; // #482: the arrows, Enter, Tab and Escape are the pin's; the other keys work as always
  e.preventDefault(); e.stopPropagation();
  view.followUid = null; dirty = true; scheduleHash();
});

// ---- keyboard ---------------------------------------------------------------------------------------
document.addEventListener("keydown", (e) => {
  if ($("notes")?.open) return; // #465: the release notes are read over the map; the browser closes them, and the map's keys wait
  const typing = e.target instanceof HTMLElement && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
  if (e.key === "Escape") {
    if (picker?.isOpen()) { picker.close(); picker.button.focus(); return; }
    if (!lookSheet.hidden) { setLookOpen(false); lookBtn.focus(); return; }
    // #445: the first Escape only ends the pick; without preventDefault the browser would also empty a search box that has the keyboard
    if (!$("help").open && view.host?.cancelPick()) { e.preventDefault(); return; }
    if (!$("hint").hidden) hideHint();
    if (typing) { $("q").value = ""; setQuery(""); $("q").blur(); }
    else if (view.selectedUid || view.host?.hasSelection()) app.select(null);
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
    case "?": openHelp(); return;
    case "[": case "]": {
      const keys = store.s.config.maps.map((m) => m.key);
      const i = keys.indexOf(store.s.mapKey);
      const next = keys[(i + (e.key === "]" ? 1 : keys.length - 1)) % keys.length];
      // as the Map list opens it (#348): the default copy of a map with two or more, else the map
      void pickMap(next, instancesOf(store.s.config, next).length >= 2 ? defaultPartition(store.s.config, next) : null);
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
  if (view.tokens.length) store.ensureNodes(); // a search covers the switched-off kinds too (#346)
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
  setTimeout(() => { if (hintMayShow({ helpOpen: $("help").open || Boolean($("notes")?.open), bodyClasses: document.body.classList })) { $("hint").hidden = false; lsSet(HINT_KEY, "1"); } }, 1800);
}
$("hint-ok").addEventListener("click", hideHint);
$("hint-help").addEventListener("click", openHelp);

// ---- zoom buttons -----------------------------------------------------------------------------------------
function zoomBy(f) { cam.zoomAt(f, cam.ox, cam.oy); view.followUid = null; dirty = true; scheduleHash(); }
$("zoom-in").addEventListener("click", () => zoomBy(1.4));
$("zoom-out").addEventListener("click", () => zoomBy(1 / 1.4));
$("zoom-fit").addEventListener("click", () => { cam.fit(); view.followUid = null; dirty = true; scheduleHash(); });

// ---- Prescience: the first card of the Atlas on a wide window, a sheet of its own on a narrow one -------------------------------------------------------------
const prescCard = $("prescience");
function placePrescience() {
  if (PHONE.matches) { $("rail").append(prescCard); prescCard.classList.add("panel"); } // a sheet, opened by the dock's Prescience button
  else { $("atlas").querySelector(".search").before(prescCard); prescCard.classList.remove("panel"); } // the first card of the Atlas, directly above the filters, always there
}
placePrescience();
PHONE.addEventListener("change", placePrescience);

// ---- phone: sheets above the dock (peek, full, closed) ------------------------------------------------------
function visibleSheet() {
  const b = document.body.classList;
  if (b.contains("sheet-dossier") && !$("dossier").hidden) return $("dossier");
  if (app.fiefs?.isOpen()) return app.fiefs.box();
  if (b.contains("sheet-atlas")) return $("atlas");
  if (b.contains("sheet-presc")) return $("prescience");
  return null;
}
// The camera centres on what the open sheet leaves visible, and the picture does not jump.
function syncSheetInset() {
  const own = app.fiefs?.box();
  const beside = own && (!PHONE.matches || own.offsetWidth < window.innerWidth * 0.8); // #482: at the right edge, on a wide window and on a phone held wide
  const el = PHONE.matches && !beside ? visibleSheet() : null;
  const cover = () => {
    cam.setSheet(!el ? 0 : el === own ? cam.h - cam.inset.b - el.offsetTop : el.offsetHeight); // #482: the pin has to be in what this sheet leaves free, so it is measured exactly
    cam.setSide(beside && app.fiefs.placing() ? window.innerWidth - own.getBoundingClientRect().left - cam.inset.r : 0);
  };
  if (view.pick) view.pick.cover(cover); else cover();
  dirty = true;
}
function syncNav() {
  for (const b of document.querySelectorAll("#mobile-nav button")) b.setAttribute("aria-expanded", String(document.body.classList.contains(`sheet-${b.dataset.sheet}`)));
  $("atlas-handle").setAttribute("aria-expanded", String(document.body.classList.contains("sheet-full")));
}
function closeSheets() {
  document.body.classList.remove("sheet-atlas", "sheet-presc", "sheet-full");
  syncNav(); syncSheetInset();
}
function toggleSheet(name) {
  const cls = `sheet-${name}`;
  app.fiefs?.close({ quiet: true });
  const open = document.body.classList.contains(cls);
  document.body.classList.remove("sheet-atlas", "sheet-presc", "sheet-full");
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
if (typeof ResizeObserver === "function") { const ro = new ResizeObserver(syncSheetInset); for (const id of ["atlas", "prescience", "dossier"]) ro.observe($(id)); }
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

// ---- map controls: scale bar ---------------------------------------------------------------------------
const NICE = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
let lastScaleZoom = 0;
function updateScale() {
  if (cam.zoom === lastScaleZoom) return;
  lastScaleZoom = cam.zoom;
  const pxPerM = cam.zoom * 100;
  let pick = NICE[0];
  for (const m of NICE) if (m * pxPerM <= 140) pick = m;
  for (const bar of document.querySelectorAll(".scale-bar")) bar.style.width = `${Math.max(8, pick * pxPerM)}px`;
  for (const label of document.querySelectorAll(".scale-label")) label.textContent = fmtDist(pick * 100);
}
// The zoom percent: how large the map's picture is drawn against its own size, read every frame (the picture may arrive after the first frame) and written only when it changes.
const zoomCell = $("zoom-read");
function updateZoomPercent() {
  const b = store.s.mapDef?.bounds;
  const z = b ? zoomPercent(cam.zoom, b.maxX - b.minX, renderer?.pictureWidth()) : "—";
  if (zoomCell.textContent !== z) zoomCell.textContent = z;
}
// ---- frame loop -----------------------------------------------------------------------------------------------
function frame(perf) {
  requestAnimationFrame(frame);
  if (document.hidden || !renderer) return;
  view.host?.tick(); // #445: before the check for reduced motion below, so layers that ran out ask for this very frame
  const moving = cam.step(perf);
  view.pick?.tick();
  if (view.followUid) {
    const o = [...store.s.live.values()].find((l) => l.uid === view.followUid);
    if (o && !cam.anim) {
      const [x, y] = store.livePos(o, Date.now());
      cam.cx += (x - cam.cx) * 0.14; cam.cy += (y - cam.cy) * 0.14; dirty = true;
    }
  }
  if (view.reduced && !dirty && !moving && !renderer.animating()) return;
  dirty = false;
  renderer.draw(perf, Date.now());
  updateScale();
  updateZoomPercent();
  if (moving) scheduleHash();
}

// The free area of the window: what is left when the bars, the dock and the Atlas panel are taken away.
function freeInsets() {
  const bar = $("bar").getBoundingClientRect();
  const dock = $("strip").getBoundingClientRect(); // the status bar sits right above the dock; both are taken away (on a phone the bar is not there: its top is the dock's)
  const top = Math.round(bar.bottom); const bottom = Math.round(window.innerHeight - dock.top);
  if (PHONE.matches) return { l: 6, t: top + 6, r: 6, b: bottom + 6 + $("maptools").offsetHeight + 8 };
  const atlas = $("atlas").getBoundingClientRect();
  // The side panel folds into its tab: the map takes the room.
  if (document.body.classList.contains("atlas-shut")) return { l: 44, t: top + 12, r: 12, b: bottom + 12 };
  return { l: Math.round(atlas.right) + 12, t: top + 12, r: 12, b: bottom + 12 };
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
// Counts sign-outs: a poll that was asked before the latest one drops its answer, so no private mark comes back after it.
let mineGeneration = 0;
// A failed poll draws nothing rather than the marks of the last good one: a mark on the map must be one the server just
// sent (#184). The visitor stays signed in and the next tick tries again.
function clearMine() {
  view.mine = []; view.mineTruncated = false;
  $("signout").textContent = "Sign out";
  mineChanged();
}
// The list was read again or taken away: the legend says what is there now, and a card or tooltip of a place that is gone goes with it.
function mineChanged() {
  const here = () => minePlaces(view.mine, store.s.mapKey, store.copyShown()); // worked out only while a card or a tooltip of one is open
  if (view.selectedUid?.startsWith("o:") && !here().some((p) => p.uid === view.selectedUid)) app.select(null);
  if (tipOf?.mine && !here().some((p) => p.uid === tipOf.uid && p.title === tipOf.title && p.kind === tipOf.kind)) hideTip(); // one that is still there keeps its tooltip over a poll
  panels.refreshMine();
  dirty = true;
}
async function loadMine() {
  const generation = mineGeneration;
  try {
    const r = await fetch(at("/api/map/owned?access=all"), { cache: "no-store", credentials: "same-origin" });
    if (generation !== mineGeneration) return; // signed out while this poll was out
    if (r.status === 401) { setSignedOut(); return; }
    if (!r.ok) { clearMine(); return; }
    const body = await r.json();
    if (generation !== mineGeneration) return;
    view.mine = Array.isArray(body.points) ? body.points : [];
    view.mineTruncated = body.truncated === true;
    const n = view.mine.length;
    $("signout").textContent = n ? `Sign out · ${n} place${n === 1 ? "" : "s"}` : "Sign out";
    mineChanged();
  } catch { clearMine(); }
}
function setSignedOut() {
  mineGeneration += 1;
  view.mine = []; view.mineTruncated = false; csrf = ""; clearInterval(mineTimer); mineTimer = null;
  $("signin").hidden = false; $("signout").hidden = true;
  if (view.origin?.mine) { view.origin = null; panels.refreshResults(); } // set from a private place's card
  mineChanged();
  panels.forgetMine();
}
async function initSignIn() {
  const q = new URLSearchParams(location.search);
  const came = q.get("signin"); // what the address says after a sign-in: anyone can write it, so "signed in" waits for the service (#540)
  if (came !== null) history.replaceState(null, "", location.pathname + location.hash);
  const tell = (words) => setTimeout(() => app.toast(words), 600);
  if (store.s.config.signIn === false) return; // #511: no sign-in of the map's own here: its route is not asked (a service that does not say is asked, as before)
  if (came === "failed") tell("Steam sign-in did not complete. Nothing was saved.");
  let me;
  try { me = await (await fetch(at("/api/map/me"), { cache: "no-store", credentials: "same-origin" })).json(); } catch { return; }
  if (!me.enabled) return;
  $("auth").hidden = false;
  if (!me.signedIn) { setSignedOut(); return; }
  csrf = me.csrf;
  if (came !== null && came !== "failed") tell("Signed in. Your bases and vehicles are marked.");
  $("signin").hidden = true; $("signout").hidden = false; $("signout").textContent = "Sign out";
  await loadMine();
  mineTimer = setInterval(loadMine, 60000);
}
$("signout").addEventListener("click", async () => {
  let ok = false;
  try { ok = (await fetch(at("/auth/logout"), { method: "POST", credentials: "same-origin", headers: { "x-kynes-csrf": csrf } })).ok; } catch { ok = false; }
  // Say "signed out" only when the server said so: a refused request leaves the session cookie valid.
  if (!ok) { app.toast("Could not sign out. Reload the page and try again."); return; }
  setSignedOut(); app.toast("Signed out.");
});

// ---- the page that frames the map (#445): its own layers, only with KYNES_HOST_LAYERS and only in a frame ------------------------------
function initHost(cfg) {
  let hostPanel = null;
  let found = ""; // the framing page's marks in the search results: the list is made again only when they change
  const refreshFound = () => {
    const next = view.tokens.length ? JSON.stringify(view.host.matches(view.tokens).map((c) => [c.item.uid, c.item.title, c.item.note, c.x, c.y, c.on])) : "";
    if (next !== found) { found = next; panels.refreshResults(); }
  };
  view.host = connectHost({
    win: window, on: cfg.hostLayers, maps: () => store.s.config.maps, shown: () => ({ map: store.s.mapKey, partition: currentSietch() }),
    onChange: () => {
      hostPanel?.refresh();
      if (hostPanel) refreshFound();
      canvas.classList.toggle("picking", Boolean(view.host?.picking() || view.pick?.active()));
      dirty = true;
    },
    onPick: () => { app.fiefs?.close({ quiet: true }); hideTip(); if (PHONE.matches) closeSheets(); say("Pick a point: click or tap the map. Escape cancels."); },
    onFocus: (mark) => {
      app.select(null);
      view.host.select(mark, { tell: false }); // the framing page named it: it is not told its own choice
      cam.flyTo(mark.x, mark.y, cam.restZoom(), { reduced: view.reduced });
      if (PHONE.matches) closeSheets();
      dirty = true;
    }
  });
  if (!view.host) return;
  hostPanel = createHostPanel({ host: view.host, list: $("layers") });
  $("show-all").addEventListener("click", () => view.host.setAll(true));
  $("hide-all").addEventListener("click", () => view.host.setAll(false));
  setInterval(() => view.host.tick(), 1000);
  document.addEventListener("visibilitychange", () => view.host.tick()); // a hidden tab draws nothing and its timers are held back
}

// ---- a sub-fief register of the site's own (#479, #482): only on a page that is marked for one ---------------------------------------------
// The site around the map hands over a new sign-in token while the map is open (#501).
function newToken(token) {
  if (!token) return;
  if (fiefFeed) void fiefFeed.renew(token); else earlyToken = token;
}
// Nobody who may see them is signed in any more: the members' sub-fiefs, their pictures and every word about one leave the page together.
function clearFiefs() {
  eachOf(
    store.dropFiefs, // the places, the search results and the open card, by way of "static"
    () => { for (const row of $("results").querySelectorAll("[data-fief]")) row.remove(); }, // and when the results could not be drawn anew
    () => { if (view.selectedUid?.startsWith("m:")) app.select(null); },
    () => fiefPictures.clear(),
    dropOwnPictures,
    hideTip,
    () => tip.replaceChildren(), // what is hidden has their names in it all the same
    () => { if ($("dossier").hidden) $("dossier").replaceChildren(); },
    () => { $("toast").hidden = true; $("toast").textContent = ""; },
    () => { view.hoverUid = null; dirty = true; },
    () => say(""),
    scheduleHash // the link does not go on naming the one that was open
  );
}
const copiesFor = (key, sietch) => {
  const copies = key === store.s.mapKey ? sietchList() : instancesOf(store.s.config, key);
  return { copies, copy: sietch ? copies.find((c) => sameName(c.name, sietch)) : null };
};
// Whether this map is on the screen, and the sietch of this name if it is one of several that run.
function showsNow(key, sietch) {
  const { copies, copy } = copiesFor(key, sietch);
  return key === store.s.mapKey && (!copy || copies.length < 2 || copy.partition === currentSietch());
}
// Shows a map, and the sietch of this name while it runs. `moved`: another one was shown before. `missing`: no sietch of this name runs now.
// `left`: another map or sietch was chosen while this one opened, and that is what is shown.
// It waits no longer than the map itself does: what is late by then arrives when it does, and the map says that it is still loading (#499).
async function showFor(key, sietch) {
  const { copies, copy } = copiesFor(key, sietch);
  const here = showsNow(key, sietch);
  let left = false;
  if (!here) {
    const opening = pickMap(key, copies.length < 2 ? null : copy?.partition ?? defaultPartition(store.s.config, key));
    const own = switches; // pickMap has begun the switch by now
    await Promise.race([opening, new Promise((done) => { setTimeout(done, LOAD_LIMIT_MS); })]);
    left = switches !== own && !showsNow(key, sietch);
  }
  return { moved: !here, missing: Boolean(sietch) && !copy, left };
}
async function startRegister() {
  if (!hasRegister) return; // neither the panel nor the client is even loaded
  const [{ createFiefPanel }, { createPointPicker }, { createFiefFeed }, { createFiefPictures }] = await Promise.all([import("./fiefPanel.js"), import("./pointPicker.js"), import("./fiefFeed.js"), import("./fiefPictures.js")]);
  const signIn = signInWith(fiefToken);
  let tries = 0;
  const load = async () => {
    const { createRegister } = await (tries++ ? import(`./fiefRegister.js?try=${tries}`) : import("./fiefRegister.js")); // a browser may remember that a file did not come: the next try has another address
    return createRegister({ signIn, maps: () => (store.s.config?.maps || []).map((m) => m.key), onMine: store.settleFiefs, onState: (code, error) => eachOf(() => fiefFeed.heard(code), () => app.fiefs.heard(code, error)), onStray: () => void fiefFeed.ask(), onSignIn: () => fiefPictures.retry() });
  };
  let loaded = null; // one client for the page: the token signs in once, so a second one would be signed out
  const client = () => (loaded ??= load().catch((error) => { loaded = null; throw error; }));
  fiefPictures = createFiefPictures({ image: async (name, options) => (await client()).image(name, options) });
  usePictures(fiefPictures);
  fiefFeed = createFiefFeed({ client, load: store.loadFiefs, clear: clearFiefs, isHidden: () => document.hidden, onNote: (words) => { view.fiefNote = words; panels.refreshLayers(); }, onFault: (error) => console.error(error) });
  const picker = createPointPicker({ cam, reduced: () => view.reduced, onChange: () => { app.fiefs.pinChanged(); dirty = true; } });
  let tabStorage = null;
  try { tabStorage = window.sessionStorage; } catch { /* blocked: the entries are kept while the page is open */ }
  app.fiefs = createFiefPanel({
    rail: $("rail"), nav: $("mobile-nav"), canvas, icon: (size) => icons().node(FIEF_KIND, size), client, picker, storage: tabStorage, toast: app.toast, registerHint: document.documentElement.dataset.fiefCharacters,
    map: {
      key: () => store.s.mapKey, label: (key) => store.s.config.maps.find((m) => m.key === key)?.label || key, show: showFor, shows: showsNow, narrow: () => PHONE.matches,
      flyTo: (fief) => app.flyTo(fief.x, fief.y, null), showFief: (fief) => { if (fiefFeed.open()) store.showFief(fief); }, hideFief: store.hideFief,
      // the member must see what was just saved: its kind is switched on, and a search that would hide it is cleared
      reveal() { if (view.query) { $("q").value = ""; setQuery(""); } if (view.off.delete(FIEF_KIND)) app.filtersChanged(); panels.refreshLayers(); }
    },
    beforeOpen() { fiefPictures.retry(); view.host?.cancelPick(); hideHint(); setLookOpen(false); closeSheets(); pendingSel = null; if (view.selectedUid) app.select(null); },
    onLayout() { canvas.classList.toggle("picking", Boolean(view.host?.picking() || picker.active())); syncNav(); syncSheetInset(); }
  });
  view.pick = picker; // from here on the map's clicks and keys ask it, and the panel is there to answer
  new ResizeObserver(syncSheetInset).observe($("rail").querySelector(".fiefs"));
  if (fiefToken) void app.fiefs.warm(); // a token does not live long, so it is used now; what went wrong is said when the panel is opened
  else app.fiefs.forget(); // opened signed out: what a member typed before in this tab is not for the next one
  void fiefFeed.start();
  newToken(earlyToken);
}

// ---- boot -------------------------------------------------------------------------------------------------------------
async function boot() {
  try {
    await askAgain(() => store.loadConfig(), { onWait: () => { $("status").textContent = "The map can't be loaded right now. Trying again."; } });
    $("status").textContent = "Connecting";
  } catch {
    $("status").textContent = "The map can't be loaded. Reload the page in a few minutes."; return;
  }
  const cfg = store.s.config;
  // the running version (#106) and its release notes (#465), from the chip and from Help: the narrowest phones have no chip
  setupNotes({ version: cfg.version, el: $, page: location.href, own: at("/api/map/notes"), get: lsGet, set: lsSet, fetch: (address, options) => fetch(address, options),
    beforeOpen: () => { hideHint(); if ($("help").open) $("help").close(); } });
  if (cfg.homeUrl) { const home = $("home"); home.href = cfg.homeUrl; home.hidden = false; }
  renderer = createRenderer({ canvas, cam, store, view, onNeedFrame: () => { dirty = true; } });
  panels = createPanels(app);
  buildMapPicker();
  initHost(cfg);
  const hs = readHash();
  if (hs.skin === "thumper" || hs.skin === "survey") view.skin = hs.skin;
  setSkin(view.skin, false);
  if (hs.q) { $("q").value = hs.q; view.query = hs.q.slice(0, 60); view.tokens = tokensOf(view.query); syncQueryClear(); }
  new ResizeObserver(resize).observe(document.body);
  // #map=HaggaBasin (every older link) opens the map's default sietch; #map=HaggaBasin-37 that sietch while it runs, else the default with a notice
  const opening = resolveStart(cfg, hs.map);
  const start = opening.type;
  const def = cfg.maps.find((m) => m.key === start);
  cam.setBounds(def.bounds);
  resize();
  const keep = Number.isFinite(hs.x) && Number.isFinite(hs.y) && Number.isFinite(hs.z) && hs.z > 0;
  if (keep) { cam.cx = hs.x; cam.cy = hs.y; cam.zoom = cam.fitZoom * hs.z; cam.zoom = Math.min(cam.maxZoom, Math.max(cam.minZoom, cam.zoom)); cam.fitted = false; }
  pendingSel = hs.sel; pendingFilters = hs.filters;

  // #346: the ore, scrap and plant nodes are read only when something needs them: a kind of them that is on, a search, an open card, or a link
  const kept = (() => { try { return window.localStorage; } catch { return null; } })();
  store.setWantsNodes((about, map) => (map && map !== store.s.mapKey
    ? nodesWanted({ about, mapKey: map, off: startOff(kept, map) }) // the read-ahead of another map: by that map's own filters (#351)
    : nodesWanted({ about, mapKey: store.s.mapKey, off: view.off, only: view.pendingOnly, needed: Boolean(view.tokens.length || view.selectedUid || pendingSel) })));
  store.startFiefs(); // #449
  store.on("nodes", () => { paintLoading(); panels.refreshResults(); if (!store.s.nodesLoading) panels.refreshDossier(); }); // "Within 1 km" counts them
  store.on("ready", () => { paintLoading(); panels.refreshAll(); dirty = true; prefetchSoon(); });
  // the copy shown changed under a map-type view (#344): what was picked or followed belongs to the other one
  store.on("moved", () => { view.selectedUid = null; view.followUid = null; panels.showDossier(null); paintLoading(); panels.refreshAll(); dirty = true; });
  store.on("static", () => {
    paintLoading(); panels.refreshResults(); panels.refreshLayers(); panels.refreshMine(); dirty = true; // an own plate wears its pip among sub-fiefs
    if (view.selectedUid?.startsWith("m:")) { const mine = store.s.byUid.get(view.selectedUid); if (mine) panels.refreshFief(mine); else app.select(null); } // #449: a sub-fief that is gone takes its card with it
    if (view.selectedUid?.startsWith("l:")) view.selectedRow = store.rowOf(view.selectedUid) ?? view.selectedRow; // a row's uid changes when its field goes from idle to active
    const now = view.selectedUid && store.shownUid(view.selectedRow || view.selectedUid); // the picked field started or stopped showing live: the card follows (#377)
    if (now && now !== view.selectedUid) app.select(view.selectedRow || view.selectedUid);
    if (pendingSel) { const link = linkedPlace(pendingSel, store.s); pendingSel = link.sel; if (link.item) app.selectItem(link.item); }
  });
  let liveTimer = null;
  store.on("live", () => { paintLoading(); dirty = true; if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = null; panels.refreshLayers(); panels.refreshResults(); }, 2500); });
  store.on("status", () => { panels.refreshStatus(); dirty = true; });
  store.on("bloom", (item) => { renderer.erupt(item.x, item.y, performance.now(), item); dirty = true; });
  store.on("instances", () => { refreshSietch(); mineChanged(); scheduleHash(); });
  // a link (or a stale list) named a sietch the server refuses because it has stopped (#217): read the list again, say so, and show the map's default sietch
  store.on("refused", async () => {
    const type = store.s.mapKey, pinned = store.s.instance;
    try { await store.loadConfig(); } catch { /* the list stays as it was: the notice then has no name to give */ }
    if (store.s.mapKey !== type || store.s.instance !== pinned) return; // the visitor moved on while the list was read
    const back = afterRefused(instancesOf(store.s.config, type));
    app.toast(back.notice);
    await switchMap(type, { keepView: true, partition: back.partition });
  });
  setInterval(() => { panels.refreshPrescience(); }, 1000);
  startRegister().catch((error) => { view.fiefNote = FIEF_NOTES.down; store.dropFiefs(); panels.refreshLayers(); console.error(error); }); // the map works without it

  requestAnimationFrame(frame);
  initSignIn();
  if (opening.notice) setTimeout(() => app.toast(opening.notice), 600);
  await switchMap(start, { keepView: keep, partition: opening.partition });
  if (keep) { cam.cx = hs.x; cam.cy = hs.y; cam.fitted = false; }
  maybeHint();
}

boot();

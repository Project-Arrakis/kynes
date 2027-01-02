// panels.js -- the DOM around the table: Atlas, Dossier and the Prescience card.
// Everything from the server is placed with textContent, never as markup.

import { CATEGORIES, SPENT_WORDS, countWords, positionWords, shownName } from "./names.js";
import { STORM_AREA_TIP, stormExtentNote, stormSizeNote } from "./stormZones.js";
import { leftText, prescienceRows, prescienceView } from "./prescience.js";
import { fieldAlert } from "./alerts.js";
import { hiddenByRows, switchedOff } from "./dynamics.js";
import { bubbleAbout, bloomTimeLeft } from "./bubbling.js";
import { icons } from "./iconPaint.js";
import { shapeNode } from "./hostShapes.js";
import { DEFAULT_OFF, LIVE_LAYERS, SPICE_SIZES } from "./kinds.js";
import { shareOf } from "./shipLook.js";
import { SHARED_KIND, hasIcon } from "./icons.js";
import { allKinds, buildTree, carryIntoOnly, copySetToMaps, dropAbsentLive, hideAll, liveCountText, loadRemembered, offFromOnly, offKeys, loadSets, openingState, rankResults, saveRemembered, saveSets, shownText, shownTitle, showAll, spentText, stateOfSet, switchState, toggleKeys, turnOn, withSet, withoutSet } from "./filters.js";
import { compassWord, sectorForWorldPoint } from "./place.js";
import { breachLabel } from "./breach.js";
import { roamWords } from "./roam.js";
import { plantsThinnedText } from "./resources.js";
import { NOT_PER_SIETCH, PAUSE_USUAL_MS, feedNotes, pausedLive } from "./sietch.js";
import { FIEF_MAPS, fiefOwner, picturePath } from "./fiefs.js";
import { areasOf, rowCounts } from "./hazards.js";
import { MINE_ORDER, TRUNCATED_WORDS, minePlaces, ownKind } from "./mine.js";

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

const $ = (id) => document.getElementById(id);

// #482: the pictures this member has just sent, by the place they belong to. The list names a new picture only minutes later, and until then the map serves none.
const ownPictures = new Map(); // the place's uid -> { name, src }; another name means that the picture was changed again, elsewhere
// #501: on a page with a register, what fetches the members' pictures for who is signed in (fiefPictures.js). No picture is asked for at its own address then.
let signedInPictures = null;
export function usePictures(pictures) { signedInPictures = pictures; }
export function dropOwnPictures() {
  for (const { src } of ownPictures.values()) URL.revokeObjectURL(src);
  ownPictures.clear();
}
export function keepPicture(uid, name, src) {
  const before = ownPictures.get(uid);
  if (before) URL.revokeObjectURL(before.src);
  ownPictures.set(uid, { name, src });
}
function ownPicture(item) {
  const own = ownPictures.get(item.uid);
  return own && (!item.picture || item.picture === own.name) ? own.src : null;
}
// #449: a member's picture, or null. The address is the map's own and is made from a checked name (fiefs.js); one that cannot be shown is taken out.
export function fiefPicture(item, cls) {
  const own = item.src ?? ownPicture(item);
  if (!own && signedInPictures) return signedInPictures.picture(item, cls);
  const src = own ?? picturePath(item);
  if (!src) return null;
  const img = h("img", { class: cls, src, alt: `Picture of ${item.title}`, decoding: "async", draggable: "false", referrerpolicy: "no-referrer", "data-member": signedInPictures ? "" : null });
  img.addEventListener("error", () => img.remove());
  return img;
}
// The card a sub-fief shows under the pointer: the picture, the name, and whose it is.
export const fiefCard = (item, icon, also = "") => h("div", { class: "fief-card" }, fiefPicture(item, "fief-pic"), h("div", { class: "fief-words" }, icon, h("div", {}, h("b", {}, item.title), fiefOwner(item) || null, h("span", { class: "muted" }, "Member sub-fief"), also ? h("span", { class: "muted" }, also) : null)));

export function fmtDist(uu) {
  const m = uu / 100;
  return m < 1000 ? `${Math.round(m / 5) * 5 || Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}
const BEARINGS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export function bearing(dx, dy) {
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI; // +Y is south
  return BEARINGS[Math.round(((deg + 360) % 360) / 45) % 8];
}
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return "now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

const DESTINATIONS = new Set(Object.entries(CATEGORIES).filter(([, c]) => c.landmark && !c.live).map(([k]) => k));
const RESULT_CAP = 40;
const DEFAULT_OPEN = ["live", "creatures", "weather", "ships", "spice"];

export function createPanels(app) {
  const { store, view, cam } = app;
  const s = store.s;

  const def = () => s.mapDef;
  const isChart = () => Boolean(s.mapDef?.chart); // #326: its units are not distances, and it has no sectors or live layers
  function where(item, x, y) {
    if (def()?.grid) { const sec = item?.sector || sectorForWorldPoint(x, y); if (sec) return `sector ${sec}`; }
    const w = compassWord(def().bounds, x, y);
    return w ? `${w} ${def().label}` : `centre of ${def().label}`;
  }
  // A very short place for list rows: the sector on the Deep Desert, a compass point elsewhere.
  const SHORT = { "north-west": "NW", north: "N", "north-east": "NE", west: "W", east: "E", "south-west": "SW", south: "S", "south-east": "SE" };
  function whereShort(item, x, y) {
    if (def()?.grid) { const sec = item?.sector || sectorForWorldPoint(x, y); if (sec) return sec; }
    return SHORT[compassWord(def().bounds, x, y)] || "centre";
  }
  const refPoint = () => view.origin || { x: cam.cx, y: cam.cy };

  // The picture of an item: the registry's, the same one the marker on the chart wears.
  function iconEl(item, big) {
    return icons().node(item.kk, big ? 52 : 28, { big });
  }

  // ---- candidate list -------------------------------------------------------------
  function candidates() {
    const out = [];
    for (const item of s.items) if (!s.covered.has(item.uid)) out.push({ item, x: item.x, y: item.y }); // a covered field is listed once, as the live one (#377)
    for (const o of s.live.values()) { const [x, y] = store.livePos(o, Date.now()); out.push({ item: o, x, y }); }
    return out;
  }

  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  const mapKey = () => s.mapKey;
  let tree = buildTree({});
  let treeSig = "";
  let pickedSet = "";
  let copyOpen = false, copyChosen = new Set(), copyMsg = ""; // the "Also use on..." list (#302)
  const infoOpen = new Set(); // option rows whose explanation is showing (#303); not remembered

  // #346: the kinds of the nodes that are counted but not held
  const pendingKinds = () => (s.nodes && !s.nodeItems.length ? s.nodes.kinds : []);

  // What changed in the filters: draw again, remember it for this map, and put it in the page link.
  function changed({ rebuild = true } = {}) {
    if (view.pendingOnly) carryIntoPending();
    saveRemembered(storage, mapKey(), { off: view.off, opts: view.layers }, view.open);
    app.filtersChanged();
    if (rebuild) { refreshLayers(true); refreshResults(); }
  }
  // A short link (only=) waits for the map's kinds. A switch the visitor flips meanwhile is kept: it is applied to the waiting list, so resolving it later
  // cannot undo it (a kind turned on joins the shown kinds, a kind turned off leaves them).
  function carryIntoPending() {
    view.pendingOnly = carryIntoOnly(view.pendingOnly, view.pendingBase || new Set(), view.off);
    view.pendingBase = new Set(view.off);
  }
  function setState(state) {
    view.pendingOnly = null; // a saved set the visitor picks replaces the link's list
    view.off = new Set(state.off);
    Object.assign(view.layers, state.opts);
    view.hoverKind = null;
    changed();
    refreshSets();
  }

  // The state a map opens with: the page link (first load only), its default saved filter, what this browser remembered, else the default view.
  function openMap(key, link) {
    const opening = openingState({ link, sets: loadSets(storage, key), remembered: loadRemembered(storage, key) });
    view.off = dropAbsentLive(opening.state.off, key);
    view.pendingOnly = opening.from === "link" && opening.state.only ? new Set(opening.state.only) : null; // a short link (only=): resolved when the map's kinds are known
    // #351: the live objects are drawn before the link's list can be resolved, so the live kinds it does not list are off from the start
    if (view.pendingOnly) for (const k of [...LIVE_LAYERS.flatMap((l) => l.rows.map((r) => r.key)), ...SPICE_SIZES.map((r) => r[0])]) if (!view.pendingOnly.has(k)) view.off.add(k);
    view.pendingBase = view.pendingOnly ? new Set(view.off) : null;
    view.allKinds = null; // the previous map's kinds must never be written into this map's link
    Object.assign(view.layers, opening.state.opts);
    const remembered = loadRemembered(storage, key);
    view.open = new Set(remembered?.open || DEFAULT_OPEN);
    view.hoverKind = null;
    pickedSet = "";
    copyOpen = false; copyChosen = new Set(); copyMsg = ""; // #302: the copy list starts closed on each map
    treeSig = "";
    syncFolds();
    refreshSets(key); // #304: the Saved filters area is drawn when a map opens (it was drawn only after a filter was picked, so it was always empty). The page calls this before the store knows the new map, so the key comes from here
    // a short link not yet resolved (pendingOnly) must not overwrite what the browser remembered: refreshLayers saves once it is resolved
    if (opening.from === "link" && !view.pendingOnly) saveRemembered(storage, key, { off: view.off, opts: view.layers }, view.open);
  }

  // ---- search results -----------------------------------------------------------------
  const GO = "data-go";
  function refreshResults() {
    const ref = refPoint();
    const searching = view.tokens.length > 0;
    const list = $("results");
    $("search-note").hidden = !searching;
    list.hidden = !searching;
    if (!searching) { list.replaceChildren(); updateFade(); return; }
    if (s.ready === false) { list.replaceChildren(h("li", { class: "more" }, "Loading this map's places…")); updateFade(); return; } // #328: not "nothing matches" before there is anything to match
    const r = withHostMarks(rankResults({ cands: candidates(), ref, tokens: view.tokens, off: view.off, cap: RESULT_CAP }), ref);
    $("search-note-text").textContent = r.total ? `The map shows the ${r.total} match${r.total === 1 ? "" : "es"} only` : "The map shows matches only";
    const rows = [];
    if (r.total && r.offCount) rows.push(h("li", { class: "more" }, r.offCount === r.total ? `All ${r.offCount} are off` : `${r.offCount} of ${r.total} are off`));
    for (const c of r.rows) {
      const item = c.item;
      const go = () => {
        if (!c.on && item.host) view.host.setLayer(item.layer.id, true);
        else if (!c.on) { for (const k of offKeys(item, view.off)) view.off = turnOn(view.off, k); changed(); }
        app.selectItem(item, { fly: true });
      };
      rows.push(h("li", { class: c.on ? "" : "off", "data-fief": Boolean(item.uid?.startsWith("m:")) }, h("button", { type: "button", [GO]: "1", title: c.on ? `${item.title}, ${item.kindLabel || item.kind}, ${where(item, c.x, c.y)}` : "Click to switch its kind on and go there", onclick: go },
        item.host ? shapeNode(item.layer) : iconEl(item),
        h("span", { class: "txt" }, h("span", { class: "t" }, `${item.title}${c.on ? "" : " (off)"}`), h("span", { class: "s" }, `${isChart() ? item.kindLabel : item.kind}${fiefOwner(item) ? ` of ${fiefOwner(item)}` : ""} · ${whereShort(item, c.x, c.y)}`)),
        !isChart() && h("span", { class: "d" }, `${fmtDist(c.d)} ${bearing(c.x - ref.x, c.y - ref.y)}`))));
    }
    if (r.more) rows.push(h("li", { class: "more" }, `+${r.more} more. Narrow the search.`));
    if (s.nodesLoading) rows.push(h("li", { class: "more" }, "Resources are still loading…")); // #346: the search covers them when they are in
    else if (!r.total) rows.push(h("li", { class: "more" }, "Nothing matches. The server may not have recorded it yet."));
    list.replaceChildren(...rows);
    updateFade();
  }

  // #445: the framing page's marks that match are listed with the map's own matches: switched-on rows first, then the nearest.
  function withHostMarks(r, ref) {
    const marks = (view.host?.matches(view.tokens) || []).map((c) => ({ ...c, d: Math.hypot(c.x - ref.x, c.y - ref.y) }));
    if (!marks.length) return r;
    const rows = [...r.rows, ...marks].sort((a, b) => (a.on === b.on ? a.d - b.d : a.on ? -1 : 1)).slice(0, RESULT_CAP);
    const total = r.total + marks.length;
    return { rows, total, more: Math.max(0, total - rows.length), offCount: r.offCount + marks.filter((c) => !c.on).length };
  }

  // A soft fade at the foot of the list while more rows wait below, so no row is cut off without a hint.
  function updateFade() {
    const el = $("results");
    el.classList.toggle("more-below", el.scrollHeight - el.scrollTop - el.clientHeight > 6);
  }
  $("results").addEventListener("scroll", updateFade, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(updateFade).observe($("results"));

  // ---- the filter tree --------------------------------------------------------------------
  // The row's picture: the registry's picture of the kind at 20 px, or a dot in its group's colour when the kind has none.
  const kindIcon = (kk) => icons().node(kk, 20);

  function toggleFold(key) {
    if (view.open.has(key)) view.open.delete(key); else view.open.add(key);
    changed({ rebuild: false });
    refreshLayers(true);
  }
  const chev = (key, label) => h("button", { type: "button", class: "chev-btn", "aria-expanded": view.open.has(key) ? "true" : "false", "aria-label": `${view.open.has(key) ? "Collapse" : "Expand"} ${label}`, onclick: () => toggleFold(key) }, h("i", { "aria-hidden": "true" }));

  // One switch for a set of kinds. Half on when some are off; a click on a half-on switch turns them all on.
  function groupSwitch(keys, label) {
    const st = switchState(keys, view.off);
    const cb = h("input", { type: "checkbox", class: "tsw", "aria-label": label, checked: st !== "off" });
    cb.indeterminate = st === "mixed";
    cb.addEventListener("change", () => { view.off = toggleKeys(keys, view.off); changed(); });
    return cb;
  }

  // #213: on a map with two or more running sietches, what the feed reports (live spice fields, ship crashes, roaming worms) carries no sietch yet,
  // so it is shown on none of them; the rows say so instead of "none right now".
  const FEED_LAYER_KINDS = ["field", "ship", "roam"];
  const feedLayers = () => (s.config?.kinds || []).some((k) => FEED_LAYER_KINDS.includes(k));
  const notes = () => feedNotes({ mapKey: mapKey(), feedStale: s.feedStale, feedTagged: s.feedTagged, logQuiet: s.logQuiet, untaggedHere: s.untaggedHere, multi: s.multi, resourcesHere: s.resourcesHere, feedLayers: feedLayers() });
  const fiefNote = () => (view.fiefNote && FIEF_MAPS.includes(mapKey()) ? view.fiefNote : ""); // #501
  const notPerSietch = () => notes().live === NOT_PER_SIETCH;
  const paused = (long = false) => pausedLive({ mapKey: mapKey(), connected: s.status.connected, upstream: s.upstreamLive, sources: s.sources, live: [...s.live.values()], switchedOff: switchedOff(s.config), kinds: s.config?.kinds, long }); // #517
  let pausedSaid = { words: "" }; // what this page last wrote into the screen reader's region
  const pausedHeard = new Set(); // what was said during the pause shown now
  let pausedSince = null; // when the pause shown now was first seen: by the service, else by this page
  let pausedTimer = null;
  // The paused words for now, said to a screen reader when they change. Words that are no longer true are taken out of its region, unless something else was written there since.
  function pausedNow() {
    let stopped = paused();
    if (!stopped.words) { pausedSince = null; pausedHeard.clear(); clearTimeout(pausedTimer); } else {
      // when the service first saw every source of the copy not ready; else when this page did
      const service = Math.max(...s.sources.map((x) => x.since ?? NaN));
      if (pausedSince?.map !== mapKey()) {
        pausedSince = { map: mapKey(), at: store.serverNow() };
        pausedHeard.clear();
        clearTimeout(pausedTimer);
        pausedSince.wait = null;
      }
      if (Number.isFinite(service)) pausedSince.at = Math.min(pausedSince.at, service);
      if (pausedSince.wait !== pausedSince.at) { // the wait is set, and set anew when the service's time arrives later
        pausedSince.wait = pausedSince.at;
        clearTimeout(pausedTimer);
        pausedTimer = setTimeout(() => refreshLayers(), Math.max(0, PAUSE_USUAL_MS - (store.serverNow() - pausedSince.at)) + 1000); // a quiet map sends nothing that would redraw
        pausedTimer.unref?.(); // under Node a waiting timer would hold the tests open
      }
      if (store.serverNow() - pausedSince.at >= PAUSE_USUAL_MS) stopped = paused(true);
    }
    const sr = $("chart-sr");
    const ours = sr && sr.textContent === pausedSaid.words;
    if (stopped.words && !pausedHeard.has(stopped.words)) { // said once: worms of the feed that come and go do not repeat it (#533)
      if (sr) sr.textContent = stopped.words;
      pausedHeard.add(stopped.words);
      pausedSaid = stopped;
    } else if (ours && pausedSaid.words && ((pausedSaid.worms && !stopped.worms) || (pausedSaid.storms && !stopped.storms))) {
      sr.textContent = ""; // what stands there is no longer true; taking it out says nothing
      pausedSaid = { words: "" };
    }
    return stopped;
  }
  // #208: the dynamics Prescience leaves out: the ones the deployment switched off, and the ones whose row this visitor switched off
  const dynamicsOff = () => new Set([...switchedOff(s.config), ...hiddenByRows(view.off)]);

  function kindRow(row, { emptyWords, color, live, stopped }) {
    const cb = h("input", { type: "checkbox", class: "tsw", checked: !row.switchedOff && !view.off.has(row.key), disabled: row.switchedOff === true, onchange: (e) => { if (e.target.checked) view.off.delete(row.key); else view.off.add(row.key); changed(); } });
    const empty = row.n === 0;
    const sp = live ? 0 : row.sp || 0;
    const halted = live && row.n === 0 && ((row.key === "live-worm" && stopped?.worms) || (row.key === "live-storm" && stopped?.storms)); // #517: not "0": they are not read just now
    const liveWords = live ? (row.key === "live-ship" && notPerSietch() ? { count: "not per sietch yet", title: NOT_PER_SIETCH } : halted ? { count: "paused", title: stopped.words } : liveCountText(row)) : null; // a live row: its count (the Ships row says crashed · falling · waiting, filters.js)
    const count = (live ? liveWords.count : shownText(row.v, row.n, emptyWords)) + (sp ? ` · ${sp} spent` : "");
    const title = (live ? liveWords.title : shownTitle(row.v, row.n, emptyWords)) + (sp ? `. ${spentText(row.n, sp)}; spent nodes are back in about 40 to 50 minutes` : "");
    // a live row's tooltip is its description and then what the server reports now (the Ships row: crashed, falling, waiting)
    const liveTip = live ? (row.title ? `${row.title}. ${liveWords.title}` : liveWords.title) : null;
    const label = h("label", { class: `sub${empty ? " empty" : ""}${row.switchedOff ? " disabled" : ""}`, title: row.tip ? `${row.tip} ${title}` : (liveTip ?? (row.title || title)) },
      kindIcon(row.key),
      h("span", { class: "name" }, row.label),
      // a count of several parts (the Ships row: "2 crashed · 1 falling · 1 waiting") wraps under itself rather than squeezing the name
      h("span", { class: `n${live && count.includes(" · ") ? " parts" : ""}`, title }, count),
      cb);
    label.addEventListener("pointerenter", () => { if (view.layers.hover) { view.hoverKind = row.key; app.invalidate(); } });
    label.addEventListener("pointerleave", () => { if (view.hoverKind) { view.hoverKind = null; app.invalidate(); } });
    return label;
  }

  function prefRow(key, text, title) {
    return h("label", { class: "sub pref", title }, h("span", { class: "name" }, text), h("input", { type: "checkbox", class: "tsw", checked: view.layers[key] !== false, onchange: (e) => { view.layers[key] = e.target.checked; changed({ rebuild: false }); } }));
  }

  // Pointing at a category's header highlights every marker of every kind it holds, the same way a single row highlights its kind.
  function overCategory(head, keys) {
    head.addEventListener("pointerenter", () => { if (view.layers.hover && keys.length) { view.hoverKind = new Set(keys); app.invalidate(); } });
    head.addEventListener("pointerleave", () => { if (view.hoverKind) { view.hoverKind = null; app.invalidate(); } });
  }
  function refreshLayers(force = false) {
    const stopped = pausedNow(); // first: also while another map is being read
    // #328: a map not read yet shows no half-built list. The space the last list took is kept, so nothing below jumps.
    if (s.ready === false) {
      tree = buildTree({});
      if (treeSig !== "loading") {
        const host = $("layers");
        if (host.offsetHeight) host.style.minHeight = `${host.offsetHeight}px`;
        host.replaceChildren(h("p", { class: "loading-note" }, "Loading this map's filters…"));
        $("fcount").textContent = "";
        treeSig = "loading";
      }
      return;
    }
    const areas = areasOf(s.config, mapKey(), s.mapDef?.bounds);
    icons().setAreas(areas ? rowCounts(areas).keys() : []); // #460: before a row is built
    if ($("layers").style) $("layers").style.minHeight = "";
    tree = buildTree({ items: s.items, pending: pendingKinds(), live: [...s.live.values()], off: view.off, mapKey: mapKey(), switchedOff: switchedOff(s.config), areas: areasOf(s.config, mapKey(), s.mapDef?.bounds), covered: s.covered, fiefNote: fiefNote() });
    view.allKinds = allKinds(tree); // what the page link may name (filters.js encodeFilters)
    if (view.pendingOnly && s.loadedStaticOnce) {
      view.off = offFromOnly(view.pendingOnly, view.allKinds); view.pendingOnly = null;
      saveRemembered(storage, mapKey(), { off: view.off, opts: view.layers }, view.open);
      tree = buildTree({ items: s.items, pending: pendingKinds(), live: [...s.live.values()], off: view.off, mapKey: mapKey(), switchedOff: switchedOff(s.config), areas: areasOf(s.config, mapKey(), s.mapDef?.bounds), covered: s.covered, fiefNote: fiefNote() });
      app.filtersChanged();
    }
    const sig = JSON.stringify([tree.groups.map((g) => [g.key, g.n, g.v, g.sp, g.note, g.rows.map((r) => [r.key, r.n, r.v, r.sp])]), tree.live.map((l) => l.rows.map((r) => [r.n, r.v, r.landed, r.falling, r.waiting])), [...view.off].sort(), [...view.open].sort(), view.layers.stormArea, s.resourcesOmitted, stopped.words, notes().live, notes().resources, notes().log]);
    if (!force && sig === treeSig) { refreshFcount(); return; }
    treeSig = sig;
    // the headers are rebuilt below and the old ones never get a pointerleave: drop any highlight left over from them
    if (view.hoverKind) { view.hoverKind = null; app.invalidate(); }
    const host = $("layers");
    // Keep the scroll place and the focused control across the rebuild.
    const body = [];

    // Live layers: Creatures and Weather, with a live count per row.
    const liveKeys = tree.live.flatMap((l) => l.rows.map((r) => r.key));
    const liveOpen = view.open.has("live");
    const liveGrp = h("div", { class: "grp" }, h("div", { class: "head" }, chev("live", "Live layers"), h("span", { class: "name" }, "Live layers"), h("span", { class: "livedot", "aria-hidden": "true" }), groupSwitch(liveKeys, "Live layers")));
    overCategory(liveGrp.querySelector(".head"), liveKeys);
    if (stopped.words) liveGrp.append(h("p", { class: "grp-note paused-note" }, stopped.words)); // #517: above the rows, so a phone shows it without scrolling
    if (liveOpen) {
      const items = h("div", { class: "items" });
      for (const layer of tree.live) {
        const keys = layer.rows.map((r) => r.key);
        const open = view.open.has(layer.key);
        const sub = h("div", { class: "lgroup" }, h("div", { class: "head sub-head" }, chev(layer.key, layer.label), h("span", { class: "name" }, layer.label), groupSwitch(keys, layer.label)));
        if (open) {
          const rows = h("div", { class: "items" }, layer.rows.map((r) => kindRow(r, { live: true, stopped })));
          if (layer.key === "weather" && !switchedOff(s.config).has("storms")) rows.append(prefRow("stormArea", "Show storm area", STORM_AREA_TIP));
          if (layer.key === "weather" && !switchedOff(s.config).has("storms")) rows.append(prefRow("lightning", "Storm lightning", "Now and then a short, faint purple flash inside a storm in the Thumper look: at most two flashes in a second for the whole map, however many storms are showing, in a small patch. Off until you switch it on, and never shown when your system asks for reduced motion."));
          sub.append(rows);
        }
        items.append(sub);
      }
      liveGrp.append(items);
    }
    if (switchedOff(s.config).has("fields")) liveGrp.append(h("p", { class: "grp-note" }, "Spice field states (bubbling, blooming) are switched off here.")); // #208: a live field has no row of its own
    if (notes().live) liveGrp.append(h("p", { class: "grp-note" }, notes().live)); // #213: a short line, never a notice over the map
    if (notes().log) liveGrp.append(h("p", { class: "grp-note" }, notes().log)); // #335
    if (!isChart()) body.push(liveGrp);

    // The category tree.
    for (const g of tree.groups) {
      const keys = g.rows.filter((r) => !r.option).map((r) => r.key); // an option box (Inactive fields) is not switched by its group's switch
      const open = view.open.has(g.key);
      const count = shownText(g.v, g.n, g.key === "resource" ? "none yet" : g.key === "fief" ? g.emptyWords : "none");
      const thinned = g.key === "resource" ? plantsThinnedText(s.resourcesOmitted) : ""; // the plant layer is thinned on purpose: said in the count's tooltip (issue 81)
      // a group of one kind is drawn flat: it wears that kind's picture when it has one, and the catch-all Other says which kind it is
      // (#207: the Polar Sink's Heat Sources read "Other" by a grey dot)
      const only = g.rows.length === 1 ? g.rows[0] : null;
      const mark = only && hasIcon(only.key) ? kindIcon(only.key) : h("span", { class: "dot", style: null });
      const name = only && g.key === "other" ? only.label : g.label;
      const head = h("div", { class: "head" }, g.rows.length > 1 ? chev(g.key, g.label) : h("span", { class: "chev-none" }), mark, h("span", { class: "name", title: name }, name), h("span", { class: "n", title: shownTitle(g.v, g.n, g.emptyWords) + (g.sp ? `. ${spentText(g.n, g.sp)}` : "") + (thinned ? `. ${thinned}` : "") }, count), groupSwitch(keys, name));
      const dot = head.querySelector(".dot");
      if (dot) dot.style.setProperty("--dot", g.color);
      overCategory(head, keys);
      if (dot && (g.key === "enemy" || g.key === "hazard")) dot.dataset.hostile = "1";
      const grp = h("div", { class: "grp" }, head);
      if (g.key === "resource" && notes().resources) grp.append(h("p", { class: "grp-note" }, notes().resources)); // #213
      if (open && g.rows.length > 1) grp.append(h("div", { class: "items" }, g.rows.map((r) => kindRow(r, { emptyWords: g.emptyWords, color: g.color }))));
      if (g.note && (open || g.rows.length === 1)) grp.append(h("p", { class: "grp-note" }, g.note)); // #431
      body.push(grp);
    }
    const scroller = host.closest("#filters");
    const top = scroller ? scroller.scrollTop : 0;
    host.replaceChildren(...body);
    if (scroller) scroller.scrollTop = top;
    refreshDisplay();
    refreshFcount();
  }

  function refreshFcount() {
    const keys = allKinds(tree);
    const n = keys.filter((k) => view.off.has(k)).length;
    const isDefault = keys.filter((k) => view.off.has(k)).length === DEFAULT_OFF.length && DEFAULT_OFF.every((k) => view.off.has(k));
    $("fcount").textContent = isDefault ? "Default view" : n ? `${n} off` : "All on";
    $("fcount").title = isDefault ? "Inactive spice fields are off to start with; the blooming ones are on" : "Press Show all to see every kind";
  }

  // ---- Map display ------------------------------------------------------------------------
  // An option row with its info button (#303). The row's words stay as the tooltip for a pointer; the "i" button shows the same words in a note under the row, for
  // touch and screen readers. The button sits inside the label but is a button, so pressing it never flips the switch. Returns [row, note].
  function infoRow(key, text, title, redraw, control, cls, extra) {
    const id = `info-${key}`;
    const open = infoOpen.has(id);
    const btn = h("button", { type: "button", class: "info", "aria-label": `About ${text}`, "aria-expanded": open ? "true" : "false", "aria-controls": id,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); if (infoOpen.has(id)) infoOpen.delete(id); else infoOpen.add(id); redraw(); } }, "i");
    return [h("label", { title, class: cls || false }, h("span", { class: "name" }, text, extra), btn, control), h("p", { class: "info-note", id, role: "note", hidden: !open }, title)];
  }
  function refreshDisplay() {
    const rows = [];
    const opt = (key, text, title) => infoRow(key, text, title, refreshDisplay, h("input", { type: "checkbox", class: "tsw", checked: view.layers[key] !== false, onchange: (e) => { view.layers[key] = e.target.checked; changed({ rebuild: false }); } }));
    rows.push(opt("picture", "Terrain picture", "The map's picture. Off draws the places on a plain chart."));
    if (def()?.grid) rows.push(opt("grid", "Sector grid", "The lettered sector grid of the Deep Desert."));
    if (def()?.overlays?.iceShelf) rows.push(opt("iceShelf", "Ice shelf", "The ice shelf picture over the polar map."));
    if (!isChart()) rows.push(opt("trails", "Trails", "The paths worms and storms have taken."), opt("rings", "Seismic rings", "The rings around a worm."));
    if (!isChart()) rows.push(opt("labels", "Labels", "Names of places beside their markers once you zoom in: landmarks and caves first, other places a little closer. Groups and resource nodes are not named. Off to start: a name always shows on hover or select."));
    rows.push(infoRow("counts", "Show counts", "A number on every group and place of the chart. Off, the count is in the hover card, the tap message and the screen-reader text, and the size of a picture says how rich it is.", refreshDisplay, h("input", { type: "checkbox", class: "tsw", checked: Boolean(view.layers.counts), onchange: (e) => { view.layers.counts = e.target.checked; changed({ rebuild: false }); app.invalidate(); } }), "pref"));
    rows.push(infoRow("hover", "Highlight on hover", "Pointing at a row in the list rings its markers on the map and dims the rest.", refreshDisplay, h("input", { type: "checkbox", class: "tsw", checked: Boolean(view.layers.hover), onchange: (e) => { view.layers.hover = e.target.checked; if (!e.target.checked) view.hoverKind = null; changed({ rebuild: false }); app.invalidate(); } }), "pref"));
    if (!isChart()) rows.push(infoRow("density", "Resource density", "Needs the resource feed (not published yet)", refreshDisplay, h("input", { type: "checkbox", class: "tsw", disabled: true, "aria-label": "Resource density (not available yet)" }), "disabled", h("span", { class: "sub-note" }, "arrives with the resource feed")));
    $("display").replaceChildren(...rows.flat());
  }

  // ---- Saved filters ---------------------------------------------------------------------------
  function refreshSets(forKey = mapKey()) {
    const data = loadSets(storage, forKey);
    const pick = h("select", { "aria-label": "Saved filters", onchange: (e) => { pickedSet = e.target.value; const set = data.list.find((x) => x.name === pickedSet); if (set) setState(stateOfSet(set)); else refreshSets(); } },
      h("option", { value: "" }, data.list.length ? "Saved filters" : "No saved filters yet"),
      ...data.list.map((x) => h("option", { value: x.name, selected: x.name === pickedSet }, x.name + (data.def === x.name ? " (default)" : ""))));
    const name = h("input", { type: "text", placeholder: "Name this filter", maxlength: "30", "aria-label": "Name for the filter", autocomplete: "off", spellcheck: "false" });
    const saveName = () => { const n = name.value.trim().slice(0, 30); if (!n) return; saveSets(storage, mapKey(), withSet(data, n, { off: view.off, opts: view.layers })); pickedSet = n; refreshSets(); };
    const nameRow = h("div", { class: "namerow", hidden: true }, name,
      h("button", { type: "button", class: "btn", onclick: saveName }, "Save"),
      h("button", { type: "button", class: "btn", onclick: () => { nameRow.hidden = true; } }, "Cancel"));
    const saveBtn = h("button", { type: "button", class: "btn", onclick: () => { nameRow.hidden = false; name.focus(); } }, "Save as…");
    // Enter saves, as the Save button does (not while a letter is still being composed); Escape closes the field as Cancel does and stays in the panel (#314).
    name.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); saveName(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); nameRow.hidden = true; saveBtn.focus(); }
    });
    const del = h("button", { type: "button", class: "btn", disabled: !pickedSet, title: pickedSet ? `Delete ${pickedSet}` : "Pick a saved filter first", onclick: () => { saveSets(storage, mapKey(), withoutSet(data, pickedSet)); pickedSet = ""; refreshSets(); } }, "Delete");
    const def = h("input", { type: "checkbox", class: "tsw", disabled: !pickedSet, checked: Boolean(pickedSet) && data.def === pickedSet, "aria-label": "Default for this map", onchange: (e) => { saveSets(storage, mapKey(), { list: data.list, def: e.target.checked ? pickedSet : null }); refreshSets(); } });
    // "Also use on..." (#302): copy the picked filter to other maps, by the map list the service sent.
    const others = (s.config?.maps || []).filter((m) => m.key !== forKey);
    const showCopy = Boolean(pickedSet) && copyOpen;
    const copyBtn = h("button", { type: "button", class: "btn", disabled: !pickedSet || !others.length, "aria-expanded": showCopy ? "true" : "false", "aria-controls": "copyrow",
      title: !others.length ? "There is no other map" : pickedSet ? "Copy this filter to other maps" : "Pick a saved filter first",
      onclick: () => { copyOpen = !copyOpen; copyMsg = ""; refreshSets(); } }, "Also use on…");
    const copyRow = h("div", { class: "copyrow", id: "copyrow", hidden: !showCopy },
      others.map((m) => h("label", {}, h("span", { class: "name" }, m.label || m.key),
        h("input", { type: "checkbox", class: "tsw", checked: copyChosen.has(m.key), onchange: (e) => { if (e.target.checked) copyChosen.add(m.key); else copyChosen.delete(m.key); } }))),
      h("button", { type: "button", class: "btn", onclick: () => {
        const keys = others.map((m) => m.key).filter((k) => copyChosen.has(k));
        if (!keys.length || !pickedSet) return;
        const done = copySetToMaps(storage, mapKey(), pickedSet, keys);
        copyMsg = done.length ? `Copied to ${others.filter((m) => done.includes(m.key)).map((m) => m.label || m.key).join(", ")}.` : "Nothing was copied.";
        copyChosen = new Set(); copyOpen = false; refreshSets();
      } }, "Copy"));
    $("sets").replaceChildren(h("div", { class: "setsrow" }, pick, saveBtn, del, copyBtn), nameRow, copyRow,
      h("p", { class: "note copymsg", role: "status" }, copyMsg),
      ...infoRow("setdef", "Default for this map", "This map opens with the picked filter. Pick a saved filter first.", refreshSets, def, "setsdef"),
      h("p", { class: "note" }, "Kept in this browser, for this map only."));
  }

  $("show-all").addEventListener("click", () => { view.off = showAll(view.off, tree); changed(); });
  $("hide-all").addEventListener("click", () => { view.off = hideAll(view.off, tree); changed(); });
  let syncing = false;
  function syncFolds() {
    syncing = true;
    for (const f of document.querySelectorAll("#filters details.fold")) f.open = view.open.has(f.dataset.fold);
    syncing = false;
  }
  for (const f of document.querySelectorAll("#filters details.fold")) {
    f.addEventListener("toggle", () => { if (syncing) return; if (f.open) view.open.add(f.dataset.fold); else view.open.delete(f.dataset.fold); changed({ rebuild: false }); });
  }

  // ---- dossier ---------------------------------------------------------------------------
  let dossierTimer = null;
  let redraw = null; // paints the open card again
  const refreshDossier = () => redraw?.();
  function nearby(item, x, y) {
    const R = 100000;
    const counts = new Map();
    const dest = [];
    for (const o of s.items) {
      if (o.uid === item.uid) continue;
      const d = Math.hypot(o.x - x, o.y - y);
      if (d <= R) counts.set(o.cat, (counts.get(o.cat) || 0) + 1);
      if (DESTINATIONS.has(o.cat) && o.cat !== item.cat) dest.push({ o, d });
      else if (o.cat === item.cat && DESTINATIONS.has(o.cat)) dest.push({ o, d });
    }
    dest.sort((a, b) => a.d - b.d);
    return { counts, dest: dest.slice(0, 4) };
  }

  // #449: the list was read again: an open card of a sub-fief shows what it says now
  let fiefShown = null;
  let mineShown = null;
  const refreshFief = (item) => { if (item !== fiefShown) showDossier(item); };
  // The picture of one of the player's marks, as the chart draws it: the plate of an own base, the tile of a shared one, the vehicle's diamond (map.css).
  const mineIcon = (shape, big = false) => (shape === "vehicle" ? h("span", { class: "mine-ico", "aria-hidden": "true" }) : icons().node(shape === "shared" ? SHARED_KIND : ownKind(Boolean(s.fiefItems?.length)), big ? 40 : 24));

  // ---- the signed-in player's places (#467): what each mark means, and how many are on the map shown ---------------------------
  function refreshMine() {
    followMine();
    const box = $("mine-key");
    if (!box) return; // a page of another site may not have the place for it
    const places = view.mine?.length && s.mapKey ? minePlaces(view.mine, s.mapKey, store.copyShown?.() ?? { partition: null, count: 1 }) : [];
    const rows = MINE_ORDER.map((words) => [words, places.filter((p) => p.kind === words)]).filter(([, list]) => list.length);
    box.hidden = !rows.length && !view.mineTruncated;
    box.replaceChildren(...rows.map(([words, list]) => h("p", { class: "mine-row" }, mineIcon(list[0].shape), h("span", {}, words), h("span", { class: "mine-count" }, String(list.length)))),
      ...(view.mineTruncated ? [h("p", { class: "mine-note" }, TRUNCATED_WORDS)] : []));
  }

  // An open card of a private place shows that place as the newest list has it: moved, or no longer the player's own in the same way.
  function followMine() {
    if (!mineShown || view.selectedUid !== mineShown.uid) return;
    const now = minePlaces(view.mine, s.mapKey, store.copyShown?.() ?? { partition: null, count: 1 }).find((p) => p.uid === mineShown.uid);
    if (!now || JSON.stringify(now) === JSON.stringify(mineShown)) return; // one that is gone is closed by the page
    const box = $("dossier");
    const buttons = () => [...box.querySelectorAll("button")];
    const held = buttons().indexOf(document.activeElement);
    mineShown = now;
    mineCard(now, box);
    if (held >= 0) buttons()[held]?.focus({ preventScroll: true }); // a keyboard visitor keeps their place over a poll
  }

  // Sign-out: nothing hidden keeps a private place, for a screen reader or anyone else to read.
  function forgetMine() {
    mineShown = null;
    if ($("dossier").hidden) $("dossier").replaceChildren();
    $("chart-sr").replaceChildren();
    const tip = $("tip");
    if (tip?.hidden) tip.replaceChildren();
  }

  function mineCard(item, box) {
    const render = () => {
      const dd = [h("dt", {}, "Where"), h("dd", {}, where(item, item.x, item.y))];
      if (!isChart()) dd.push(h("dt", {}, "Metres"), h("dd", {}, `${Math.round(item.x / 100)}, ${Math.round(item.y / 100)}`));
      if (view.origin && !isChart()) { const dx = item.x - view.origin.x; const dy = item.y - view.origin.y; dd.push(h("dt", {}, "From origin"), h("dd", {}, `${fmtDist(Math.hypot(dx, dy))} ${bearing(dx, dy)}`)); }
      box.replaceChildren(
        h("div", { class: "grab", "aria-hidden": "true" }, h("i")),
        h("header", {}, mineIcon(item.shape, true), h("div", {}, h("div", { class: "kind" }, item.kind), h("h3", { "aria-level": "2" }, item.title)), h("button", { type: "button", class: "close", "aria-label": "Close dossier", onclick: () => app.select(null) }, "×")),
        h("dl", {}, dd),
        h("div", { class: "actions" },
          h("button", { type: "button", class: "btn primary", onclick: () => app.flyTo(item.x, item.y, item) }, "Fly to"),
          !isChart() && h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => { app.setOrigin({ x: item.x, y: item.y, mine: true }); render(); } }, "Set origin")))); // no link and no world numbers: a private place
    };
    render();
    redraw = render;
    box.hidden = false;
    document.body.classList.add("sheet-dossier");
  }

  function showDossier(item) {
    fiefShown = item?.cat === "fief" ? item : null;
    mineShown = item?.mine ? item : null;
    signedInPictures?.look(); // the card before is gone
    const box = $("dossier");
    let showWorld = false;
    clearInterval(dossierTimer);
    redraw = null;
    if (!item) { box.hidden = true; document.body.classList.remove("sheet-dossier"); return; }
    if (item.mine) { mineCard(item, box); return; }
    const render = () => {
      const w = view.selectedWorld || { x: item.x, y: item.y };
      const x = w.x; const y = w.y;
      const info = CATEGORIES[item.cat];
      const dd = [];
      if (shownName(item)) dd.push(h("dt", {}, "Name"), h("dd", {}, shownName(item)));
      if (item.character) dd.push(h("dt", {}, "Character"), h("dd", {}, item.character)); // #475
      if (item.member) dd.push(h("dt", {}, "Member"), h("dd", {}, item.member)); // #449
      if (item.cat === "storm") {
        const sizeNote = stormSizeNote(mapKey(), item.h);
        if (sizeNote) dd.push(h("dt", {}, "Size"), h("dd", {}, sizeNote));
      }
      dd.push(h("dt", {}, "Where"), h("dd", {}, where(item, x, y)));
      if (!isChart()) dd.push(h("dt", {}, "Metres"), h("dd", {}, `${Math.round(x / 100)}, ${Math.round(y / 100)}`));
      if (view.origin && !isChart()) { const dx = x - view.origin.x; const dy = y - view.origin.y; dd.push(h("dt", {}, "From origin"), h("dd", {}, `${fmtDist(Math.hypot(dx, dy))} ${bearing(dx, dy)}`)); }
      if (item.confidence) dd.push(h("dt", {}, "Position"), h("dd", {}, positionWords(item.confidence)));
      if (item.cat === "aql" && item.step) dd.push(h("dt", {}, "Journey"), h("dd", {}, `Trial of Aql, step ${item.step}`));
      if (item.ul) dd.push(h("dt", {}, "Loot"), h("dd", {}, "Ultra rare")); // #431
      if (item.spent) dd.push(h("dt", {}, "State"), h("dd", {}, SPENT_WORDS));
      if (item.cat === "spice" || item.cat === "spice_active" || item.cat === "flour") {
        const left = s.nextCycleAt ? Date.parse(s.nextCycleAt) - store.serverNow() : null;
        dd.push(h("dt", {}, "Coriolis"), h("dd", {}, left && left > 0 ? `resets in ${clock(left)}` : "reset time unknown"));
      }
      if (item.cat === "field" || item.cat === "ship") {
        const left = item.e ? item.e - store.serverNow() : null;
        const phase = { pre: "Bubbling: about to erupt", bloom: "Erupted: harvestable", post: "Settled", falling: "Falling from the sky", waiting: "Waiting to crash", landed: "Crashed: loot is open" }[item.st] || item.st;
        dd.push(h("dt", {}, "State"), h("dd", {}, phase));
        if (item.cat === "ship" && item.st === "falling" && shareOf(item.p) !== null) dd.push(h("dt", {}, "Fall"), h("dd", {}, `${Math.round(item.p * 100)}% of the way down`)); // a share of the fall from the feed, never a time
        if (item.st === "pre") dd.push(h("dt", {}, "Erupts in"), h("dd", {}, bubbleAbout(left)));
        if (item.cat === "field" && item.st === "bloom" && item.f >= 0) dd.push(h("dt", {}, "Yield left"), h("dd", {}, `${Math.round(item.f * 100)}%`));
        if (item.cat === "field" && item.st === "bloom" && bloomTimeLeft(item.e, store.serverNow())) dd.push(h("dt", {}, "Time left"), h("dd", {}, bloomTimeLeft(item.e, store.serverNow()))); // only when the feed sent an end (#180): none today, so no row
      }
      if (item.cat === "worm" && roamWords(item.st)) dd.push(h("dt", {}, "Movement"), h("dd", {}, roamWords(item.st)));
      if (item.cat === "breach") {
        dd.push(h("dt", {}, "State"), h("dd", {}, breachLabel(item.st)));
        if (item.e) dd.push(h("dt", {}, "Reported"), h("dd", {}, ago(store.serverNow() - item.e) === "now" ? "just now" : `${ago(store.serverNow() - item.e)} ago`));
      }
      const live = item.live;
      const nb = live || isChart() ? null : nearby(item, x, y);
      const kids = [
        h("div", { class: "grab", "aria-hidden": "true" }, h("i")),
        h("header", {}, iconEl(item, true), h("div", {}, h("div", { class: "kind" }, item.kindLabel || info.label), h("h3", { "aria-level": "2" }, item.title)), h("button", { type: "button", class: "close", "aria-label": "Close dossier", onclick: () => app.select(null) }, "×")),
        ...[fiefPicture(item, "dossier-pic")].filter(Boolean),
        h("dl", {}, dd),
        // One main action, the rest quieter, and the raw world numbers behind a link: players think in sectors and metres.
        h("div", { class: "actions" },
          h("button", { type: "button", class: "btn primary", onclick: () => app.flyTo(x, y, item) }, "Fly to"),
          h("div", { class: "row" },
            live && item.cat !== "breach" && h("button", { type: "button", class: "btn", "aria-pressed": view.followUid === item.uid ? "true" : "false", onclick: () => { app.follow(view.followUid === item.uid ? null : item); render(); } }, view.followUid === item.uid ? "Following" : "Follow"),
            !isChart() && h("button", { type: "button", class: "btn", onclick: () => { app.setOrigin({ x, y }); render(); } }, "Set origin"),
            !view.host && h("button", { type: "button", class: "btn", onclick: () => app.copyLink() }, "Copy link")), // #445: a framed page with a host keeps no link
          !isChart() && h("button", { type: "button", class: "link", "aria-expanded": showWorld ? "true" : "false", onclick: () => { showWorld = !showWorld; render(); } }, showWorld ? "Hide world coordinates" : "Show world coordinates"),
          showWorld && h("div", { class: "raw" }, h("span", {}, `World ${Math.round(x)}, ${Math.round(y)}`), h("button", { type: "button", class: "btn", onclick: () => app.copy(`${Math.round(x)}, ${Math.round(y)}`, "Coordinates copied") }, "Copy")))
      ];
      if (item.cat === "storm" || item.cat === "coriolis") kids.push(h("p", { class: "note" }, stormExtentNote(mapKey())));
      if (item.cat === "worm") kids.push(h("p", { class: "note" }, "The ring is a visual aid for where the ground carries its passing, not a game-reported danger radius."));
      if (item.cat === "breach") kids.push(h("p", { class: "note" }, "Drawn at the exact point the game reported, as it happened. A breach is shown for about a minute and a half."));
      if (nb) {
        const parts = [...nb.counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => countWords(c, n));
        kids.push(h("h4", { "aria-level": "3" }, "Within 1 km"), h("p", { class: "note" }, parts.length ? parts.join(" · ") : "Nothing recorded nearby."));
        if (nb.dest.length) kids.push(h("h4", { "aria-level": "3" }, "Nearest destinations"), h("ul", {}, nb.dest.map(({ o, d }) => h("li", {}, h("button", { type: "button", onclick: () => app.selectItem(o, { fly: true }) }, h("span", {}, o.title), h("span", { class: "muted" }, `${fmtDist(d)} ${bearing(o.x - x, o.y - y)}`))))));
      }
      box.replaceChildren(...kids);
    };
    render();
    redraw = render;
    box.hidden = false;
    document.body.classList.add("sheet-dossier");
    if (item.live) dossierTimer = setInterval(render, 700);
  }

  // ---- the Prescience card: what is coming, and when --------------------------------------------------------------------------
  // Always there (fixed height, the list scrolls inside it); "Nothing is coming." when there is no row; at most eight rows, soonest first; a row with a place takes the map there.
  const PRESC_ICON = { coriolis: "live-storm", storm: "live-storm", spice: "spice-live", ship: "live-ship" };
  let prescSig = "";
  // The Alerts strip: one button over the map, hidden unless a field has a time. Rewritten only when its words or place change; a press takes the map to the field.
  let alertSig = "";
  let alertAt = null;
  function paintAlert(a) {
    const box = $("alerts");
    if (!box) return;
    const sig = a ? `${a.text}|${a.x}|${a.y}` : "";
    if (sig === alertSig) return;
    alertSig = sig;
    alertAt = a ? { x: a.x, y: a.y } : null;
    if (!a) { box.hidden = true; return; }
    const ico = $("alert-ico");
    if (!ico.firstChild) ico.append(icons().node("spice-live", 20));
    $("alert-text").textContent = a.text;
    $("alert-go").title = a.label;
    box.hidden = false;
  }
  $("alert-go")?.addEventListener("click", () => { if (alertAt) app.flyTo(alertAt.x, alertAt.y, null, { zoomBoost: 4 }); });
  function refreshPrescience() {
    if (s.ready === false) { // #328
      if (prescSig !== "loading") {
        paintAlert(null);
        $("presc-list").replaceChildren(); $("presc-list").hidden = true; $("presc-more").hidden = true;
        $("presc-empty").textContent = "Loading…"; $("presc-empty").hidden = false;
        prescSig = "loading";
      }
      return;
    }
    if (isChart()) {
      if (prescSig !== "chart") {
        paintAlert(null);
        $("presc-list").replaceChildren(); $("presc-list").hidden = true; $("presc-more").hidden = true;
        $("presc-empty").textContent = "The Overmap has fixed places only."; $("presc-empty").hidden = false;
        prescSig = "chart";
      }
      return;
    }
    $("presc-empty").textContent = "Nothing is coming.";
    const rows = prescienceRows({ nextCycleAt: s.nextCycleAt, items: [...s.live.values()], now: store.serverNow(), coriolis: mapKey() !== "PolarCap", mapKey: mapKey(), connected: s.status.connected, stormSpawnAt: s.stormSpawn, feedLive: s.feedLive, off: dynamicsOff(), rowsOff: view.off });
    const { shown, more } = prescienceView(rows);
    paintAlert(fieldAlert(rows, (x, y) => (def()?.grid ? sectorForWorldPoint(x, y) : null))); // the Alerts strip: the soonest field with a time, from the same rows (#175)
    // the text of each row changes only about once a minute: the DOM is rewritten only when it does
    const sig = shown.map((r) => `${r.key}|${r.text ?? leftText(r.left)}`).join("\n") + `\n${more}`;
    if (sig === prescSig) return;
    const list = $("presc-list");
    const focusKey = list.contains(document.activeElement) ? document.activeElement.closest("li")?.dataset.key : null;
    list.replaceChildren(...shown.map((row) => {
      const place = row.x !== undefined ? whereShort(null, row.x, row.y) : "";
      const cells = [icons().node(PRESC_ICON[row.kind], 20), h("span", { class: "pname" }, row.name), h("span", { class: "pplace" }, place), h("span", { class: "pleft" }, row.text ?? leftText(row.left))];
      if (row.x === undefined) return h("li", { title: row.title, "data-key": row.key }, ...cells);
      const go = h("button", { type: "button", class: "presc-go", title: row.title }, ...cells);
      go.addEventListener("click", () => app.flyTo(row.x, row.y, null, { zoomBoost: 4 }));
      return h("li", { class: "go", "data-key": row.key }, go);
    }));
    if (focusKey) list.querySelector(`li[data-key="${CSS.escape(focusKey)}"] button`)?.focus();
    list.hidden = shown.length === 0;
    $("presc-empty").hidden = shown.length > 0;
    const moreEl = $("presc-more");
    moreEl.textContent = more;
    moreEl.hidden = more === "";
    prescSig = sig; // after the rows are built: a failure above leaves the card to be rebuilt on the next beat
  }

  function refreshStatus() {
    const st = s.status;
    const el = $("status");
    el.classList.toggle("live", Boolean(st.connected));
    // the unit is a span of its own: the narrowest phones hide it from the eye, not from a screen reader
    if (st.connected) el.replaceChildren(h("span", null, `Live · ${st.objects}`, h("span", { class: "unit" }, st.objects === 1 ? " object" : " objects")));
    else el.textContent = st.reason === "chart" ? "Fixed places only" : st.reason === "connecting" || st.reason === "reconnecting" ? "Connecting…" : "Live feed paused · known places only";
    el.title = st.connected ? `${st.objects} live objects on the map (worms, storms, events). Positions are read from the running game servers.` : st.reason === "chart" ? "This map has the game's fixed places and nothing live." : "Fixed places are still shown from the last record.";
  }


  function refreshAll() { refreshResults(); refreshLayers(); refreshPrescience(); refreshStatus(); refreshMine(); }

  return { updateFade, mineIcon, refreshMine, forgetMine, refreshAll, refreshResults, refreshLayers, refreshPrescience, refreshStatus, showDossier, refreshDossier, refreshFief, openMap, resultButtons: () => [...document.querySelectorAll(`#results button[${GO}]`)] };
}

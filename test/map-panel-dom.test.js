// The filter panel and the Prescience card built by the real panels.js in a small fake DOM (kynes#207): what a visitor sees in the
// Ships row, in a group of one kind (the Polar Sink's Heat Sources), and in the Prescience card's ship rows. These replace tests that
// only read the source text; each fails if the page draws the old thing (a grey dot, "Other", a squeezed count, another picture).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { classifyLive, classifyStatic } from "../src/map/web/js/names.js";
import { LIVE_LAYERS } from "../src/map/web/js/kinds.js";
import { iconFile } from "../src/map/web/js/icons.js";
import { buildTree } from "../src/map/web/js/filters.js";

// ---- a fake DOM: enough of the page for panels.js and the icon painter -----------------------------------------------------------
class Text { constructor(t) { this.nodeType = 3; this.textContent = String(t); this.parent = null; } }
class El {
  constructor(tag) {
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.className = ""; this.attrs = {}; this.kids = []; this.parent = null;
    this.dataset = {}; this.hidden = false; this.scrollTop = 0; this.scrollHeight = 0; this.clientHeight = 0; this.listeners = {};
    const props = {};
    this.style = { setProperty: (k, v) => { props[k] = v; }, getPropertyValue: (k) => props[k] };
    this.classList = {
      add: (...c) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); c.forEach((x) => s.add(x)); this.className = [...s].join(" "); },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(" "); },
      toggle: (c, on) => { const has = this.classList.contains(c); const want = on === undefined ? !has : Boolean(on); if (want && !has) this.classList.add(c); if (!want && has) this.classList.remove(c); return want; },
      contains: (c) => this.className.split(/\s+/).includes(c)
    };
    this.width = 0; this.height = 0;
  }
  get id() { return this.attrs.id || ""; }
  get firstChild() { return this.kids[0] || null; }
  get children() { return this.kids.filter((k) => k.nodeType === 1); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  get title() { return this.attrs.title ?? ""; }
  set title(v) { this.attrs.title = String(v); }
  addEventListener(n, f) { (this.listeners[n] ||= []).push(f); }
  removeEventListener() {}
  append(...ks) { for (const k of ks) { const n = typeof k === "string" ? new Text(k) : k; n.parent = this; this.kids.push(n); } }
  replaceChildren(...ks) { this.kids = []; this.append(...ks); }
  contains(n) { for (let p = n; p; p = p.parent) if (p === this) return true; return false; }
  get textContent() { return this.kids.map((k) => k.textContent).join(""); }
  set textContent(t) { this.kids = [new Text(t)]; }
  getContext() { return new Proxy({}, { get: (_, n) => (n === "createLinearGradient" ? () => ({ addColorStop() {} }) : n === "measureText" ? (s) => ({ width: String(s).length * 7 }) : n === "getImageData" || n === "createImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) }) : () => {}), set: () => true }); }
  matches(sel) { return sel.trim().split(/\s+/).length === 1 && matchOne(this, sel.trim()); }
  closest(sel) { for (let p = this; p && p.nodeType === 1; p = p.parent) if (matchOne(p, sel)) return p; return null; }
  querySelectorAll(sel) { return queryAll(this, sel); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() {}
}
// one compound selector: tag, #id, .class, [attr] or [attr="value"]
function matchOne(el, sel) {
  const m = sel.match(/^([a-z0-9]*)((?:[#.][\w-]+|\[[^\]]+\])*)$/i);
  if (!m) throw new Error(`fake DOM: selector ${sel}`);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const part of m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || []) {
    if (part[0] === "#" && el.id !== part.slice(1)) return false;
    if (part[0] === "." && !el.classList.contains(part.slice(1))) return false;
    if (part[0] === "[") {
      const [, k, v] = part.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
      const got = el.getAttribute(k) ?? (k.startsWith("data-") ? el.dataset[k.slice(5)] : null);
      if (got === null || got === undefined || (v !== undefined && got !== v)) return false;
    }
  }
  return true;
}
function descendants(root) { const out = []; const walk = (n) => { for (const k of n.kids || []) if (k.nodeType === 1) { out.push(k); walk(k); } }; walk(root); return out; }
function queryAll(root, sel) {
  return sel.split(",").flatMap((one) => {
    const parts = one.trim().split(/\s+/);
    return descendants(root).filter((el) => {
      if (!matchOne(el, parts[parts.length - 1])) return false;
      let p = el.parent;
      for (let i = parts.length - 2; i >= 0; i -= 1) { while (p && !(p.nodeType === 1 && matchOne(p, parts[i]))) p = p.parent; if (!p) return false; p = p.parent; }
      return true;
    });
  });
}
const IDS = ["results", "search-note", "search-note-text", "layers", "fcount", "display", "sets", "show-all", "hide-all", "dossier", "presc-list", "presc-empty", "presc-more", "status", "alerts", "alert-ico", "alert-text", "alert-go", "chart-sr", "mine-key"];
function fakePage() {
  const body = new El("body");
  const filters = new El("div"); filters.setAttribute("id", "filters"); body.append(filters);
  for (const id of IDS) { const el = new El(id === "presc-list" ? "ul" : "div"); el.setAttribute("id", id); (id === "layers" ? filters : body).append(el); }
  globalThis.document = {
    body, activeElement: null,
    createElement: (t) => new El(t), createTextNode: (t) => new Text(t),
    getElementById: (id) => [body, ...descendants(body)].find((e) => e.id === id) || null,
    querySelectorAll: (sel) => queryAll(body, sel)
  };
  globalThis.Image = class { set src(_) {} }; // never loads: the painter keeps its element and paints later
  globalThis.CSS = { escape: (s) => String(s) };
}
fakePage();
const { createPanels } = await import("../src/map/web/js/panels.js");
const { minePlaces } = await import("../src/map/web/js/mine.js");

const BOUNDS = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 };
const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "The Deep Desert" }, { key: "PolarCap", label: "Polar Sink" }];
function mount({ mapKey = "HaggaBasin", items = [], live = [], maps = MAPS, host = null, picked = [], sources = [] } = {}) {
  fakePage();
  const s = { config: { maps }, items, covered: new Map(), live: new Map(live.map((o) => [o.uid || o.id, o])), mapKey, mapDef: { key: mapKey, label: mapKey, bounds: BOUNDS }, status: { connected: true, objects: live.length }, nextCycleAt: null, resourcesOmitted: 0, loadedStaticOnce: true, feedLive: true, sources, upstreamLive: true };
  const view = { host, off: new Set(), open: new Set(["live", "creatures", "weather", "ships", "spice"]), layers: {}, tokens: [], hoverKind: null, pendingOnly: null };
  const store = { s, livePos: (o) => [o.x, o.y], serverNow: () => 1_000_000 };
  const app = { store, view, cam: { cx: 0, cy: 0 }, filtersChanged() {}, invalidate() {}, selectItem: (item, opts) => picked.push([item, opts]), flyTo() {}, select() {} };
  const panels = createPanels(app);
  panels.refreshLayers(true);
  panels.refreshPrescience();
  return { panels, s, view, store, $: (id) => document.getElementById(id) };
}
const ship = (st, i) => Object.assign(classifyLive({ i: `f:ship:${i}`, k: "ship", c: "smallshipwreck", x: 1000 * i, y: 2000, z: 0 }), { st, x: 1000 * i, y: 2000 });
const place = (type, subtype, i) => classifyStatic({ id: `${subtype}-${i}`, type, subtype, name: subtype, x: 100 * i, y: 200, z: 0 });
const rowLabel = (layers, key) => layers.querySelectorAll("label.sub").find((l) => l.querySelector(`canvas.ico[data-icon="${key}"]`) || l.querySelector(`.ico[data-dot="${key}"]`));
const groupHead = (layers, name) => layers.querySelectorAll(".grp .head").find((h) => h.querySelector(".name")?.textContent === name);

test("Ships row: its count reads crashed · falling · waiting, is marked to wrap, and its label's tooltip is the row's words then the counts", () => {
  const { $ } = mount({ live: [ship("landed", 1), ship("landed", 2), ship("falling", 3), ship("waiting", 4)] });
  const label = rowLabel($("layers"), "live-ship");
  assert.ok(label, "the Fallen ship row is drawn with the ship picture");
  const n = label.querySelector("span.n");
  assert.equal(n.textContent, "2 crashed · 1 falling · 1 waiting");
  assert.ok(n.classList.contains("parts"), "a count of several parts is marked so it wraps under itself (map.css .n.parts)");
  const words = LIVE_LAYERS.find((l) => l.key === "ships").rows[0].title;
  assert.ok(label.title.startsWith(`${words}. `), label.title);
  assert.match(label.title, /2 crashed and 1 falling, 1 waiting to crash/);
  // map.css lets a marked count wrap within 55% of the row (the layout check measures it in a browser)
  assert.match(readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8"), /\.layers \.sub \.n\.parts \{[^}]*white-space: normal[^}]*max-width: 55%/);
  // a one-number live row is not marked
  const worms = rowLabel($("layers"), "live-worm").querySelector("span.n");
  assert.equal(worms.classList.contains("parts"), false);
});

test("Ships row: listed with no ship, reading none right now, with no part marker", () => {
  const { $ } = mount({ mapKey: "DeepDesert" });
  const n = rowLabel($("layers"), "live-ship").querySelector("span.n");
  assert.equal(n.textContent, "none right now");
  assert.equal(n.classList.contains("parts"), false);
});

test("the Polar Sink's panel draws no Ships row and no Sandworms row (#412)", () => {
  const { $ } = mount({ mapKey: "PolarCap" });
  assert.equal(rowLabel($("layers"), "live-ship"), undefined);
  assert.equal(rowLabel($("layers"), "live-worm"), undefined);
  assert.ok(rowLabel($("layers"), "live-storm"), "the blizzard row stays");
});

test("a group of one kind wears that kind's picture, not the group dot, and Other names its kind (the Polar Sink's Heat Sources)", () => {
  const items = [1, 2, 3].map((i) => place("poi", "HeatSource", i));
  assert.equal(items[0].kk, "other-heatsource");
  const { $ } = mount({ mapKey: "PolarCap", items });
  const head = groupHead($("layers"), "Heat Source");
  assert.ok(head, "the group reads Heat Source, not Other");
  assert.equal(groupHead($("layers"), "Other"), undefined);
  const pic = head.querySelector("canvas.ico");
  assert.ok(pic, "the head wears a picture");
  assert.equal(pic.dataset.icon, "other-heatsource");
  assert.equal(iconFile(pic.dataset.icon), "hazard_fire.png");
  assert.equal(head.querySelector(".dot"), null, "no grey dot");
  assert.equal(head.querySelector("input.tsw").getAttribute("aria-label"), "Heat Source");
});

test("a group of one kind with no picture keeps its group dot (Other still names the kind)", () => {
  const items = [1, 2].map((i) => place("poi", "SomethingFromAFutureUpdate", i));
  const { $ } = mount({ mapKey: "PolarCap", items });
  const name = buildTree({ items, mapKey: "PolarCap" }).groups.find((g) => g.key === "other").rows[0].label;
  const head = groupHead($("layers"), name);
  assert.ok(head, `the group is listed by its kind's name (${name})`);
  assert.notEqual(name, "Other");
  const dot = head.querySelector(".dot");
  assert.ok(dot, "a dot in the group's colour");
  assert.equal(dot.style.getPropertyValue("--dot"), "#9aa4b2");
  assert.equal(head.querySelector("canvas.ico"), null);
});

test("Prescience: the ship rows wear the live-ship picture, the one the map draws (smallshipwreck.png)", () => {
  const { $ } = mount({ live: [ship("falling", 1), ship("waiting", 2), ship("landed", 3)] });
  const rows = $("presc-list").querySelectorAll("li");
  const shipRows = rows.filter((li) => /Ship /.test(li.textContent));
  assert.equal(shipRows.length, 3, rows.map((r) => r.textContent).join(" | "));
  for (const li of shipRows) {
    const pic = li.querySelector("canvas.ico");
    assert.ok(pic, li.textContent);
    assert.equal(pic.dataset.icon, "live-ship");
  }
  assert.equal(iconFile("live-ship"), "smallshipwreck.png");
  assert.ok(shipRows.some((li) => /Ship waiting to crash/.test(li.textContent)));
});

test("a map whose server has just restarted: Live layers says worms and sandstorms are paused, and so do their two rows (#517)", () => {
  const { $, panels, s } = mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0 }] });
  const note = $("layers").querySelectorAll(".grp-note").find((p) => /paused/.test(p.textContent));
  assert.ok(note, "the note is under Live layers");
  assert.match(note.textContent, /^Live worms and sandstorms are paused, .* within 30 minutes\.$/);
  for (const key of ["live-worm", "live-storm"]) {
    const row = rowLabel($("layers"), key);
    assert.equal(row.querySelector("span.n").textContent, "paused", key);
    assert.match(row.title, /are paused/, key);
  }
  s.sources = [{ partition: 2, ready: true, n: 0 }]; // it goes away by itself
  panels.refreshLayers();
  assert.equal($("layers").querySelectorAll(".grp-note").some((p) => /paused/.test(p.textContent)), false);
  assert.equal(rowLabel($("layers"), "live-worm").querySelector("span.n").textContent, "0");
});

// ---- saved filters and info buttons (#302, #303, #304) ---------------------------------------------------------------------------------
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const fire = (el, type, extra = {}) => { for (const f of el.listeners[type] || []) f({ target: el, preventDefault() {}, stopPropagation() {}, ...extra }); };
const buttons = (root) => root.querySelectorAll("button");
const buttonNamed = (root, text) => buttons(root).find((b) => b.textContent === text);
const withStorage = (store, fn) => { globalThis.window = { localStorage: store }; try { return fn(); } finally { delete globalThis.window; } };
const seedSet = (store, mapKey, name, off) => store.setItem(`kynes.sets.v1.${mapKey}`, JSON.stringify({ list: [{ name, off, opts: { grid: false } }], def: null }));

test("#304: the Saved filters area is drawn when a map opens: the list, Save as, Delete and the default switch", () => {
  withStorage(memory(), () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    const sets = $("sets");
    assert.ok(sets.querySelector("select"), "the list of saved filters");
    assert.equal(sets.querySelector("select").children[0].textContent, "No saved filters yet");
    assert.ok(buttonNamed(sets, "Save as…"), "Save as");
    const del = buttonNamed(sets, "Delete");
    assert.ok(del && del.getAttribute("disabled") !== null, "Delete waits for a pick");
    assert.ok(sets.querySelectorAll("input").find((i) => i.getAttribute("aria-label") === "Default for this map"), "the default switch");
  });
});

test("#304: a saved filter of a map is in the list when that map opens, and not on another map", () => {
  const store = memory();
  seedSet(store, "HaggaBasin", "Mine", ["res-basalt"]);
  withStorage(store, () => {
    // as the page does it: panels.openMap runs before the store knows the new map (s.mapKey is still the old one)
    const { panels, $ } = mount({ mapKey: "DeepDesert" });
    panels.openMap("HaggaBasin", null);
    assert.deepEqual($("sets").querySelector("select").children.map((o) => o.textContent), ["Saved filters", "Mine"], "the opening map's filters, not the previous map's");
    panels.openMap("DeepDesert", null);
    assert.deepEqual($("sets").querySelector("select").children.map((o) => o.textContent), ["No saved filters yet"]);
  });
});

const nameField = (sets) => sets.querySelectorAll("input").find((i) => i.getAttribute("aria-label") === "Name for the filter");
const key = (k, extra = {}) => { const calls = { prevented: 0, stopped: 0 }; return { calls, ev: { key: k, preventDefault() { calls.prevented += 1; }, stopPropagation() { calls.stopped += 1; }, ...extra } }; };

test("#314: Enter in the name field saves the filter exactly as the Save button does (trimmed to 30 letters), and the new one is the picked one", () => {
  const store = memory();
  withStorage(store, () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    fire(buttonNamed($("sets"), "Save as…"), "click");
    const field = nameField($("sets"));
    field.value = `  ${"N".repeat(40)}  `;
    const { calls, ev } = key("Enter");
    fire(field, "keydown", ev);
    const saved = JSON.parse(store.getItem("kynes.sets.v1.HaggaBasin"));
    assert.deepEqual(saved.list.map((x) => x.name), ["N".repeat(30)], "saved, trimmed to 30");
    assert.equal(calls.prevented, 1, "Enter does not also submit anything else");
    assert.deepEqual($("sets").querySelector("select").children.map((o) => o.textContent), ["Saved filters", "N".repeat(30)]);
  });
});

test("#314: Enter in an empty name field saves nothing, as an empty Save does; other keys, and Enter while a letter is still being composed, do nothing", () => {
  const store = memory();
  withStorage(store, () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    fire(buttonNamed($("sets"), "Save as…"), "click");
    const field = nameField($("sets"));
    field.value = "   ";
    fire(field, "keydown", key("Enter").ev);
    assert.equal(store.getItem("kynes.sets.v1.HaggaBasin"), null, "an empty name saves nothing");
    field.value = "Mine";
    fire(field, "keydown", key("a").ev);
    fire(field, "keydown", key("Enter", { isComposing: true }).ev);
    assert.equal(store.getItem("kynes.sets.v1.HaggaBasin"), null, "not a save yet");
    fire(buttonNamed($("sets"), "Save"), "click");
    assert.deepEqual(JSON.parse(store.getItem("kynes.sets.v1.HaggaBasin")).list.map((x) => x.name), ["Mine"], "the Save button still works");
  });
});

test("#314: Escape in the name field closes it without saving, as Cancel does, and stays in the panel", () => {
  const store = memory();
  withStorage(store, () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    fire(buttonNamed($("sets"), "Save as…"), "click");
    const row = $("sets").querySelector(".namerow");
    assert.equal(row.hidden, false, "open");
    const field = nameField($("sets"));
    field.value = "Mine";
    const { calls, ev } = key("Escape");
    fire(field, "keydown", ev);
    assert.equal(row.hidden, true, "closed");
    assert.equal(store.getItem("kynes.sets.v1.HaggaBasin"), null, "nothing saved");
    assert.equal(calls.stopped, 1, "the page's own Escape does not also run");
  });
});

test("#314: the changelog says it, and that an embed needs the new pin", () => {
  const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split("\n## [0.4.2]")[0];
  assert.match(log, /#314\b/);
  assert.match(log, /new pin/);
});

test("#302: Also use on...: waits for a picked filter, lists the other maps, copies to the chosen ones and says where", () => {
  const store = memory();
  seedSet(store, "HaggaBasin", "Mine", ["res-basalt"]);
  withStorage(store, () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    const first = buttonNamed($("sets"), "Also use on…");
    assert.ok(first, "the button is there");
    assert.ok(first.getAttribute("disabled") !== null, "disabled until a filter is picked");
    const sel = $("sets").querySelector("select");
    fire(sel, "change", { target: { value: "Mine" } });
    const btn = buttonNamed($("sets"), "Also use on…");
    assert.equal(btn.getAttribute("disabled"), null, "enabled once one is picked");
    assert.equal(btn.getAttribute("aria-expanded"), "false");
    fire(btn, "click");
    const row = $("sets").querySelector(".copyrow");
    assert.ok(row && row.getAttribute("hidden") === null, "the map list opens");
    const names = row.querySelectorAll("label").map((l) => l.querySelector("span.name").textContent);
    assert.deepEqual(names, ["The Deep Desert", "Polar Sink"], "the other maps by their labels, never the open one");
    const boxes = row.querySelectorAll('input[type="checkbox"]');
    assert.equal(boxes.length, 2);
    // nothing chosen: Copy does nothing
    fire(buttonNamed(row, "Copy"), "click");
    assert.equal(store.getItem("kynes.sets.v1.DeepDesert"), null);
    boxes[0].checked = true; fire(boxes[0], "change");
    fire(buttonNamed($("sets").querySelector(".copyrow"), "Copy"), "click");
    const dd = JSON.parse(store.getItem("kynes.sets.v1.DeepDesert"));
    assert.deepEqual(dd.list.map((x) => x.name), ["Mine"]);
    assert.deepEqual(dd.list[0].off, ["res-basalt"]);
    assert.equal(store.getItem("kynes.sets.v1.PolarCap"), null, "an unchosen map is not written");
    assert.match($("sets").querySelector(".copymsg").textContent, /^Copied to The Deep Desert\.$/);
    assert.equal($("sets").querySelector(".copymsg").getAttribute("role"), "status");
  });
});

const infoRows = ($) => $("display").querySelectorAll("label").filter((l) => l.querySelector("button.info"));
test("#303: every option row has an info button that opens the row's words under it, without flipping the switch", () => {
  withStorage(memory(), () => {
    const { panels, $ } = mount({ mapKey: "PolarCap" });
    panels.openMap("PolarCap", null);
    const labels = $("display").querySelectorAll("label");
    assert.ok(labels.length >= 7, "the option rows are drawn");
    assert.equal(infoRows($).length, labels.length, "each option row has the button");
    for (const label of infoRows($)) {
      const name = label.querySelector("span.name").kids[0].textContent; // the row's name, without a quiet line under it
      const btn = label.querySelector("button.info");
      assert.equal(btn.getAttribute("type"), "button");
      assert.equal(btn.getAttribute("aria-label"), `About ${name}`);
      assert.equal(btn.getAttribute("aria-expanded"), "false");
      const note = document.getElementById(btn.getAttribute("aria-controls"));
      assert.ok(note, `${name}: the note the button controls exists`);
      assert.ok(note.getAttribute("hidden") !== null, `${name}: closed to start`);
      assert.equal(note.textContent, label.title, `${name}: the note says what the tooltip says`);
      assert.ok(note.textContent.length > 10);
    }
    const label = infoRows($)[0];
    const box = label.querySelector('input[type="checkbox"]');
    const was = label.querySelector('input[type="checkbox"]').getAttribute("checked");
    fire(label.querySelector("button.info"), "click");
    const after = infoRows($)[0];
    const btn = after.querySelector("button.info");
    assert.equal(btn.getAttribute("aria-expanded"), "true");
    assert.equal(document.getElementById(btn.getAttribute("aria-controls")).getAttribute("hidden"), null, "the note is showing");
    assert.equal(after.querySelector('input[type="checkbox"]').getAttribute("checked"), was, "the switch did not move");
    assert.ok(box, "row has its switch");
    panels.refreshLayers(true);
    assert.equal(infoRows($)[0].querySelector("button.info").getAttribute("aria-expanded"), "true", "the open note survives the panel refreshing");
    fire(infoRows($)[0].querySelector("button.info"), "click");
    assert.equal(infoRows($)[0].querySelector("button.info").getAttribute("aria-expanded"), "false");
  });
});

test("#303: the default-for-this-map row has the button too", () => {
  withStorage(memory(), () => {
    const { panels, $ } = mount();
    panels.openMap("HaggaBasin", null);
    const row = $("sets").querySelector("label.setsdef");
    assert.ok(row.querySelector("button.info"), "info button on the default row");
    assert.equal(row.querySelector("button.info").getAttribute("aria-label"), "About Default for this map");
  });
});

// #351: a short link lists the kinds that are on. Live objects are drawn as soon as the stream sends them, before the list is resolved against the map's
// kinds, so the live kinds it does not list are off from the start.
test("a short link hides the live kinds it does not list before the places are in", () => {
  const { panels, view } = mount();
  panels.openMap("HaggaBasin", { only: new Set(["poi-cave", "live-storm"]), off: new Set(), opts: {} });
  for (const key of ["live-worm", "live-ship", "spice-large", "spice-medium", "spice-small"]) assert.ok(view.off.has(key), key);
  assert.ok(!view.off.has("live-storm"));
  assert.ok(!view.pendingBase || view.pendingBase.has("live-worm"), "and that is not counted as the visitor's own switching");
});

// #445: the search finds the host's marks too, by name and note, with the map's own matches
const hostMark = (title, x, on = true) => ({ item: { kk: "host-0", host: true, uid: `h:${title}`, title, name: title, kind: "Players", layer: { color: "#12ab9f", icon: "player" } }, x, y: 0, on });

test("search: the host's marks are listed with the map's matches, nearest first, and picking one selects it", () => {
  const picked = [];
  const asked = [];
  const host = { matches: (tokens) => { asked.push(tokens); return [hostMark("Spice Harry", 90), hostMark("Spice <b>Sal</b>", 5, false)]; } };
  const { panels, view, $ } = mount({ items: [place("poi", "Cave", 1)], host, picked });
  view.tokens = ["spice"];
  panels.refreshResults();
  assert.deepEqual(asked, [["spice"]]);
  const rows = $("results").querySelectorAll("button");
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /Spice Harry/);
  assert.match(rows[0].textContent, /Players/);
  assert.match(rows[1].textContent, /Spice <b>Sal<\/b> \(off\)/, "a row that is off comes last and says so; a name is text");
  for (const f of rows[0].listeners.click) f({});
  assert.equal(picked.length, 1);
  assert.equal(picked[0][0].title, "Spice Harry");
  assert.equal(picked[0][1].fly, true);
});

test("a screen reader finds the paused words only while they are true: gone when the worms are back, and on another map (#517)", () => {
  const paused = () => mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0 }] });
  let m = paused();
  assert.match(m.$("chart-sr").textContent, /are paused/);
  m.s.sources = [{ partition: 2, ready: true, n: 0 }]; m.panels.refreshLayers();
  assert.equal(m.$("chart-sr").textContent, "", "the map is back");
  m = paused();
  Object.assign(m.s, { mapKey: "HaggaBasin", sources: [], ready: false }); m.panels.refreshLayers();
  assert.equal(m.$("chart-sr").textContent, "", "another map, before it is read");
  m = paused();
  m.$("chart-sr").textContent = "38 x Azurite, around sector E4";
  m.s.sources = []; m.panels.refreshLayers();
  assert.equal(m.$("chart-sr").textContent, "38 x Azurite, around sector E4", "words written since are left alone");
});

test("after half an hour of pause the words no longer say how long it takes (#517)", () => {
  const { $, panels, store, s } = mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0 }] });
  const words = () => $("layers").querySelectorAll(".grp-note").find((p) => /paused/.test(p.textContent)).textContent;
  store.serverNow = () => 1_000_000 + 29 * 60_000; panels.refreshLayers();
  assert.match(words(), /within 30 minutes\.$/);
  store.serverNow = () => 1_000_000 + 31 * 60_000; panels.refreshLayers();
  assert.doesNotMatch(words(), /minutes/);
  assert.match(words(), /They come back by themselves\.$/);
  assert.equal($("chart-sr").textContent, words());
  s.sources = [{ partition: 2, ready: true, n: 0 }]; panels.refreshLayers();
  s.sources = [{ partition: 2, ready: false, n: 0 }]; panels.refreshLayers();
  assert.match(words(), /within 30 minutes\.$/, "a new pause starts anew");
});

test("#467 the panel says what the marks of a signed-in player are, and nothing for a player who has none", () => {
  const { $, panels, view } = mount({ mapKey: "HaggaBasin" });
  panels.refreshMine();
  assert.equal($("mine-key").hidden, true);
  globalThis.Path2D = class {}; // the shared base's tile is drawn from outlines
  view.mine = [{ kind: "base", id: "a", name: "", map: "HaggaBasin", x: 0, y: 0, z: 0, access: "owner" }, { kind: "base", id: "b", name: "", map: "HaggaBasin", x: 0, y: 0, z: 0, access: "shared" }, { kind: "base", id: "c", name: "", map: "HaggaBasin", x: 0, y: 0, z: 0, access: "shared" }];
  view.mineTruncated = true;
  panels.refreshMine();
  assert.equal($("mine-key").hidden, false);
  const text = $("mine-key").textContent;
  for (const words of [/Your base ?1/, /Shared with you ?2/, /Not all of your places are shown/]) assert.match(text, words);
  assert.equal($("mine-key").querySelectorAll(".mine-row").length, 2, "only the kinds the player has: no row for a co-owned base or a vehicle");
});

test("the legend shows the mark the map draws for an own base: the plate, and with a pip among sub-fiefs", () => {
  const { $, panels, view, s } = mount({ mapKey: "HaggaBasin" });
  globalThis.Path2D = class {};
  view.mine = [{ kind: "base", id: "a", name: "", map: "HaggaBasin", x: 0, y: 0, z: 0 }];
  const drawn = () => $("mine-key").querySelectorAll("canvas").map((c) => c.dataset.icon);
  panels.refreshMine();
  assert.deepEqual(drawn(), ["fief-member"]);
  s.fiefItems = [{ uid: "m:1" }];
  panels.refreshMine();
  assert.deepEqual(drawn(), ["mine-claim"]);
});

test("an open card of a private place follows the newest list", () => {
  const { $, panels, view } = mount({ mapKey: "HaggaBasin" });
  globalThis.Path2D = class {};
  const base = { kind: "base", id: "a", name: "Invented Hold", map: "HaggaBasin", x: 100, y: 200, z: 0, access: "shared" };
  view.mine = [base];
  view.selectedUid = "o:base:a";
  panels.showDossier({ ...minePlaces(view.mine, "HaggaBasin", { partition: null, count: 1 })[0] });
  assert.match($("dossier").textContent, /Shared with you.*1, 2/);
  view.mine = [{ ...base, x: 50000, access: "co-owner" }];
  panels.refreshMine();
  assert.match($("dossier").textContent, /Your base \(co-owner\).*500, 2/);
});

test("at sign-out the hidden card, the tooltip and the screen reader's line let go of a private place", () => {
  const { $, panels, view } = mount({ mapKey: "HaggaBasin" });
  globalThis.Path2D = class {};
  view.mine = [{ kind: "base", id: "a", name: "Invented Hold", map: "HaggaBasin", x: 100, y: 200, z: 0 }];
  panels.showDossier(minePlaces(view.mine, "HaggaBasin", { partition: null, count: 1 })[0]);
  panels.showDossier(null);
  $("chart-sr").append(document.createTextNode("Invented Hold, Your base"));
  view.mine = [];
  panels.forgetMine();
  assert.equal($("dossier").textContent, "");
  assert.equal($("chart-sr").textContent, "");
});

test("paused words that only change with the feed's worms are not said to a screen reader again (#533)", () => {
  const { $, panels, s } = mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0 }] });
  const worm = classifyLive({ i: "f:worm:1", k: "worm", c: "SandwormArrakis", x: 0, y: 0, z: 0 });
  const said = () => $("chart-sr").textContent;
  const both = said();
  assert.match(both, /^Live worms and sandstorms are paused/);
  s.live.set("w", worm); panels.refreshLayers();
  assert.match(said(), /^Live sandstorms are paused/, "the first change is said");
  s.live.delete("w"); panels.refreshLayers();
  assert.match(said(), /^Live sandstorms are paused/, "the way back is not: what stands there is still true");
  s.live.set("w", worm); panels.refreshLayers();
  assert.match(said(), /^Live sandstorms are paused/);
});

test("the half hour is counted from when the service saw the pause, not from when this page did (#533)", () => {
  const { $ } = mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0, since: 1_000_000 - 31 * 60_000 }] });
  assert.match($("chart-sr").textContent, /They come back by themselves\.$/);
});

test("the wait for the half hour is set anew when the service's time arrives later (#533)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { $, panels, store, s } = mount({ mapKey: "DeepDesert", sources: [{ partition: 2, ready: false, n: 0 }] });
  s.sources = [{ partition: 2, ready: false, n: 0, since: 1_000_000 - 29 * 60_000 }]; panels.refreshLayers();
  store.serverNow = () => 1_000_000 + 61_500;
  t.mock.timers.tick(61_500);
  assert.match($("chart-sr").textContent, /They come back by themselves\.$/);
});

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
  getContext() { return new Proxy({}, { get: (_, n) => (n === "measureText" ? (s) => ({ width: String(s).length * 7 }) : n === "getImageData" || n === "createImageData" ? (x, y, w, h) => ({ data: new Uint8ClampedArray((w || 1) * (h || 1) * 4) }) : () => {}), set: () => true }); }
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
const IDS = ["results", "search-note", "search-note-text", "layers", "fcount", "display", "sets", "show-all", "hide-all", "dossier", "presc-list", "presc-empty", "presc-more", "status", "alerts", "alert-ico", "alert-text", "alert-go"];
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

const BOUNDS = { minX: -1270000, maxX: 1168400, minY: -1270000, maxY: 1168400 };
function mount({ mapKey = "HaggaBasin", items = [], live = [] } = {}) {
  fakePage();
  const s = { items, live: new Map(live.map((o) => [o.uid || o.id, o])), mapKey, mapDef: { key: mapKey, label: mapKey, bounds: BOUNDS }, status: { connected: true, objects: live.length }, nextCycleAt: null, resourcesOmitted: 0, loadedStaticOnce: true, feedLive: true };
  const view = { off: new Set(), open: new Set(["live", "creatures", "weather", "ships", "spice"]), layers: {}, tokens: [], hoverKind: null, pendingOnly: null };
  const store = { s, livePos: (o) => [o.x, o.y], serverNow: () => 1_000_000 };
  const app = { store, view, cam: { cx: 0, cy: 0 }, filtersChanged() {}, invalidate() {}, selectItem() {}, flyTo() {}, select() {} };
  const panels = createPanels(app);
  panels.refreshLayers(true);
  panels.refreshPrescience();
  return { panels, $: (id) => document.getElementById(id) };
}
const ship = (st, i) => Object.assign(classifyLive({ i: `f:ship:${i}`, k: "ship", c: "smallshipwreck", x: 1000 * i, y: 2000, z: 0 }), { st, x: 1000 * i, y: 2000 });
const place = (type, subtype, i) => classifyStatic({ id: `${subtype}-${i}`, type, subtype, name: subtype, x: 100 * i, y: 200, z: 0 });
const rowLabel = (layers, key) => layers.querySelectorAll("label.sub").find((l) => l.querySelector(`canvas.ico[data-icon="${key}"]`) || l.querySelector(`.ico[data-dot="${key}"]`));
const groupHead = (layers, name) => layers.querySelectorAll(".grp .head").find((h) => h.querySelector(".name")?.textContent === name);

test("Ships row: its count reads landed · falling · waiting, is marked to wrap, and its label's tooltip is the row's words then the counts", () => {
  const { $ } = mount({ live: [ship("landed", 1), ship("landed", 2), ship("falling", 3), ship("waiting", 4)] });
  const label = rowLabel($("layers"), "live-ship");
  assert.ok(label, "the Fallen ship row is drawn with the ship picture");
  const n = label.querySelector("span.n");
  assert.equal(n.textContent, "2 landed · 1 falling · 1 waiting");
  assert.ok(n.classList.contains("parts"), "a count of several parts is marked so it wraps under itself (map.css .n.parts)");
  const words = LIVE_LAYERS.find((l) => l.key === "ships").rows[0].title;
  assert.ok(label.title.startsWith(`${words}. `), label.title);
  assert.match(label.title, /2 landed and 1 falling, 1 waiting to land/);
  // map.css lets a marked count wrap within 55% of the row (the layout check measures it in a browser)
  assert.match(readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8"), /\.layers \.sub \.n\.parts \{[^}]*white-space: normal[^}]*max-width: 55%/);
  // a one-number live row is not marked
  const worms = rowLabel($("layers"), "live-worm").querySelector("span.n");
  assert.equal(worms.classList.contains("parts"), false);
});

test("Ships row: listed with no ship, reading none right now, with no part marker", () => {
  const { $ } = mount({ mapKey: "PolarCap" });
  const n = rowLabel($("layers"), "live-ship").querySelector("span.n");
  assert.equal(n.textContent, "none right now");
  assert.equal(n.classList.contains("parts"), false);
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
  assert.ok(shipRows.some((li) => /Ship waiting to land/.test(li.textContent)));
});

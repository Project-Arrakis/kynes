// The map picker (#321): one button that names the map shown, and the list that changes it, built by mapPicker.js in a small fake DOM.
// The geometry at each window size is checked in a real browser by scripts/map-layout-check.py; this suite has no browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class Text { constructor(t) { this.nodeType = 3; this.textContent = String(t); this.parent = null; } }
class El {
  constructor(tag) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.className = ""; this.attrs = {}; this.kids = []; this.parent = null; this.hidden = false; this.listeners = {}; }
  get id() { return this.attrs.id || ""; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(n, f) { (this.listeners[n] ||= []).push(f); }
  append(...ks) { for (const k of ks) { const n = typeof k === "string" ? new Text(k) : k; n.parent = this; this.kids.push(n); } }
  replaceChildren(...ks) { this.kids = []; this.append(...ks); }
  contains(n) { for (let p = n; p; p = p.parent) if (p === this) return true; return false; }
  get textContent() { return this.kids.map((k) => k.textContent).join(""); }
  set textContent(t) { this.kids = [new Text(t)]; }
  all() { return this.kids.filter((k) => k.nodeType === 1).flatMap((k) => [k, ...k.all()]); }
  querySelectorAll(sel) { assert.equal(sel, "button"); return this.all().filter((e) => e.tagName === "BUTTON"); }
  focus() { globalThis.document.activeElement = this; }
  fire(name, more = {}) {
    const e = { key: undefined, relatedTarget: null, prevented: false, stopped: false, preventDefault() { e.prevented = true; }, stopPropagation() { e.stopped = true; }, ...more };
    for (const f of this.listeners[name] || []) f(e);
    return e;
  }
}
globalThis.document = { activeElement: null, createElement: (t) => new El(t), createTextNode: (t) => new Text(t), getElementById: () => null };

const { createMapPicker } = await import("../src/map/web/js/mapPicker.js");

const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "The Deep Desert", layout: 3 }, { key: "PolarCap", label: "Polar Sink" }, { key: "Overmap", label: "Overmap" }];
function mount(maps = MAPS) {
  globalThis.document.activeElement = null;
  const root = new El("div");
  root.setAttribute("id", "tabs"); root.setAttribute("role", "tablist"); root.setAttribute("aria-label", "Map"); // an embedding site's older copy of the page
  const picked = [];
  const picker = createMapPicker({ root, maps, onPick: (k) => picked.push(k) });
  const [button, list] = root.kids;
  return { root, picker, picked, button, list, options: list.querySelectorAll("button") };
}
const active = () => globalThis.document.activeElement;

test("picker: one button and one list whatever the number of maps, a fourth included, and the holder stops being a row of tabs", () => {
  const { root, button, list, options } = mount();
  assert.equal(root.kids.length, 2);
  assert.equal(root.getAttribute("role"), null);
  assert.equal(root.getAttribute("aria-label"), null);
  assert.equal(button.getAttribute("id"), "map-btn");
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(button.getAttribute("aria-controls"), "map-list");
  assert.equal(list.getAttribute("id"), "map-list");
  assert.equal(list.hidden, true);
  assert.deepEqual(options.map((o) => o.getAttribute("id")), ["tab-HaggaBasin", "tab-DeepDesert", "tab-PolarCap", "tab-Overmap"]);
});

test("picker: the button reads Map and the current map's name, the Deep Desert with its layout; the tick is on the current entry only", () => {
  const { picker, button, options } = mount();
  picker.show("DeepDesert");
  assert.equal(button.textContent, "MapThe Deep DesertLayout 3");
  assert.equal(button.getAttribute("aria-label"), "Map: The Deep Desert Layout 3. Change");
  assert.deepEqual(options.map((o) => o.getAttribute("aria-current")), ["false", "true", "false", "false"]);
  assert.deepEqual(options.map((o) => o.kids[0].textContent), ["", "\u2713", "", ""]);
  assert.equal(options[1].textContent, "\u2713The Deep DesertLayout 3", "the layout is beside the name in the list too");
  picker.show("PolarCap");
  assert.equal(button.textContent, "MapPolar Sink");
  assert.equal(button.getAttribute("aria-label"), "Map: Polar Sink. Change");
  assert.deepEqual(options.map((o) => o.kids[0].textContent), ["", "", "\u2713", ""]);
});

test("picker: a click opens the list with focus on the current map, a second click closes it", () => {
  const { picker, button, list, options } = mount();
  picker.show("PolarCap");
  button.fire("click");
  assert.equal(list.hidden, false);
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(picker.isOpen(), true);
  assert.equal(active(), options[2]);
  button.fire("click");
  assert.equal(list.hidden, true);
  assert.equal(button.getAttribute("aria-expanded"), "false");
});

test("picker: arrows, Home and End move in the list and wrap, and the key does not reach the map under it", () => {
  const { picker, button, list, options } = mount();
  picker.show("HaggaBasin"); button.fire("click");
  const press = (key) => list.fire("keydown", { key });
  let e = press("ArrowDown");
  assert.equal(active(), options[1]);
  assert.equal(e.prevented && e.stopped, true);
  press("End"); assert.equal(active(), options[3]);
  press("ArrowDown"); assert.equal(active(), options[0], "wraps to the first");
  press("ArrowUp"); assert.equal(active(), options[3], "and back");
  press("Home"); assert.equal(active(), options[0]);
  e = press("Enter");
  assert.equal(e.prevented || e.stopped, false, "other keys are left alone (Enter presses the button)");
});

test("picker: choosing a map closes the list, puts focus on the button and asks for that map once; choosing the current one asks for nothing", () => {
  const { picker, picked, button, list, options } = mount();
  picker.show("HaggaBasin");
  button.fire("click"); options[1].fire("click");
  assert.deepEqual(picked, ["DeepDesert"]);
  assert.equal(list.hidden, true);
  assert.equal(active(), button);
  picker.show("DeepDesert");
  button.fire("click"); options[1].fire("click");
  assert.deepEqual(picked, ["DeepDesert"]);
  assert.equal(list.hidden, true);
});

test("picker: the list closes when focus leaves the picker, not on a loss with no new target (#230) or a move inside it; close() is what Escape uses", () => {
  const { picker, root, button, list, options } = mount();
  picker.show("HaggaBasin"); button.fire("click");
  list.fire("focusout", { relatedTarget: null });
  assert.equal(picker.isOpen(), true);
  list.fire("focusout", { relatedTarget: button });
  assert.equal(picker.isOpen(), true);
  list.fire("focusout", { relatedTarget: options[1] });
  assert.equal(picker.isOpen(), true);
  const outside = new El("input");
  assert.equal(root.contains(outside), false);
  list.fire("focusout", { relatedTarget: outside });
  assert.equal(picker.isOpen(), false);
  button.fire("click"); picker.close();
  assert.equal(list.hidden, true);
});

test("page: main.js builds the picker in #tabs, shows the map on every switch, and closes the list on Escape (focus back) and on a press outside; [ and ] still step", () => {
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(main, /createMapPicker\(\{ root: \$\("tabs"\), maps: store\.s\.config\.maps, onPick: \(key\) => \{ void switchMap\(key\); \} \}\)/);
  assert.match(main, /  picker\.show\(def\.key\);\n/);
  assert.match(main, /if \(picker\?\.isOpen\(\)\) \{ picker\.close\(\); picker\.button\.focus\(\); return; \}/);
  assert.match(main, /if \(picker\?\.isOpen\(\) && !\$\("tabs"\)\.contains\(e\.target\)\) picker\.close\(\);/);
  assert.match(main, /case "\[": case "\]": \{/);
  const html = readFileSync(new URL("../src/map/web/index.html", import.meta.url), "utf8");
  assert.match(html, /<div class="tabs" id="tabs"><\/div>/, "empty in the markup: the script builds the picker, so an embed's own copy of the page gets it too");
});

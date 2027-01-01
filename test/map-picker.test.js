// The map picker (#321, #330): one button that names the map and sietch shown, and one list with an entry per running copy, built by mapPicker.js in a small fake DOM.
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
const { mapChoices } = await import("../src/map/web/js/sietch.js");

const MAPS = [{ key: "HaggaBasin", label: "Hagga Basin" }, { key: "DeepDesert", label: "Deep Desert", layout: 3 }, { key: "PolarCap", label: "Polar Sink" }, { key: "Overmap", label: "Overmap" }];
const TWO = [{ partition: 37, name: "Sietch Tabr", default: true }, { partition: 38, name: "Sietch Jacurutu", default: false }];
const SEP = "\u00a0\u00b7\u00a0";
const choicesOf = (lists = {}, maps = MAPS) => mapChoices(maps, (key) => lists[key] || []);
function mount() {
  globalThis.document.activeElement = null;
  const root = new El("div");
  root.setAttribute("id", "tabs"); root.setAttribute("role", "tablist"); root.setAttribute("aria-label", "Map"); // an embedding site's older copy of the page
  const picked = []; let opened = 0;
  const picker = createMapPicker({ root, onPick: (key, partition) => picked.push([key, partition]), onOpen: () => { opened += 1; } });
  const [button, list] = root.kids;
  const show = (key, partition = null, lists = {}, maps = MAPS) => picker.show({ choices: choicesOf(lists, maps), key, partition });
  return { root, picker, picked, button, list, show, options: () => list.querySelectorAll("button"), opened: () => opened };
}
const active = () => globalThis.document.activeElement;
const ticks = (options) => options.map((o) => o.kids[0].textContent);

test("choices: one entry per running copy, flat and A to Z by the name shown; a map with one copy or none known is one entry with its name only", () => {
  const got = choicesOf({ HaggaBasin: TWO, DeepDesert: [{ partition: 8, name: "Deep Desert 1", default: true }] });
  assert.deepEqual(got.map((c) => [c.key, c.partition, c.sietch]), [["DeepDesert", null, ""], ["HaggaBasin", 38, "Sietch Jacurutu"], ["HaggaBasin", 37, "Sietch Tabr"], ["Overmap", null, ""], ["PolarCap", null, ""]]);
  assert.equal(got[1].map, MAPS[0]);
  // by code points "Sietch Beta" would come before "sietch alpha": only a comparison that ignores case puts alpha first (#345)
  const odd = choicesOf({ HaggaBasin: [{ partition: 1, name: "Sietch Beta" }, { partition: 2, name: "sietch alpha" }, { partition: 3, name: "Hagga Basin 2" }] });
  assert.deepEqual(odd.filter((c) => c.key === "HaggaBasin").map((c) => c.partition), [3, 2, 1], "case is ignored, and a copy named after its map sorts by that name");
  // one name in two cases is a tie, left in the server's order: a comparison that sees case would put the lower case one first (#345)
  const same = choicesOf({ HaggaBasin: [{ partition: 1, name: "Sietch" }, { partition: 2, name: "sietch" }] });
  assert.deepEqual(same.filter((c) => c.key === "HaggaBasin").map((c) => c.partition), [1, 2]);
});

test("picker: one button and one list whatever the number of maps and copies, and the holder stops being a row of tabs", () => {
  const { root, button, list, show, options } = mount();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  assert.equal(root.kids.length, 2);
  assert.equal(root.getAttribute("role"), null);
  assert.equal(root.getAttribute("aria-label"), null);
  assert.equal(button.getAttribute("id"), "map-btn");
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(button.getAttribute("aria-controls"), "map-list");
  assert.equal(list.getAttribute("id"), "map-list");
  assert.equal(list.hidden, true);
  assert.deepEqual(options().map((o) => o.getAttribute("id")), ["tab-DeepDesert", "tab-HaggaBasin-38", "tab-HaggaBasin-37", "tab-Overmap", "tab-PolarCap"]);
  assert.deepEqual(options().map((o) => o.getAttribute("data-map")), ["DeepDesert", "HaggaBasin", "HaggaBasin", "Overmap", "PolarCap"]);
  assert.equal(list.kids.length, 5, "flat: no header and no wrapper");
});

test("picker: the button reads Map, then the map and the sietch shown; the list reads the same, with the tick on the current entry only", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", 38, { HaggaBasin: TWO });
  assert.equal(button.textContent, `Map Hagga Basin ${SEP}Sietch Jacurutu`);
  assert.equal(button.getAttribute("aria-label"), "Map: Hagga Basin \u00b7 Sietch Jacurutu. Change");
  assert.deepEqual(options().slice(0, 3).map((o) => o.textContent), ["Deep DesertLayout 3", `\u2713Hagga Basin${SEP}Sietch Jacurutu`, `Hagga Basin${SEP}Sietch Tabr`]);
  assert.deepEqual(options().map((o) => o.getAttribute("aria-current")), ["false", "true", "false", "false", "false"]);
  show("DeepDesert", null, { HaggaBasin: TWO });
  assert.equal(button.textContent, "Map Deep Desert Layout 3");
  assert.equal(button.getAttribute("aria-label"), "Map: Deep Desert Layout 3. Change");
  show("PolarCap", 55);
  assert.equal(button.textContent, "Map Polar Sink", "a map with one copy shows just its name, whatever copy the server says it shows");
  assert.deepEqual(ticks(options()), ["", "", "", "\u2713"]);
});

test("picker: with no copy named yet the server's default one is current", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", null, { HaggaBasin: [{ partition: 5, name: "Sietch Gara", default: false }, ...TWO] });
  assert.equal(button.textContent, `Map Hagga Basin ${SEP}Sietch Tabr`);
  assert.deepEqual(options().filter((o) => o.getAttribute("aria-current") === "true").map((o) => o.getAttribute("id")), ["tab-HaggaBasin-37"]);
});

test("picker: a held copy says it is not running; a shown copy that left the list is named as such and nothing is ticked", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", 37, { HaggaBasin: [{ partition: 37, name: "Sietch Tabr", default: true, running: false }, TWO[1]] });
  assert.equal(button.textContent, `Map Hagga Basin ${SEP}Sietch Tabr (not running)`);
  assert.equal(options().find((o) => o.getAttribute("id") === "tab-HaggaBasin-37").textContent, `\u2713Hagga Basin${SEP}Sietch Tabr (not running)`);
  show("HaggaBasin", 99, { HaggaBasin: TWO });
  assert.equal(button.textContent, `Map Hagga Basin ${SEP}This sietch is not running`);
  assert.equal(options().filter((o) => o.getAttribute("aria-current") === "true").length, 0);
});

test("picker: a copy with no name of its own is not said twice (Hagga Basin 2, not Hagga Basin \u00b7 Hagga Basin 2)", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", 38, { HaggaBasin: [{ partition: 37, name: "Hagga Basin 1", default: true }, { partition: 38, name: "Hagga Basin 2" }], DeepDesert: [{ partition: 8, name: "Deep Desert 1", default: true }, { partition: 9, name: "Deep Desert 2" }] });
  assert.equal(button.textContent, "Map Hagga Basin 2");
  assert.equal(button.getAttribute("aria-label"), "Map: Hagga Basin 2. Change");
  assert.equal(options().find((o) => o.getAttribute("id") === "tab-DeepDesert-9").textContent, "Deep Desert 2Layout 3");
});

test("picker: a click opens the list with focus on the current entry and says it opened; a second click closes it", () => {
  const { show, picker, button, list, options, opened } = mount();
  show("HaggaBasin", 38, { HaggaBasin: TWO });
  button.fire("click");
  assert.equal(list.hidden, false);
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(picker.isOpen(), true);
  assert.equal(active().getAttribute("id"), "tab-HaggaBasin-38");
  assert.equal(opened(), 1);
  button.fire("click");
  assert.equal(list.hidden, true);
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(opened(), 1);
});

test("picker: a list that changes while open keeps the focus on its entry; an unchanged one keeps its buttons", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", 37, { HaggaBasin: TWO }); button.fire("click");
  const before = options();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  assert.equal(options()[0], before[0], "the same element");
  options()[1].focus(); // Jacurutu
  show("HaggaBasin", 37, { HaggaBasin: [...TWO, { partition: 39, name: "Sietch Gara" }] });
  assert.equal(options().length, 6);
  assert.equal(active().getAttribute("id"), "tab-HaggaBasin-38");
  assert.equal(active(), options().find((o) => o.getAttribute("id") === "tab-HaggaBasin-38"), "on the new element");
});

// A copy starting or stopping changes the ids ("tab-DeepDesert" becomes "tab-DeepDesert-8" and back): focus must not drop out of the open list (#335).
test("picker: a map that gains or loses a second copy while the list is open keeps the focus on that map's entry", () => {
  const { show, button, options } = mount();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  button.fire("click");
  options().find((o) => o.getAttribute("id") === "tab-DeepDesert").focus();
  const two = [{ partition: 8, name: "Deep Desert 1", default: true }, { partition: 12, name: "Deep Desert 2" }];
  show("HaggaBasin", 37, { HaggaBasin: TWO, DeepDesert: two });
  assert.equal(active().getAttribute("id"), "tab-DeepDesert-8", "the default copy of the same map");
  active().focus(); options().find((o) => o.getAttribute("id") === "tab-DeepDesert-12").focus();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  assert.equal(active().getAttribute("id"), "tab-DeepDesert", "back to one: the map's entry");
});

test("picker: a focused copy that stops while others of its map remain hands the focus to that map's default", () => {
  const { show, button, options } = mount();
  const three = [...TWO, { partition: 39, name: "Sietch Kadir" }];
  show("HaggaBasin", 37, { HaggaBasin: three });
  button.fire("click");
  options().find((o) => o.getAttribute("id") === "tab-HaggaBasin-39").focus();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  assert.equal(active().getAttribute("id"), "tab-HaggaBasin-37");
});

test("picker: arrows, Home and End move in the list and wrap, and the key does not reach the map under it", () => {
  const { show, button, list, options } = mount();
  show("DeepDesert"); button.fire("click"); // the first of the list
  const press = (key) => list.fire("keydown", { key });
  let e = press("ArrowDown");
  assert.equal(active(), options()[1]);
  assert.equal(e.prevented && e.stopped, true);
  press("End"); assert.equal(active(), options()[3]);
  press("ArrowDown"); assert.equal(active(), options()[0], "wraps to the first");
  press("ArrowUp"); assert.equal(active(), options()[3], "and back");
  press("Home"); assert.equal(active(), options()[0]);
  e = press("Enter");
  assert.equal(e.prevented || e.stopped, false, "other keys are left alone (Enter presses the button)");
});

test("picker: choosing an entry closes the list, puts focus on the button and asks for that map and copy once; choosing the current one asks for nothing", () => {
  const { show, picked, button, list, options } = mount();
  show("HaggaBasin", 37, { HaggaBasin: TWO });
  button.fire("click"); options()[1].fire("click"); // Jacurutu
  assert.deepEqual(picked, [["HaggaBasin", 38]]);
  assert.equal(list.hidden, true);
  assert.equal(active(), button);
  button.fire("click"); options()[0].fire("click"); // Deep Desert
  assert.deepEqual(picked[1], ["DeepDesert", null]);
  show("DeepDesert", null, { HaggaBasin: TWO });
  button.fire("click"); options()[0].fire("click");
  assert.equal(picked.length, 2);
  assert.equal(list.hidden, true);
});

test("picker: the list closes when focus leaves the picker, not on a loss with no new target (#230) or a move inside it; close() is what Escape uses", () => {
  const { show, picker, root, button, list, options } = mount();
  show("HaggaBasin"); button.fire("click");
  list.fire("focusout", { relatedTarget: null });
  assert.equal(picker.isOpen(), true);
  list.fire("focusout", { relatedTarget: button });
  assert.equal(picker.isOpen(), true);
  list.fire("focusout", { relatedTarget: options()[1] });
  assert.equal(picker.isOpen(), true);
  const outside = new El("input");
  assert.equal(root.contains(outside), false);
  list.fire("focusout", { relatedTarget: outside });
  assert.equal(picker.isOpen(), false);
  button.fire("click"); picker.close();
  assert.equal(list.hidden, true);
});

test("page: main.js builds the one list in #tabs from every map's copies, closes it on Escape and on a press outside, [ and ] still step, and there is no second button", () => {
  const main = readFileSync(new URL("../src/map/web/js/main.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(main, /createMapPicker\(\{ root: \$\("tabs"\), onPick: \(key, partition\) => \{ void pickMap\(key, partition\); \}, onOpen: \(\) => \{ void reloadChoices\(\); \} \}\)/);
  assert.match(main, /mapChoices\(store\.s\.config\.maps, \(key\) => \(key === store\.s\.mapKey \? sietchList\(\) : instancesOf\(store\.s\.config, key\)\)\)/);
  assert.match(main, /await switchMap\(key, \{ keepView: key === store\.s\.mapKey, partition \}\);/, "a switch of sietch keeps the view; another map is fitted");
  assert.match(main, /if \(picker\?\.isOpen\(\)\) \{ picker\.close\(\); picker\.button\.focus\(\); return; \}/);
  assert.match(main, /if \(picker\?\.isOpen\(\) && !\$\("tabs"\)\.contains\(e\.target\)\) picker\.close\(\);/);
  assert.match(main, /case "\[": case "\]": \{/);
  assert.doesNotMatch(main, /sietch-btn|sietch-list|\$\("sietch"\)/);
  const html = readFileSync(new URL("../src/map/web/index.html", import.meta.url), "utf8");
  assert.match(html, /<div class="tabs" id="tabs"><\/div>/, "empty in the markup: the script builds the picker, so an embed's own copy of the page gets it too");
  assert.doesNotMatch(html, /id="sietch/);
  const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /#sietch|\.sietch/, "no style of the second button is left");
  assert.match(css, /^\.map-btn-sietch \{[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis/m, "a long sietch name gives up its end");
  assert.match(css, /^\.map-btn-name \{ flex: none; \}/m, "the map's name never does (#218)");
});

test("style: the open list is as wide as its longest name on a wide screen, and never wider than the window (operator, 1211 px)", () => {
  const css = readFileSync(new URL("../src/map/web/map.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const rule = css.split("\n").find((l) => l.startsWith(".map-list {"));
  assert.match(rule, /width: max-content;/);
  assert.match(rule, /max-width: calc\(100vw - 2 \* var\(--gap\)\);/);
  assert.match(css, /\.map-list \{ left: 0; right: 0; width: auto; /, "on a phone it fills the row instead");
  const check = readFileSync(new URL("../scripts/map-layout-check.py", import.meta.url), "utf8");
  assert.match(check, /wraps in the list on a wide screen/);
  assert.match(check, /\("map-open-long-name", \["longname", "map"\]\)/, "with a name longer than the fake Console's");
});

// #422: WCAG 2.5.3. The words on the button are words of its spoken name, in order; a space stands between the parts (a flex box draws none).
test("#422: the Map button's spoken name holds the words it shows", () => {
  const plain = (s) => s.replace(/[:,.]/g, "").replace(/\s+/g, " ").trim();
  const { show, button } = mount();
  for (const [key, partition, lists] of [["PolarCap", null, {}], ["DeepDesert", null, {}], ["HaggaBasin", 37, { HaggaBasin: TWO }]]) {
    show(key, partition, lists);
    assert.ok(plain(button.getAttribute("aria-label")).startsWith(plain(button.textContent)), `${button.getAttribute("aria-label")} | ${button.textContent}`);
  }
});

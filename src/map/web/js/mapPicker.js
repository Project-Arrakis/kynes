// mapPicker.js -- the one button that names the map and sietch shown, and the one list that changes them (#321, #330): an entry per running copy of a
// map (sietch.js mapChoices). One button however many maps and sietches there are.
//
// It builds itself inside the element it is given (the page's #tabs), so a site that serves its own copy of index.html gets the picker with
// the scripts. Arrows, Home and End move in the list, it closes when focus or a press leaves it, and Escape (handled by the page) closes it and
// puts focus back on the button. Maps that carry a `group` are listed under a header per group, once there is more than one.

import { h } from "./panels.js";
import { focusLeavesSietch as focusLeaves } from "./sietch.js";

const layoutOf = (map) => (Number.isInteger(map.layout) ? `Layout ${map.layout}` : "");
const idOf = (c) => `tab-${c.key}${c.partition === null ? "" : `-${c.partition}`}`;
const SEP = "\u00a0\u00b7\u00a0"; // held to both names: a flex item drops ordinary spaces at its ends
const NOT_RUNNING = "This sietch is not running";

// What an entry says: the map's name, the sietch's, and the layout. A copy with no name of its own is named after its map ("Hagga Basin 2"), so
// the map is not said twice.
function words(map, sietch) {
  const own = sietch && [map.label, map.label.replace(/^The /, "")].some((l) => sietch.startsWith(`${l} `));
  return { name: own ? "" : map.label, sep: own || !sietch ? "" : SEP, sietch, layout: layoutOf(map) };
}
const sietchOf = (c) => (c.sietch && !c.running ? `${c.sietch} (not running)` : c.sietch);
const spoken = (w) => `${[w.name, w.sietch].filter(Boolean).join(", ")}${w.layout ? ` ${w.layout}` : ""}`;
const partsOf = (w) => [
  w.name && h("span", { class: "map-btn-name" }, w.name),
  w.sietch && h("span", { class: "map-btn-sietch" }, `${w.sep}${w.sietch}`),
  w.layout && h("span", { class: "tab-layout" }, w.layout)
].filter(Boolean);

export function createMapPicker({ root, onPick, onOpen }) {
  const now = h("span", { class: "map-btn-now" });
  const button = h("button", { type: "button", class: "map-btn", id: "map-btn", "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "map-list" }, h("span", { class: "map-btn-label" }, "Map"), now);
  const list = h("div", { class: "map-list", id: "map-list", role: "group", "aria-label": "Maps" });
  list.hidden = true;
  // An embedding site's own copy of the page may still mark the holder as a row of tabs: it is one button and a list now.
  root.removeAttribute("role"); root.removeAttribute("aria-label");
  root.replaceChildren(button, list);
  let options = [];
  let current = null; // the id of the entry shown
  let built = null;

  function setOpen(open) {
    if (list.hidden === !open) return;
    list.hidden = !open; button.setAttribute("aria-expanded", String(open));
    if (!open) return;
    (options.find((o) => idOf(o.choice) === current) || options[0])?.el.focus();
    onOpen?.();
  }
  // The buttons are made again only when the list changes, and then the focused entry keeps the focus.
  function build(choices) {
    const sig = JSON.stringify(choices.map((c) => [idOf(c), words(c.map, sietchOf(c)), c.map.group || ""]));
    if (sig === built) return;
    built = sig;
    const focused = options.find((o) => o.el === document.activeElement);
    options = choices.map((choice) => {
      const tick = h("span", { class: "map-tick", "aria-hidden": "true" });
      const el = h("button", { type: "button", class: "map-opt", id: idOf(choice), "data-map": choice.key, "aria-current": "false", onclick: () => pick(choice) }, tick, h("span", { class: "name" }, ...partsOf(words(choice.map, sietchOf(choice)))));
      return { choice, el, tick };
    });
    const groups = [...new Set(choices.map((c) => c.map.group || ""))];
    list.replaceChildren(...(groups.length < 2 ? options.map((o) => o.el) : groups.map((g) => h("div", { class: "map-group", role: "group", "aria-label": g },
      h("div", { class: "map-group-name", "aria-hidden": "true" }, g), ...options.filter((o) => (o.choice.map.group || "") === g).map((o) => o.el)))));
    if (focused) options.find((o) => idOf(o.choice) === idOf(focused.choice))?.el.focus();
  }
  // choices: the list's entries; key and partition: the map and copy shown (partition null: none named yet, so the default one).
  function show({ choices, key, partition }) {
    build(choices);
    const mine = choices.filter((c) => c.key === key);
    if (!mine.length) return;
    const shown = mine[0].partition === null ? mine[0] : partition === null || partition === undefined ? mine.find((c) => c.default) || mine[0] : mine.find((c) => c.partition === partition);
    current = shown ? idOf(shown) : null;
    for (const o of options) {
      const on = idOf(o.choice) === current;
      o.el.setAttribute("aria-current", on ? "true" : "false");
      o.tick.textContent = on ? "\u2713" : "";
    }
    const w = words(mine[0].map, shown ? sietchOf(shown) : NOT_RUNNING);
    now.replaceChildren(...partsOf(w));
    button.setAttribute("aria-label", `Map: ${spoken(w)}. Change`);
  }
  function pick(choice) {
    setOpen(false); button.focus();
    if (idOf(choice) !== current) onPick(choice.key, choice.partition);
  }
  button.addEventListener("click", () => setOpen(list.hidden));
  list.addEventListener("keydown", (e) => {
    const els = options.map((o) => o.el);
    const i = els.indexOf(document.activeElement);
    const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: els.length - 1 }[e.key];
    if (go === undefined || !els.length) return;
    e.preventDefault(); e.stopPropagation(); // the arrows move in the list, not the map under it
    els[(go + els.length) % els.length].focus();
  });
  list.addEventListener("focusout", (e) => { if (focusLeaves(root, e.relatedTarget)) setOpen(false); }); // not on a loss with no new target (#230)

  return { button, show, close: () => setOpen(false), isOpen: () => !list.hidden };
}

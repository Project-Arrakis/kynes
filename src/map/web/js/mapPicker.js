// mapPicker.js -- the one button that names the map and sietch shown, and the one list that changes them (#321, #330): an entry per running copy of a
// map (sietch.js mapChoices). One button however many maps and sietches there are.
//
// It builds itself inside the element it is given (the page's #tabs), so a site that serves its own copy of index.html gets the picker with
// the scripts. Arrows, Home and End move in the list, it closes when focus or a press leaves it, and Escape (handled by the page) closes it and
// puts focus back on the button. The list is flat: no headings.

import { h } from "./panels.js";
import { entryName, focusLeavesSietch as focusLeaves } from "./sietch.js";

const layoutOf = (map) => (Number.isInteger(map.layout) ? `Layout ${map.layout}` : "");
const idOf = (c) => `tab-${c.key}${c.partition === null ? "" : `-${c.partition}`}`;
const SEP = "\u00a0\u00b7\u00a0"; // held to both names: a flex item drops ordinary spaces at its ends
const NOT_RUNNING = "This sietch is not running";

// What an entry says: the map's name, the sietch's (sietch.js entryName), and the layout.
function words(map, sietch) {
  const name = entryName(map, sietch);
  return { name: name.map, sep: name.map && sietch ? SEP : "", sietch, layout: layoutOf(map) };
}
const sietchOf = (c) => (c.sietch && !c.running ? `${c.sietch} (not running)` : c.sietch);
const spoken = (w) => `${[w.name, w.sietch].filter(Boolean).join(" \u00b7 ")}${w.layout ? ` ${w.layout}` : ""}`;
const partsOf = (w) => [
  w.name && h("span", { class: "map-btn-name" }, w.name),
  w.sietch && h("span", { class: "map-btn-sietch" }, `${w.sep}${w.sietch}`),
  w.layout && h("span", { class: "tab-layout" }, w.layout)
].filter(Boolean);

export function createMapPicker({ root, onPick, onOpen }) {
  const now = h("span", { class: "map-btn-now" });
  const button = h("button", { type: "button", class: "map-btn", id: "map-btn", "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "map-list" }, h("span", { class: "map-btn-label" }, "Map"), " ", now); // the spaces are not drawn in a flex box; they part the words for the name (#422)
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
    const sig = JSON.stringify(choices.map((c) => [idOf(c), words(c.map, sietchOf(c))]));
    if (sig === built) return;
    built = sig;
    const focused = options.find((o) => o.el === document.activeElement);
    options = choices.map((choice) => {
      const tick = h("span", { class: "map-tick", "aria-hidden": "true" });
      const el = h("button", { type: "button", class: "map-opt", id: idOf(choice), "data-map": choice.key, "aria-current": "false", onclick: () => pick(choice) }, tick, h("span", { class: "name" }, ...partsOf(words(choice.map, sietchOf(choice)))));
      return { choice, el, tick };
    });
    list.replaceChildren(...options.map((o) => o.el));
    if (!focused) return;
    // a map that gains or loses a copy changes its entries' ids: the focus stays in the list, on that map (its default copy)
    const same = options.filter((o) => o.choice.key === focused.choice.key);
    (options.find((o) => idOf(o.choice) === idOf(focused.choice)) || same.find((o) => o.choice.default) || same[0])?.el.focus();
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
    now.replaceChildren(...partsOf(w).flatMap((part, i) => (i ? [" ", part] : [part])));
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

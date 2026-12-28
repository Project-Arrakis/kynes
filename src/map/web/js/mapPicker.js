// mapPicker.js -- the one button that names the map shown, and the list that changes it (#321). One button however many maps there are.
//
// It builds itself inside the element it is given (the page's #tabs), so a site that serves its own copy of index.html gets the picker with
// the scripts. The list behaves like the sietch list: arrows, Home and End move in it, it closes when focus or a press leaves it, and Escape
// (handled by the page) closes it and puts focus back on the button.

import { h } from "./panels.js";
import { focusLeavesSietch as focusLeaves } from "./sietch.js";

const layoutOf = (m) => (Number.isInteger(m.layout) ? `Layout ${m.layout}` : "");
const nameParts = (m) => [m.label, layoutOf(m) && h("span", { class: "tab-layout" }, layoutOf(m))];

export function createMapPicker({ root, maps, onPick }) {
  const now = h("span", { class: "map-btn-now" });
  const button = h("button", { type: "button", class: "map-btn", id: "map-btn", "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "map-list" }, h("span", { class: "map-btn-label" }, "Map"), now);
  const list = h("div", { class: "map-list", id: "map-list", role: "group", "aria-label": "Maps" });
  list.hidden = true;
  const options = maps.map((m) => {
    const tick = h("span", { class: "map-tick", "aria-hidden": "true" });
    const el = h("button", { type: "button", class: "map-opt", id: `tab-${m.key}`, "aria-current": "false", onclick: () => pick(m.key) }, tick, h("span", { class: "name" }, ...nameParts(m)));
    return { map: m, el, tick };
  });
  list.replaceChildren(...options.map((o) => o.el));
  // An embedding site's own copy of the page may still mark the holder as a row of tabs: it is one button and a list now.
  root.removeAttribute("role"); root.removeAttribute("aria-label");
  root.replaceChildren(button, list);
  let current = null;

  function setOpen(open) {
    if (list.hidden === !open) return;
    list.hidden = !open; button.setAttribute("aria-expanded", String(open));
    if (open) (options.find((o) => o.map.key === current) || options[0])?.el.focus();
  }
  function show(key) {
    current = key;
    for (const o of options) {
      const on = o.map.key === key;
      o.el.setAttribute("aria-current", on ? "true" : "false");
      o.tick.textContent = on ? "\u2713" : "";
      if (!on) continue;
      now.replaceChildren(...nameParts(o.map).filter(Boolean).map((p) => (typeof p === "string" ? document.createTextNode(p) : p)));
      button.setAttribute("aria-label", `Map: ${o.map.label}${layoutOf(o.map) ? ` ${layoutOf(o.map)}` : ""}. Change`);
    }
  }
  function pick(key) {
    setOpen(false); button.focus();
    if (key !== current) onPick(key);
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

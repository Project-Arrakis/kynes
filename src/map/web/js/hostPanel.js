// hostPanel.js -- the framing page's layers in the filter list (#445): a row per layer under its group's name, above the map's own filters.
// The switches live in hostLayers.js, in memory only. Every text is set as text, never as markup.

import { h } from "./panels.js";
import { hostShape, readTime } from "./hostShapes.js";

const ROW_PX = 20;
const INK = "#1d1610";

function shapeNode(layer) {
  const ratio = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
  const el = h("canvas", { class: "ico", "aria-hidden": "true" });
  el.width = Math.round(ROW_PX * ratio); el.height = el.width;
  hostShape(el.getContext("2d"), layer.icon, el.width / 2, el.width / 2, el.width, layer.color, INK);
  return el;
}

// `list` is the map's own list of filters: the box goes right before it, and is made here, so a page without the switch has no trace of it.
export function createHostPanel({ host, list }) {
  const box = h("div", { class: "layers", role: "group", "aria-label": "Layers of this site", hidden: true });
  list.before(box);
  let sig = "";

  function refresh() {
    const rows = host.rows();
    const next = JSON.stringify(rows);
    if (next === sig) return;
    sig = next;
    box.hidden = !rows;
    if (!rows) { box.replaceChildren(); return; }
    const groups = new Map();
    for (const layer of rows.layers) groups.set(layer.group, [...(groups.get(layer.group) || []), layer]);
    const inputs = new Map();
    const had = [...box.querySelectorAll("input")].find((el) => el === document.activeElement)?.hostLayer;
    const row = (layer) => {
      const cb = h("input", { type: "checkbox", class: "tsw", checked: layer.on, onchange: (e) => host.setLayer(layer.id, e.target.checked) });
      cb.hostLayer = layer.id; inputs.set(layer.id, cb);
      return h("label", { class: `sub${layer.count ? "" : " empty"}` }, shapeNode(layer), h("span", { class: "name" }, layer.label), h("span", { class: "n" }, layer.count || "none"), cb);
    };
    const note = rows.lapsed ? "This site's layers are out of date and are not shown." : rows.paused ? `Auto refresh is off. Read at ${readTime(rows.readAt)}.` : "";
    box.replaceChildren(
      ...(note ? [h("p", { class: "loading-note" }, note)] : []),
      ...[...groups].map(([name, layers]) => h("div", { class: "grp" }, h("div", { class: "head" }, h("span", { class: "name" }, name || "This site")), h("div", { class: "items" }, layers.map(row))))
    );
    if (had !== undefined) inputs.get(had)?.focus({ preventScroll: true }); // the list was made again under the keyboard
  }
  return { refresh };
}

// hostLayers.js -- layers that the page framing the map adds to it (#445, KYNES_HOST_LAYERS): what is accepted, how long it lasts, and the
// messages both sides send (docs/embedding.md, "Messages"). No DOM and no drawing in here.
//
// What the host sends is untrusted input. It is checked whole before anything is used, only the fields read below are kept, and it lives in this
// module's memory only: never in the filter state, the page link, browser storage or a request.

export const PROTOCOL = 1; // every message carries it as `kynes`
export const FRESH_MS = 30_000; // how long layers last after the host read them
export const AHEAD_MS = 5_000; // a read time further ahead of this clock than this is refused
export const MAX_LAYERS = 32;
export const MAX_POINTS = 10_000; // of all layers together
export const MAX_TEXT = 64;
export const HOST_ICONS = Object.freeze(["player", "vehicle", "base", "storage"]); // the shapes of hostShapes.js

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPartition = (v) => Number.isSafeInteger(v) && v > 0;
// 1 to MAX_TEXT characters, counted as characters (#448); the first test keeps a very long string from being split up to count it
const isId = (v) => typeof v === "string" && v.length >= 1 && v.length <= 2 * MAX_TEXT && Array.from(v).length <= MAX_TEXT;

// Text to show: without control, direction and other invisible characters, at most MAX_TEXT long (a character of two code units is never split).
// Only the start is looked at, so a very long text costs nothing.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu;
export const cleanText = (raw) => Array.from(raw.slice(0, 1024).replace(INVISIBLE, "").trim()).slice(0, MAX_TEXT).join("");

// A `layers` message, checked whole: { set } with the listed fields only, or { reason } (a fixed word, never something the message said).
export function readLayers(msg, { maps, now }) {
  const no = (reason) => ({ reason });
  const bounds = maps.find((m) => m.key === msg.map)?.bounds;
  if (!bounds) return no("map");
  const partition = msg.partition ?? null;
  if (partition !== null && !isPartition(partition)) return no("partition");
  if (!Number.isFinite(msg.readAt) || msg.readAt <= 0 || msg.readAt > now + AHEAD_MS) return no("readAt");
  if (typeof msg.paused !== "boolean") return no("paused");
  if (!Array.isArray(msg.layers)) return no("layers");
  if (msg.layers.length > MAX_LAYERS) return no("too-many-layers");
  let total = 0;
  for (const layer of msg.layers) {
    if (!isObject(layer) || !Array.isArray(layer.points)) return no("layers");
    total += layer.points.length;
  }
  if (total > MAX_POINTS) return no("too-many-points");

  const layers = [];
  const items = []; // every point, with its layer: what the chart groups and draws
  const layerIds = new Set();
  for (const [i, raw] of msg.layers.entries()) {
    if (!isId(raw.id)) return no("id");
    if (layerIds.has(raw.id)) return no("repeated-id");
    layerIds.add(raw.id);
    if (typeof raw.group !== "string" || typeof raw.label !== "string") return no("label");
    const label = cleanText(raw.label);
    if (!label) return no("label");
    if (typeof raw.color !== "string" || !/^#[0-9a-f]{6}$/i.test(raw.color)) return no("color");
    if (!HOST_ICONS.includes(raw.icon)) return no("icon");
    const layer = { id: raw.id, index: i, group: cleanText(raw.group), label, color: raw.color, icon: raw.icon, count: raw.points.length };
    layers.push(layer);
    const pointIds = new Set();
    for (const p of raw.points) {
      if (!isObject(p)) return no("point");
      if (!isId(p.id)) return no("id");
      if (pointIds.has(p.id)) return no("repeated-id");
      pointIds.add(p.id);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return no("point");
      if (p.x < bounds.minX || p.x > bounds.maxX || p.y < bounds.minY || p.y > bounds.maxY) return no("outside");
      if (typeof p.name !== "string" || (p.note !== undefined && typeof p.note !== "string")) return no("point");
      const name = cleanText(p.name) || label;
      const note = cleanText(p.note || "");
      // `title`, `kind`, `note` and `hay` are the fields the chart, its cards and the search read from a place; `uid` is the mark's own, across messages
      items.push({ kk: `host-${i}`, host: true, id: p.id, uid: `h:${JSON.stringify([layer.id, p.id])}`, x: p.x, y: p.y, name, title: name, kind: label, kindLabel: label, note, hay: `${name} ${note}`.toLowerCase(), layer });
    }
  }
  return { set: { map: msg.map, partition, readAt: msg.readAt, paused: msg.paused, layers, items } };
}

// The link with the framing page, or null (and then no listener is added at all) unless the switch is on and the page is in a frame.
//   maps()   the maps of /api/map/config: the keys and bounds a message is checked against
//   shown()  { map, partition }: what the page shows now
//   onChange()  the layers, their switches, the selection, pick mode or what is shown changed: draw again
//   onPick()    the host asked for a point: the next click on the map is it
//   onFocus(mark)  the host asked to be shown one of its marks
export function connectHost({ win, on, maps, shown, onChange, onPick = () => {}, onFocus = () => {}, now = Date.now }) {
  const host = win.parent;
  if (on !== true || !host || host === win) return null;
  const origin = win.location.origin;
  const post = (msg) => host.postMessage({ kynes: PROTOCOL, ...msg }, origin);
  const refuse = (reason) => post({ type: "refused", reason });

  let set = null; // the last accepted message
  let until = null; // [from, to) on this clock while the set may be drawn; null while it is paused and nothing was refused since
  let lapsed = null; // { map, partition } of a set that ran out, to say so
  let told = null; // the last view the host was told
  let version = 0;
  let switches = 0; // a row switched off or on: with `version` it says what drawable() holds, without listing the ids at every frame (#448)
  let picking = null; // { map, partition } while the next click on the map is a point for the host
  let selected = null; // the uid of the host's mark that is ringed
  const off = new Set(); // ids of the layers switched off here
  let allOff = false; // Hide all was pressed: a layer that arrives is off too, until Show all or until one row is switched on
  let cached = { sig: "" };

  const view = () => { const v = shown(); return { map: v.map ?? null, partition: isPartition(v.partition) ? v.partition : null }; };
  // Both sides hold the same copy number of the same map. No number on either side is never a match.
  const isShown = (of) => { const v = view(); return Boolean(of) && v.partition !== null && of.partition === v.partition && of.map === v.map; };

  const find = (layerId, id) => set?.items.find((p) => p.layer.id === layerId && p.id === id) || null;
  // Pick mode ends in the map (a point was given, Escape, another map or copy): the host is told.
  function endPick() {
    picking = null;
    post({ type: "pick", on: false });
    onChange();
  }
  const moved = (v) => picking && (v.map !== picking.map || v.partition !== picking.partition);

  // Drops layers that ran out. A clock set back past the moment they arrived counts as run out too, so it cannot make them last.
  function expire() {
    if (!set || !until) return;
    const t = now();
    if (t >= until[0] && t < until[1]) return;
    lapsed = set.layers.length ? { map: set.map, partition: set.partition } : null;
    set = null; until = null; selected = null; version += 1;
    onChange();
  }

  // Tells the host which map and copy are shown, when that changed.
  function sync() {
    const v = view();
    if (moved(v)) endPick(); // before the new view is told: the point asked for was one of the old view
    if (v.map === null || (told && told.map === v.map && told.partition === v.partition)) return;
    if (told) selected = null;
    told = v;
    post({ type: "view", ...v });
    onChange();
  }

  function pickMessage(want) {
    if (typeof want !== "boolean") { refuse("on"); return; }
    if (!want) { picking = null; onChange(); return; } // the host ends it: it knows, so nothing is said back
    const v = view();
    const map = maps().find((m) => m.key === v.map);
    const reason = !map?.bounds || map.chart ? "map" : v.partition === null ? "partition" : null; // a chart's units are not places
    if (reason) { refuse(reason); endPick(); return; }
    picking = v;
    onPick();
    onChange();
  }

  function focusMessage({ layer, id }) {
    expire();
    const mark = isId(layer) && isId(id) && isShown(set) ? find(layer, id) : null;
    if (!mark) { refuse("id"); return; }
    if (off.has(layer)) { off.delete(layer); allOff = false; switches += 1; } // as a search result that is off: its row is switched on
    selected = mark.uid;
    onChange();
    onFocus(mark);
  }

  win.addEventListener("message", (e) => {
    if (e.source !== host || e.origin !== origin || !isObject(e.data) || e.data.kynes !== PROTOCOL) return;
    const { type } = e.data;
    if (type !== "layers" && type !== "pick" && type !== "focus") { refuse("type"); return; }
    if (type === "pick") { pickMessage(e.data.on); return; }
    if (type === "focus") { focusMessage(e.data); return; }
    const t = now();
    // An empty list only takes away, so it always counts, whatever the rest of the message says: a host that lost its session must be able to clear.
    if (Array.isArray(e.data.layers) && e.data.layers.length === 0) { set = null; until = null; lapsed = null; selected = null; version += 1; onChange(); return; }
    const read = readLayers(e.data, { maps: maps(), now: t });
    if (!read.set) {
      if (set && !until) until = [t, t + FRESH_MS]; // paused layers have no limit of their own: the host tried to replace them, so they do not stay for good
      post({ type: "refused", reason: read.reason });
      return;
    }
    set = read.set;
    if (allOff) for (const l of set.layers) off.add(l.id);
    if (selected && !set.items.some((p) => p.uid === selected)) selected = null;
    const from = Math.min(set.readAt, t); // a read time a little ahead of this clock does not add time
    until = set.paused ? null : [from, from + FRESH_MS];
    lapsed = null; version += 1;
    onChange();
  });
  post({ type: "ready" });

  return {
    sync,
    // for the frame loop, the timer and a tab that is shown again: layers go when they run out, also while nothing is drawn
    tick() { expire(); sync(); },
    // What the chart may draw now: { sig, items, paused, readAt, selected }, or null. Asked at every frame, so nothing out of date is ever drawn.
    drawable() {
      expire();
      if (!set || !isShown(set)) return null;
      const sig = `${version}.${switches}`;
      if (cached.sig !== sig) cached = { sig, items: set.items.filter((p) => !off.has(p.layer.id)), paused: set.paused, readAt: set.readAt };
      cached.selected = selected;
      return cached;
    },
    // What the filter list shows: { layers, readAt, paused, lapsed }, or null when there is nothing to say about the copy shown. The read time is
    // there only while paused, when it is shown: otherwise every message would look like a change and the rows would be made again.
    rows() {
      expire();
      if (isShown(set) && set.layers.length) return { layers: set.layers.map((l) => ({ ...l, on: !off.has(l.id) })), readAt: set.paused ? set.readAt : null, paused: set.paused, lapsed: false };
      return isShown(lapsed) ? { layers: [], readAt: null, paused: false, lapsed: true } : null;
    },
    setLayer(id, show) { if (show) { off.delete(id); allOff = false; } else off.add(id); switches += 1; onChange(); },
    setAll(show) { allOff = !show; if (show) off.clear(); else for (const l of set?.layers || []) off.add(l.id); switches += 1; onChange(); },
    // The marks the search words are all found in (name and note), of rows that are on or off.
    matches(tokens) {
      expire();
      if (!tokens.length || !isShown(set)) return [];
      return set.items.filter((p) => tokens.every((t) => p.hay.includes(t))).map((item) => ({ item, x: item.x, y: item.y, on: !off.has(item.layer.id) }));
    },
    // Ring a mark and, unless told not to, say so to the host; null lets the selection go. Answers with the mark as the host last sent it, or
    // null when it is not there any more.
    select(mark, { tell = true } = {}) {
      // While the host waits for a point, what is picked stays: it is who or what the point is for, and another `select` would change that.
      if (!mark) { if (!picking && selected !== null) { selected = null; onChange(); } return null; }
      expire();
      const now = isShown(set) ? find(mark.layer.id, mark.id) : null;
      if (!now) return null;
      if (picking) return now; // the view may still be taken there
      selected = now.uid;
      if (tell) post({ type: "select", layer: now.layer.id, id: now.id });
      onChange();
      return now;
    },
    hasSelection: () => selected !== null,
    picking: () => picking !== null,
    // A click while picking, in world units: "sent" (the point went to the host and the mode ended), "outside" (not a place of this map: the
    // mode goes on), or null (not picking, or the map or copy is no longer the one the host asked about).
    point(x, y) {
      if (!picking) return null;
      if (moved(view())) { endPick(); return null; }
      const b = maps().find((m) => m.key === picking.map).bounds;
      if (!(x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY)) return "outside";
      const whole = (v, min, max) => Math.min(max, Math.max(min, Math.round(v)));
      post({ type: "point", map: picking.map, partition: picking.partition, x: whole(x, b.minX, b.maxX), y: whole(y, b.minY, b.maxY) });
      endPick();
      return "sent";
    },
    // Escape in the map. True when there was a pick to end.
    cancelPick() { if (!picking) return false; endPick(); return true; }
  };
}

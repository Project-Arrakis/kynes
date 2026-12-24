// sietch.js -- which running instance (sietch) of a map the page shows, and how the page link names it (#213). Pure: no DOM.
//
// The server lists each map's running instances in /api/map/config and in every snapshot: { key: "HaggaBasin-37", partition: 37, name, default }.
// The name is the sietch name the Console reports (or "Hagga Basin 2" when it has none). The page shows one instance at a time.

const INSTANCE_KEY = /^([A-Za-z]{1,20})-([1-9][0-9]{0,5})$/;

export function instancesOf(cfg, type) {
  const list = cfg?.instances?.[type];
  return Array.isArray(list) ? list.filter((i) => i && Number.isInteger(i.partition) && typeof i.name === "string") : [];
}

// The map key a link carries: a type ("HaggaBasin") or an instance ("HaggaBasin-37"), as { type, partition } (partition null for a type), or null.
export function splitMapKey(raw) {
  if (typeof raw !== "string") return null;
  const m = INSTANCE_KEY.exec(raw);
  return m ? { type: m[1], partition: Number(m[2]) } : /^[A-Za-z]{1,20}$/.test(raw) ? { type: raw, partition: null } : null;
}

const defaultOf = (list) => list.find((i) => i.default) || list[0] || null;

// Where a page opened with `#map=<raw>` starts: { type, partition, notice }. The page names a partition to the server only when the link names a
// copy that runs AND the map has two or more copies; otherwise it asks by the type key exactly (the server's default copy), so a one-copy map's
// addresses are what they always were and a renumbered partition cannot break an open page (review H1). A copy that does not run opens the
// default with a notice.
export function resolveStart(cfg, raw) {
  const maps = Array.isArray(cfg?.maps) ? cfg.maps : [];
  const k = splitMapKey(raw);
  const type = k && maps.some((m) => m.key === k.type) ? k.type : maps[0]?.key;
  const list = instancesOf(cfg, type);
  if (!k || k.type !== type || k.partition === null || list.length === 0) return { type, partition: null, notice: "" };
  if (list.some((i) => i.partition === k.partition)) return { type, partition: list.length >= 2 ? k.partition : null, notice: "" };
  return { type, partition: null, notice: noticeFor(list) };
}

function noticeFor(list) {
  const def = defaultOf(list);
  return def ? `That sietch is not running now. Showing ${def.name}.` : "That sietch is not running now.";
}

// When the copy a page is pinned to leaves the list (it stopped, or the map has one copy left): go back to the type key, with a notice; else null.
export function afterStop(list, instance) {
  if (!Number.isInteger(instance) || (Array.isArray(list) && list.some((i) => i.partition === instance))) return null;
  return { partition: null, notice: noticeFor(Array.isArray(list) ? list : []) };
}

// The map key for the page link: the instance only where the map has a choice of two or more, so a map with one instance keeps a link that a
// restart (a new partition id) cannot break.
export function linkMapKey(cfg, type, partition) {
  return partition !== null && partition !== undefined && instancesOf(cfg, type).length >= 2 ? `${type}-${partition}` : type;
}

// The key the page asks the server for: the instance when one is chosen, else the type (the server's default).
export const apiMapKey = (type, partition) => (Number.isInteger(partition) ? `${type}-${partition}` : type);

export function sietchLabel(cfg, type, partition) {
  return instancesOf(cfg, type).find((i) => i.partition === partition)?.name || "";
}

export function defaultPartition(cfg, type) {
  return defaultOf(instancesOf(cfg, type))?.partition ?? null;
}

// The words the panel shows on a map with two or more running sietches while the feed does not tag its objects (#213).
export const NOT_PER_SIETCH = "Live spice fields, ship crashes and roaming worms are not available per sietch yet: the feed does not yet say which sietch they are in.";
export const RESOURCES_NOT_PER_SIETCH = "Live resource state is not available per sietch yet: the places are shown, without which nodes are spent.";
// The operator's interim rule (2026-12-24): on a map with two or more copies, what the feed reports is shown on the default copy only, noted so.
export const FROM_ONE_SIETCH = "Live spice fields, ship crashes and roaming worms: from one sietch, not named yet.";
export const RESOURCES_FROM_ONE_SIETCH = "Live resource state: from one sietch, not named yet.";

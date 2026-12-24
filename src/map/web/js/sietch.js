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

// Where a page opened with `#map=<raw>` starts: { type, partition, notice }. A type (every older link) opens the map's default instance; an
// instance that runs opens it; one that does not opens the default and says so. A server that lists no instances: the map type, as before.
export function resolveStart(cfg, raw) {
  const maps = Array.isArray(cfg?.maps) ? cfg.maps : [];
  const k = splitMapKey(raw);
  const type = k && maps.some((m) => m.key === k.type) ? k.type : maps[0]?.key;
  const list = instancesOf(cfg, type);
  const def = defaultOf(list);
  if (!def) return { type, partition: null, notice: "" };
  if (k && k.type === type && k.partition !== null) {
    if (list.some((i) => i.partition === k.partition)) return { type, partition: k.partition, notice: "" };
    return { type, partition: def.partition, notice: `That sietch is not running now. Showing ${def.name}.` };
  }
  return { type, partition: def.partition, notice: "" };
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

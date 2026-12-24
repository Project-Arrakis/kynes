// instances.js -- the names of the running instances (sietches) of each map, from the Console's partition list (#213).
//
// GET /api/map/partitions (scope maps:read, the scope Kynes already uses for /api/map/poi and /api/map/spice) answers
// { rows: [{ map, partition_id, name, marker_count, alive, ready }] }. Only map, partition_id, name and alive are read, field by field: the
// marker count is never copied (it counts every positioned actor, bases included, which hints at where people live).
//
// `name` is the operator's label for the partition (world_partition.label). Without a label the Console sends the raw map name
// ("Survival_1") or "Partition <id>": those are placeholders, not names, and are dropped here, so the page numbers such instances instead.
//
// Polled every minute. A failed poll keeps the last good list: a Console hiccup never renames or empties the picker.

import { mapKeyForFeed, partitionOf } from "./catalog.js";

const POLL_MS = 60_000;
const MAX_ROWS_PER_MAP = 32;
const MAX_NAME = 48;
const PLACEHOLDER = /^(partition\s+\d+|survival_\d+|deepdesert_\d+|polarcap_\d+|haggabasin|deepdesert|polarcap)$/i;

// A name a visitor may be shown, or null: control characters removed, spaces folded, at most 48 characters (code points), never a placeholder.
export function usableName(value) {
  if (typeof value !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const s = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
  const cut = Array.from(s).slice(0, MAX_NAME).join("").trim(); // whole characters (code points), never half of a pair
  return cut && !PLACEHOLDER.test(cut) ? cut : null;
}

export function createInstanceNames({ client, log = () => {}, timers = { setInterval, clearInterval }, intervalMs = POLL_MS }) {
  let byMap = new Map(); // map type -> [{ partition, name, alive }]
  let timer = null;
  let failing = false;
  let warnedShape = false;
  let listed = false; // the last good answer had at least one row: the hub then trusts the list over a stream partition it does not have

  let emptyOnce = false;
  async function refresh() {
    let body;
    try {
      body = await client.getJson("/api/map/partitions");
    } catch (error) {
      if (!failing) log("map.partitions.failed", { status: error?.status || 0 });
      failing = true;
      return false;
    }
    const rows = Array.isArray(body?.rows) ? body.rows : Array.isArray(body) ? body : null;
    if (!rows) {
      if (!warnedShape) log("map.partitions.unexpected", { note: "the answer has no rows list; the last list is kept" });
      warnedShape = true; failing = true; return false;
    }
    const next = new Map();
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const type = mapKeyForFeed(row.map);
      const partition = typeof row.partition_id === "number" ? partitionOf(row.partition_id) : null;
      if (!type || partition === null) continue;
      const list = next.get(type) || [];
      if (list.length >= MAX_ROWS_PER_MAP || list.some((r) => r.partition === partition)) continue;
      list.push({ partition, name: usableName(row.name), alive: row.alive === true });
      next.set(type, list);
    }
    // one empty answer after a list of copies is not believed at once (a Console that answers while it restarts): the last list is kept
    // until a second empty answer in a row (delta review N5)
    if (next.size === 0 && listed && !emptyOnce) { emptyOnce = true; failing = false; return true; }
    emptyOnce = false;
    byMap = next;
    listed = next.size > 0;
    failing = false; warnedShape = false;
    return true;
  }

  return {
    refresh,
    rows: (type) => (byMap.get(type) || []).map((r) => ({ ...r })),
    listed: () => listed,
    start() { if (timer) return; void refresh(); timer = timers.setInterval(() => { void refresh(); }, intervalMs); },
    stop() { if (timer) timers.clearInterval(timer); timer = null; }
  };
}

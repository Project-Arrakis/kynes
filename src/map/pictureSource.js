// pictureSource.js -- which picture the Console ships for each map (#447).
//
// The Console says it on GET /api/map/markers (`maps.<map>`: `image`, and the rectangle `minX`, `maxX`, `minY`, `maxY`), with the key this service already
// uses for the other map routes. The file name chooses between the pictures of the assets folder; the rectangle is only compared with ours and logged when it
// differs (catalog.js choosePicture). The answer holds every map's entry whatever map is asked for, so the Polar Sink, the smallest, is asked for without its
// fixed places (a Console without it, before v1.4.71, answers for the Hagga Basin instead). Only those entries are read; the rest of the answer (which holds
// players, vehicles and bases) is never copied or logged.
//
// Asked every five minutes (it changes only with a Console update), with a size cap and If-None-Match. A failed read keeps the last answer. Until the first
// answer the picture is chosen from what the install has.

import { MAP_KEYS, consolePicture } from "./catalog.js";

export const PICTURE_POLL_MS = 5 * 60_000;
const MAX_BYTES = 8_000_000;
const QUERY = Object.freeze({ map: "PolarCap", static: "0" });

export function createPictureSource({ client, log = () => {}, timers = { setInterval, clearInterval }, intervalMs = PICTURE_POLL_MS }) {
  let pictures = new Map(); // map key -> { file, minX, maxX, minY, maxY }
  let etag = "";
  let failing = false;
  let timer = null;

  async function refresh() {
    try {
      const r = await client.getJsonConditional("/api/map/markers", QUERY, { etag, maxBytes: MAX_BYTES });
      if (!r.notModified) {
        pictures = new Map(MAP_KEYS.map((key) => [key, consolePicture(key, r.body?.maps?.[key])]));
        etag = r.etag || "";
      }
      failing = false;
    } catch (error) {
      if (!failing) log("map.picture_unreadable", { status: error?.status || 0 });
      failing = true;
    }
  }

  return {
    refresh,
    // What the Console says of the map's picture, { file, minX, maxX, minY, maxY }, or null while it has not said.
    current: (key) => pictures.get(key) ?? null,
    start() { if (timer) return; void refresh(); timer = timers.setInterval(() => { void refresh(); }, intervalMs); },
    stop() { if (timer) timers.clearInterval(timer); timer = null; }
  };
}

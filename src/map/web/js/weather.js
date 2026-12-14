// The "now" line of the map (issue 72, first step): is a storm blowing on this map now, not now, or is that not known. It is never a countdown: the time of the next ordinary storm
// is not in the data the map receives, so nothing here may suggest one.
import { stormWords } from "./stormZones.js";

// known: the server says this map's storms are known (the storm kind is on, the Console's poll is up and answered for this map). live: the items drawn now. scrubbing: a replay is on.
export function weatherLine({ known, live, mapKey, scrubbing = false }) {
  if (scrubbing) return "";
  const w = stormWords(mapKey);
  const name = w ? w.title : "Sandstorm";
  if (!known) return `${name}: unknown`;
  const items = [...live];
  // The Coriolis storm is the bigger one: it is said first when both are there. On the Polar Sink both are a blizzard (names.js), so the word is the map's own.
  if (items.some((o) => o.cat === "coriolis")) return `${w ? w.title : "Coriolis storm"} blowing now`;
  if (items.some((o) => o.cat === "storm")) return `${name} blowing now`;
  return `No ${name.toLowerCase()} now`;
}

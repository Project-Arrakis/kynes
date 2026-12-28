// dynamics.js -- the live dynamics that can be switched off (#208): worms, storms, fallen ships and the states of spice fields. Pure: no DOM.
//
// One table says which live kinds belong to which dynamic and which filter row stands for it. The deployment switches them off for every
// visitor (KYNES_DYNAMIC_WORMS and its three siblings, read from /api/map/config: off means nothing of it is kept, drawn, counted or listed);
// a visitor's own row switch hides the dynamic from the chart and from Prescience, and nothing else changes for them.
export const DYNAMICS = Object.freeze([
  { key: "worms", label: "Sandworms", cats: ["worm", "breach"], row: "live-worm" },
  { key: "storms", label: "Sandstorms", cats: ["storm", "coriolis"], row: "live-storm" },
  { key: "ships", label: "Fallen ships", cats: ["ship"], row: "live-ship" },
  { key: "fields", label: "Spice field states", cats: ["field"], row: null } // a live field has no row of its own: the size rows of the Spice group switch it
]);

const BY_CAT = new Map(DYNAMICS.flatMap((d) => d.cats.map((c) => [c, d.key])));

// The dynamic a live kind belongs to, or null for a kind that is not one of these (the beta draws no other live kind).
export const dynamicOfCat = (cat) => BY_CAT.get(cat) ?? null;

// The dynamics the deployment has switched off, from the page's config. Only a real `false` switches one off: an older server that sends no
// `dynamics` at all, or a value of another kind, leaves everything on.
export function switchedOff(config) {
  const out = new Set();
  const want = config && typeof config === "object" ? config.dynamics : null;
  if (!want || typeof want !== "object") return out;
  for (const d of DYNAMICS) if (want[d.key] === false) out.add(d.key);
  return out;
}

// The dynamics a visitor has hidden with the row switches (`off` is the set of switched-off kind keys).
export function hiddenByRows(off) {
  return new Set(DYNAMICS.filter((d) => d.row && off.has(d.row)).map((d) => d.key));
}

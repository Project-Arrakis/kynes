// The page under test: the fake Console and the map service in one process.
//
//   node browser/server.js --port 8080 [--clock 2026-01-15T12:00:05Z] [--two-sietches] [--host-layers] [--fiefs] [--hazards] [--restarted]
//
// --clock starts the process's clock at that moment and freezes the invented world (nothing moves, no field
// changes phase), so two runs draw the same picture. Without it the fake world runs as usual.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { breachSnap, feedSnap, roamEvents, startFakeConsole, stormSpawnEvents } from "../scripts/map-fake-console.js";
import { writeFakeFiefs } from "../scripts/fake-fiefs.js";
import { fakeHazardAreas, SPOT } from "../scripts/fake-hazards.js";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const port = arg("port", "8080");
const clock = arg("clock", "");

const at = clock ? Date.parse(clock) : null;
if (clock) {
  const real = Date.now.bind(Date);
  const offset = at - real();
  Date.now = () => real() + offset;
}

const fake = await startFakeConsole({
  port: 0,
  twoSietches: process.argv.includes("--two-sietches"), // a second Hagga Basin sietch: the Map button then names one
  ...(clock ? { feed: () => feedSnap(at), breaches: () => breachSnap(at), stormSpawns: () => stormSpawnEvents(at), roamers: () => roamEvents(at) } : {}),
  ...(process.argv.includes("--restarted") ? { notReady: ["DeepDesert"], roamers: () => [] } : {}) // #517: the Deep Desert's server has just restarted
});
if (clock) for (const o of fake.world) o.speed = 0;

// The fake Console's key is a made-up test value; the same one serves as the fake feed's token.
const keyFile = join(mkdtempSync(join(tmpdir(), "kynes-browser-")), "key");
writeFileSync(keyFile, fake.key);

// --hazards: an invented places file with hazard areas (#460), and one drumsand dot where the first area lies.
const hazardsFile = () => {
  const file = join(mkdtempSync(join(tmpdir(), "kynes-hazards-")), "places.json");
  const dot = { id: "drum", type: "hazard", subtype: "Hazard_Drumsand", subtypeLabel: "Drumsand zone", x: SPOT.x, y: SPOT.y };
  writeFileSync(file, JSON.stringify({ HaggaBasin: [dot], hazardAreas: { HaggaBasin: fakeHazardAreas(600) } }));
  return file;
};

// Nothing from the caller's own settings: a places file, a field list or a folder of map pictures set in a
// developer's shell would end up in the reference pictures, which hold invented data only.
for (const name of Object.keys(process.env)) if (/^(KYNES|MENTAT_MAP)_/.test(name)) delete process.env[name];

Object.assign(process.env, {
  KYNES_CONSOLE_URL: fake.url,
  KYNES_API_KEY_FILE: keyFile,
  KYNES_FEED_URL: fake.url,
  KYNES_FEED_TOKEN_FILE: keyFile,
  KYNES_HOST: "127.0.0.1",
  KYNES_PORT: port,
  // The checks open hundreds of pages from one machine. Each page names its own invented visitor address in
  // this header, so the per-visitor request budget does not turn the run into refusals.
  KYNES_CLIENT_IP_HEADER: "x-test-visitor",
  KYNES_CLIENT_IP_HEADER_OVERWRITTEN: "1",
  ...(process.argv.includes("--host-layers") ? { KYNES_FRAME_SELF: "1", KYNES_HOST_LAYERS: "1" } : {}), // a page may frame the map and add layers
  ...(process.argv.includes("--fiefs") ? { KYNES_FIEFS_DIR: writeFakeFiefs(mkdtempSync(join(tmpdir(), "kynes-fiefs-"))) } : {}), // an invented list of members' sub-fiefs (#449)
  ...(process.argv.includes("--hazards") ? { KYNES_PLACES_FILE: hazardsFile() } : {}), // invented hazard areas (#460)
  KYNES_MAX_VIEWERS: "500",
  KYNES_MAX_VIEWERS_PER_IP: "100"
});

await import("../src/map/main.js");

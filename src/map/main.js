// main.js -- starts the public map service:  node src/map/main.js
// Runs as its own process, so a crash or a flood on the public page cannot reach anything else, and it
// holds no token other than the Console keys.

import { loadMapConfig, MapConfigError, signInAddressWarning, hostLayersWarning, fiefsWarning } from "./config.js";
import { createConsoleClient } from "./consoleClient.js";
import { createFeedSource } from "./feedSource.js";
import { createLayoutSource } from "./layoutSource.js";
import { createObjectsSource } from "./objectsSource.js";
import { createPictureSource } from "./pictureSource.js";
import { createResourceSource } from "./resourceSource.js";
import { createRealtimeHub } from "./realtimeHub.js";
import { createLoopDelay } from "./loopDelay.js";
import { createInstanceNames } from "./instances.js";
import { createStaticStore, createPlacesLoader } from "./staticStore.js";
import { createSpiceFieldsLoader } from "./spiceFields.js";
import { createFiefs } from "./fiefs.js";
import { MAP_KEYS } from "./catalog.js";
import { createMapApp } from "./server.js";
import { createAuth } from "./auth.js";
import { createOwnedSource } from "./ownedSource.js";
import { createPinnedFetch } from "./pinnedFetch.js";
import { logInfo, logWarn, logError } from "../logger.js";

let config;
try {
  config = loadMapConfig();
} catch (error) {
  if (error instanceof MapConfigError) {
    console.error(`map: ${error.message}`);
    process.exit(2);
  }
  throw error;
}

// Names only, never values. The old MENTAT_MAP_* names keep working; the KYNES_ name is the one to use.
if (config.deprecatedSettings.length) logWarn("map.deprecated_settings", { note: "these MENTAT_MAP_* names still work but are deprecated; rename each to its KYNES_* name", names: config.deprecatedSettings });
if (config.shadowedSettings.length) logWarn("map.shadowed_settings", { note: "both names are set; the KYNES_* value is used and the MENTAT_MAP_* one is ignored", names: config.shadowedSettings });
{ const note = signInAddressWarning(config); if (note) logWarn("map.signin_no_client_ip_header", { note }); }
{ const note = hostLayersWarning(config); if (note) logWarn("map.host_layers_on", { note }); }
{ const note = fiefsWarning(config); if (note) logWarn("map.fiefs_on", { note }); }
if (config.defaultInstanceIgnored) logInfo("map.default_instance_ignored", { note: "an entry of KYNES_DEFAULT_INSTANCE is not <map>-<partition id> (one per map); it is left out" });
if (config.ddLayoutIgnored) logInfo("map.dd_layout_ignored", { note: "KYNES_DD_LAYOUT is not a whole number from 0 to 11; it is ignored and the Console's layout is used" });

// A pinned link uses TLS 1.3 and trusts only the certificate the operator pinned; an unpinned one uses plain fetch.
const consoleFetch = config.consolePins ? createPinnedFetch(config.consolePins) : undefined;
const client = createConsoleClient({ baseUrl: config.consoleUrl, apiKey: config.apiKey, fetchImpl: consoleFetch });
const log = (event, fields) => logInfo(event, fields);
// The names of each map's running instances (sietches), from the Console's partition list (maps:read), polled every minute (#213).
const instanceNames = createInstanceNames({ client, log });
// The live Deep Desert layout (#20): the Console's `coriolisLayout`, or KYNES_DD_LAYOUT when that is set.
const layoutSource = createLayoutSource({ client, override: config.ddLayout, log });
// Which picture the Console ships for each map (#447).
const pictureSource = createPictureSource({ client, log });
const hub = createRealtimeHub({
  client, allowedKinds: config.publicKinds, feedKinds: config.feed?.kinds || [], pushHz: config.pushHz, maxObjects: config.maxObjects, log, loopDelay: createLoopDelay(),
  defaultInstances: config.defaultInstances, names: instanceNames,
  listStopped: config.hostLayers === true
});
// The feed's live resource list (ore, scrap, plants), asked for on demand with a short time limit so a slow feed never holds the page up.
const resources = config.feed
  ? createResourceSource({ client: createConsoleClient({ baseUrl: config.feed.url, apiKey: config.feed.token, fetchImpl: config.feed.pins ? createPinnedFetch(config.feed.pins) : undefined, timeoutMs: 6000 }), log, split: config.feed.split })
  : null;
let app = null; // made below: the store asks it which picture is drawn, on a visitor's request only
const store = createStaticStore({
  frame: (key) => app?.locals.drawnFrame(key),
  client, publicTypes: config.publicTypes, log,
  places: createPlacesLoader(config.placesFile, { log }), layout: () => layoutSource.current(), resources,
  spiceFields: createSpiceFieldsLoader(config.spiceFieldsFile, { log })
});
// Sign-in is off unless all three settings are present (see docs/map.md "Sign-in").
const auth = config.signIn ? createAuth({ publicUrl: config.signIn.publicUrl, secret: config.signIn.secret, ttlMs: config.signIn.sessionHours * 3_600_000, notBefore: config.signIn.notBefore, basePath: config.basePath }) : null;
const owned = config.signIn
  ? createOwnedSource({ client: createConsoleClient({ baseUrl: config.consoleUrl, apiKey: config.signIn.ownedKey, fetchImpl: consoleFetch }) })
  : null;
const fiefs = config.fiefsDir ? createFiefs(config.fiefsDir, { mapKeys: MAP_KEYS, log }) : null; // the members' sub-fiefs (#449)
app = createMapApp({ config, fiefs, hub, store, auth, owned, layout: () => layoutSource.current(), picture: (key) => pictureSource.current(key) });

const server = app.listen(config.port, config.host, () => {
  logInfo("map.listening", { host: config.host, port: config.port, kinds: config.publicKinds, feed: Boolean(config.feed), signIn: Boolean(config.signIn), assets: Boolean(config.assetsDir) });
});
hub.start();
instanceNames.start();
layoutSource.start();
pictureSource.start();
const feedSource = config.feed
  ? createFeedSource({ client: createConsoleClient({ baseUrl: config.feed.url, apiKey: config.feed.token, fetchImpl: config.feed.pins ? createPinnedFetch(config.feed.pins) : undefined }), hub, split: config.feed.split, log })
  : null;
feedSource?.start();
// The Console's objects route carries what its live stream does not: storms and the Coriolis storm.
const objectsSource = createObjectsSource({ client, hub, log });
objectsSource.start();

function shutdown() {
  feedSource?.stop();
  objectsSource.stop();
  instanceNames.stop();
  layoutSource.stop();
  pictureSource.stop();
  hub.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("unhandledRejection", (error) => logError("map.unhandled_rejection", error));

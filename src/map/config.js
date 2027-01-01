// config.js -- environment parsing for the public Dune map service.
//
// The map service is one process with its own port. It holds one read-only
// Console API key and nothing else of value. Every setting is validated at start so a
// typo fails loudly instead of quietly widening what the public can see.

import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { isIP } from "node:net";
import { isAbsolute, normalize, parse } from "node:path";
import { SecretFileError, createSecretReader } from "./secretFile.js";
import { PinError, loadPins } from "./pinnedFetch.js";
import { resolveSettings } from "./env.js";
import { parseMapParam } from "./catalog.js";

// A secret reader that fails with a config error that says why (an age problem), and with the plain
// "could not be read" otherwise.
function readText(readFile, file, setting) {
  try {
    return String(readFile(file, "utf8")).trim();
  } catch (error) {
    if (error instanceof SecretFileError) throw new MapConfigError(`${setting}: ${error.message}`);
    throw new MapConfigError(`${setting} could not be read.`);
  }
}

// What the Console's realtime stream can carry (console/api/src/services/realtime.js).
export const REALTIME_KINDS = Object.freeze(["worm", "storm", "coriolis", "npc", "civilian", "vehicle", "player"]);

// What /api/map/poi and /api/map/spice can carry. Actor rows (players, bases,
// storage, vehicles) are NOT in this list: the service never calls the route
// that returns them, so they cannot leak by a filter bug.
export const STATIC_TYPES = Object.freeze([
  "spice", "spice_active", "flour_sand",
  "ore", "scrap", "flora",
  "poi", "house_representative", "trainer", "fortress", "hazard", "enemy"
]);

// Safe defaults for a PUBLIC page: the world and its dangers, nobody's
// whereabouts. Players and vehicles reveal where people are (and so where
// their bases are); the operator must opt in to either, by name. Soldiers,
// infected and civilians (npc, civilian) are not here either: the page never
// draws them, so sending them only costs memory and bandwidth.
export const DEFAULT_PUBLIC_KINDS = Object.freeze(["worm", "storm", "coriolis"]);

// What the optional second source (a reader on the game host,
// see docs/map.md "Feed contract") may add. States are allow-listed too.
export const FEED_KINDS = Object.freeze(["field", "ship", "worm", "storm-spawn", "roam"]);
export const FEED_STATES = Object.freeze({
  field: Object.freeze(["pre", "bloom", "post"]),
  // A ship is shown while it falls, while it has come down and waits to land (the feed contract: no character has come within about 3 km
  // since its fall) and once it has landed. "waiting" depends on players; it is accepted on the operator's request of 2026-12-24 to have
  // every dynamic on (#207), and the feed sends it only when its own switch is on. A switch for the dynamics is #208.
  ship: Object.freeze(["falling", "landed", "waiting"]),
  // A worm breach: its whole lifecycle, and nothing about why (see web/js/breach.js).
  worm: Object.freeze(["breaching", "breached", "gone"])
});

const KEY_PATTERN = /^dak_[0-9a-f]{8}_[A-Za-z0-9_-]+$/;

export class MapConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "MapConfigError";
  }
}

function list(value, fallback, allowed, name) {
  if (value === undefined || value === null || String(value).trim() === "") return [...fallback];
  const items = [...new Set(String(value).split(",").map((s) => s.trim()).filter(Boolean))];
  for (const item of items) {
    if (!allowed.includes(item)) throw new MapConfigError(`${name}: unknown value "${item.slice(0, 40)}". Allowed: ${allowed.join(", ")}.`);
  }
  return items;
}

function int(value, fallback, { min, max, name }) {
  if (value === undefined || String(value).trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new MapConfigError(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

// Requests per minute per visitor address for the page, pictures and /healthz (the API has its own budget).
// There is no way to turn it off: unset or blank means the default (a blank value counts as not given, as everywhere
// else in the settings and as int() does), and anything else that is not a whole number in range (0, off, a word,
// 0600, 1e3) stops the service at start instead of quietly meaning "unlimited". `name` is the setting the operator
// actually wrote (KYNES_STATIC_RATE or its old alias), so the message points at the right one.
export const DEFAULT_STATIC_RATE = 600;
export function parseStaticRate(value, name = "KYNES_STATIC_RATE") {
  if (value === undefined || value === null || String(value).trim() === "") return DEFAULT_STATIC_RATE;
  const raw = String(value).trim();
  const n = Number(raw);
  if (!/^[1-9]\d{0,8}$/.test(raw) || n < 10 || n > 100000) {
    throw new MapConfigError(`${name} must be a whole number from 10 to 100000 (requests per minute per address). It cannot be turned off.`);
  }
  return n;
}

// Plain http carries the API key, so it is accepted only where the traffic
// cannot leave the operator's own network: loopback, private ranges, or a
// bare/.local/.internal host name (a service network). Anything else
// must be https.
export function isPrivateHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const family = isIP(host);
  if (family === 4) {
    const [a, b] = host.split(".").map(Number);
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (family === 6) return host === "::1" || /^f[cd]/.test(host);
  return !host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan");
}

// KYNES_BASE_PATH (#118): empty (the map is served at the root of its own host), or the path prefix it is served and embedded under, such as /map.
// It starts with / and does not end with one, and holds only letters, digits, - and _ between slashes: nothing that could mean a different place to a
// proxy, a browser or this service (no dots, no percent signs, no query, no spaces). The message never repeats a bad value.
const BASE_PATH = /^(?:\/[A-Za-z0-9_-]+)+$/;
export function parseBasePath(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "";
  if (text.length > 100 || !BASE_PATH.test(text)) {
    throw new MapConfigError("KYNES_BASE_PATH must be empty or a path prefix such as /kynes: it starts with / and does not end with /, and holds only letters, digits, - and _ between the slashes (at most 100 characters).");
  }
  return text;
}

// KYNES_EXTRA_CSS_FILE (#137): one optional local stylesheet for an embedder. Read once, at start: at most 64 KiB, valid UTF-8, no NUL byte. The service serves it at /extra.css
// (under the base path) and the page links it after map.css, so the policy stays style-src 'self'. Unset: null, and the page is exactly what it was. The messages never repeat the path.
export const EXTRA_CSS_MAX_BYTES = 64 * 1024;
const realExtraCssIo = {
  stat: (path) => statSync(path),
  realpath: (path) => realpathSync(path),
  // Reads at most `max` bytes from the open file, so a file that grows (or a source that never ends) cannot fill memory.
  read(path, max) {
    const fd = openSync(path, "r");
    try {
      const buffer = Buffer.alloc(max);
      let n = 0;
      while (n < max) { const got = readSync(fd, buffer, n, max - n, null); if (got === 0) break; n += got; }
      return buffer.subarray(0, n);
    } finally { closeSync(fd); }
  }
};
// `secretFiles`: the other *_FILE settings that are configured, as { name, path }: the stylesheet is served to everybody, so it must never be one of them (by realpath, so a
// symlink does not get round it). Messages name the setting, never the path.
export function readExtraCss(file, { io = realExtraCssIo, secretFiles = [] } = {}) {
  const path = String(file ?? "").trim();
  if (path === "") return null;
  if (!/\.css$/i.test(path)) throw new MapConfigError("KYNES_EXTRA_CSS_FILE must name a file whose name ends in .css.");
  let bytes;
  try {
    // judged before anything is read: a FIFO, a device or a folder is refused, and so is a file already larger than the limit
    const info = io.stat(path);
    if (!info.isFile()) throw new MapConfigError("KYNES_EXTRA_CSS_FILE must be a regular file.");
    if (info.size > EXTRA_CSS_MAX_BYTES) throw new MapConfigError(`KYNES_EXTRA_CSS_FILE is too large: at most ${EXTRA_CSS_MAX_BYTES / 1024} KiB.`);
    let real;
    try { real = io.realpath(path); } catch { real = path; }
    for (const other of secretFiles) {
      let otherReal;
      try { otherReal = io.realpath(other.path); } catch { continue; }
      if (otherReal === real) throw new MapConfigError(`KYNES_EXTRA_CSS_FILE must not be the same file as ${other.name}: the stylesheet is served to everybody.`);
    }
    bytes = Buffer.from(io.read(path, EXTRA_CSS_MAX_BYTES + 1));
  } catch (error) {
    if (error instanceof MapConfigError) throw error;
    throw new MapConfigError("KYNES_EXTRA_CSS_FILE could not be read (it must be a file the service can read).");
  }
  if (bytes.length > EXTRA_CSS_MAX_BYTES) throw new MapConfigError(`KYNES_EXTRA_CSS_FILE is too large: at most ${EXTRA_CSS_MAX_BYTES / 1024} KiB.`);
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new MapConfigError("KYNES_EXTRA_CSS_FILE must be UTF-8 text."); }
  if (text.includes("\u0000")) throw new MapConfigError("KYNES_EXTRA_CSS_FILE must be text: it holds a NUL byte.");
  return { text, tag: `"${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}"` };
}

export function parseServiceUrl(value, name = "KYNES_CONSOLE_URL") {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new MapConfigError(`${name} must be an absolute URL such as http://10.0.0.10:8088.`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new MapConfigError(`${name} must not contain a user name, password, query or fragment.`);
  }
  if (url.protocol === "http:") {
    if (!isPrivateHost(url.hostname)) {
      throw new MapConfigError(`${name}: plain http is accepted only for a loopback, private-network or internal host name, because the API key travels in it. Use https.`);
    }
  } else if (url.protocol !== "https:") {
    throw new MapConfigError(`${name} must use http (private network only) or https.`);
  }
  if (url.pathname !== "/") throw new MapConfigError(`${name} must not have a path.`);
  return url;
}

export const parseConsoleUrl = (value) => parseServiceUrl(value, "KYNES_CONSOLE_URL");

export function readApiKey(file, readFile = readFileSync) {
  if (!file) throw new MapConfigError("KYNES_API_KEY_FILE is required (a file holding one Console API key, a line starting with dak_).");
  const text = readText(readFile, file, "KYNES_API_KEY_FILE");
  if (!KEY_PATTERN.test(text)) throw new MapConfigError("KYNES_API_KEY_FILE does not hold a Console API key (one line starting with dak_).");
  return text;
}

// The feed has its own bearer token: one line, printable, no spaces.
export function readFeedToken(file, readFile = readFileSync) {
  const text = readText(readFile, file, "KYNES_FEED_TOKEN_FILE");
  if (!/^[A-Za-z0-9._~+/=-]{16,256}$/.test(text)) throw new MapConfigError("KYNES_FEED_TOKEN_FILE must hold one token of 16 to 256 URL-safe characters.");
  return text;
}

// Where the "back to the home page" link goes: an absolute https address
// without credentials, or empty (no link).
export function parseHomeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let url;
  try { url = new URL(raw); } catch { throw new MapConfigError("KYNES_HOME_URL must be an absolute https address."); }
  if (url.protocol !== "https:" || url.username || url.password) throw new MapConfigError("KYNES_HOME_URL must be an https address without a user name or password.");
  return url.href;
}

// Optional sign-in (Steam) and the private "your bases and vehicles" layer. All three
// settings together switch it on; any one alone is a configuration mistake.
export function readSecret(file, readFile = readFileSync) {
  const text = readText(readFile, file, "KYNES_SESSION_SECRET_FILE");
  if (!/^[A-Za-z0-9._~+/=-]{32,256}$/.test(text)) throw new MapConfigError("KYNES_SESSION_SECRET_FILE must hold one secret of 32 to 256 URL-safe characters.");
  return text;
}

// Sessions issued before this time are refused: an ISO date such as 2026-12-07T08:00:00Z. Empty means no cut-off.
export function parseNotBefore(value) {
  const raw = String(value || "").trim();
  if (!raw) return 0;
  const t = Date.parse(raw);
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw) || !Number.isFinite(t)) throw new MapConfigError("KYNES_SESSIONS_NOT_BEFORE must be a date such as 2026-12-07T08:00:00Z.");
  return t;
}

// The live Deep Desert layout, 0 to 11 (see docs/map.md). Unset or anything else means "not named": the flat picture stays.
// Never throws: a typo must not stop the service, it only leaves the old picture.
export function parseDdLayout(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d{1,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 0 && n < 12 ? n : null;
}

// KYNES_DEFAULT_INSTANCE: a comma-separated list of instance keys, at most one per map type. Returns { map: { type: partition }, ignored }.
export function parseDefaultInstances(value) {
  const map = {};
  let ignored = false;
  for (const part of String(value ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 16)) {
    const k = parseMapParam(part);
    if (!k || k.partition === null || Object.hasOwn(map, k.type)) { ignored = true; continue; }
    map[k.type] = k.partition;
  }
  return { map, ignored };
}

export function parsePublicUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new MapConfigError("KYNES_PUBLIC_URL must be an absolute https address, such as https://kynes.example.org."); }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new MapConfigError("KYNES_PUBLIC_URL must be the bare https origin of the public page (http only for localhost).");
  }
  return url.origin;
}

// A link is "pinned" when its certificate file is set: https only, TLS 1.3 only, and only that certificate is trusted
// (see pinnedFetch.js). KYNES_REQUIRE_TLS=1 refuses plain http on both links even without a pin.
function linkTls(name, url, certFile, requireTls, readPlain) {
  const file = String(certFile || "").trim();
  if ((file || requireTls) && url.protocol !== "https:") {
    throw new MapConfigError(`${name} must be an https address when a certificate pin or KYNES_REQUIRE_TLS is set.`);
  }
  if (!file) return null;
  try {
    return loadPins(file, { readFile: readPlain });
  } catch (error) {
    if (error instanceof PinError) throw new MapConfigError(`${name}: ${error.message}`);
    throw error;
  }
}

// A yes/no setting. Empty or 0/false/no is off, 1/true/yes is on; anything else is a mistake, and a mistake must fail
// loudly (a typo must never silently mean "off" for a safety switch, or "on" for a trust switch).
export function parseFlag(value, name) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "" || /^(0|false|no)$/.test(raw)) return false;
  if (/^(1|true|yes)$/.test(raw)) return true;
  throw new MapConfigError(`${name} must be 1 or 0 (yes or no).`);
}

// A switch that is ON unless it is told otherwise (#208): empty or not set is on, 0/false/no is off, 1/true/yes is on, anything else is a mistake
// and stops the service (a typo must never silently switch a dynamic off).
export function parseSwitch(value, name) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "" || /^(1|true|yes)$/.test(raw)) return true;
  if (/^(0|false|no)$/.test(raw)) return false;
  throw new MapConfigError(`${name} must be 1 or 0 (yes or no).`);
}

// Sign-in is on but no header names the visitor's address: behind a proxy or tunnel every visitor then looks like one, and one visitor may spend only five of the
// 60 Steam calls a minute (#190), so one person making five forged returns a minute would block everyone's sign-in. Said once at start, by reason only (no address).
export function signInAddressWarning(config) {
  if (!config?.signIn || config.clientIpHeader) return null;
  return "sign-in is on but KYNES_CLIENT_IP_HEADER is not set: behind a proxy or tunnel all visitors count as one and share five Steam calls a minute, so a few failed returns block every sign-in; name the header your proxy or tunnel sets (and set KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1), or ignore this if the service is reached directly";
}

// The framing page may add layers (#445): said once at start, because such a page is meant for signed-in people of the host, never for the public.
export function hostLayersWarning(config) {
  if (!config?.hostLayers) return null;
  return "KYNES_HOST_LAYERS is on: a page of the same origin that frames the map can add layers of its own to it, so this install is meant to sit behind the login of that site and not to be a public page";
}

// KYNES_FIEFS_DIR (#449): the folder of the members' sub-fiefs (fiefs.json and pictures/), anywhere the service can read, a mounted drive included. A whole
// disk and the system's own folders are refused, so a slip of the pen never points the map at them. A folder that is not there (a drive that is not mounted)
// does not stop the map: it then shows no sub-fiefs. The message never repeats the path.
const SYSTEM_DIRS = /^\/(?:bin|boot|dev|etc|lib|lib32|lib64|libx32|proc|root|run|sbin|sys|usr)(?:\/|$)/;
// Where a link leads is judged by the first read (fiefs.js), not here: a look at a drive that hangs would hold the whole service up before it listens.
export const isSystemFolder = (path) => path === parse(path).root || SYSTEM_DIRS.test(path);
export function parseFiefsDir(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "";
  if (text.includes("\u0000") || !isAbsolute(text)) throw new MapConfigError("KYNES_FIEFS_DIR must be an absolute path to a folder.");
  const path = normalize(text).replace(/(?<=[^\\/:])[\\/]+$/, "");
  if (isSystemFolder(path)) throw new MapConfigError("KYNES_FIEFS_DIR must be a folder of its own, not a whole disk or a system folder.");
  return path;
}

// Members' names and where they live are shown to everybody who can open the map (#449): said once at start.
export function fiefsWarning(config) {
  if (!config?.fiefsDir) return null;
  return "KYNES_FIEFS_DIR is set: everybody who can open this map sees the sub-fiefs in that folder, with the members' names, characters, positions and pictures";
}

export function loadMapConfig(rawEnv = process.env, { readFile, readPlain = readFileSync } = {}) {
  // Old MENTAT_MAP_* names are accepted as deprecated aliases (see env.js); the new name wins.
  const { env, deprecated, shadowed } = resolveSettings(rawEnv);
  readFile = readFile || createSecretReader(env);
  const consoleUrl = parseConsoleUrl(env.KYNES_CONSOLE_URL);
  const requireTls = parseFlag(env.KYNES_REQUIRE_TLS, "KYNES_REQUIRE_TLS");
  const consolePins = linkTls("KYNES_CONSOLE_URL", consoleUrl, env.KYNES_CONSOLE_CERT_FILE, requireTls, readPlain);
  const apiKey = readApiKey(env.KYNES_API_KEY_FILE, readFile);
  const host = String(env.KYNES_HOST || "127.0.0.1").trim();
  const publicKinds = list(env.KYNES_PUBLIC_KINDS, DEFAULT_PUBLIC_KINDS, REALTIME_KINDS, "KYNES_PUBLIC_KINDS");
  const publicTypes = list(env.KYNES_PUBLIC_TYPES, STATIC_TYPES, STATIC_TYPES, "KYNES_PUBLIC_TYPES");
  const trustHeader = String(env.KYNES_CLIENT_IP_HEADER || "").trim().toLowerCase();
  if (trustHeader && !/^[a-z0-9-]{1,64}$/.test(trustHeader)) throw new MapConfigError("KYNES_CLIENT_IP_HEADER must be a header name such as cf-connecting-ip.");
  // A header the visitor can send is a header the visitor can forge. It is trusted only when the operator also says
  // that every request comes through a proxy or tunnel that overwrites it. Setting only one of the two is refused.
  const headerOverwritten = parseFlag(env.KYNES_CLIENT_IP_HEADER_OVERWRITTEN, "KYNES_CLIENT_IP_HEADER_OVERWRITTEN");
  if (trustHeader && !headerOverwritten) {
    throw new MapConfigError("KYNES_CLIENT_IP_HEADER is set, but the service trusts that header only when KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1 says every request comes through a proxy or tunnel that overwrites it (and that nothing else can reach this port). Set it, or clear KYNES_CLIENT_IP_HEADER.");
  }
  if (headerOverwritten && !trustHeader) throw new MapConfigError("KYNES_CLIENT_IP_HEADER_OVERWRITTEN is set but KYNES_CLIENT_IP_HEADER is not; name the header, or clear this setting.");
  // Optional second source (spice-field state, fallen ships). Off unless a URL is set.
  const feedRaw = String(env.KYNES_FEED_URL || "").trim();
  let feed = null;
  if (feedRaw) {
    if (!env.KYNES_FEED_TOKEN_FILE) throw new MapConfigError("KYNES_FEED_TOKEN_FILE is required when KYNES_FEED_URL is set.");
    const feedUrl = parseServiceUrl(feedRaw, "KYNES_FEED_URL");
    feed = {
      url: feedUrl.href,
      pins: linkTls("KYNES_FEED_URL", feedUrl, env.KYNES_FEED_CERT_FILE, requireTls, readPlain),
      token: readFeedToken(env.KYNES_FEED_TOKEN_FILE, readFile),
      kinds: list(env.KYNES_FEED_KINDS, FEED_KINDS, FEED_KINDS, "KYNES_FEED_KINDS"),
      // 1: ask the feed for its stream split by instance (?split=partition), so its objects carry the tag `pt`. Default off: switch it on after the feed's own switches are on.
      split: parseFlag(env.KYNES_FEED_SPLIT, "KYNES_FEED_SPLIT")
    };
  }
  // Optional second Console key (ownedmap:read only), the session secret and the public address.
  const signInSet = [env.KYNES_PUBLIC_URL, env.KYNES_SESSION_SECRET_FILE, env.KYNES_OWNED_KEY_FILE].map((v) => String(v || "").trim());
  let signIn = null;
  if (signInSet.some(Boolean)) {
    if (!signInSet.every(Boolean)) throw new MapConfigError("Sign-in needs KYNES_PUBLIC_URL, KYNES_SESSION_SECRET_FILE and KYNES_OWNED_KEY_FILE together.");
    const ownedKey = readApiKey(signInSet[2], readFile);
    if (ownedKey === apiKey) throw new MapConfigError("KYNES_OWNED_KEY_FILE must hold a different key from KYNES_API_KEY_FILE (the public key must never gain the owned route).");
    signIn = {
      publicUrl: parsePublicUrl(signInSet[0]),
      secret: readSecret(signInSet[1], readFile),
      ownedKey,
      sessionHours: int(env.KYNES_SESSION_HOURS, 12, { min: 1, max: 168, name: "KYNES_SESSION_HOURS" }),
      notBefore: parseNotBefore(env.KYNES_SESSIONS_NOT_BEFORE)
    };
  }
  const frameSelf = parseFlag(env.KYNES_FRAME_SELF, "KYNES_FRAME_SELF");
  const hostLayers = parseFlag(env.KYNES_HOST_LAYERS, "KYNES_HOST_LAYERS");
  if (hostLayers && !frameSelf) throw new MapConfigError("KYNES_HOST_LAYERS=1 needs KYNES_FRAME_SELF=1: the layers come from a page of the same origin that shows the map in a frame.");
  if (hostLayers && signIn) throw new MapConfigError("KYNES_HOST_LAYERS=1 cannot be used together with the player sign-in (KYNES_PUBLIC_URL, KYNES_SESSION_SECRET_FILE, KYNES_OWNED_KEY_FILE): the players' map and a host's layers never share an install.");
  return {
    deprecatedSettings: deprecated,
    shadowedSettings: shadowed,
    signIn,
    feed,
    host,
    port: int(env.KYNES_PORT, 3102, { min: 1, max: 65535, name: "KYNES_PORT" }),
    consoleUrl: consoleUrl.href,
    consolePins,
    apiKey,
    assetsDir: String(env.KYNES_ASSETS_DIR || "").trim(),
    // Optional JSON file of extra fixed places (see docs/map.md). Same sanitiser as the Console's rows.
    placesFile: String(env.KYNES_PLACES_FILE || "").trim(),
    // Optional JSON file of the spice fields of each Deep Desert layout (#372, see docs/map.md).
    spiceFieldsFile: String(env.KYNES_SPICE_FIELDS_FILE || "").trim(),
    fiefsDir: parseFiefsDir(env.KYNES_FIEFS_DIR), // #449: the members' sub-fiefs; empty: off
    // Which running instance a link without one (#map=HaggaBasin, the pinned portal page) opens, per map: "HaggaBasin-37,DeepDesert-8" (#213).
    // Unset, or that instance not running: the lowest running partition. A bad entry is left out and reported, never stops the service.
    defaultInstances: parseDefaultInstances(env.KYNES_DEFAULT_INSTANCE).map,
    defaultInstanceIgnored: parseDefaultInstances(env.KYNES_DEFAULT_INSTANCE).ignored,
    ddLayout: parseDdLayout(env.KYNES_DD_LAYOUT),
    ddLayoutIgnored: String(env.KYNES_DD_LAYOUT || "").trim() !== "" && parseDdLayout(env.KYNES_DD_LAYOUT) === null,
    publicKinds,
    publicTypes,
    pushHz: int(env.KYNES_PUSH_HZ, 2, { min: 1, max: 10, name: "KYNES_PUSH_HZ" }),
    maxViewers: int(env.KYNES_MAX_VIEWERS, 200, { min: 1, max: 5000, name: "KYNES_MAX_VIEWERS" }),
    maxViewersPerIp: int(env.KYNES_MAX_VIEWERS_PER_IP, 4, { min: 1, max: 100, name: "KYNES_MAX_VIEWERS_PER_IP" }),
    maxObjects: int(env.KYNES_MAX_OBJECTS, 5000, { min: 100, max: 100000, name: "KYNES_MAX_OBJECTS" }),
    // Visual aids only; the game does not report either radius.
    stormRadiusUu: int(env.KYNES_STORM_RADIUS_UU, 424000, { min: 1000, max: 2000000, name: "KYNES_STORM_RADIUS_UU" }),
    wormRingUu: int(env.KYNES_WORM_RING_UU, 20000, { min: 1000, max: 500000, name: "KYNES_WORM_RING_UU" }),
    // A bad value is reported under the name that supplied it (the old alias is used only when the new name is not given).
    staticRate: parseStaticRate(env.KYNES_STATIC_RATE, deprecated.includes("MENTAT_MAP_STATIC_RATE") ? "MENTAT_MAP_STATIC_RATE" : "KYNES_STATIC_RATE"),
    clientIpHeader: trustHeader,
    homeUrl: parseHomeUrl(env.KYNES_HOME_URL),
    basePath: parseBasePath(env.KYNES_BASE_PATH),
    extraCss: readExtraCss(env.KYNES_EXTRA_CSS_FILE, { secretFiles: Object.entries(env).filter(([k, v]) => /^KYNES_.+_FILE$/.test(k) && k !== "KYNES_EXTRA_CSS_FILE" && String(v || "").trim()).map(([k, v]) => ({ name: k, path: String(v).trim() })) }), // #137
    // #208: one switch per live dynamic, all on by default; /api/map/config tells the page, which then keeps, draws, counts and lists none of an off one
    dynamics: {
      worms: parseSwitch(env.KYNES_DYNAMIC_WORMS, "KYNES_DYNAMIC_WORMS"),
      storms: parseSwitch(env.KYNES_DYNAMIC_STORMS, "KYNES_DYNAMIC_STORMS"),
      ships: parseSwitch(env.KYNES_DYNAMIC_SHIPS, "KYNES_DYNAMIC_SHIPS"),
      fields: parseSwitch(env.KYNES_DYNAMIC_FIELDS, "KYNES_DYNAMIC_FIELDS")
    },
    frameSelf, // 1: pages of the same origin may frame the map (#119); default off
    hostLayers // 1: the framing page may add its own layers (#445); default off
  };
}

// env.js -- the names of the map service's settings, and the old names that still work.
//
// Every setting is read as KYNES_<NAME>. Before the service moved to its own repository the same
// settings were called MENTAT_MAP_<NAME>. The old names are accepted as deprecated aliases so an
// existing install keeps working unchanged:
//   - a setting given only under its old name is used, and the service logs one warning that lists
//     the old names it saw (names only, never values);
//   - a setting given under both names uses the new name (an empty or blank new value counts as not given,
//     because container tooling often passes empty values).

export const SETTING_NAMES = Object.freeze([
  "CONSOLE_URL", "CONSOLE_CERT_FILE", "API_KEY_FILE",
  "HOST", "PORT", "PUBLIC_KINDS", "PUBLIC_TYPES", "CLIENT_IP_HEADER", "CLIENT_IP_HEADER_OVERWRITTEN", "REQUIRE_TLS",
  "FEED_URL", "FEED_TOKEN_FILE", "FEED_CERT_FILE", "FEED_KINDS", "FEED_SPLIT",
  "PUBLIC_URL", "SESSION_SECRET_FILE", "OWNED_KEY_FILE", "SESSION_HOURS", "SESSIONS_NOT_BEFORE",
  "ASSETS_DIR", "PLACES_FILE", "SPICE_FIELDS_FILE", "FIEFS_DIR", "DD_LAYOUT", "DEFAULT_INSTANCE", "HOME_URL", "BASE_PATH", "FRAME_SELF", "HOST_LAYERS", "EXTRA_CSS_FILE",
  "DYNAMIC_WORMS", "DYNAMIC_STORMS", "DYNAMIC_SHIPS", "DYNAMIC_FIELDS",
  "PUSH_HZ", "MAX_VIEWERS", "MAX_VIEWERS_PER_IP", "MAX_OBJECTS", "STORM_RADIUS_UU", "WORM_RING_UU", "STATIC_RATE",
  "AGE_IDENTITY_FILE", "AGE_BIN"
]);

export const NEW_PREFIX = "KYNES_";
export const OLD_PREFIX = "MENTAT_MAP_";

// A value of only spaces is not given either: it would read as empty and shadow the old name's value.
const given = (value) => value !== undefined && value !== null && String(value).trim() !== "";

// Returns { env, deprecated, shadowed }: a copy of `env` where every KYNES_ name is filled from its old
// name when only the old one is given; `deprecated` lists the old names that were used, `shadowed` the
// old names that were ignored because the new name was also given.
export function resolveSettings(env = process.env) {
  const out = { ...env };
  const deprecated = [];
  const shadowed = [];
  for (const name of SETTING_NAMES) {
    const oldKey = OLD_PREFIX + name;
    if (!given(env[oldKey])) continue;
    if (given(env[NEW_PREFIX + name])) {
      shadowed.push(oldKey);
      continue;
    }
    out[NEW_PREFIX + name] = env[oldKey];
    deprecated.push(oldKey);
  }
  return { env: out, deprecated, shadowed };
}

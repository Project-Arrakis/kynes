// redact.js -- removes secrets and personal identifiers from anything that is about to be logged.
//
// Copied from the mentat project's src/format.js (the redactSecrets function and the patterns it uses),
// without the Discord formatting that surrounds it there.

const REDACTED = "[REDACTED]";
const CREDENTIAL_KEY_PATTERN = /(authorization|cookie|password|secret|token|api[_-]?key|credential)/i;
const KEY_NORMALIZER_PATTERN = /[^a-z0-9]/gi;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const STEAM_ID64_PATTERN = /\b7656119\d{10}\b/g;
const STEAM_ID2_PATTERN = /\bSTEAM_[0-5]:[01]:\d+\b/gi;
const STEAM_ID3_PATTERN = /\[U:1:\d+\]/gi;
const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi;
const CONSOLE_API_KEY_PATTERN = /\bdak_[0-9a-f]{8}_[A-Za-z0-9_-]+/g;
const LABELED_CREDENTIAL_PATTERN = /\b((?:authorization|cookie|password|secret|token|api[_-]?key|credential)\s*[:=]\s*)(?:"[^"]+"|'[^']+'|[^\s,;]+)/gi;
const LABELED_STEAM_ID_PATTERN = /\b((?:steam[\s_-]*(?:id|id64|64|account(?:[\s_-]*id)?))\s*[:=#]\s*)(?:"[^"]+"|'[^']+'|[A-Za-z0-9._:-]{3,})/gi;
const LABELED_FUNCOM_ID_PATTERN = /\b((?:funcom[\s_-]*(?:id|user(?:[\s_-]*id)?|account(?:[\s_-]*id)?))\s*[:=#]\s*)(?:"[^"]+"|'[^']+'|[A-Za-z0-9._:-]{3,})/gi;
const REAL_NAME_KEY_SUFFIXES = [
  "firstname",
  "lastname",
  "fullname",
  "realname",
  "legalname",
  "givenname",
  "familyname",
  "surname",
  "birthname"
];

export function redactSecrets(value, seen = new WeakSet()) {
  if (typeof value === "string") return redactSensitiveString(value);
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, seen));

  // A Map has no own enumerable string-keyed properties, so the plain-object branch below would turn it
  // into `{}`. Keep it a Map and apply the same per-entry redaction.
  if (value instanceof Map) {
    const result = new Map();
    for (const [key, item] of value.entries()) {
      result.set(key, shouldRedactKey(key) ? REDACTED : redactSecrets(item, seen));
    }
    return result;
  }

  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (shouldRedactKey(key)) return [key, REDACTED];
    return [key, redactSecrets(item, seen)];
  }));
}

function shouldRedactKey(key) {
  if (CREDENTIAL_KEY_PATTERN.test(key)) return true;

  const normalized = String(key).replace(KEY_NORMALIZER_PATTERN, "").toLowerCase();
  if (normalized.includes("email") || normalized.includes("mailaddress")) return true;
  if (normalized.includes("steamid") || normalized.includes("steam64") || normalized.includes("steamaccountid")) return true;
  if (normalized.includes("funcomid") || normalized.includes("funcomuserid") || normalized.includes("funcomaccountid")) return true;

  return REAL_NAME_KEY_SUFFIXES.some((suffix) => normalized === suffix || normalized.endsWith(suffix));
}

function redactSensitiveString(value) {
  return value
    .replace(BEARER_TOKEN_PATTERN, `$1${REDACTED}`)
    .replace(CONSOLE_API_KEY_PATTERN, REDACTED)
    .replace(LABELED_CREDENTIAL_PATTERN, `$1${REDACTED}`)
    .replace(LABELED_STEAM_ID_PATTERN, `$1${REDACTED}`)
    .replace(LABELED_FUNCOM_ID_PATTERN, `$1${REDACTED}`)
    .replace(EMAIL_PATTERN, REDACTED)
    .replace(STEAM_ID64_PATTERN, REDACTED)
    .replace(STEAM_ID2_PATTERN, REDACTED)
    .replace(STEAM_ID3_PATTERN, REDACTED);
}

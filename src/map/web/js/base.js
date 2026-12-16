// base.js -- the path prefix the page is served under (KYNES_BASE_PATH, #118), and the one place that puts it in front of an address.
//
// The server renders the prefix onto <html data-base="/map"> (no inline script is allowed, and the policy's base-uri is none, so a <base> element is not an
// option); main.js reads it once, before anything asks for an address (setBase). With no prefix it is empty and every address is exactly what it was.
// Only an address that starts at the root of the site ("/api/...", "/icons/...") is moved; a full address, a data: or blob: address, a protocol-relative
// "//host" address and a relative one are left alone. A prefix that is not a plain path ("/map", "/a/b": letters, digits, - and _) is not used at all.
let prefix = "";
const VALID = /^(?:\/[A-Za-z0-9_-]+)+$/;

export function setBase(value) {
  prefix = typeof value === "string" && value.length <= 100 && VALID.test(value) ? value : "";
}

export const getBase = () => prefix;

export function at(path) {
  return prefix && typeof path === "string" && path.startsWith("/") && !path.startsWith("//") ? prefix + path : path;
}

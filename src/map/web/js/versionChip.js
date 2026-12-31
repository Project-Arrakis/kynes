// versionChip.js -- the version chip in the header (#106). The number is the one the service reports (`version` in /api/map/config and /api/map/status, from package.json).
// Only a plain version is shown (digits, then an optional pre-release tail); anything else shows no chip. The words name the version and nothing else (no host, no build detail).
// The chip opens the release notes panel (notes.js, #465): it is a button, not a link, so a page that frames the map is never navigated (#143).
const PLAIN = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,24})?$/;

export function versionChip(version) {
  if (typeof version !== "string" || !PLAIN.test(version)) return null;
  return { text: `v${version}`, title: `Kynes v${version}` };
}

// versionChip.js -- the version chip in the header (#106). The number is the one the service reports (`version` in /api/map/config and /api/map/status, from package.json).
// Only a plain version is shown (digits, then an optional pre-release tail); anything else shows no chip. The chip is text, not a link: the page may be embedded in a frame, where a
// link that leaves it is allowed for the sign-in only (#143), and the number alone answers "which version is this". Its tooltip names the version and nothing else (no host, no build detail).
const PLAIN = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,24})?$/;

export function versionChip(version) {
  if (typeof version !== "string" || !PLAIN.test(version)) return null;
  return { text: `v${version}`, title: `Kynes v${version}` };
}

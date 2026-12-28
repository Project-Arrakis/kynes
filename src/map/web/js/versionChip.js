// versionChip.js -- the version chip in the header (#106). The number is the one the service reports (`version` in /api/map/config and /api/map/status, from package.json).
// Only a plain version is shown (digits, then an optional pre-release tail); anything else shows no chip, and nothing odd ever reaches the link. The link is the release page of
// that version in the public repository: no host name, no build detail.
const PLAIN = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,24})?$/;
export const RELEASES = "https://github.com/Project-Arrakis/kynes/releases/tag/";

export function versionChip(version) {
  if (typeof version !== "string" || !PLAIN.test(version)) return null;
  return { text: `v${version}`, href: `${RELEASES}v${version}`, title: `Release notes for v${version}` };
}

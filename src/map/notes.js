// notes.js -- the short player-facing notes of a version (#465), which the page shows in its release notes panel: docs/discord/X.Y.Z.md, the plain text a release
// already has for its Discord post. The container image carries the folder (see the Dockerfile). The name of the file is made from a plain version only.
import { readFileSync } from "node:fs";

const PLAIN = /^(\d{1,4}\.\d{1,4}\.\d{1,4})(-[0-9A-Za-z.]{1,24})?$/;
export const NOTES_DIR = new URL("../../docs/discord/", import.meta.url);

// The notes of `version` (a candidate has those of its X.Y.Z), or null when there are none.
export function releaseNotes(version, dir = NOTES_DIR) {
  const core = PLAIN.exec(typeof version === "string" ? version : "")?.[1];
  if (!core) return null;
  try {
    return readFileSync(new URL(`${core}.md`, dir), "utf8").replace(/\r\n/g, "\n").trim() || null;
  } catch { return null; }
}

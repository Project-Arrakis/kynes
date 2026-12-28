// The running build's version, read once from package.json (the file the image carries: the Dockerfile copies it), so the status route, the config route and the page's
// version chip (#106) all report one value that cannot drift from what is deployed.
import { readFileSync } from "node:fs";

function read() {
  try {
    const v = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
    return typeof v === "string" ? v : null;
  } catch { return null; }
}
export const VERSION = read();

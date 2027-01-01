// Real-browser checks of the map page (#415). CI runs them in Playwright's own container, pinned in
// .github/workflows/ci.yml; the screenshots are compared against pictures made in that container.
// See browser/README.md.

import { defineConfig } from "@playwright/test";

const PORT = 8080;
const HOST_PORT = 8082; // a third server that a page may frame and add layers to (host.spec.js)
const FIEFS_PORT = 8083; // a server with an invented list of members' sub-fiefs (fiefs.spec.js)
const HAZARDS_PORT = 8084; // a server with invented hazard areas in its places file (hazards.spec.js)
const SIETCH_PORT = 8081; // a second server whose Hagga Basin has two sietches, for the long-name layout states
// The browser's default font size: 100 %, 125 %, 150 %. rem sizes and the page's em breakpoints follow it,
// as a visitor's browser setting does.
const layoutProject = (text) => ({
  name: `layout-text-${text}px`,
  testMatch: "layout.spec.js",
  metadata: { text },
  use: { launchOptions: { args: [`--blink-settings=defaultFontSize=${text}`] } }
});

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.js",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0, // a check that passes on the second try has found something
  workers: process.env.CI ? 4 : undefined,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  snapshotPathTemplate: "{testDir}/screenshots/{arg}{ext}",
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    contextOptions: { reducedMotion: "reduce" },
    trace: process.env.CI ? "off" : "retain-on-failure" // a trace of every failed case made the report over a gigabyte
  },
  projects: [
    { name: "page", testIgnore: "layout.spec.js" },
    ...["firefox", "webkit"].map((browserName) => ({ name: `renewal-${browserName}`, testMatch: "fief-renewal.spec.js", use: { browserName } })), // the one check that browsers may answer differently (#501)
    layoutProject(16),
    layoutProject(20),
    layoutProject(24)
  ],
  webServer: [[PORT, ""], [SIETCH_PORT, " --two-sietches"], [HOST_PORT, " --host-layers"], [FIEFS_PORT, " --fiefs"], [HAZARDS_PORT, " --hazards"]].map(([port, flags]) => ({
    command: `node browser/server.js --port ${port}${flags}`,
    cwd: "..", // the map is started from the repository's root, as it runs
    url: `http://127.0.0.1:${port}/healthz`,
    reuseExistingServer: !process.env.CI
  }))
});

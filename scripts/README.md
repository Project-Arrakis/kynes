# Scripts

| Script | What |
|---|---|
| `places-from-export.js` | Turns an operator's export of fixed places (read from their own game files) into the file `KYNES_PLACES_FILE` points at. Plain Node, no dependencies: `node scripts/places-from-export.js <export-folder> --out <output-folder>` (optional `--sizes FILE`: the size class of caves, see the map docs). It refuses a malformed export and refuses to write inside this repository. See "Fixed places from the game's files" in [docs/map.md](../docs/map.md). |
| `map-fake-console.js` | A stand-in for the Console, for development and tests (`npm run map:fake-console`). `--two-sietches` adds a second Hagga Basin sietch and the Console's partition list with names; `--partition-list` answers the list with one copy per map (#213). |
| `sync-map-assets.sh` | Copies the map pictures from a Console install into the folder the service serves. |
| `release-check.js` | The release tag check (see [docs/RELEASING.md](../docs/RELEASING.md)). |
| `record-resource-answers.mjs` | Records the map store's answers with another checkout's code, for `test/fixtures/resource-answers-0.4.2.json` (the command is in the header of the file). |
| `discord-announce.js` | The release news for Discord: `build` prints the message of a final release (a dry run, no secret), `post` sends it to the webhook address in `DISCORD_RELEASE_WEBHOOK_URL` (see [docs/RELEASING.md](../docs/RELEASING.md)). |
| `release-dispatch.js` | The release notification: `check` says whether it is set up, `send` tells the one repository that follows releases about a new release (the tag only). Never fails a release (see [docs/RELEASING.md](../docs/RELEASING.md)). |
| `map-layout-check.py` | The fixed-sizes layout check of the map page (#127): needs the Python `playwright` package and a running map (the fake Console is enough). Not part of `npm test`. `--map HaggaBasin` with the fake Console's `--two-sietches` checks the bar with a sietch named on the Map button. See "How the page lays itself out" in [docs/map.md](../docs/map.md). |
| `map-bar-check.py` | The bottom bar check of the map page (#154): drives the page in a browser and reads what shows, the names of the zoom card and the status bar, the Cursor cell on and off the map, the zoom buttons and the contrast of the bar's text in each look. Needs the Python `playwright` package and a running map (the fake Console is enough). Not part of `npm test`. |
| `map-sietch-stopped-check.py` | The stopped-sietch link check of the map page (#217): opens a link to a sietch that has just stopped (the sietch list is made stale in the browser) and reads that the page says so and shows the default sietch, and that a link to a running sietch is left alone. Needs the Python `playwright` package and a running map whose Console runs two Hagga Basin sietches (the fake Console with `--two-sietches`). Not part of `npm test`. |
| `check-commit-messages.sh` | The commit-message check CI runs. |

# Scripts

| Script | What |
|---|---|
| `places-from-export.js` | Turns an operator's export of fixed places (read from their own game files) into the file `KYNES_PLACES_FILE` points at. Plain Node, no dependencies: `node scripts/places-from-export.js <export-folder> --out <output-folder>`. It refuses a malformed export and refuses to write inside this repository. See "Fixed places from the game's files" in [docs/map.md](../docs/map.md). |
| `map-fake-console.js` | A stand-in for the Console, for development and tests (`npm run map:fake-console`). |
| `sync-map-assets.sh` | Stages the map pictures from a Console install and the operator's own game textures. |
| `map-icons.txt` | The picture names the page may draw. |
| `release-check.js` | The release tag check (see [docs/RELEASING.md](../docs/RELEASING.md)). |
| `check-commit-messages.sh` | The commit-message check CI runs. |

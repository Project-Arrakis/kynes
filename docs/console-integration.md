# Using Kynes with the Dune Docker Console

Kynes is built so the Console can offer it without any coupling.

## What Kynes needs from the Console

- The Console's address (`KYNES_CONSOLE_URL`).
- One API key with the scopes `maps:read` and `realtime:read`.
- These routes, all `GET`:
  - `/api/map/poi` and `/api/map/spice`: the fixed places;
  - `/api/realtime/stream`: the live stream (server-sent events), and `/api/realtime/objects`: the storms and the Coriolis storm, polled;
  - `/api/map/markers`: for the live Deep Desert layout (with the Coriolis seed and the end of its week) and for each map's picture name and rectangle;
  - `/api/map/partitions`: the running sietches and their names;
  - `/api/map/owned`: only when sign-in is switched on, with a second key scoped `ownedmap:read`.

Kynes never calls the routes for players, bases, storage or vehicles. The answer of `/api/map/markers` holds rows of those too: Kynes reads only the layout, the Coriolis seed with its two dates and the pictures' entries from it, and copies, logs and serves nothing else. It writes nothing to the Console.

The Console is the one required source. Kynes can also read an optional **feed reader** that runs on the game host (worm breaches, bubbling spice fields, fallen ships, the complete resource lists); it is a separate program, set with `KYNES_FEED_URL`, and not something the Console has to provide.

## What the Console can do with it

Any of these works; none needs a change in Kynes:

1. **A compose service beside the Console.** Add the `kynes` service from `deploy/docker-compose.example.yml` to the Console's compose file, with `KYNES_CONSOLE_URL` pointing at the Console's service name. The Console's installer can create the read-only key for it and mount it as a file.
2. **A link-out.** A "Public map" entry in the Console that links to wherever Kynes is published, plus a key preset with the two scopes above.
3. **A settings page entry.** A switch that creates or revokes the key and shows the address.

## Contract

- Settings are `KYNES_*` environment variables, listed in `.env.example`.
- `GET /healthz` answers `{"ok":true}` when the process is up; the Docker image uses it as its health check. With `KYNES_BASE_PATH` set it is at `<prefix>/healthz` (and a 404 at the root); the image's check follows the prefix.
- The page and `GET /api/map/*` are public by design and carry only the allow-listed world objects.
- The pictures are never part of the image or the repository; mount a folder with the Console's own map pictures at `KYNES_ASSETS_DIR` (`scripts/sync-map-assets.sh` copies them).

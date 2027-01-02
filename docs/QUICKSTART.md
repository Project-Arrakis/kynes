# Quick start

From nothing to a running map in about ten minutes. You need a running Dune Docker Console and a machine with Node.js 22 (or Docker) that can reach it. The Console is the one required source. The map has a second, optional source, the feed reader, which runs on the game host (step 6): without it you get the places, discovered resources, worms and storms, but no worm breaches, bubbling spice or fallen ships.

## 1. Find the Console address

Kynes talks to the Console's web/API port. Open the Console in a browser and note its address, for example `http://console.internal:8088` (replace with your own). No path, no user name, no query.

- Plain `http` is accepted only for localhost, a private-network address or an internal host name (the key travels in it). Anything else must be `https`.
- From the machine that will run Kynes, check the route: `curl -s -o /dev/null -w '%{http_code}\n' http://console.internal:8088/` should print an HTTP code (200, 302 or 401 all mean reachable).

## 2. Create a read-only Console key

In the Console, open the API keys screen and create a new key with exactly these scopes:

| Scope | Why |
|---|---|
| `maps:read` | the fixed places and discovered resources (`/api/map/poi`, `/api/map/spice`) |
| `realtime:read` | the live worms, storms, Coriolis storm and NPCs (`/api/realtime/stream` and `/api/realtime/objects`) |

Do **not** give it `players:read`. Without it the Console's stream cannot send players, whatever Kynes is set to. Add `players:read` only if you deliberately switch on the optional player or vehicle layers (`KYNES_PUBLIC_KINDS` including `player` or `vehicle`).

The optional sign-in layer ("my bases and vehicles") uses a **second** key whose only scope is `ownedmap:read`; skip it for now, see [docs/map.md](map.md#sign-in-your-own-bases-and-vehicles).

Save the key (one line, starting with `dak_`) in a file only the service can read:

```
mkdir -p secrets && install -m 0400 /dev/stdin secrets/api.key     # paste the key, then Ctrl-D
```

Note: in the Console today, `maps:read` also covers the routes for players, bases and storage. Kynes never calls them, but the key could, so keep the file private and rotate the key if the host is ever in doubt.

## 3. Configure and start

```
cp .env.example .env
```

Edit the two required lines in `.env`:

```
KYNES_CONSOLE_URL=http://console.internal:8088
KYNES_API_KEY_FILE=./secrets/api.key
```

Start it (Node.js):

```
npm ci --omit=dev
set -a; . ./.env; set +a
npm start
```

or with Docker: copy `deploy/docker-compose.example.yml` to `docker-compose.yml`, set `KYNES_CONSOLE_URL`, put the key in `secrets/kynes_api_key` (`chown 10001` and mode `0400`), then `docker compose up -d --build`.

Check it: `curl -s http://127.0.0.1:3102/healthz` answers `{"ok":true}`, and the page is at `http://127.0.0.1:3102/`. (If you set `KYNES_BASE_PATH`, both are under the prefix, for example `/kynes/healthz` and `/kynes/`.)

## 4. Copy the pictures (optional but recommended)

Without map pictures the map draws on a plain survey grid. (The small marker icons ship with the page and need no copying.) The map pictures are the game's art, so they are **not** in this repository and not in the Docker image: copy them from your own Console install.

```
scripts/sync-map-assets.sh <dune-docker>/console/web/public/images/maps ./assets
```

`<dune-docker>` is your Dune Docker checkout (the Console lives in its `console` folder). Run it again after a Console update: a redrawn picture reaches the map only through this copy. Then set `KYNES_ASSETS_DIR=./assets` (in Docker the compose example already mounts `./assets` at `/assets`) and restart.
The per-layout Deep Desert pictures (`deep-desert-L00.webp` to `deep-desert-L11.webp`) are not in a Console install; if you make them yourself, put them in the same folder and set `KYNES_DD_LAYOUT` (see [map.md](map.md#per-layout-deep-desert-pictures)).

## 5. Publish it

Kynes listens on loopback by default. Put a reverse proxy or a tunnel in front of it and set `KYNES_CLIENT_IP_HEADER` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` so the per-visitor limits see the visitor and not the proxy. See [deploy.md](deploy.md).

## 6. Optional layers

- **Feed reader** (the second source): a separate program that runs **on the game host**, because it reads the game's memory; it is not part of this repository and Kynes itself reads only what the reader sends it. It speaks the feed contract in [map.md](map.md#feed-contract-optional-second-source) and gives the map worm breaches (at the exact point the game reports), spice fields that are bubbling or about to erupt, fallen ships, and the complete resource-node lists (when the reader offers them). Set `KYNES_FEED_URL` (an address Kynes can reach: the reader should be firewalled so only the Kynes host can) and `KYNES_FEED_TOKEN_FILE`; `KYNES_FEED_KINDS` (default `field,ship,worm,storm-spawn,roam`) narrows which of the five the map accepts (the sandstorm spawn time and the roaming worms are the two newest). **Kynes works without it**: the places, the resources the Console lists (plus any places file you configure with `KYNES_PLACES_FILE`), worms, storms and the spice fields the Console reports (the blooming ones too) do not need it. The feed adds the breaches, the state of a field before it blooms, fallen ships and the complete resource lists. `/api/map/status` tells you what is connected (`feed.enabled`, `feed.connected`, `feed.kinds`).
- **Steam sign-in**: a signed-in player sees their own bases and vehicles, and the bases shared with them. Needs `KYNES_PUBLIC_URL`, `KYNES_SESSION_SECRET_FILE` and `KYNES_OWNED_KEY_FILE` together, and a second Console key with only `ownedmap:read`.
- **Pinned TLS links**: `KYNES_CONSOLE_CERT_FILE` / `KYNES_FEED_CERT_FILE` / `KYNES_REQUIRE_TLS`.

## Troubleshooting

- The service stops at start with a message starting `map:`. It names the setting that is wrong; nothing starts half configured.
- The page loads but shows no live objects: check that the key has `realtime:read` and that the Console is reachable from this machine. `/api/map/config` and the service log say what it sees.
- The log line `map.deprecated_settings` means you still use `MENTAT_MAP_*` names; they work, rename them to `KYNES_*` when convenient.

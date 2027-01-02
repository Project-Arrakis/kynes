# Kynes

A public, read-only live map for a **Dune: Awakening** self-hosted server.

Kynes shows what the game servers are doing right now over the game's own maps. It reads two sources, and each gives it different things:

| Source | Where it runs | What it gives the map | Without it |
|---|---|---|---|
| **The Dune Docker Console** (required) | beside the game servers | the fixed places (testing stations, caves, sietches, trainers, enemy bases and more), the resource nodes players have discovered (a fixed list on the Polar Sink), spice fields (the idle ones and the ones that are blooming now), and the live sandworms, storms and Coriolis storm | there is no map |
| **The feed reader** (optional) | **on the game host** (a separate program that reads the game's memory; it is not part of this repository) | worm breaches at the exact point the game reports, the state of a spice field before it blooms (the ground bubbling, with a time when the reader has one), fallen ships, and the complete resource-node lists for a map (with spent nodes) when the reader offers them | the map still works: places, worms, storms, and the spice fields the Console reports (the blooming ones too). It has no breaches, no bubbling-before-bloom state or eruption time, no fallen ships, and the resources are only what the Console lists, plus any markers from a places file you configure (`KYNES_PLACES_FILE`) |

Kynes is one small Node.js process. It talks to the Console's map and realtime API with a read-only key and, if you configure one, to the feed reader over the network with a bearer token, and it serves a web page. It needs no database and no Discord. It does not need to run on the game host and does not read the game itself: only the feed reader, a separate program that runs on the game host, does. Running Kynes on its own machine is the better choice, because a flood or a compromise of the public page then does not start on the machine that runs the game ([docs/deploy.md](docs/deploy.md) recommends it; nothing enforces it).

> Screenshots are not included: the map pictures are game content and are not part of this repository (see [Pictures](#pictures)).

## What you need

- A running Dune Docker Console you can reach from the machine that runs Kynes (the same host, or a private network).
- Optional: a feed reader running on the game host and reachable from the machine that runs Kynes (`KYNES_FEED_URL` and a token). Without it the map works but has no worm breaches, bubbling spice or fallen ships; see [docs/QUICKSTART.md](docs/QUICKSTART.md#6-optional-layers) and the feed contract in [docs/map.md](docs/map.md#feed-contract-optional-second-source).
- A read-only Console API key: scopes `maps:read` and `realtime:read` (never `players:read` for sign-in: sign-in uses a second key with only `ownedmap:read`, see below). Kynes never needs a write scope.
- Node.js 22 or newer, **or** Docker.

## Quick start

```
git clone <this repository> kynes && cd kynes
git fetch --tags && git checkout --detach vX.Y.Z    # the latest final release tag (see docs/RELEASING.md), never the moving main
npm ci --omit=dev
cp .env.example .env            # then edit the two required lines
set -a; . ./.env; set +a
npm start                       # http://127.0.0.1:3102
```

The full walk-through, with the exact key scopes, is in [docs/QUICKSTART.md](docs/QUICKSTART.md). A site that runs the map inside a page of its own finds what it may depend on from one release to the next in [docs/embedding.md](docs/embedding.md). What an operator who runs their own Kynes has to provide is listed in [docs/operator-provides.md](docs/operator-provides.md). To try it with no game server at all, use the built-in fake Console: `npm run map:fake-console` (see [docs/map.md](docs/map.md#try-it-without-a-game-server)).

With Docker:

```
cp deploy/docker-compose.example.yml docker-compose.yml     # edit KYNES_CONSOLE_URL, add the key file
docker compose up -d --build
```

## How it fits together

```
 game servers -> Console (map API + realtime API) ----------------> Kynes (this repository) -> reverse proxy or tunnel -> browsers
 game host    -> feed reader (separate program, optional) --------> Kynes
```

- Kynes holds one read-only Console key (and, only if you switch them on, a feed token and a second key for sign-in) and listens on one port (loopback by default). Publish it behind a reverse proxy or a tunnel ([docs/deploy.md](docs/deploy.md)).
- Privacy is built in: only an allow-list of world objects is kept (worms, storms, Coriolis, NPCs, civilians). Players and vehicles are off unless you name them. The Console routes that return players, bases or storage are never called. Details in [docs/map.md](docs/map.md).
- Optional Steam sign-in lets a player see their own bases and vehicles, and the bases shared with them; a visitor who is not one of those players does not get them.

## Settings

Every setting is an environment variable named `KYNES_<NAME>`; [.env.example](.env.example) lists all of them with a comment each. The older names `MENTAT_MAP_<NAME>` still work as deprecated aliases (the new name wins if both are set; the service logs one warning that names the old ones it saw, never a value).

## Pictures

Kynes draws the game's own map pictures and icons where it finds them in its assets folder (`KYNES_ASSETS_DIR`) and a plain survey grid and coloured dots where it does not, so it runs with none. **Pictures are never stored in this repository** and the Docker image contains none. Each operator copies them from their own Console install with `scripts/sync-map-assets.sh` (see [docs/QUICKSTART.md](docs/QUICKSTART.md#4-copy-the-pictures-optional-but-recommended)). Game content belongs to its owner; see [NOTICE](NOTICE).

## Use with the Dune Docker Console

Kynes needs the Console's map and realtime API and one key (the feed reader is separate and optional), so it can run beside the Console as an extra container or as a link-out from the Console's own pages. See [docs/console-integration.md](docs/console-integration.md).

## Development

```
npm ci
npm test                  # node --test, no network needed
npm run map:fake-console  # a stand-in Console that moves worms, storms and NPCs
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## Status

Version 0.7.9. Kynes began as the live-map part of the Mentat project and was moved here with its history; see [CHANGELOG.md](CHANGELOG.md).

## Licence

Kynes is part of [Project Arrakis](https://github.com/Project-Arrakis), created and maintained by Dark Dante ([yacketrj](https://github.com/yacketrj)) with contributions from the community. Please credit Dark Dante (yacketrj - Project Arrakis) as the original developer when sharing or redistributing the project, and when you use any part of its code or tooling in your own project.

MIT, see [LICENSE](LICENSE). This is an unofficial community project, not affiliated with or endorsed by Funcom; see [NOTICE](NOTICE).

# Kynes

A public, read-only live map for a **Dune: Awakening** self-hosted server.

Kynes shows what the game servers are doing right now (sandworms, storms, the Coriolis storm, NPCs) over the fixed places the Console already knows (testing stations, caves, ore, spice fields, sietches, trainers and more), on the game's own maps. With an optional second source it also shows spice fields about to erupt, fallen ships and worm breaches.

It is one small Node.js process that talks to the **Dune Docker Console's map API** with a read-only key and serves a web page. It needs nothing else: no database, no Discord, no access to the game host.

> Screenshots are not included: the map pictures are game content and are not part of this repository (see [Pictures](#pictures)).

## What you need

- A running Dune Docker Console you can reach from the machine that runs Kynes (the same host, or a private network).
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

The full walk-through, with the exact key scopes, is in [docs/QUICKSTART.md](docs/QUICKSTART.md). To try it with no game server at all, use the built-in fake Console: `npm run map:fake-console` (see [docs/map.md](docs/map.md#try-it-without-a-game-server)).

With Docker:

```
cp deploy/docker-compose.example.yml docker-compose.yml     # edit KYNES_CONSOLE_URL, add the key file
docker compose up -d --build
```

## How it fits together

```
 game servers -> Console (map API + realtime stream) -> Kynes (this repository) -> reverse proxy or tunnel -> browsers
 game host -> feed reader (optional) ------------------> Kynes
```

- Kynes holds one read-only Console key and listens on one port (loopback by default). Publish it behind a reverse proxy or a tunnel ([docs/deploy.md](docs/deploy.md)).
- Privacy is built in: only an allow-list of world objects is kept (worms, storms, Coriolis, NPCs, civilians). Players and vehicles are off unless you name them. The Console routes that return players, bases or storage are never called. Details in [docs/map.md](docs/map.md).
- Optional Steam sign-in lets a player see only their own bases and vehicles.

## Settings

Every setting is an environment variable named `KYNES_<NAME>`; [.env.example](.env.example) lists all of them with a comment each. The older names `MENTAT_MAP_<NAME>` still work as deprecated aliases (the new name wins if both are set; the service logs one warning that names the old ones it saw, never a value).

## Pictures

Kynes draws the game's own map pictures and icons where it finds them in its assets folder (`KYNES_ASSETS_DIR`) and a plain survey grid and coloured dots where it does not, so it runs with none. **Pictures are never stored in this repository** and the Docker image contains none. Each operator copies them from their own Console install with `scripts/sync-map-assets.sh` (see [docs/QUICKSTART.md](docs/QUICKSTART.md#4-copy-the-pictures-optional-but-recommended)). Game content belongs to its owner; see [NOTICE](NOTICE).

## Use with the Dune Docker Console

Kynes needs only the Console's map API and one key, so it can run beside the Console as an extra container or as a link-out from the Console's own pages. See [docs/console-integration.md](docs/console-integration.md).

## Development

```
npm ci
npm test                  # node --test, no network needed
npm run map:fake-console  # a stand-in Console that moves worms, storms and NPCs
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## Status

Version 0.1.1. Kynes began as the live-map part of the Mentat project and was moved here with its history; see [CHANGELOG.md](CHANGELOG.md).

## Licence

Kynes is part of [Project Arrakis](https://github.com/Project-Arrakis), created and maintained by Dark Dante ([yacketrj](https://github.com/yacketrj)) with contributions from the community. Please credit Dark Dante (yacketrj - Project Arrakis) as the original developer when sharing or redistributing the project, and when you use any part of its code or tooling in your own project.

MIT, see [LICENSE](LICENSE). This is an unofficial community project, not affiliated with or endorsed by Funcom; see [NOTICE](NOTICE).

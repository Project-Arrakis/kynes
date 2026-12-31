# Contributing

Kynes is a small project: one Node.js service and the web page it serves. Issues and pull requests are welcome.

## Where things live

| What | Where |
|---|---|
| The service (config, Console client, realtime hub, HTTP server, sign-in) | `src/map/*.js` |
| The web page (served as static files, no build step) | `src/map/web/` |
| Logger and secret redaction | `src/logger.js`, `src/redact.js` |
| Settings names and the old-name aliases | `src/map/env.js` (list), `.env.example` (documentation) |
| A stand-in Console for development and tests | `scripts/map-fake-console.js` |
| Copies the map pictures from a Console install | `scripts/sync-map-assets.sh` |
| Tests (`node:test`) | `test/` |
| Real-browser checks (layout, screenshots, accessibility) | `browser/` (see [browser/README.md](browser/README.md)) |
| Deployment examples | `Dockerfile`, `deploy/` |
| Reference and guides | `docs/` |

## Workflow

1. Branch from `main`.
2. Make the change with a test. `npm ci && npm test` (the browser checks' packages are apart, in `browser/`); the tests need no network and no game server. A change to the page also has to pass the `browser` job ([browser/README.md](browser/README.md)).
3. A new setting goes in all of: `src/map/env.js` (`SETTING_NAMES`), `.env.example`, and `docs/map.md`. A test checks that the code and `.env.example` agree.
4. Open a pull request. CI runs the tests, the browser checks, the dependency audit, Semgrep, gitleaks, Trivy, the Dockerfile lint and build, a shell check, and the guards below.

## Rules that CI enforces

- **No pictures or game content in git, except the marker icons.** The picture-size guard rejects big pictures, and `.gitignore` excludes the assets folder. Map pictures are the game owner's content; operators copy them from their own Console install (see `NOTICE`). The one exception is `src/map/web/icons/`: small marker icons listed, with their source and SHA-256, in its `MANIFEST.json` (a test keeps the two in step). Do not add a picture there without a manifest row, and never a picture from a third-party map or fan site.
- **No personal identifiers.** No real host names, public or LAN addresses, local paths, account names or keys, in code, docs, tests or commit messages. Use `example.org`, `10.0.0.x` and `<placeholders>`. `tests/no-personal-identifiers.sh` checks the tracked files.
- **No co-author or AI trailers** in commit messages (`scripts/check-commit-messages.sh`, run on the commits of a pull request).
- **Pinned actions.** GitHub Actions are pinned to a commit SHA with the version in a comment.
- Dependencies stay few: Express is the only runtime dependency, and the only development ones are the browser-check tools (Playwright and axe). Adding one needs a reason in the pull request.

Optionally install the hooks with `pre-commit install --hook-type pre-commit --hook-type commit-msg`.

## Commit messages

Short and plain: `type: what changed`, for example `fix: keep the breach mound after gone`. Types: `feat`, `fix`, `docs`, `test`, `chore`, `security`.

## Privacy and safety in a change

Kynes is a public page. A change that shows a visitor something new (anything about players, bases or vehicles) must say so in the pull request, keep it off by default, and keep the allow-list at ingest. Never add a call to a Console route that returns players, bases or storage.

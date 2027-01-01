# What the receiving operator provides

Kynes is delivered as software. It holds no keys, no certificates and no address of anyone's game server. This page lists what an operator who runs their own Kynes has to bring, what they do not have to bring, and what a site that only shows the map has to watch for. Every setting name is in the table in [map.md](map.md#set-up) and the walk-through is in [QUICKSTART.md](QUICKSTART.md); this page is the checklist.

## What the package ships

- The Kynes service and its page: one release of this repository (use the latest final release tag, see [RELEASING.md](RELEASING.md)). All the page's files come from that one release; do not mix files of two releases.
- Nothing else is required to run the map. The optional feed reader (worm breaches, spice fields, fallen ships, the full resource lists) is a separate program that runs on the game host. It is delivered separately from this repository, and Kynes only reads what it sends.

## What the receiving operator provides

| What | Needed | Notes |
|---|---|---|
| A Console to read from | always | The address goes in `KYNES_CONSOLE_URL` (https, or http on a private network only). |
| **A Console key with exactly `maps:read` and `realtime:read`** | always | Made in the Console by the operator, one key for this use only, ideally with an expiry. Never `players:read`, and never a key that already serves something else. The file goes in `KYNES_API_KEY_FILE`. Keep the file private (mode 0600) and revoke the key in the Console if the host is ever in doubt. |
| A feed token | only with the feed reader | One line of 16 to 256 URL-safe characters, set on the reader and given to Kynes in `KYNES_FEED_TOKEN_FILE`. It is a different credential from the Console key. One token covers everything the feed offers, the live events and the resource lists. |
| The feed's server certificate (the pin) | recommended with the feed | A public PEM file, 1 to 4 certificates, in `KYNES_FEED_CERT_FILE`. With it the link is TLS 1.3 only and trusts exactly that certificate. It holds certificates only, never a private key. `KYNES_REQUIRE_TLS=1` refuses plain http on both private links. |
| A firewall rule | with the feed | Only the machine that runs Kynes may reach the feed's port. The reader listens on one private address and never on a wildcard. |
| The game-host install of the feed reader | only with the feed | Done by the operator of the game host; see the reader's own documentation. |
| A user and folder for Kynes | always | A service user with no login, owning a folder (mode 0700) that holds the key and token files (mode 0600). The code folder may belong to someone else; the service user must be able to read it and must not be able to write it. |
| An age identity | only for encrypted files | A key or token file whose name ends `.age` is decrypted once at start with the `age` program (`KYNES_AGE_BIN`, an absolute path) and the service's own identity (`KYNES_AGE_IDENTITY_FILE`: mode 0400, owned by the service user, never in the same folder as the encrypted files). The decrypted value stays in memory. |
| The Overmap picture and places | only for the Overmap | `overmap.webp` in the assets folder and an `"Overmap"` list in the places file, made from the operator's own game files; see "The Overmap" in [map.md](map.md). Without them there is no Overmap entry. |
| A folder with the members' sub-fiefs | only to show them | `fiefs.json` and the pictures, in any folder the service can read (`KYNES_FIEFS_DIR`), kept up to date by the operator's own program: Kynes fetches nothing. A version 1 list is for one map. In a version 2 list each sub-fief names its own map and, if you like, its character. Everybody who can open the map sees the names, characters, places and pictures, so the members' agreement comes first; see "Members' sub-fiefs" in [map.md](map.md). |
| A proxy or tunnel | to publish it | See "If you proxy it" below. |

The keys and files are read once, at start. A new key or token means a restart.

## What the Kynes link to the feed is, and is not

The link from Kynes to the feed reader is TLS 1.3, a pinned server certificate and a bearer token. The feed reader can be set to require a client certificate as well, but Kynes has no setting for one, so mutual TLS between the two is not available today.

The feed reader's resource lists reach Kynes through the same link and the same token as its live events: there is no second address, port or credential for them.

From the game side Kynes needs exactly two things: the Console's API address and the feed reader's address and port.

## If you proxy it

- **Limits are per visitor address.** The API (`/api/map/*`) allows 240 requests a minute, the static files (page, scripts, pictures, `/healthz`) 600 a minute (`KYNES_STATIC_RATE`), and each address may hold 4 live streams while the service holds 200 in total (`KYNES_MAX_VIEWERS_PER_IP`, `KYNES_MAX_VIEWERS`). A site that proxies the map for its visitors is, to Kynes, one address: all its visitors share one budget unless the proxy forwards the real visitor address and Kynes is told to trust it (`KYNES_CLIENT_IP_HEADER` with `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`, only when the proxy overwrites that header and nothing else can reach the port). A proxy that serves many people from one address should cache the status and config answers for a few seconds and share one upstream live stream between its visitors.
- **Framing.** Kynes sends `Content-Security-Policy` with `frame-ancestors 'none'` on every answer. To show the map in a frame of another site, the proxy must hide that upstream header and send its own policy with the same directives and `frame-ancestors` set to exactly the framing site. Adding a second header does not work: both apply and the stricter one wins. `KYNES_FRAME_SELF=1` only allows the same origin, never another site.
- **A path prefix or a host of its own.** The map can sit at the root of its own host name, or under a prefix with `KYNES_BASE_PATH` (see [map.md](map.md)). The page keeps its look settings in the browser's local storage, which belongs to one address, so a changed host name starts every visitor with the default look once.
- **After each update, check every file.** The page, its style sheet and its scripts answer `Cache-Control: no-cache` with an `ETag` of their bytes, so a browser or an edge that keeps the service's headers asks again on every load and does not keep a copy of the release before. Stop the service before the checkout of an update and start it after: a load during the checkout, and under a path prefix every load until the restart, can still get files of two releases (see "How the page files are cached" in map.md). An edge rule that caches them for a fixed time anyway (for example `max-age=14400`) overrides that: do not set one for the page files, or purge after every update. Then check that each changed file is the one in the release; a page built from two releases can fail to start.

## Checks after wiring it

1. The service is active and `/healthz` answers `{"ok":true}`.
2. `/api/map/status` shows `connected: true` and `reason: ok`; with the feed, `feed.connected: true` and `feed.kinds` as chosen.
3. The key and token files belong to the service user with the modes above (a listing, never the contents).
4. The public stream carries no kind outside the public list (`KYNES_PUBLIC_KINDS`, which by default excludes players and vehicles).

## To undo it

Stop the service, remove the key and token files, and revoke the Console key in the Console and the token on the reader. Nothing else changes.

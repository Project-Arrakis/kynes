# Kynes, the Planetologist's Table: the live map (reference)

A public, read-only map of Dune: Awakening. It shows what the game servers are doing right now (worms, storms, the Coriolis storm and, with the optional feed reader on the game host, worm breaches, spice fields about to erupt, fallen ships and the full resource-node lists) over the fixed places the Console already knows (Imperial Testing Stations, caves, ore, spice fields, sietches, trainers, and the rest).

It is one process (`node src/map/main.js`, or `npm start`) with its own port. Its only credentials are the Console key and, if you switch them on, a feed token and a second key for sign-in. It does not need to run on the game host and reaches it only through the optional feed reader's address. Running it on its own machine is recommended ([deploy.md](deploy.md)): a crash or a flood on the public page then starts away from the machine that runs the game. Nothing in Kynes enforces that separation.

This is the detailed reference. For installing, start with [QUICKSTART.md](QUICKSTART.md); for running it in production see [deploy.md](deploy.md).

```
 game servers -- agent (reads memory) --> Console (:8088) --> Kynes --> reverse proxy or tunnel --> browsers
                       /api/map/poi, /spice, /api/realtime/stream, /objects
 game host -- feed reader (optional) --> /feed/v1/stream, /feed/v1/resources ------^
```

The map service never reads game memory itself. It holds read-only Console keys only: the public one, plus a second one scoped to `ownedmap:read` when sign-in is on.

## What the public can see, and what they cannot

Privacy is built in, not filtered at the last moment:

- **Allow-lists at ingest.** Objects of a kind that is not on the list are dropped the moment they arrive, so they are never held in memory. The default public kinds are `worm`, `storm`, `coriolis`.
- **Players and vehicles are off by default.** They show where people are, and so where their bases are. Turn them on only by naming them in `KYNES_PUBLIC_KINDS`, and only if your community agrees.
- **Actor routes are never called.** The service does not use the Console route that returns players, bases, storage or vehicles. Static rows are copied field by field.
- **Use a key without `players:read`.** Then the Console's realtime stream cannot send players, whatever this service is set to. **Be aware:** in the Console today, `maps:read` also covers `/api/map/players`, `/api/map/bases` and `/api/map/storage`, so a leaked key could read those routes. This service never calls them, but the key can. Until the Console splits the world-data routes (`/api/map/poi`, `/spice`, `/overlays`) into their own narrower action, keep the key file `0400`, owned by the service user, and rotate it if the host is ever suspect.
- **Signed-in players see only their own places** (see "Sign-in" below). The public layer never changes.
- **GET and HEAD only** (one exception: signing out), strict CSP (no inline script or style), per-address stream limits and a global cap.

## Set up

See [QUICKSTART.md](QUICKSTART.md) for the steps (Console address, a key with `maps:read` and `realtime:read`, pictures, publishing) and [deploy.md](deploy.md) for running it as a service. Settings are environment variables, all named `KYNES_<NAME>`; `.env.example` lists them with a comment each. The older `MENTAT_MAP_<NAME>` names still work as deprecated aliases: the `KYNES_` name wins when both are set, an empty `KYNES_` value counts as not set, and the service logs one `map.deprecated_settings` line naming the old names it saw (never a value).

The service reaches the Console over a private network. Plain `http` to the Console is accepted only for a loopback, private-range or internal host name, because the key travels in it; anything else must be `https`. Better still, pin the link: see "Encrypted private links" below.

| Variable | Default | Meaning |
|---|---|---|
| `KYNES_CONSOLE_URL` | required | Console address, no path |
| `KYNES_API_KEY_FILE` | required | file holding the `dak_` key (plain, or `.age` encrypted, see 2b) |
| `KYNES_AGE_IDENTITY_FILE` / `KYNES_AGE_BIN` | none / `/usr/bin/age` | the service's own age identity (mode 0400, not beside the encrypted files) and the `age` program, used for any `.age` secret file |
| `KYNES_HOST` / `KYNES_PORT` | `127.0.0.1` / `3102` | where it listens |
| `KYNES_ASSETS_DIR` | none | folder filled by `sync-map-assets.sh`; without it the maps draw without art |
| `KYNES_DD_LAYOUT` | none | the live Deep Desert layout, a whole number 0 to 11 (the game picks one per week; the Console API does not say which). Set, with `deep-desert-L<NN>.webp` in the assets folder (two digits: `deep-desert-L06.webp`), the Deep Desert draws that layout's picture and the page shows "Layout N" beside the map name. Unset, invalid, or picture missing: the flat Deep Desert picture, as before (a layout number that is set but whose picture is missing is still shown) |
| `KYNES_PLACES_FILE` | none | optional JSON of extra fixed places from the operator's own game files; see "Fixed places from the game's files" below. A file that is not valid is refused whole and logged (`map.places.refused`) |
| `KYNES_PUBLIC_KINDS` | `worm,storm,coriolis` | live kinds shown |
| `KYNES_PUBLIC_TYPES` | all fixed-place types | fixed-place types shown |
| `KYNES_PUSH_HZ` | `2` | how often browsers get position updates (1 to 10) |
| `KYNES_MAX_VIEWERS` / `_PER_IP` | `200` / `4` | open live streams |
| `KYNES_STATIC_RATE` | `600` | requests per minute per visitor address for the page, scripts, pictures and `/healthz`, 10 to 100000. The API (`/api/map/*`, 240 a minute) keeps its own budget, and so do the two Steam sign-in routes (20 a minute); sign-out and unknown `/auth/*` paths are not covered by that one, and unknown `/auth/*` paths are counted here. Over the budget the answer is `429` with `Retry-After: 30`. It cannot be turned off: `0`, `off`, a number out of range or anything that is not a plain whole number stops the service at start (a blank value means the default). Per visitor only with `KYNES_CLIENT_IP_HEADER` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`; otherwise every visitor shares the proxy's address and one budget of 600 a minute in total. Connections from the machine itself (loopback, or the machine's own address) are not counted, decided from the socket and never from a header |
| `KYNES_MAX_OBJECTS` | `5000` | cap on live objects held |
| `KYNES_STORM_RADIUS_UU` / `KYNES_WORM_RING_UU` | `424000` / `20000` | visual aids only; the game reports neither. The storm radius is the radius of the circle drawn for a storm, in the game's units (centimetres): the default, 4.24 km, is about the size of a storm in the Deep Desert; the page draws Hagga Basin's smaller (x 0.74) |
| `KYNES_CLIENT_IP_HEADER` | none | e.g. `cf-connecting-ip`, when behind a tunnel; needs the next setting |
| `KYNES_CLIENT_IP_HEADER_OVERWRITTEN` | `0` | `1` says every request comes through a proxy or tunnel that overwrites that header and nothing else reaches the port; without it the service refuses to start with the header named |
| `KYNES_HOME_URL` | none | https address of the "back to home" link |
| `KYNES_BASE_PATH` | none | serve and embed the map under a path prefix of a larger site, such as `/kynes` (see "Running under a path prefix" below). Starts with `/`, does not end with one; letters, digits, `-` and `_` only. Anything else stops the service at start |
| `KYNES_FRAME_SELF` | `0` | `1`: pages of the same origin may show the map in a frame. Anything other than 1/0 (yes/no, true/false) stops the service at start |
| `KYNES_FEED_URL` / `KYNES_FEED_TOKEN_FILE` | none | optional second source, see below |
| `KYNES_FEED_KINDS` | `field,ship,worm,storm-spawn,roam` | which feed kinds are accepted |
| `KYNES_PUBLIC_URL` / `KYNES_SESSION_SECRET_FILE` / `KYNES_OWNED_KEY_FILE` | none | optional Steam sign-in, all three together, see "Sign-in" below |
| `KYNES_SESSION_HOURS` | `12` | how long a sign-in lasts (1 to 168) |
| `KYNES_SESSIONS_NOT_BEFORE` | none | a date such as `2026-12-07T08:00:00Z`; sign-ins made before it are refused. Changing it needs a restart, and a restart already signs everyone out, so it is kept for compatibility; a date in the future refuses every sign-in until then: the return from Steam is refused before Steam is asked, no session is kept and no cookie is set (logged as `not-before`) |
| `KYNES_CONSOLE_CERT_FILE` / `KYNES_FEED_CERT_FILE` | none | pins the Console link / the feed link to the certificate(s) in the file (public PEM, 1 to 4): https and TLS 1.3 only, nothing else trusted |
| `KYNES_REQUIRE_TLS` | off | `1` refuses plain http on both links (a pin is then optional) |

## How the page files are cached

The page (`index.html`), its style sheet (`map.css`) and its scripts (`/js/...`) answer `Cache-Control: no-cache` with an `ETag` made from the file's bytes (under a prefix, from the page as it is served), and no `Last-Modified`. A browser asks again on every load and gets `304 Not Modified` while the file is unchanged, so a load after an update takes the page and its scripts from the files the service serves then, not from a cached copy of the release before: a cached old page with new scripts (or the reverse) could stop the page from starting. The icons and storm pictures keep five minutes (`public, max-age=300`, under fixed names), the map pictures under `/assets/` a day, and the API and `/healthz` stay `no-store`. No file of the page folder, pictures included, carries `Last-Modified`: the tag is the only validator. A missing or refused file (`404`) and an error are `no-store` with no tag. A proxy or an edge cache in front must keep these headers: a rule that caches the page files for a fixed time (an edge "cache everything" rule, for example) brings the mixed page back.

What this does not cover: (a) the first update to the release that brings this, because copies cached under the old headers (`max-age=300`, or longer where an edge raised it) are kept for that time once; (b) a load made while the files are being replaced; (c) under a path prefix, the page is made once when the service starts, so between the checkout of a new release and the restart it is the old page with the new scripts. All three heal on the next load. To avoid (b) and (c), stop the service before the checkout and start it after.

## Running under a path prefix

A site that embeds the map under a prefix or in a frame, or puts its own style on it, finds the list of what stays the same from release to release in [embedding.md](embedding.md).

By default the map is served at the root of its own host. `KYNES_BASE_PATH=/kynes` serves and embeds it under `https://example.org/kynes/` instead, behind a proxy that forwards only that path (and strips nothing: the service wants the prefix in the request).

- **What moves.** The page, its scripts and style sheet, the icons and storm pictures, the map pictures (`/assets/...`), the API, the stream, `/healthz` and the sign-in routes are all under the prefix. **Everything outside it is a plain 404** with the usual security headers, `/healthz` included: point a health check or a restart script at `/kynes/healthz`. The address without its closing slash (`/kynes`) is sent to `/kynes/` (308, any query kept), because the page's references are rooted there.
- **No change without it.** With the setting unset or empty nothing changes: `index.html` and `map.css` are served as the files are, every address is what it was.
- **How the page learns its prefix.** No inline script is allowed and the policy's `base-uri` is `none`, so the server serves `index.html` with its three root addresses (`/map.css`, `/js/main.js`, the sign-in link) moved under the prefix and `data-base="/kynes"` on `<html>`. The page's scripts read it once and put it in front of every address they ask for (`js/base.js`); a test keeps a root address from creeping back in.
- **Sign-in.** The Steam return address is `<KYNES_PUBLIC_URL>/kynes/auth/steam/return`, and the visitor lands on `/kynes/`. The cookies are held at the prefix and nowhere wider (`Path=/kynes`). A `__Host-` cookie must have `Path=/`, so with a prefix over https the cookie names are `__Secure-kynes_session` and `__Secure-kynes_state` (still Secure and HttpOnly); without a prefix they stay `__Host-...`. Switching a service to a prefix signs everyone out once.
- **Behind a proxy.** Forward `/kynes/` to the service as it is. The visitor address header settings (`KYNES_CLIENT_IP_HEADER`) work as before. Share links and the `#` view are not affected: they are the page's own address plus a fragment.
- **Cookies under a prefix are weaker than at the root, and the path does not isolate Kynes.** A `__Host-` cookie cannot be set by a sibling subdomain; a `__Secure-` cookie can (a page on another subdomain of the same site can set a cookie of that name for `Path=/kynes`), so the protection against that is lost under a prefix. And a cookie's `Path` only decides which requests carry it, not which scripts may make them: every page of the same origin can call the signed-in routes under the prefix with the visitor's cookie. Treat the whole origin (every app and page served from the same host name) as trusted with the signed-in view, or give the map its own host name and run it without a prefix.
- **Not a security boundary.** The prefix is where the service answers; it is not a secret and it is not a way to hide the map. Nothing about who can see what changes.

## Showing the map in a frame of the same site

The page is sent with `frame-ancestors 'none'`: no page, even one on the same origin, can show it in a frame. A site that wants the map as one part of a larger page of its own, with its own header and menu around it, sets `KYNES_FRAME_SELF=1`. Then the policy says `frame-ancestors 'self'` instead and `X-Frame-Options: SAMEORIGIN` is sent as well (for browsers that read only that header); nothing else in the policy or the headers changes.

- **Same origin only.** `'self'` means a page with the very same scheme, host and port as the map. A page of another site, or another host of your own, still cannot frame it. There is no setting for a list of origins and none for a wildcard, on purpose.
- **Why this is safe, and what it is not.** The risk of framing is clickjacking: another site shows the page invisibly under its own buttons. Allowing only the same origin means only your own pages can frame the map, and those could already read it or link to it. The map shows visitors nothing new in a frame. It is read-only and has no state-changing controls except signing out. It is not a way to let another site embed the map.
- **Sign-in is unchanged.** The sign-in flow and its cookies are not touched by this setting.
- **Default off.** Unset or `0`: every header is exactly what it was.

## Encrypted private links (TLS 1.3, pinned certificate)

The bearer tokens on the two private links (map service to Console, map service to feed reader) can travel inside TLS instead of plain http. A **pin** makes the link trust one certificate only: set `KYNES_CONSOLE_CERT_FILE` (and `KYNES_FEED_CERT_FILE`) to a file holding the server's certificate in PEM (public, not secret). Then the service

- uses **https and TLS 1.3 only** on that link and refuses a plain-http address at start;
- trusts **only the pinned certificate(s)**, not the system store: a normally signed certificate for the same address is refused, and so is any other certificate, before the token is sent;
- refuses to start when the pin file holds a private key, no certificate, or an expired certificate.

Making the certificate is an operator step on the server that will present it (nothing in this repository runs it). For example, one that lasts a year and names the server by address: `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout server.key -out server.crt -days 365 -subj "/CN=<SERVER_NAME>" -addext "subjectAltName=IP:<SERVER_IP>"`, with the key mode 0400 and kept on that server, and `server.crt` copied to the map service host. **Rotation:** put the new certificate in the pin file beside the old one, switch the server over, then remove the old one. Plan the renewal before the date: an expired pin stops the service from starting, on purpose.

## Sign-in: your own bases and vehicles

Optional. Off unless all three settings are present. The public map stays anonymous; a signed-in player additionally sees their own bases (squares) and vehicles (diamonds), nobody else's.

How it works:

1. **Sign in with Steam** sends the visitor to Steam's own OpenID page. Steam sends them back with signed fields; this service asks Steam to confirm them (`check_authentication`), checks the address, the nonce (fresh, used once) and that the login was started from the same browser (a signed, short-lived state cookie). A refused return sends the visitor to `/?signin=failed` with no detail, and logs one `map.signin_refused` line for the operator with a fixed reason code and nothing else (no id, hash, cookie, claimed identity or address): `state`, `shape`, `mode`, `endpoint`, `identity`, `unsigned-fields`, `nonce`, `nonce-table-full`, `not-before` (before `KYNES_SESSIONS_NOT_BEFORE`), `store-full` (the session store is full of live sessions), `rate-limited` (the shared budget of 60 calls a minute to Steam is used up), `steam-unreachable`, `not-confirmed` (Steam said no), or `error` for anything else.
2. The 17-digit id is hashed (SHA-256) at once and dropped. The hash is a **pseudonym, not anonymisation**: SteamID64 values come from a small space, so anyone who holds a hash can recover the id by trying them all. That is why the hash is never logged, never sent to the browser (not in a cookie, a header or a body) and goes only to the Console; the hash goes to the Console in a request header, never in a URL (URLs reach logs); a keyed hash (HMAC with a secret shared with the Console) is required before any player location is served, and comes with the Console change that adds it. The session is one `HttpOnly`, `SameSite=Lax`, `Secure` cookie holding only an **opaque random session id** (32 random bytes) and its HMAC signature. The hash, a random CSRF token and the expiry are held **in this service's memory**, keyed by that id, and never written to disk. The store is bounded: at most 10,000 live sessions (when it is full of live ones, a new sign-in is refused and nobody is pushed out) and five per account (a sixth sign-in ends that account's oldest). **A restart signs everyone out**, on purpose: nothing about a session outlives the process. No profile name, avatar or friend data is read or kept.
3. The page asks `/api/map/owned`. The service looks the hash up **in its own memory**, by the opaque session id in the cookie (the cookie holds no hash; a hash in the query, a header or the body is ignored), asks the Console `GET /api/map/owned` with the hash in the `x-account-hash` header and its **own key** (`ownedmap:read`, a different key from the public one), and answers only that session: positions and names of rank-1 owned bases and vehicles, copied field by field. Nothing is stored on disk or logged; answers are cached in memory for 20 seconds.
4. **Sign out** is the one POST this service accepts. It needs the CSRF token (header `x-kynes-csrf`) and this site's own `Origin`. Signing out also **deletes the session on the server**, so a copied cookie stops working at once and for good. To cut everyone off at once, restart the service (or rotate the secret, which needs a restart too).

Settings: `KYNES_PUBLIC_URL` is the bare https address of the public page (Steam sends the visitor back there); `KYNES_SESSION_SECRET_FILE` holds one random secret of 32 or more characters (`openssl rand -base64 48 | tr -d '\n' > secret; chmod 0400`); `KYNES_OWNED_KEY_FILE` holds a Console key whose only scope is `ownedmap:read`. The service refuses to start if the owned key equals the public key. Rotating the secret signs everyone out.

The Console route comes from the Console change that adds `ownedmap:read` (not part of `maps:read`, so the public key never gains it). Create the key in the Console's API-key screen with that one scope.

Tests: `test/map-auth-e2e.test.js` runs the whole sign-in over real TLS on made-up host names, against a stand-in OpenID provider, with a cookie jar that honours `Secure`, `HttpOnly`, `Path`, `Max-Age`, `SameSite` and the `__Host-`/`__Secure-` prefixes (it needs `openssl` to make its certificates; in CI a missing `openssl` fails the run). It is not a run against Steam's real page in a real browser: that needs a person and is not part of CI.

## Age-encrypted secret files

Any secret file whose name ends in `.age` (the Console key, the owned key, the session secret, the feed token) is decrypted once at start with the `age` program and the service's own identity, and held in memory only: it is never written out or put in an environment variable. Set it up like this:

```
apt-get install -y age                                             # gives /usr/bin/age
install -d -o kynes -g kynes -m 0700 /var/lib/kynes/id
sudo -u kynes sh -c 'umask 077; age-keygen -o /var/lib/kynes/id/identity'   # prints the public line (age1...)
```

Encrypt the key to that public line on another machine (`age -r age1... -o api.key.age`, with the key typed at a hidden prompt, so only ciphertext is copied around), put only the `.age` file on the service host (for example `/etc/kynes/api.key.age`, owner root, group kynes, mode 0440), and set `KYNES_API_KEY_FILE=/etc/kynes/api.key.age` and `KYNES_AGE_IDENTITY_FILE=/var/lib/kynes/id/identity`. The service refuses to start if the identity is readable by anyone but its owner, if it sits in the same folder as an encrypted secret, if `KYNES_AGE_BIN` (default `/usr/bin/age`) is not an absolute path, or if decryption fails. To rotate a key, encrypt the new one to the same public line, replace the `.age` file and restart. Never reuse another service's identity.

## Try it without a game server

```
npm run map:fake-console -- --port 18088 --key dak_00000000_fake
echo dak_00000000_fake > /tmp/key
KYNES_CONSOLE_URL=http://127.0.0.1:18088 KYNES_API_KEY_FILE=/tmp/key \
KYNES_FEED_URL=http://127.0.0.1:18088 KYNES_FEED_TOKEN_FILE=/tmp/key \
KYNES_ASSETS_DIR=./map-assets npm run map
```

The fake Console moves worms, storms and NPCs, cycles spice fields through bubbling, erupted and settled, drops ships, and stages three invented breaches on a 120 s cycle (breaching, has breached, gone). It also sends players and vehicles on purpose, to show the service discards them.

## How the page lays itself out

The canvas covers the whole window, but the bars, the Atlas panel and the dock sit over it, so the camera works on the **free area** (the window minus those). The map is fitted to, and centred in, the free area; a resize refits it until the visitor has moved it, and a shared link (`#map=...&x=...&y=...&z=...`) restores exactly the view it was made with. The maps are square, so on a wide screen the chart has even margins left and right; the status bar runs along the bottom and the zoom card sits at the lower right, and Prescience is a card in the Atlas.

**Grid (Deep Desert).** The 9 by 9 grid is drawn as thin lines of one weight over the picture, under every mark, and each square is named at its top left corner in plain outlined text: a letter then a number, I the top row and A the bottom, as in the game (this matches the reference map's grid). The names grow with the square (never under 11 px, never over 30 px: the reference map's own sizes, and the one place the page's 12 px text floor is not used), so the whole map shows all 81 and a zoomed-in view shows the names of the squares still in view. The line colour follows the skin: white on the dark skins, a dark line on the light ones. There is no ruler strip, no chip and no marked square. The square under the pointer is named only in the Cursor cell of the status bar (the square, then the position), and the grid is never a pointer target: hover, click and touch look at the marks alone, so a mark inside a square is always the thing picked (#129). It belongs to the **Sector grid** switch. The pictures' own large faint square names are part of the picture, not drawn by Kynes, and are left as they are.

At 900 px wide and below (or 56.25 em wide and below, which is the same at the default text size and comes earlier at a larger browser text size, so enlarged panels never meet) the panels become sheets above one opaque dock (the Atlas and Prescience buttons; a wide window has no dock). The Atlas opens as a peek (about a third of the screen) with a handle, a close button and a swipe or tap to expand; Prescience and the dossier open as sheets too, and the map centre moves to what the open sheet leaves visible. Nothing is set below 12 px, and every control on a phone is at least 44 px. In a short window (a phone held wide, 26 em high or less) the zoom card and the status bar close up their gaps and padding so they stay between the top bar and the dock; on a phone the sheets stand above the status bar, which sits above the dock. The Map style sheet and a sheet are never open together: opening the Map style sheet closes the open sheet and opening a sheet closes the Map style sheet. `scripts/map-layout-check.py` checks this at a fixed list of window sizes, three text sizes and seven states (the Atlas, the zoom card, the status bar, the Prescience card, the Map style sheet, the dossier, the top bar and the dock must not overlap or leave the window; the Prescience card must lie inside the Atlas, always be there on a wide window and leave the filters room); it needs the Python `playwright` package and a running map, is not part of `npm test`, and reports "not run" (exit 3) rather than a pass when it cannot run. The page asks for no storage beyond the skin, the filters and saved filter sets (per map), whether the first-visit hint has been shown.

### The left panel (Atlas)

The Atlas follows the layout of the single-player reference map's panel, with everything that writes to a game left out.

1. **Find a known place.** While you type, the map shows the matches only. The list is nearest first (from your origin or the centre of the view); a match whose kind is switched off comes last, marked "(off)", and a click switches the kind on and flies there. Up to 40 rows, then "+N more". Enter goes to the nearest match, Enter again to the next.
2. **Show all / Hide all** turn every listed kind and live layer on or off. The display options stay as they are.
3. **Live layers**: Creatures (Sandworms), Weather (Sandstorms, with a "Show storm area" switch and a "Storm lightning" switch, off to start) and Ships (one "Fallen ship" row, on to start), each with a live count. A fallen ship the feed sends (`falling` or `landed`, of any class) is drawn with the shipwreck picture, the one of the Shipwrecks row, under the streak (falling) or the ring (landed) it had before, and its hover and card say "falling" or "landed"; there is no landing time, no progress ring and no waiting ship, because the feed carries none of them. Vehicles, people, treasure and player bases are not published in the beta and have no row.
4. **Kinds**, in groups with a chevron, a colour dot, a count and one group switch (half on when only some kinds are on; a click on a half-on switch turns them all on): Points of interest, Spice, Resources, Objectives, Intel, Enemy bases, Representatives, Trainers, Trade & travel, Hazards, Other. A group with no places is left out, except Spice and Resources, which are always listed. One row per kind, alphabetical, with its picture, a switch and a count. A partial count reads "2 of 5 shown", so the second number is always named. Resources lists every ore by material, scrap, plants and flour sand; until the resource feed exists each says "none discovered this cycle", greyed, instead of a zero. Spice has one row for each size of field ("Spice field (large)", "(medium)", "(small)": the game names all three alike), each switching every field of that size, and the "Inactive fields" box, which draws the fields that are not blooming (off to start with: the idle pool is the whole set, not what is about to blow). A blooming or bubbling field follows its size row only. Flour sand has no sizes and stays the one Flour sand row of Resources, for a live flour sand field too, which is drawn with the flour sand picture. The old "Active blows", "Bubbling / erupting" and "Idle spice fields" rows are gone; a link or a remembered filter that names them still opens, and they filter nothing.
5. **Map display** (terrain picture, sector grid, ice shelf, trails, seismic rings, labels, show counts, highlight on hover; **Labels and Show counts are both off to start**, remembered per map like the others, and a name always shows on hover or select; resource density is listed but waits for the resource feed) and **Saved filters** (named sets, one may be the default for the map).
6. **Memory.** The state is kept in the browser per map. The page link carries it too, as the difference from the default view: `f=d` (the default view) or `f=c` with `hide=` (kinds off), `show=` (Inactive fields switched on) and `opt=` (display options changed). A link that hides most of a map is written short, as `only=` (the kinds shown; `only=-` is none): the page reads it as "every kind of this map that is not named is off", so a kind the sharer's map did not have is off for the reader, and a default-off kind (idle spice) is on only when named. The short form is written only once the map's own kinds have loaded; older links read as before. A shared link shows the same view; it carries nothing about a person. A map opens with, in this order: the page link, the map's default saved filter, what this browser remembered, the default view.
7. **Small screens.** At 900 px wide and below the panel is the bottom sheet described above; on a wide screen the tab on its right edge folds it away.

**Resources per map.** The legend lists the resources a map's data has: a row appears when the data carries that resource, and there is no hand-kept list of rows (so no Primrose row on the Deep Desert, whose data has none), and no Spice group on the Polar Sink (`MAP_HAS_SPICE`; it has no spice). `MAP_RESOURCES` in `src/map/web/js/resources.js` stays as the server's check of which resource nodes a map's data may carry (a node of a kind the map's list lacks, such as Jasmium on the Deep Desert, is dropped and counted in `nodesDropped` of the status route) and as the source of a row's "Marked on" hover line; `test/map-legend-per-map.test.js` holds the census of the three maps' data. **Names** are the game's own marker-table text for the node's type, with the `XX_` placeholder prefix removed, taken from the game's own map: `src/map/web/js/markerNames.js` is GENERATED by `scripts/gen-marker-names.mjs` from the game's marker tables (`node scripts/gen-marker-names.mjs <export>`; `--check` compares; the source file's SHA-256 is recorded in the output), and `displayName` in `src/map/web/js/resources.js` is the one function every name on the page comes from. Its lookup order is the game's: the node's alias (a scrap electronics pile is Salvaged Metal, impure fuel the Fuel Cell), then its material key, then the game's name for the material's ore, rock or wreckage rather than its pickup; a type that is no material is named by its own marker, or by its type's words split apart when the game has no name for it (core fragment, poor ice). The resources, their names, their grouping and their pictures follow that map: the scrap-electronics piles are filed under **Salvaged Metal** (one row, one picture; `NODE_ALIASES` in `resources.js`, which also files "impure fuel" under Fuel Cell), the game's name for an ore is the one of its ore marker (its pickups share the row), and the Polar Sink's ice, Salvaged Plastic and Chromium Wreckage (the Console's "irradiated parts") have rows of their own named as the game's Polar Sink legend names them.

Storms are drawn as a cloud at the point the game reports, laid along the heading it gives (its yaw). The server reports a storm's position and heading, not its size, so the sizes come from a calibration: three nested zones along the heading (the gust front, the wall behind it, the body inside it; `src/map/web/js/stormZones.js`) at the calibrated sizes for the Deep Desert (fitted to recorded storm crossings): the gust front 7.2 km long and 10 km across, the wall 8.3 km wide, the body 9.0 km wide, each centred a little ahead of or behind the reported point. The Hagga Basin's storms are the same shape scaled 0.67 along and 0.81 across, the calibrated fit. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate). The page says nothing about that on the map or on the card, because the storm itself is the indicator; this paragraph and the release notes say it. The card's Size line reads "Calibrated sizes" for the Deep Desert and the Hagga Basin and is left out on the Polar Sink; where a storm's heading is not known the line says that a circle of the radius setting is drawn instead. The game has two body-sized zones and one is drawn; a fifth, unnamed zone (half-length 2.1 km, half-width 3.5 km, centred 0.5 km ahead) matched no named layer in the recordings and is not drawn. A static mark under the gust front is dimmed to a fifth of its strength (`stormDim` in `stormZones.js`), the same at every frame, with a short soft ramp inside the front's edge so that a mark the storm carries over fades instead of switching; the cloud is the ground they stand on (drawn under them, because a near-opaque cloud drawn over a mark at a fifth of its strength would leave about 1 percent of it), so a storm over the marks leaves them a steady fifth visible. Without a heading, or on a map with no sizes, the storm is one circle or ellipse of `KYNES_STORM_RADIUS_UU`. The cloud is the same storm in both looks (`src/map/web/js/stormCloudBase.js`, the maintainer's own storm drawing): in Survey, billowing tan dust with a shaded side, soft wispy edges and a few blown streaks; in Thumper, that cloud washed amber with interference over it (static that changes every few frames, scan lines, a slow flicker, and rows that tear sideways or drop out for a moment). The cloud lays the game's own storm sheets over its own layers (two small WebP files in `src/map/web/storm/`, listed in its `MANIFEST.json` and in `NOTICE`; `stormroll.webp` is 6 x 6 cells of 128 px, `stormwall.webp` 5 x 5 cells of 160 x 80 px); if a sheet does not load it draws from its layers alone and looks the same in kind. **Storm lightning** is a separate, opt-in effect: it is off to start; to turn it on, open the filter panel, and under Weather switch **Storm lightning** on (remembered per map, carried by the page link as `opt=lightning`). It then draws, in Thumper, now and then a thin branching strike with a faint violet glow and a short burst of interference round it, at most two flashes in a second for the whole map (the limit is three; there is one strike clock for the view, and each strike picks one of the storms on screen and a point inside it, so several storms never add up), at least 400 ms apart, with every rise and fall taking at least 60 ms, in a small patch of the storm; never with the system's reduced-motion setting, and never in Survey. The cloud is dense out to the radius and falls off softly beyond it; marks are drawn on top, so it hides nothing. Under reduced motion it is drawn once and does not move; in Thumper the cloud's picture is made at 1024 px on its longest side at the most and scaled up, so a storm filling a big screen costs no more than a small one. The game reports no real storm shape, so the radius is a visual aid.

**The Polar Sink's storm is a blizzard.** On that map the storm is called Blizzard everywhere (the card heading, the legend row, the hover, the screen-reader line, and the search words; the card's subtitle says "Blizzard (white-out)" once, the game's own word), never Coriolis or sand, and is drawn snow-white (ice-blue in Thumper) instead of the dust cloud's tan: the same cloud, washed one colour, so the desert storm's swirling texture is gone, laid softly over the map. It works exactly as the other storms do (same motion, same nested zones at the Hagga Basin's factors); its size is the Hagga Basin's factors (see above). Hagga Basin and the Deep Desert keep the desert storm's words and look. The words and the look live in `src/map/web/js/stormZones.js` (`STORM_WORDS`).

**Map style (mode and theme).** The bar has one **Map style** button at every width (it was labelled "Look"; its ids and class names are unchanged, `#look-btn` and `#look`); its second line names the style in use, such as "Survey, light" (a phone narrower than 380 px keeps the label only), it is never smaller than the page's tap size, and its accessible name is its visible text. It opens a sheet with the same title and two rows. **Theme** is the instrument: Survey (a chart) or Thumper (a radar). **Mode** is Auto (follows the device), Light or Dark. Together they make four looks: Survey light, Survey dark (a dimmed, warm parchment with cream ink), Thumper dark and Thumper light (a pale relief with deep green ink); the map picture is treated for each (`MAP_TREATMENT` in `src/map/web/js/look.js`), and each has its own colours for the page (`map.css`), the chart (`SKINS` in `render.js`) and the pictures (`PAINT` in `icons.js`). Both choices are kept in the visitor's own browser (local storage; the theme under its old key, the mode under `arrakisSurvey.mode`); nothing is stored on the server. A saved choice beats the device; with no mode saved, Survey is light and Thumper is dark as they always were, and a dark device starts a first visit in Thumper. Auto follows the device live. The page link carries the theme only (`skin=`), so a shared link opens in the sender's theme and the receiver's own mode. The S key switches the theme. A storm cloud on the dark Survey and on the light Thumper is the Survey cloud, in its own sand-coloured dust (the storm's trail and dot take the look's colours); the additive glow of Thumper's storms is only on the dark radar, where it is visible. A cloud in a palette made for each of the two new looks is not done yet.

**Icons.** Every kind has at most one picture, from one registry (`src/map/web/js/icons.js`, keyed by the kind key of the filter row: `res-azurite`, `poi-cave`, ...). The marker on the chart, the filter row, the hover card, the dossier, and the search results all draw from it, so a visitor learns one picture for one thing. A skin changes only the paint: **Survey** keeps a coloured badge as it is and draws a white-glyph picture as ink on a parchment disc; **Thumper** turns every picture into one phosphor colour, amber for the dangerous kinds (enemy bases, hazards, worms, storms) and for nothing else (a spice event there is phosphor-bright). A danger is not told by colour alone: a glyph gets a thick ring and a badge a ring round it, and in Thumper the Sietch, which shares its glyph with the Cave, gets a double thin ring. The shape never changes. Spice has one picture for every blow state (a bubbling field also shows its ring). A kind with no picture keeps a dot (Survey: the colour of its group; Thumper: an outline in phosphor, no group colour): travel destinations (Overmap landing), dungeons, survey points, other ore and anything the page does not know yet. `PLAIN_KINDS` in the registry lists the plain ones on purpose, and a test fails for a kind that has neither a picture nor a place in that list.

The pictures are in `src/map/web/icons/` and are served by the page itself (nothing to copy, no assets folder needed). They are Funcom's art from Dune: Awakening, not covered by this project's licence, and are removed on request (see `NOTICE`). `src/map/web/icons/MANIFEST.json` lists every file with its source (the game's own texture where it is known, else the Dune Docker Console's marker set) and its SHA-256; a test fails when a file and the manifest disagree. No picture from a third-party map site is used. The map pictures (the two maps themselves) are still copied by each operator from their own Console install (`scripts/sync-map-assets.sh`), and a file in the assets folder is never used as a marker icon.

**Groups on the chart.** Places of the same kind that lie close together are drawn as one marker; zooming in splits them, each with its own count, down to single places. **The chart carries no numbers by default**: the size of a picture says how rich it is, and the count is in the hover card ("90 x Copper" and the grid square), the tap message on a phone, and the screen-reader text. The display switch **Names.** The **Labels** switch (Map display) is off to start: no place has a name on the chart until it is turned on (it then names places from a zoom level up), but the hovered or selected mark is always named, worms and storms included. The sector names belong to the sector grid switch, not to Labels: on the Deep Desert each square is named in its top left corner (H4, letter then number, A is the bottom row), under every marker and name; see Grid above. Beside a breach only the word Breaching is written, whatever Labels says.

**The map controls and Prescience.** There is no compass: it gave one thing, an arrow for the way the nearest storm drifts, and a storm's heading belongs on the storm (#133). The bottom of the map is laid out as in the reference map. The zoom buttons (+, -, Fit) are a small card at the lower right of the map that never moves (the right-hand panel stops above it), and one slim **status bar** (28 px, 12 px text) runs under the map beside the Atlas, with the **Cursor** (the map square first on a map that has a grid, then x and y in world units, which are centimetres, with thousands separators, as the reference map writes them), the **Sector** (the same square, then the places the map shows in it by kind, most first, at most eight kinds then "+N more", or "nothing shown"; it follows the filters and the search, it ends in an ellipsis at about 168 px, the width the reference gives it, and the hover has the whole line), the **zoom percent** (how large the map's picture is drawn against its own size, as the reference map's is: 100% is one screen pixel for one picture pixel; a dash while the picture has not arrived) and the scale bar with its length. There is no Coriolis cell: the time to the next Coriolis storm is a row of the Prescience card, as in the reference map. Under 760 px wide the Cursor and the Sector leave together (a touch screen has no pointer to read), and the bar keeps the zoom percent and the scale; the card sits above it. There is no Region cell yet: the reference map names the area around its character, Kynes has no character, and a permanent dash would say nothing; it waits for named regions on the map (#58). Follow, Trail and Clear trail are not here either: they belong to a character. **Prescience** is the first card of the Atlas, directly above the search and the filters (the slot the reference map gives its own card of that kind), with a heading, the one-line subtitle "What is coming, and when" and a fixed height, so the panel does not jump: always there, with the empty line "Nothing is coming." when there is nothing to say; rows soonest first, at most eight, then "and N more, later"; a row with a place takes the map there. It shows only what the page really knows: the time of the next Coriolis storm (from the Console), and a spice field about to erupt (from the live feed, when that kind is switched on: on a server where it is not, there is no such row). A bubbling field's time is said in the reference map's words everywhere it appears (the mark, the dossier's "Erupts in", this card): "N min" (minutes rounded up with 5 seconds of slack, never "0 min"; "about N min" in the dossier, because the feed's time is a measurement), "now" in the last 10 seconds, and "soon" when the feed sent no time; the mark carries it at every zoom. The reference map also says "under 5 min" when it joined the phase part way; the feed sends a time only when it measured one, so the page has no such state. The words are in `src/map/web/js/bubbling.js`. A field running out, a ship landing, ore coming back and worms are left out on purpose (their times are not known well enough to promise); a sandstorm row follows the live feed carrying it. On a window narrower than 900 px (or 56.25 em) it is a sheet of its own, opened by the dock's Prescience button. The Chronicle (a log of what had happened) was dropped in its favour; the recorded history, the trails and the breach times on the map stay.

**Show counts** (Map display; off to start, remembered per map like the others, and carried by the page link as `opt=counts`) draws a number plate on every resource marker, a single node too (the plate says 1; other places, such as a cave, carry none), and the +N plate. The folded +N marker keeps its picture with the switch off, and so does every other marker: with the switch off no number plate of any kind is drawn on the chart (the folded marker's count and largest kind are in its hover and the tap message). The size of a spice field is told by its picture; there are no size letters. The plate hangs off the top right corner of its marker so it never covers the picture. With Show counts on, a group's plate that would lie mostly under a bigger one is left out, so a crowd is never a smudge of numbers; the 1 of a lone resource place is never left out because of a neighbour, and is dropped only when another badge sits on exactly the same spot (two places at one position), in which case the larger count stays. The cells are squares of the world, a power of two wide and aligned at the origin, chosen to be 44 to 90 screen pixels wide (90 px zoomed out, 64, then 44 px; no grouping from four times the fitted zoom on, or when a search has 150 matches or fewer), so a group never jumps while the map is panned, and the groups are rebuilt only when the zoom crosses a step (about once per doubling), not per frame, and then once: the width of a crowded view is settled from cheap counts first and only the width it settles on is built. A zoom that hovers on a boundary keeps the layout it had (a small hysteresis), so a pinch does not make the groups flicker. **Size follows the count.** A group's picture is larger the more places it holds, at every zoom, even fully zoomed out, so the rich fields stand out: a lone place is 20 px, and each doubling of the count adds 12 percent of that (22 px for two, 25 for four, 30 for sixteen, 34 for sixty-four), up to a cap reached at about a hundred places. **The cap is a hard rule: no resource group is ever larger than a Large spice field is at that zoom, whatever its count or the skin** (36 px at full scale; there is no cap number of its own, it is the Large field's size, and a test asserts it for counts up to a million at every zoom). The count plate hangs off the corner of the picture as drawn, so it moves out with it, and the click and hover area is the picture's real size. Within a cell the biggest picture is drawn first, so a small one beside it is never covered, and the pictures of a ring sit as far apart as the biggest of them needs. **Spice fields** are not grouped and not sized by count: each is drawn where it is, at the size of its class, Large 36 px, Medium 28, Small 20 (a live flour sand field 26, and it wears the flour sand picture, the one of the Flour sand row, not the spice field one), with an L, M or S on its corner (drawn above every count plate, so a big group beside it never covers it); zoomed out below the fitted view they shrink to 60 percent at the least (`clamp(0.45 + zoom, 0.6, 1)` of the fitted zoom), so a Large field is the biggest thing on the chart and a lone place is smaller than any group. The size classes come from the Console's spice rows (`subtype`: Large, Medium, Small) and from the feed's live fields (`c`: large, medium, small, flour); a spice row without a `subtype` takes the size word from its name ("Medium Spice"), and a row with truly none is taken as the neutral Large, as its title says.

A cell holds one marker per kind (so one picture per kind per area, with its total), but never more than six markers: dangers (enemy bases, hazards, worms, storms), landmarks (caves, sietches, testing stations, wrecks) and spice fields never fold, and what does not fit is folded into one plate that says +N (N places) and **wears the picture of the largest kind it holds**, so no group is ever a plain circle or a number; pointing at it says how many kinds and which is the largest. Where a cell shows two or more groups they sit in a small ring round their common centre, kept inside the cell; a lone place sits exactly where it is. When the view would hold more than about 350 markers, the cell grows one step (decided from the zoom, never from where the view is panned). Only the markers a wider cell can merge count against that budget: dangers, landmarks and spice fields are fixed, so a map with several hundred spice fields groups its resources exactly as one with none. Landmarks are drawn 6 px larger and last, and named from a lower zoom (1.6). Zoomed out beyond the fitted view the marks keep their pictures (they are never reduced to plain circles). The badge shows 1,000 and more as 1.2k and counts spent nodes too (a node that is spent is still there; the hover says "90 x Copper (60 spent)"). Pointing at a group says "90 x Copper" (count x the filter row's name, with its picture) and the grid square (or a point of the compass on maps without a grid); a click zooms in. On a phone, where there is no hover, a tap on a group says the same in the toast and zooms in, and a touch reaches a marker 8 px further out than a pointer does. The place that is selected, or found by search, always shows on its own and is not counted again by its group. More than 2,500 places on screen are grouped at any zoom.

**Keyboard and screen reader.** The chart is one canvas. The keyboard model in one line: Tab leaves the map like any control; Enter on the map steps through the markers in view, Tab and Shift+Tab step, Enter zooms or opens, Escape leaves (to the search box). Stepping goes through the markers in view, nearest the centre first and at most 60; Tab past either end also leaves the map. A ring marks the marker the keyboard is on, and a hidden live region says what it is ("3 of 41: 38 x Azurite, around sector E4. Press Enter to zoom in."). Enter zooms to a group or opens a place. The same region describes the view after a pan or zoom has stopped ("In view: 412 places of 9 kinds. Most: Copper 90, ...") and when the map takes focus from the keyboard, but not after a mouse or touch press; it also says what the pointer is on. The search box and the filter rows stay the other way in: they list places nearest first and are plain controls.

**Cost.** Measured on a shared test-server core (niced, so a slow one): rebuilding the groups and their layout for 30,000 places takes 24 ms at the 90 px step and 70 to 100 ms at the finer steps, once per zoom step, never per frame (`test/map-icons.test.js` prints the numbers and fails above 0.8 s). A frame with 25,000 rows costs about 1 ms of script at the overview zoom and about 6 ms when 700 single places are drawn (script only: the browser's own drawing comes on top, and a phone is several times slower than the server core). The groups of up to eight zoom steps are kept, enough for the whole zoom range, so zooming back and forth across a step builds nothing again (the one in use is the last to be dropped), a few megabytes for a 25,000-row map.

## Fixed places from the game's files

The Console serves the fixed places players have found, and the Deep Desert has none of them after a storm. An operator who has read the game's own files can add the rest through the one existing setting, `KYNES_PLACES_FILE`. This repository carries the converter, the loader and the page; **it carries no data file** (like the pictures, the file is the operator's own, made from their own game files, and is never committed).

**The file.** JSON, one list of rows for each map; the rows have the same fields as the Console's:

```
{ "HaggaBasin": [ { "id": "a1", "type": "poi", "subtype": "Cave", "name": "...", "x": 0, "y": 0, "z": 0 } ],
  "DeepDesert": { "00": [ ... ], "01": [ ... ], ... "11": [ ... ] },
  "PolarCap": [ ... ] }
```

- Only `id`, `type`, `x`, `y` (required), `z`, `name`, `subtype`, `subtypeLabel`, `sector`, `confidence` and `journeyStep` are read; every other field is dropped, and a `type` that is not a fixed-place type (players, bases, storage and vehicles are not) drops the row. `journeyStep` is a whole number from 1 to 99. `x`, `y`, `z` are world centimetres, the same space as the Console's rows.
- **The Deep Desert is one list per layout** (`"00"` to `"11"`). The page shows the list of the layout the service knows to be live (`KYNES_DD_LAYOUT`) and **nothing at all while the layout is unknown or the file has no list for it**, so a storm that changes the setting swaps the rows and a stale layout's places are never drawn. A plain list under `"DeepDesert"` is also accepted and is served as it is (use it only for places that do not depend on the layout). Hagga Basin and the Polar Sink do not depend on the layout. The service does not yet read the live layout from the Console's `coriolisLayout` (see "Where each kind of place comes from"); the layout comes from `KYNES_DD_LAYOUT`.
- **A file that is not valid is refused whole**: not JSON, not an object, a map that is neither a list nor (Deep Desert) a set of per-layout lists, a layout key outside `"00"` to `"11"`, or more than 16 MB. Nothing of it is used, one `map.places.refused` line with a reason is logged (never the content), and the last good copy, if there was one, stays. The service reads the file again when its modified time changes, and a bad file never makes a request fail.
- **Not doubled.** A row the Console also serves within 90 units (about 0.9 m) is dropped, when it is the same type and subtype. Two exceptions share one rule: the Console types some outposts (villages and the like) as a plain landmark (`ExplorationPointOfInterest`), so an outpost or labor outpost within 90 units of such a landmark is not drawn either; and the Trial of Aql's caves and Sietch Ta'lab (`AqlTrialCave`, `AqlSietchTalab`) take the place of the Console's `Sietch` row at the same spot (within 90 units), so the Sietch entry holds only real sietches and the Trial has its own markers.

**Kinds the file adds.** Each has a name, a group, a filter row and, where the registry has one, a picture (a dot where it has none). Names and groups follow the single-player map tools where they already have one: Cave, Ecolab, Shipwreck and Sietch under "Points of interest", Pentashield key and Secret door under "Objectives", Intel as its own "Intel" group, the overmap arrival called "Overmap landing", and the journey called "Trial of Aql".

| Subtype in the file | Shown as | Group |
|---|---|---|
| `EnemyOutpost`, `EnemyLaborOutpost` | Enemy Outpost, Enemy Labor Outpost (the Console's own kinds) | Enemy bases |
| `OvermapLanding` | Overmap landing | Trade & travel |
| `Hazard_Drumsand` | Drumsand zone (the game's drumsand picture, as before) | Hazards |
| `AqlTrialAltar`, `AqlTrialEntrance`, `AqlTrialCave`, `AqlSietchTalab`, `AqlSietchDoor` | Trial of Aql (one row; the dossier says "Trial of Aql, step N", N from 1 to 8, 8 being the Sietch) | Points of interest |
| `PentashieldKey`, `SecretDoor` | Pentashield key, Secret door | Objectives |
| `Intel` | Intel pickup | Intel |
| `BuriedEcolab` | Buried Testing Station (a position worked out to about 12 m says so in its dossier) | Points of interest |
| `Cave`, `Ecolab`, `Shipwreck`, `TradingPost`, fortresses | unchanged | unchanged |

The page shows only the step **number**. The game's journey has step texts for the altar, the first entrance and the door but none for the entrances of trials 2 to 7, and the texts are not published; the page does not invent one.

**Making the file.** `scripts/places-from-export.js` is plain Node with no dependencies. It reads the operator's export (a folder holding one `places-*.json` and, optionally, one `dd-all-layouts-*.json`, or `--places FILE [--layouts FILE]`) and writes `places.json` into `--out`:

```
node scripts/places-from-export.js <export-folder> --out <output-folder>
```

Every row is rebuilt from the allow-list above (so nothing else of an export can travel), its subtype must be one the script knows (an unknown subtype is not carried and is counted in the output), and a row that is not what it should be (wrong type for its subtype, bad coordinates, a missing or duplicate id) refuses the whole input: nothing is written. It also refuses an output folder inside this repository. It prints the rows written per map and per layout. Point `KYNES_PLACES_FILE` at the result, readable by the map service user only.

**Source note.** The help dialog says: "Fixed places come from the game's files; Deep Desert places are those of layout N." The Deep Desert places come from older extracts than the Hagga ones, and a few buried labs are placed to about 12 m; nothing here is live accuracy, and the places are not checked against the running game.

## Where each kind of place comes from (design; not built yet)

The map draws three kinds of thing, and each has one right source. Mixing them is how a map shows places that are not there.

| Layer | Source | Why |
|---|---|---|
| **Static places of the live Deep Desert layout** (labs, caves, shipwrecks, outposts, testing stations) | The layout's data, read from the game's own files, chosen by the live layout number | The game ships twelve Deep Desert layouts and each Coriolis cycle picks one. The database does not hold these places until players find them. |
| **Which layout is live** | The Console's `coriolisLayout` (0 to 11) from `/api/map/markers`; `null` means unknown | The Deep Desert server states its choice once at startup and the Console reads it from its log. Show no layout-specific places while it is `null`. (Today the service takes the layout from `KYNES_DD_LAYOUT`; reading `coriolisLayout` is not built.) |
| **Places players have found** | `dune.markers` through the Console, matched on **map and dimension** | Discovery adds places a whole area at a time. Hagga Basin keeps its permanent places (vendors, sietches, caves, camps) with dimension -1, meaning every dimension. |
| **Volatile state** (a field about to erupt, a fallen ship, a countdown) | The feed reader over `/proc`, read-only | Not stored anywhere else. |

Things to get right:

- **Dimension.** In single player the dimension is 0. On a server each map has its own dimension, and permanent rows use -1. Never filter on dimension 0; key on map and dimension together.
- **After the weekly storm** the Deep Desert has no found places until players explore again. Hagga Basin keeps its permanent places and loses its renewable resources. An empty database is normal then, so the static layer, not the database, must carry the map.
- **Old markers can pile up.** Where a server turns the Coriolis database wipe off, old Deep Desert markers stay, and the Console's own cleanup sweeps them before the storm. Do not draw a found place from a layout that is no longer live.
- **Do not draw a place twice.** A found place and the same static place are one place: join them by position, and draw it once.
- **The art is separate.** The per-layout pictures follow the same live layout number: `KYNES_DD_LAYOUT` names it and `/api/map/config` carries it as `layout` on the Deep Desert map (see "Per-layout Deep Desert pictures" below). Reading it from the game host is a later step.

## Per-layout Deep Desert pictures

The game ships twelve Deep Desert layouts (0 to 11). The flat Deep Desert picture from the Console shows none of them; a per-layout picture shows the islands and rock formations of the live one. They are `deep-desert-L00.webp` to `deep-desert-L11.webp` in `KYNES_ASSETS_DIR` (not in this repository: copy them in beside the other pictures). Set `KYNES_DD_LAYOUT` to the live layout and the service tells the page to load that one picture, and only that one, and to show "Layout N" beside the map name. Without the setting, or without that layout's file, nothing changes.

**Frame.** These pictures cover the game's whole 24 by 24 tile square: world x and y from -1,270,000 to 1,168,400 (centimetres), not turned and not flipped, so the top row is the lowest y: `px = (x - minX) / (maxX - minX) * width`, `py = (y - minY) / (maxY - minY) * height`. The flat picture uses a slightly different frame (x -1,268,450 to 1,158,400, y -1,261,434 to 1,165,416); `/api/map/config` gives the bounds that belong to the picture it names, and the page draws the picture between those bounds. The A1..I9 sector grid is the game's own rectangle and is drawn the same way with either picture.

**Notice.** Map pictures are renders of the game's own map meshes, re-shaded (contrast) by this project. Game content belongs to its owner (see `NOTICE`).

## Feed contract (optional second source)

The Console's agent reads worms, storms and NPCs. It does not read **spice-field state** (the countdown to an eruption, how much is left) or **fallen ships**. A reader on the game host can supply them. The reader is a separate program (it needs the game's process memory, so it runs on the game host and is not part of this repository); this service only defines what it must send, and validates every field again on arrival. Give it a bearer token (`KYNES_FEED_TOKEN_FILE`) and point `KYNES_FEED_URL` at it; the same rules as for the Console link apply (plain http only on a private network, otherwise https, optionally pinned), and the reader should be firewalled so only the Kynes host can reach it.

`GET /feed/v1/stream` with `Authorization: Bearer <token>`, as `text/event-stream`. Three event types. `snap` is a **full** state snapshot of the feed's fields and ships, every few seconds; `worm` is one worm breach changing state (below); `storm-spawn` is one request for a sandstorm (below); `roam` is one roaming worm (below). An event kind the service does not know is ignored:

```json
{ "t": 1796618507935,
  "objects": [
    { "i": "field:-2749,-238525", "k": "field", "map": "DeepDesert", "c": "large",
      "x": -2749, "y": -238525, "z": 3314, "st": "pre", "e": 1796618809935 },
    { "i": "field:466325,-85299", "k": "field", "map": "DeepDesert", "c": "flour",
      "x": 466325, "y": -85299, "z": 1641, "st": "bloom", "e": 1796625000000, "f": 0.62 },
    { "i": "ship:DE_Tn_SmallShipwreck_01", "k": "ship", "map": "HaggaBasin", "c": "smallshipwreck",
      "x": -20000, "y": 90000, "z": 1500, "st": "landed" } ] }
```

| Field | Meaning |
|---|---|
| `i` | stable id, at most 64 characters |
| `k` | `field` or `ship` |
| `map` | `HaggaBasin`, `DeepDesert` or `PolarCap_1` (the realtime names `Survival_1`, `DeepDesert_1` are accepted too) |
| `c` | field: `small`, `medium`, `large`, `flour`. ship: a lower-case slug |
| `x`, `y`, `z` | world centimetres, the same space as the Console's rows |
| `st` | field: `pre` (the ground bubbles), `bloom` (erupted, harvestable), `post` (settled; not drawn). ship: `falling`, `landed` (any other state is dropped) |
| `e` | optional epoch milliseconds: when a `pre` field erupts, as the reader measured it (the page says "about"). Ignored for a `bloom` field and for a ship: an end or landing time would be a guess, and for a ship one drawn from who is near |
| `f` | optional 0 to 1: the share of a `bloom`'s yield still unharvested |

### Worm breaches (event `worm`)

A breach is the moment a worm surfaces, shown **at the exact point the game reports, live**: no sector rounding, no delay, no filtering. The page tells only the lifecycle, in these words: **breaching**, **has breached**, **gone**. It never shows why a worm acts, what it is after, a chase, an arrival time or a countdown, because the feed cannot carry any of that (below). Each `worm` event is the payload below and nothing else:

```
event: worm
data: {"id":"1796618505123","state":"breaching","x":-310000,"y":215000,"at":1796618505}
```

| Field | Meaning |
|---|---|
| `id` | opaque string of 1 to 20 decimal digits; the same id for the whole life of one breach |
| `state` | `breaching`, `breached` or `gone`; anything else rejects the event |
| `x`, `y` | integer world centimetres, the same space as fields and ships, within 10 million |
| `at` | unix **seconds** at which this state began |

There is no `map` key: one feed reports one map, and the service places its breaches on the Deep Desert. One id sends up to three events (breaching, then breached, then gone); `breached` and `gone` can arrive together with the same `at`; `gone` is terminal; a stream that joins mid-breach is replayed the open ones. The service only moves a breach forward, so an old event never undoes a newer state. Breaches arrive as events, so a `snap` neither adds nor removes them; they leave when the page's own timeout ends them, or when the feed link drops.

The validator (`validateBreach` in `src/map/web/js/breach.js`, used by the hub) rejects the **whole event** if it has a key outside that set, a missing key, an unknown state, a non-integer number, a bad id, or an `at` more than 3 minutes old or 1 minute ahead. Nothing is repaired and nothing is passed through, so a target, lure, vehicle, chase state or anything similar cannot reach a browser even if a reader sent it. Rejections are logged as a count only, never the content. A breach is held under its own kind (`breach`), apart from the Console's roaming worms.

On the page: only "Breaching" is written beside a breach; once it has breached the mark speaks for itself. Worms and storms carry no permanent name either: the name shows on hover or select (and in the details panel, which still reads Has breached or Gone). Breaching is an animated churn ring over a darkening mound; has breached is a settled mound that holds for 15 s and fades over 30 s, so the mark is on the map 45 s after the breach settled. `gone` changes the word at once (the label and the dossier read Gone) but does not clear the mark: the mound is drawn for the rest of those 45 s, counted from when the breach settled (from when it began, if it never reported `breached`), because the real feed sends `gone` soon after the breach settles. A breach that never reports `gone` times out on its own: the churn settles after 45 s and everything is off the map 90 s after it began. The word under each mark sits on a solid plate in the style of the sector chips and moves aside for them; when a whole map is on screen at phone size and no clear spot exists, it takes the one with the least overlap and is drawn on top of the chips. Under `prefers-reduced-motion` the rings are drawn once and the mound dims in one step instead of fading. Every breach also leaves a thin marker on the replay bar and is replayed from the frame that first saw it.

Not shown, on purpose: any prediction of when a worm will arrive anywhere, who or what it is after, a giant worm taking a spice field, a yield ring or a field's remaining life. Those stay design-only until they are settled with evidence.

### Sandstorm spawn requests (event `storm-spawn`)

The game asks for a sandstorm about once an hour on a map and writes the moment into its log. A reader that tails that log sends one event per request; the page counts the window of the next one from the newest request and says it as an estimate in the Prescience card ("Sandstorm: about 45 to 55 min", then "within 9 min", then "due now"; nothing at all once it is more than five minutes past the late end, or while the feed is down).

```
event: storm-spawn
data: {"map":"DeepDesert","at":1796618400}
```

| Field | Meaning |
|---|---|
| `map` | `HaggaBasin`, `DeepDesert` or `PolarCap`; anything else rejects the event |
| `at` | unix **seconds** at which the game asked for the sandstorm |

Nothing else: any other key rejects the whole event (`validateStormSpawn` in `src/map/web/js/stormSpawn.js`), and so does an `at` more than a minute ahead. Only the newest request of a map is kept; an older one is ignored. The log carries no schedule, so the window is the gap the game was seen to keep (3,300 to 3,900 seconds in five days of its log); the service sends the newest request to the page as `stormSpawn` (milliseconds, or `null`) in its snapshot. A feed that never sends the event shows no row, as before. Turn it off with `KYNES_FEED_KINDS` (leave `storm-spawn` out).

### Roaming worms (event `roam`)

A worm that walks the sand is shown **at the exact point the game reports, live**: no rounding, no delay. The details say only "Moving" or "Standing still". The page never shows why a worm acts, what it is after or where it is going.

```
event: roam
data: {"id":"42","map":"DeepDesert","x":-310000,"y":215000,"at":1796618506,"moving":true}
```

| Field | Meaning |
|---|---|
| `id` | opaque string of 1 to 20 decimal digits; the same id for as long as the worm is read |
| `map` | `HaggaBasin`, `DeepDesert` or `PolarCap`; anything else rejects the event |
| `x`, `y` | integer world centimetres, within 10 million |
| `at` | unix **seconds** of the reading |
| `moving` | `true` or `false` (a boolean; anything else rejects the event) |

Nothing else: any other key rejects the whole event (`validateRoam` in `src/map/web/js/roam.js`). The feed sends no removal: a worm not heard of for 60 seconds is dropped, and a reading older than 60 seconds or more than a minute ahead when it arrives is ignored. The newest reading of each id wins. At most 100 are held. One source per kind: where the Console's own stream already carries worms on a map, the feed's roaming worms for that map are not drawn (they would be drawn twice). Turn the kind off with `KYNES_FEED_KINDS` (leave `roam` out). A feed that never sends the event changes nothing.

Rules the reader should follow: one snapshot per map set must contain every field and ship it knows (an absent id means gone); only the server's active dimension is reported; and a Hagga Basin snapshot merges every server process that serves that map. A feed with only breach events is connected as soon as the stream opens. If the stream drops, the map removes the feed's objects and says the feed is paused. It never shows frozen state as live.

### Resource nodes (route `/feed/v1/resources`)

The Console only lists the ore, scrap and plant markers a player has discovered, and for the Polar Sink a fixed list that does not follow a re-roll. The feed reader on the game host provides the nodes themselves. The route is on the same listener, with the same bearer token and link rules, as `/feed/v1/stream`, and it is off (404) unless the reader offers it. With no feed configured, or a feed without the route, the page behaves exactly as before.

```
GET /feed/v1/resources?map=HaggaBasin|DeepDesert|PolarCap
```

The map name is matched exactly (`PolarCap`, not `PolarCap_1`). Answers: `200` with `application/json`, `Cache-Control: no-store` and a weak `ETag` (over everything but `readAt`); `304` when `If-None-Match` matches; `400` for an unknown map; `401`; `503 {"error":"not ready"}` with `Retry-After: 30` until the first complete read of that map, or when the last good read is too old.

```json
{ "map": "DeepDesert", "seed": null, "readAt": 1796800000000, "complete": true, "layout": "5f3a9c01d2e4b7a1", "omitted": 4205,
  "rows": [ { "i": "0k3j9x1q2ab", "t": "ore", "s": "BauxiteOre", "x": -123456, "y": 88001, "z": 2310, "sp": 0 } ] }
```

| Field | Meaning |
|---|---|
| `map` | the map asked for |
| `seed` | the map's layout seed, or `null` (always `null` today; not used by the page) |
| `readAt` | epoch milliseconds of the read that last changed a row. It is **not** a heartbeat: a list that has not changed for an hour keeps its `readAt`, so the service does not judge it |
| `complete` | `true` when the read covered the whole map and no ore or scrap node was dropped for the size cap. Thinned plants do not clear it (see `omitted`) |
| `layout` | opaque id of the placement; changes when the nodes are placed again (not used by the page) |
| `omitted` | nodes left out for the size cap, plants first; the page says so in a visible line under the Resources group ("Plants thinned: N not drawn") and in the tooltip of its count |
| `rows[].i` | opaque node id, at most 63 characters; stable for one placement |
| `rows[].t` | `ore`, `scrap` or `flora` (nodes and plants; never loose pickups) |
| `rows[].s` | the subtype as the game names it (below) |
| `rows[].x`, `y`, `z` | world centimetres, the same space as the Console's rows |
| `rows[].sp` | `1` when the node has been harvested and is not back yet, else `0` (plants are never `1`) |

Subtypes the page knows: ore `AzuriteOre`, `RhyoliteOre`, `BasaltOre`, `BauxiteOre`, `DolomiteOre`, `MagnetiteOre`, `ErythriteOre`, `JasmiumOre`, `TitaniumOre`, `StravidiumOre` (and `CoreFragment`, `GlacialIce`, `PoorIce`: Glacial Ice has the game's name and picture, as does Chromium Wreckage (`IrradiatedParts`); the core fragment is named for the game's item, Core Fragments, and drawn as a plain circle because the game's own picture for it is a question-mark placeholder; poor ice has no name, item or picture in the game's files (only a resource-spawner group), so the page invents none: it would show as an "Unnamed resource", a plain circle, and has a row only when a map's data holds it; the page has no "Other ore" row); scrap `ScrapMetal`, `ScrapElectronics` (shown as Salvaged Metal), `FuelCellWreckage`, `SalvagedPlastic`; plants `PrimroseField`, `BrittleBush`, `Saguaro`. They keep the page's existing icons, labels and filter rows. A name the page does not know still shows, as a row of its own.

**Size.** The reader may list every node of a map (the Hagga Basin has about 99,000, of which about 84,000 are plant spots: see "States" below). The service accepts up to **150,000 rows** and 24 MB per map; a list over either is refused whole (never cut short) and the status says why (`too many rows`, `too large`). A reader that still caps its list at 25,000 rows and 3 MiB thins the plants in a stable way and says so (`omitted`): the page then says plants are thinned. Raise the reader's caps only after the service that reads them is deployed: an older service refuses a list of more than 30,000 rows and the page falls back to the Console's list.

**Every map is live data.** Resources are placed again after each Coriolis storm on all three maps, so the page never treats the list as fixed, and after a storm the rows (ids included) are replaced wholesale. The service asks for a map's list only while somebody is looking at that map (not on a timer), at most every 30 seconds, with `If-None-Match` (a `304` confirms the copy again). A failed ask is not repeated for 30 seconds, and a status change (for example 404, then 503, then 200) is logged once, as a map name and a status. The last copy is served for up to 10 minutes if the feed stops answering (flagged `"resources": "stale"` in `/api/map/data` after a minute without confirmation). After that, or when a list says `complete: false` or is empty, the page goes back to the Console's markers.

**The replace rule.** When a map's list is `complete`, non-empty and fresh, it **replaces** the Console's `ore`, `scrap` and `flora` rows on that map (a Console shipwreck, which is a place and not a scrap node, is kept). Every other Console row is untouched. Rows are read field by field (`i`, `t`, `s`, `x`, `y`, `z`, `sp`); an unknown field is never copied, a row of another type or with a bad number is dropped, and only the types the operator allows (`KYNES_PUBLIC_TYPES`) are served. A spent node becomes `spent: true` on its row.

**States (issue 81).** A resource is **live** (the node is there), **farmed** (harvested, not back yet: not live) or **possible** (a plant spot). The service adds one word to each resource row it takes from the reader, and the page never has to work it out:

| Field | Meaning |
|---|---|
| `state` | `live`: an ore or scrap node that is there (`sp` 0). `farmed`: an ore or scrap node that was harvested and is not back yet (`sp` 1; about 40 to 50 minutes). `possible`: every plant row. Console rows have no `state` (their list does not say) |

**A plant row is a plant spot, never a plant standing now.** A plant spot is a place where a plant can grow; whether one stands there now is not known. The reader lists every place the game put a plant (an instance of a plant spawner). A plant's harvest is not in the memory the reader reads, so the service cannot tell which of those places has a plant on it now, and it says so: the plants answers (`plantsByArea`, `/api/map/plants`) carry `"state": "possible"`, and a count of them is a count of **plant spots**, never of plants. A harvested ore or scrap node is `farmed` only while the reader's spent flag is on (`-resources-spent`); with it off, every node is `live`. Showing the farmed ones faded and the plant spots only on request is the page's job; this section is the data it uses.

**On the page.** A spent node is drawn dim, and its tooltip and dossier say "Spent, back in about 40 to 50 minutes". Never a countdown: a spent node returns about 40 to 50 minutes after the last harvest, not at a time the page can name. The Resources group shows "N nodes, M spent" in a tooltip, and a row shows `N · M spent`, only when at least one node is spent; when `omitted` is above 0 the group's tooltip says plants are thinned. Without the feed nothing about spent nodes appears and the empty rows still read "none discovered this cycle".

**Where a map's list comes from, in the status.** `GET /api/map/status` has a `resources` object with one entry per map (`HaggaBasin`, `DeepDesert`, `PolarCap`), so that a map that shows the Console's own list says why. Counts, ages and words only, never a row:

| `state` | Meaning | Shown on the page |
|---|---|---|
| `live` | the feed's list is complete and was confirmed within the last minute | the feed's list |
| `stale` | complete, but not confirmed for a minute (the feed is not answering); `used` is `false` past the 10-minute grace | the feed's list while `used`, else the Console's |
| `incomplete` | the feed answered, but marked the list `complete: false` | the Console's list |
| `not ready` | the feed answered `503` (its first read is not done, or its last good read is too old) | the Console's list |
| `route off` | the feed answered `404` (it does not offer the route) | the Console's list |
| `failed` | any other failure, with its `status` (`0` is a timeout or a body the service refuses) and, for a refused body, a `reason`: `too many rows` (over 150,000), `too large` (over 24 MB) or `unusable` (not a list, or another map's list) | the Console's list |
| `empty` | the feed's list is complete but holds no row the page can use (none at all, or every row failed the checks) | the Console's list |
| `none` | never asked: no feed is set up, or nobody has opened that map yet | the Console's list |

A copy also carries `used`, `complete`, `ageSeconds`, `rows` (how many), `omitted` (left out for the size cap) and, when the last ask failed, `lastStatus` (and `lastReason` when it was refused for one of the reasons above, also while the last good copy is still used).

**Plants by area (issue 81).** A map's plants are tens of thousands, too many to send to a phone at once, so the page can ask for them by area. `GET /api/map/data?map=...&plants=area` is the same answer without the plants in `rows`, plus `plantsByArea` (`{ "count": 83954, "tag": "...", "frame": { "minX", "maxX", "minY", "maxY" } }`, or `null` when the plants are in the rows because there is no live list: then nothing changes). Without `plants=area` the answer is exactly what it always was. `GET /api/map/plants?map=...&z=N` returns the count of plants in each cell of depth `N` (0 to 8; depth `N` has 2^N by 2^N cells over the map's frame, a cell of depth `N` is the four cells of depth `N + 1` under it): `{ "map", "tag", "frame", "z", "n", "kinds": [...], "cells": [[i, j, count per kind...], ...] }`, only cells that hold plants. `GET /api/map/plants?map=...&z=N&x=I&y=J` returns the rows of one cell (`rows`, in the shape of the data answer; `count` and `omitted`: a cell never answers more than 2,500 rows and says how many it left out). Both carry the `frame`: the rectangle, in game units, that the cells divide (the map's own bounds, which is not the frame of the Deep Desert layout picture in `/api/map/config`, so use this one to place a cell). Both carry the `tag` of the plants list, which changes only when a plant is added, removed or moved (a plant is never spent, so the reader's changing tag for spent ore does not change it), an `ETag` (`If-None-Match` gives `304`) and gzip. A bad map, depth or cell is `400`; a map with no live list of plants is `404`.

`/api/map/data` answers with gzip when the visitor accepts it (`Vary: Accept-Encoding`; the identity and gzip forms have their own `ETag`, the gzip one ending `-gz`). The body is built and compressed once per change, not once per request.

## Known limits

- **Coordinates.** Console rows and the realtime stream share a coordinate space on the evidence of the Console's own map, but this has to be confirmed on the live servers (a worm known to be at a place should draw there). Fix any offset in one place, `src/map/realtimeHub.js`.
- **Storm and worm radii** are visual aids; the game does not report them.
- **History** (the last hour of worm, storm and breach positions) is in memory and resets when the service restarts. It draws the trails of worms and storms and times a breach; the page has no timeline to scrub through it any more (#135).
- **Map pictures** are not in this repository (the marker icons in `src/map/web/icons/` are, see `NOTICE`; for the pictures see `scripts/sync-map-assets.sh` and "Per-layout Deep Desert pictures"); without it the map draws on a plain survey grid.

# Embedding contract

This page is for a site that runs the Kynes map inside a larger page or site of its own: it serves the map under a path of its own (`KYNES_BASE_PATH`), shows it in a frame of the same origin (`KYNES_FRAME_SELF`), or builds a skin of its own for it. It says what you may depend on from one release to the next. Everything not listed here may change in any release, a patch release included.

**The rule.** An item listed below changes **only in a minor release** (0.2.0, 0.3.0 and so on), **never in a patch release** (0.1.5). Every change to a listed item is named in that release's notes by a line that starts with **Embedding contract:**. The release check refuses a patch release whose notes have such a line, and refuses any release whose page lists fewer items than the page at the previous release while its notes name no change. `npm test` fails when a listed item is removed or renamed until this page is changed to match. A new item may be added in any release. Pin a release, read this page once for it, and a patch release will not break your page.

The page itself allows styles and scripts only from its own address (`style-src 'self'`), so a skin is a style sheet that the map's own address serves. It cannot be reached from the page that frames the map: a frame is a separate document.

## CSS custom properties

The colours and fonts of a skin are variables. A skin may set them (on `.skin-survey`, `.skin-thumper` or the mode classes below) and may read them.

- `--bg` - the page behind the map
- `--card` - the translucent panel colour
- `--card-2` - a second panel colour, for a card inside a panel
- `--solid` - the opaque panel colour (the top bar, the dock)
- `--solid-2` - a second opaque colour
- `--ink` - the text colour
- `--ink-2` - the quieter text colour (labels)
- `--line` - borders and rules
- `--accent` - the accent colour
- `--accent-ink` - text on the accent colour
- `--glow` - the soft accent shadow
- `--shadow` - the panel shadow
- `--chip` - the colour of small buttons and chips
- `--font` - the text font
- `--mono` - the font for numbers and coordinates

The sizes of the layout are variables too. A skin may read them; setting them is allowed, and the panels follow.

- `--bar-h` - the height of the top bar
- `--dock-h` - the height of the bottom dock (`0px` on a wide window, where there is no dock; the dock is the phone's bottom bar)
- `--gap` - the space between panels
- `--radius` - the corner radius of a panel
- `--tap` - the smallest size of a button (36 px, 44 px on a touch screen)
- `--side-w` - the width of the side panel (the Atlas)

**The treatment of the map picture** is read from variables too. The picture of each map is drawn once per look with a few steps over it (a grey, a tint, a lift); a style sheet can change them. For a look `<paint>` (`survey`, `survey-dark`, `thumper` or `thumper-light`) and a step `<step>` (1, 2, 3, counted from 1), the page reads `--map-treat-<paint>-<step>-fill` (a plain colour: `#rgb`, `#rrggbb`, `rgb()`, `rgba()`, `hsl()` or `hsla()`) and `--map-treat-<paint>-<step>-op` (one of `saturation`, `multiply`, `lighten`, `darken`, `screen`, `overlay`, `color`, `luminosity`, `source-over`, or `none` to drop the step). A value that is not valid, or not set, leaves today's step as it is, so setting nothing changes nothing. A step past the ones the look has needs both its op and its fill; there are at most six. `map.css` defines every step of today's table as the default of its variable (in one block near the top, so the whole table is visible in one place), and the page reads them back, so with nothing changed the picture is drawn exactly as before. Change one on `body` (or on `:root` in a style sheet that loads after `map.css`, such as `/extra.css`). Example, a neutral dark radar: `body.skin-thumper { --map-treat-thumper-2-fill: #2a2a2a; --map-treat-thumper-3-fill: #1a1a1a; }`.

## Parts of the page

The ids below are in the page (`index.html`) and the classes in its style sheet, and a style sheet of yours may select them. The skin and the mode are classes on `body`.

Every class carries a mark that says where it lives. **(markup)** the class is written in `index.html`; **(script)** the page's own script sets it on an element while a state holds (the skin and mode classes on `body` are set so, a skin of yours selects them but the markup does not carry them all the time); **(markup, script)** both: the markup writes it, and the script also adds it to elements it creates. All of them are defined in the style sheet. An id is always in the markup. The release check reads each class in the file where its mark says it lives.

- `.skin-survey` (markup, script) - the Survey skin (a chart on parchment)
- `.skin-thumper` (script) - the Thumper skin (a radar)
- `.lk-dark` (script) - the dark mode of the Survey skin. It is the default: it is on `body` unless the visitor chose Light or an Auto that is light, and its variables outrank a rule on `.skin-survey` alone
- `.lk-light` (script) - the light mode of the Thumper skin
- `#bar` - the top bar
- `#dock` - the bottom dock of a phone, with the buttons that open the Atlas and the Prescience card (hidden on a wide window)
- `#atlas` - the side panel
- `#prescience` - the Prescience card, the first card of the Atlas
- `#filters` - the filters card of the Atlas
- `#dossier` - the details card of a selected place
- `#rail` - the column on the right that holds the details card
- `#look` - the Look panel
- `#look-btn` - the button that opens the Look panel
- `#ver` - the version chip in the bar: a button with the running version as `v0.4.0` that opens the release notes panel, with a dot while the notes of that version have not been opened in this browser; it takes the attributes `data-notes` and `data-notes-full` (see The release notes panel); hidden when the service reports no plain version; not drawn on the narrowest screens (23em wide and under), where the version line in Help opens the panel
- `#notes` - the release notes panel, a dialog over the map
- `#tabs` - the map picker: one button that names the map and sietch shown, and one list with an entry per running copy of each map (the page's script builds both inside this element)
- `#q` - the search field
- `#maptools` - the group of zoom buttons, in the lower right of the map
- `#zoom-in` - the zoom in button
- `#zoom-out` - the zoom out button
- `#zoom-fit` - the button that fits the whole map
- `#strip` - the status bar along the bottom of the map
- `#cursor` - the cell of the status bar that shows the square and the position under the pointer
- `#sector-read` - the cell that shows the grid square under the pointer and the places in it
- `#zoom-read` - the cell that shows how large the map's picture is drawn, in percent
- `#scale` - the scale bar with its length
- `.sg-cur` (markup) - the cells of the status bar that are hidden on a phone (the position and the square)
- `.panel` (markup, script) - a floating panel
- `.btn` (markup, script) - a button
- `.pill` (markup) - a small label
- `.link` (markup, script) - a button (or the release notes' link) that looks like a link, in the page's style
- `.muted` (markup, script) - quiet text

## Routes

The page calls these, under the base path if one is set. They answer `GET` unless the line says otherwise.

- `GET /api/map/config` - what the page needs to start: the maps and the settings it shows, and the running `version`. Where the operator has hazard areas it also carries them (`hazardAreas`), compressed and with an entity tag; a proxy should pass `Accept-Encoding` and `If-None-Match` on, or compress and answer them itself
- `GET /api/map/data` - the places and live objects of one map; these routes take `map=<map>` (its default sietch) or `map=<map>-<partition>` (one running sietch, see "One map per running sietch" in docs/map.md). A page link `#map=HaggaBasin` keeps working

  A proxy in front of the map must pass the query value `nodes` on with `map`: the page asks for the places and for the resource nodes apart (`nodes=apart`, `nodes=only`)

  `map=Overmap` is answered by this route alone, and only where the install has an Overmap (see "The Overmap" in docs/map.md): `#map=Overmap` opens it. The stream, history and plant routes do not take it
- `GET /api/map/plants` - the plant spots of one map
- `GET /api/map/history` - what a place was before
- `GET /api/map/status` - what the service knows about its sources, and the running `version`
- `GET /api/map/notes` - the running version's release notes as plain text, for the release notes panel; 404 when there are none. A proxy that forwards only listed routes must add it, or the page names its own notes (see The release notes panel)
- `GET /api/map/me` - who is signed in
- `GET /api/map/owned` - the signed-in player's own bases and vehicles
- `GET /api/map/stream` - the live stream (server-sent events)
- `GET /api/map/live` - the live stream's current picture, for a page marked `data-live="poll"` behind a shared cache (see "The shared live picture" in docs/map.md). A proxy that forwards only listed routes must add it before it sets the mark
- `GET /api/map/fiefs` - the operator's list of members' sub-fiefs, only when `KYNES_FIEFS_DIR` is set; the page asks for it only when `<html>` says `data-fiefs="1"`. The page reads a list of version 1 or 2 (see "Members' sub-fiefs" in docs/map.md)
- `GET /api/map/fiefs/:name` - a picture that list names
- `GET /assets/:name` - a map picture (a file of the assets folder)
- `GET /healthz` - the health check, for a proxy or a monitor
- `GET /extra.css` - your own style sheet, only when `KYNES_EXTRA_CSS_FILE` is set; otherwise there is no such route
- `GET /auth/steam/login` - starts the Steam sign-in, when it is switched on
- `GET /auth/steam/return` - where Steam sends the visitor back
- `POST /auth/logout` - signs the visitor out

The shape of what a route answers is not part of this contract yet: a release may add a field to an answer, and the notes then say so. Only the route itself is listed.

## The release notes panel

The version chip and the version line in Help open a panel over the map with the running version's short notes and a link to the full notes. The map's own are the text of `docs/discord/X.Y.Z.md`, served at `GET /api/map/notes`, and the release page of this repository on GitHub. A site that serves the page with an `index.html` of its own can give both, as two attributes on the chip:

```html
<button type="button" class="ver" id="ver" aria-haspopup="dialog" data-notes="/releases/notes.txt" data-notes-full="/releases/" hidden><span id="ver-text"></span><span class="ver-dot" id="ver-dot" role="img" aria-label="new release notes" hidden></span></button>
```

- `data-notes=` is the address of a plain-text file with the notes. It is read with a `GET` when the panel is first opened and written into the panel as text, never as markup. A 404, an empty answer or an HTML page shows "There are no notes for Kynes vX.Y.Z here".
- `data-notes-full=` is where "Full release notes" leads, in a new tab.
- Both take an `https` address or one on the page's own origin (a path, such as `/releases/`, starts at the root of the site: `KYNES_BASE_PATH` is not put in front of it). Anything else, an empty value included, shows no notes or no link; the map's own address never stands in for a refused one. The map's own content policy lets the page read only from its own origin, so under it `data-notes` must be a same-origin address.
- Without the attributes the page uses `/api/map/notes` under the base path and the GitHub release page.
- The page needs the chip above, the version line in Help, the panel (`<dialog id="notes">`, with `#notes-title`, `#notes-text` and `#notes-full` inside it) and `map.css` of the same release: copy them from [index.html](../src/map/web/index.html). A page without the panel shows the version as text, as before.
- The dot is kept by the version the service reports, in the visitor's own browser storage (`arrakisSurvey.notes`). Where storage cannot be used it shows again on each load.
- A frame with a `sandbox` attribute needs `allow-popups` for the full notes link.

## A sub-fief register of your own

A site whose members are signed in can let them put their own sub-fiefs on the map, without leaving it: a button "My sub-fiefs" on the maps of Hagga Basin and the Polar Sink opens a panel with three steps (the character, the name and the picture, the pin). Off by default, and the map's own service has no part in it: the site runs a service that knows its members, keeps the list and answers the page. **Only signed-in members see the sub-fiefs of a register.** Without the mark below the page loads nothing of it and looks as before.

- The site's `index.html` says `data-fief-register="1"` on `<html>`. That is the only mark it needs: such a page never asks `/api/map/fiefs`, with or without `data-fiefs="1"` (see "Members' sub-fiefs" in [map.md](map.md)). So take the open list and its pictures away from that address.
- The page calls `/api/fief-register/` on its own origin, under the base path: `session`, `list`, `picture/<32 hexadecimal digits>`, `mine`, `pictures`, `claim`, `replace` and `relinquish`, and for who may approve pictures `waiting` and `decide`. Every call but `session` carries the session in its `Authorization` header, and no address holds it. The proxy passes them to the site's service and to nothing else. [fake-register.js](../scripts/fake-register.js) is a stand-in of such a service, for tests only: it shows what each call sends and gets, every code of a refusal and what is safe to repeat.
- The site signs the member in with a one-time token in the part of the frame's address after `#`: `#map=HaggaBasin&fief-token=<token>`. The page takes it out of the address at once, spends it soon after it has loaded and keeps what it gets for it in memory only. It uses a token only when it is shown in a frame, or at a local address: a link from somewhere else cannot sign a reader in as somebody else. So let no other site frame the map.
- The answer to `session` says in `expiresIn` how many seconds the session lasts: a whole number, and more than the 30 minutes between two tokens. The page counts them from the answer on, so a wrong clock does no harm, and it never counts more than 2 hours (7200).
- **A new token while the map is open.** Set it the same way, with the address the frame was opened with: `frame.contentWindow.location.replace(MAP_ADDRESS + "#fief-token=" + token)`. The map is not loaded anew, the browser's history gets no new entry, and the view and what the member has typed stay. Use this for the first load too. If the part before `#` is not the same, the browser loads the map anew, and it signs in all the same. Only a page that may navigate the frame can do this; browsers refuse it to a page of another site, also to one that opened the site's window.
- Hand over a new token every 30 minutes and each time the site's tab is looked at again, but only while the map is open and the member is signed in. The page drops one unused while its session has more than 35 minutes left, and otherwise signs in with it at once.
- **When a member signs out or another one signs in, take the frame away first.** Do so too when that happens in another tab of the site: every open page of the site has to hear of it and take its own frame away. The page cannot see whose token it gets. While the session of the member before has more than 35 minutes left it drops the new one like any other, and goes on as the member before. Later than that it takes everything of the member before away and then signs the other one in.
- The page reads the list once a minute while it is looked at, and a picture when it is to be seen: in a card, when the pointer rests on a marker, and in the member's own list. It asks for three at a time at most and keeps the last twelve in memory. A 401 `session` or a 403 `blocked` on any call takes the sub-fiefs, their pictures, the open card and the search results off the page at once. Any other 401 or 403 on `session`, `list`, `picture`, `mine` or `waiting` does the same, whatever its body says, so a proxy must not answer these calls with one of its own unless it means that. The page then says that they can't be loaded, asks again after a growing wait and shows them after the first good answer. A `mine` or a `picture` that was refused like this is not asked for again until the member opens the panel or the card, or presses Try again. After a refused picture that holds for all the small ones, until the member opens the panel or a card whose picture comes, or until the next sign-in. **Whoever refuses these calls, a proxy or a sign-in wall too, has to do it with a 401 or a 403, never with a redirect or a login page.** The page takes those for a service that cannot be reached, and then the sub-fiefs stay, but not past the end of the session (2 hours at most). The row "Member sub-fiefs" of the filters says why none is shown. After a refusal the page waits as long as `retryAfter` says and up to five seconds more, but never longer than 5 minutes for `list`, whoever asked for it, since only the list says that a member is blocked; after a 429 for one picture it asks for no other one until then. Every 429 counts as too many requests, whatever its body is, so it may also come from something before the service: what is shown stays, and the page goes on asking, in the end about once a minute, for as long as that lasts. A `mine` that was refused with a 429 is read again after the next good list while the panel is open.
- On `claim`, `replace`, `relinquish` and `decide` a refusal with one of the service's codes means that nothing was done. After a 401 or a 403 without such a code the page says that it may have been done, and lets the member check the list. After such an answer to one of these or to `pictures` it also reads `list` at once, unless the service has asked it to wait, as only that says whether the member may still see the sub-fiefs.
- A member without a character reads "You haven't registered a character yet." and what to do. Only the site knows where a character is registered, so it can say so in its own words: `data-fief-characters="Register your character with the example bot, then open the map again."` on `<html>`. Without it the page points to the website the map belongs to.
- What is typed stays in the tab's own storage (`kynes.fief-entry`) until it is saved or the member starts over: the step, the character's name, the base name and the pin. From Confirm until the service has answered, also what was sent (the character, the name and the place) and the ids of the member's sub-fiefs, so that a claim whose answer was lost is found and not made twice. Never the picture, the token or the session.
- What was typed is deleted when the map is opened without a token, which protects the next person at the computer. So when a member is signed in and the token cannot be had, the site should try again before it opens the map without one. It is also deleted when the service says that the member is blocked, and when another member signs in. A session that ends while the map is open keeps it: with the next token the member goes on. A refused token keeps it too, since a token is also refused when it is too old. Until the service has said who is signed in, the panel shows none of it, and only a member with the same character gets it back.
- A picture may take a minute to arrive at the service, and the answer about 20 seconds after that, so a proxy must wait at least that long. A service that refuses an upload early should still read the rest of it: a browser may look at the answer only when everything has been sent, and it loses the answer when the connection is closed.
- Everything a member confirms is meant for every signed-in member, and for nobody else. The panel says so before the member confirms, and shows the card exactly as other members will see it. The service has to keep to it: it answers `list` and `picture` only with a session, and with `Cache-Control: no-store`.
- **Pictures that are approved first, if the service wants it.** Then `session` and `mine` say `"approval": true` to every member, and the panel says before the member confirms that other members see the picture when it's approved. The sub-fief itself is on the map at once. `picture` of a sub-fief always means an approved one, and `list` never says that there is another. Only the member's own sub-fiefs, in `session`, `mine` and the answers of `claim` and `replace`, can have `waiting` (the name of the picture that waits, as in `picture`, read at the same address by its owner and those who approve; for everybody else a 404 `picture`) or `"refused": true` (the newest picture was not approved; gone when another one is sent), never both. An older approved `picture` can stand beside either and stays on the map. A new picture takes the place of one that waits, and when a picture is approved its name stays the same. The same draft sent again is answered with the sub-fief as it is now. Without these fields the page says and does what it did before.
- **Who approves.** For a member who may approve, and for nobody else, `session` and `mine` also say `"toCheck"`, the number of pictures that wait, also when it is 0. Then "My sub-fiefs" has an entry "Pictures to check", and the button on the map shows the number. The service alone decides who that is: it checks it on each of the two calls and answers anybody else with a 403 `approver`, which takes only this part off the page.
  - `GET waiting` answers `{"total": 2, "pictures": [{"picture": "<32 hexadecimal digits>.webp", "id": "...", "name": "...", "member": "...", "character": "...", "map": "HaggaBasin", "since": 1767225600000}]}`: the oldest first and not more than 100 of them, `total` counting all. `since` is the time the picture was sent, in milliseconds. `member` and `character` may be left out when they are not known.
  - `POST decide` gets `{"picture": "<name>", "approve": true}` and answers `{"toCheck": 1}`. `false` deletes the picture for good. A picture that does not wait any more is a 404 `picture`. So is `true` for one whose file is lost: that one goes on waiting, and the page lets the approver skip or delete it.
  - The page asks for `waiting` when the part is opened and after each decision, never on a timer. "Approve" can be pressed only when that picture is on the screen, and a decision whose answer was lost is not sent again before `waiting` has said what came of it.

## Settings

The settings a site that embeds the map sets. All of them are environment variables, described in [map.md](map.md) and listed in [.env.example](../.env.example).

- `KYNES_BASE_PATH` - serve and embed the map under a path prefix of a larger site
- `KYNES_FRAME_SELF` - let pages of the same origin show the map in a frame
- `KYNES_HOST_LAYERS` - let the page that shows the map in a frame add marker layers of its own (see Messages)
- `KYNES_FIEFS_DIR` - show a list of members' sub-fiefs, with names and pictures, from a folder of yours
- `KYNES_EXTRA_CSS_FILE` - one style sheet of your own, served at `/extra.css` and loaded after the map's style sheet
- `KYNES_HOME_URL` - the address of the "back to home" link
- `KYNES_PUBLIC_URL` - the public address of the site (for the Steam sign-in)
- `KYNES_HOST` - the address the service listens on
- `KYNES_PORT` - the port the service listens on
- `KYNES_CLIENT_IP_HEADER` - the header that carries the visitor's address behind a proxy
- `KYNES_CLIENT_IP_HEADER_OVERWRITTEN` - says that a proxy overwrites that header

## Messages

With `KYNES_HOST_LAYERS=1` the map and the page that shows it in a frame (the host) talk with `postMessage`. Without the setting, or outside a frame, the page neither listens nor sends. Every message is an object with `kynes: 1` (the protocol number) and `type`. The map takes messages only from its parent window and its own origin, and sends only to its own origin; anything else is ignored without an answer. The host should check the same three things (the frame's own window, its origin, the protocol number) and listen before it loads the frame.

From the map to the host:

- `ready` - the page can take layers
- `view` - `{ map, partition }`: the map (its key, such as `PolarCap`) and the copy shown, sent again whenever either changes. `partition` is null while the copy is not known, and on a chart
- `select` - `{ layer, id }`: the visitor picked one of the host's marks: by a click or tap, from the search, or with the keyboard. Sent each time, also for the mark already picked
- `point` - `{ map, partition, x, y }`: the one point the host asked for with `pick`; `x` and `y` are whole numbers inside the map's bounds. `pick` with `on: false` follows it
- `pick` - `{ on: false }`: pick mode ended in the map: a point was sent, the visitor pressed Escape or opened My sub-fiefs, the map or copy changed, or the request was refused
- `refused` - `{ reason }`: a message was dropped whole. The reason is one fixed word: `type`, `on`, `map`, `partition`, `readAt`, `paused`, `layers`, `too-many-layers`, `too-many-points`, `id`, `repeated-id`, `label`, `color`, `icon`, `point` or `outside`

From the host to the map:

- `layers` - `{ map, partition, readAt, paused, layers }`: replaces all of the host's layers. Each layer is `{ id, group, label, color, icon, points }` and each point `{ id, x, y, name, note }`
- `pick` - `{ on }`: with true the next click or tap on the map gives a `point` instead of picking anything; with false the host ends that, and nothing is sent back
- `focus` - `{ layer, id }`: the map moves to that mark and rings it, switching its row on if it is off. No `select` is sent back

The rules of `pick`, `focus` and `select`:

- *One point.* A drag or a pinch moves the map as usual and gives no point. A click outside the map gives none either and the mode goes on. A press stops a move of the view, a long press sets no origin, and the second half of a double click does nothing. The map says on screen that it is picking. On a chart (the Overmap) `pick` is refused (`map`), and while the copy is not known it is refused (`partition`); `pick` with `on: false` follows the refusal.
- *Escape.* The map hears Escape only while the keyboard is in the map's frame. While picking, the first Escape ends pick mode and does nothing else, also while stepping through the markers: a search or a picked mark stays until the next one. A host that wants Escape to cancel from its own page sends `pick` with `on: false`.
- *Which mark.* `focus` takes a mark of the layers now drawn, on the map and copy shown: anything else is refused (`id`). Send `layers` first.
- *Picked.* The picked mark stays ringed until the visitor clicks an empty place, presses Escape or picks something of the map, the map or copy changes, or the mark leaves the layers. No message says that it was let go. A mark that moves to another layer (a player who goes offline, if the host keeps those apart) is another mark: it loses its ring, and the host sends `focus` to ring it again.
- *Moving something.* The map only reports the point. What is moved, the confirmation and the permission are the host's.
- *While picking.* `pick` with `on: true` again keeps picking, now for the map and copy shown, and nothing is sent back. `focus` and `layers` do not end pick mode. None of the host's marks can be picked while picking: a search result for one only takes the view there, Enter on a stepped one does nothing, no `select` is sent, and the ringed mark stays. The map's own places still open their cards. So a `point` is always for what was picked before `pick`, or last given to `focus`.
- *No keyboard picking.* A point is taken from a mouse, pen or finger only.

The rules of `layers`:

- *Copy.* The layers are drawn only while the map shows that map and that `partition`, a positive whole number. With null nothing is drawn.
- *Time.* `readAt` is the host page's own clock (`Date.now()`) at the moment its read of the data completes, not when it sends the message and not a time from a server: the map compares it with the same clock of the same browser. The layers go 30 seconds after it. With `paused: true` (the host's auto refresh is off) they stay and the map shows the read time. A time more than 5 seconds ahead is refused.
- *Clearing.* Send `layers: []` at once when a read fails, on a 401 or 403 and at sign-out. An empty list always clears, whatever `map`, `partition`, `readAt` and `paused` say, and is never refused. After a refused message what was drawn stays until its own time is up; layers sent with `paused: true` have no time of their own, so they go 30 seconds after the first `layers` message that is refused.
- *Limits.* At most 32 layers and 10,000 points in all; send only the copy shown. An `id` is a text of 1 to 64 characters, once among the layers, and once among the points of a layer; keep a layer's and a point's `id` the same from one message to the next, because a switched-off row and the picked mark are known by them. Labels, groups, names and notes are cut at 64 characters, and control and direction characters are removed. A layer needs a label. `note` may be left out. The search looks in a mark's name and note.
- *Values.* `x` and `y` are finite numbers inside the map's bounds. The bounds are those that `GET /api/map/config` gives for the map (`maps[].bounds`: `minX`, `maxX`, `minY`, `maxY`, edges included): leave out the points outside them before you send, because one of them refuses the whole message. `color` is `#` and six hex digits. `icon` is `player`, `vehicle`, `base` or `storage`, never an address.
- *Other fields* are not read. Send only the listed ones.

While the host is there the page writes no link and hides Copy link, and nothing the host sent reaches the map's service, the link or browser storage.

## Caching

The page (`index.html`), its style sheet and its scripts answer `Cache-Control: no-cache` with an `ETag` made from their bytes, and `304 Not Modified` while a file is unchanged, so a cached copy of an earlier release is never used once the service serves a new one. A proxy or an edge cache of yours in front of the map must not override this for those files (no fixed cache time, no "cache everything" rule): a cached old page with new scripts, or the reverse, can stop the map from starting after an update. Pictures may be cached as the service says. Under a path prefix the page is made when the service starts, so stop the service before you change its files and start it after. See "How the page files are cached" in [map.md](map.md) for what this does not cover.

## Not part of the contract

Do not depend on these. They may change in any release.

- `The order and the nesting of the elements` - a style sheet that selects `#dock > div` or the n-th child breaks without notice
- `The controls and cells at the bottom of the map, except the ids above` - the classes of the zoom buttons and of the cells of the status bar have no listed name yet; only the ids above and `.sg-cur` are listed
- `The classes that the page's scripts set` - states such as an open sheet, a hovered marker or a hidden panel
- `The scripts and the style sheet's own file names under /js` - only the page itself loads them
- `The answers of the routes` - their fields are not listed (see the note under Routes), except the bounds of a map that Messages names

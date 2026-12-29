# Changelog

All notable changes to Kynes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Fixed

#### Map

- **A hidden spice field stays hidden when it erupts (#370).** With its size row (or the Flour sand row) switched off, or left out by a search, a field no longer plays the eruption burst. With the row switched off it also has no line in the Alerts strip or the Prescience card.
- **The Deep Desert can draw the live layout's spice fields, not earlier weeks' (#372).** The idle fields were the ones the Console had seen active and remembered, which can hold fields of the week before and miss most of this week's. With the new optional `KYNES_SPICE_FIELDS_FILE` (one list per layout, made from the operator's own game files with `scripts/spice-fields-from-export.js`; no list is part of this repository) and the layout known, the Deep Desert draws that layout's fields, the server's rows say which are active, and fields past 1,048,575 units, which the Console shows at a wrong place, are drawn where they are. An active field on no listed place is drawn with "Position: unsure, not listed". Without the file nothing changes.

#### Operators

- **A new optional setting, `KYNES_SPICE_FIELDS_FILE`.** No schema or stored-format change. To use it, make the file, point the setting at it and restart the map service once. To undo, remove the setting and restart.

## [0.6.1] - 2026-12-29

### Fixed

#### Map

- **Overmap places wear category markers like the game's (#366).** Cities, regions, story places, minor landmarks and dungeons are drawn as coloured diamonds, on the chart, in the filter list and in the cards, in place of plain dots. The pictures are composed and tinted from the game's marker textures.
- **Thumper shows no distances on the Overmap (#366).** Its rings were labelled in metres and kilometres, though the Overmap's units are not distances.

#### Operators

- **Upgrading from 0.6.0.** One restart of the map service. There is no schema, stored-format or setting change. A visitor who had hidden Dungeons on the Overmap sees them again and can hide them once more. Rollback is the previous release.

### Known issues

- **A switch with resources on is not complete within a second on a slow phone line** (#346). The live objects and the places come first and the map says that resources are still loading; on a throttled connection the ore, scrap and plant nodes of a large map take several seconds more. The other sietch's places are read ahead since 0.6.0; nothing has been timed on a real phone.
- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The tooltip of the Resources count says "Not every plant is shown". Ore and scrap are kept whole when the list is complete.
- **The Polar Sink list can take a moment on a first visit, and some of its plants are not drawn** (#93). Since the feed reads the Polar Sink, the page shows its live list; a few thousand plants are left out by the list's size cap, plants first, and the page says how many. A first visit after a quiet spell waits for the live list, five seconds at most, and shows the Console's own shorter list only when the feed takes longer.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **Two resource refreshes in ten failed once on a running server, and why is not known** (#343). Since 0.6.0 a failed read with no answer says whether it timed out or could not connect, so the next one can be told apart.
- **The Overmap's picture is laid under its places by a fit that was checked by eye only** (#326). Its units are not distances on Arrakis, so the page shows no distance or sector there.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and reading it has not been tried live since the fix** (#20, #338). Until #338 the service asked without naming the Deep Desert and always got `null`. **If you set the layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line and restart the map service: while it is set it wins, and it goes stale at the next Coriolis cycle. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page open over a Coriolis storm takes the new picture when it reads the map list again, or on reload.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap (remove it again afterwards: a set number goes stale at the next Coriolis cycle).
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running copies, data that names no copy is shown on none of them** (#213, #335). Until the feed's partition switches and `KYNES_FEED_SPLIT=1` are on, such a map (Hagga Basin, the Deep Desert, the Polar Sink) shows no live spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows or live resource state on any copy, and says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per copy. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; a copy whose list cannot be had shows the places without live state. Once a map has run two copies at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a copy was removed for good).
- **The resource lists for each sietch are only partly checked against a real feed** (#320, from #273). A running server with `KYNES_FEED_SPLIT` on has been seen to keep a list per sietch; the fallback words, the timings and two sietches showing visibly different lists have not been checked there. The service keeps at most four sietch lists, each at most 40,000 rows and 8 MiB. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Breach and sandstorm events come from one game log** (#335). The feed reads the Deep Desert's log for one copy (`-worm-log-partition`). Another Deep Desert copy gets none, and its page says that none have come from it. Reading every copy's log is kynes-feed#142.
- **Some things are one and the same on every copy of a map** (#213, #335). Points of interest and static spice places are the Console's rows for the map type. The ore, scrap, cave and camp places players have discovered are not tied to a copy by the game itself, so every copy showing them is right. A signed-in player's own bases and vehicles also show on every copy, though a base belongs to one (#337). The Deep Desert layout and its picture are one value for all Deep Desert copies; the two copies (PvP and PvE) logged the same layout the week this was checked.
- **What the copy lists can still get wrong** (#340). A copy the feed has named stays named until the feed disconnects or sends an untagged snapshot, so a copy it stops reading keeps a quiet page. A tag on a breach or a sandstorm request counts towards two copies only while the Console has not yet said which run. After a restart, until the Console first answers, an untagged feed's data is shown, because nothing says the map has two copies.
- **A quiet copy can read as unavailable** (#340). A copy with no field, ship or roaming worm since the feed connected says its live layers are not available per sietch yet, though the feed reads it: the feed does not say which copies a snapshot covers.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
|---|---|
| 367 | Overmap places wear category diamonds; no distances on its radar (#366) |
| 369 | Release 0.6.1: version, notes and news text (#368) |

## [0.6.0] - 2026-12-29

### Added

#### Map

- **The Overmap (#326).** The game's overland map is a fourth entry in the Map menu, with its cities, regions, story places, minor landmarks and dungeons. It has fixed places only: nothing live, and no distances or sectors, because its units are not distances on Arrakis. It appears once the operator has put its picture (`overmap.webp`) in the assets folder or its places in the places file.
- **Embedding contract:** `GET /api/map/data` and `#map=` also take `Overmap` where the install has one, and `GET /api/map/config` then lists it last with `chart: true`. A page that walks the config's maps should not open a stream, history or plants for a chart.

### Fixed

#### Map

- **The Polar Sink shows its Jasmium (#93).** The live list of its game server has Jasmium nodes, and the map left them out as a resource that map does not have.
- **A stopped sietch no longer leaves its last objects in the view opened after it (#348).**
- **The `[` and `]` keys open a map as the Map list does (#348),** so its places read ahead are used on a map with two or more sietches.
- **Reading ahead stops at the first "too many requests" answer (#348).**
- **Resource nodes read on their own (#351):** a short link no longer shows live things it does not list while the places load; reading ahead goes by each map's own filters; a failed read of the nodes waits before it is tried again; the service works out the nodes' counts once, not at every refresh.
- **Embedding contract:** `docs/embedding.md` now says that a proxy must pass the query value `nodes` on. The routes are unchanged.
- **The old sietch's trails no longer stay after the default sietch changes (#349).** The history answer now says which sietch it is for (`instance`), and the page drops another's.
- **The first visit after a quiet spell shows the live resource list (#343).** A list nobody had looked at for ten minutes was left out of the first answer, which then showed the older markers without live state.
- **A resource list that got no answer says why in the log and the status (#343):** `timeout` or `network`.
- **A first switch to the other sietch opens at once (#346).** Its places are read ahead, as the other maps' places already were (at most two other copies of the map on screen).
- **The Deep Desert's picture changes with its layout number (#345).** A page open over a storm showed the new number beside the old picture, and could keep the old picture after the map was opened again.
- **Just after a restart, tagged breaches and storm requests of two sietches count as proof of two (#340).** `docs/map.md` says what else about named sietches cannot be known from the feed.

#### Operators

- **Upgrading from 0.5.1.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. The Overmap is optional: it appears once `overmap.webp` is in the assets folder or an `"Overmap"` list is in the places file, both made from your own game files (see "The Overmap" in `docs/map.md`). Add the Overmap's picture or places only after every pinned page is 0.6.0, and any proxy in front lets `/api/map/data?map=Overmap&nodes=apart` and `/assets/overmap.webp` through: an older page lists the Overmap but cannot show it, and stays on "Connecting". `GET /api/map/history` also says `instance`; a pinned older page ignores it. Rollback is the previous release: nothing stored changes, and 0.5.1 ignores an `"Overmap"` list and picture.

### Known issues

- **A switch with resources on is not complete within a second on a slow phone line** (#346). The live objects and the places come first and the map says that resources are still loading; on a throttled connection the ore, scrap and plant nodes of a large map take several seconds more. The other sietch's places are read ahead since 0.6.0; nothing has been timed on a real phone.
- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The tooltip of the Resources count says "Not every plant is shown". Ore and scrap are kept whole when the list is complete.
- **The Polar Sink list can take a moment on a first visit, and some of its plants are not drawn** (#93). Since the feed reads the Polar Sink, the page shows its live list; a few thousand plants are left out by the list's size cap, plants first, and the page says how many. A first visit after a quiet spell waits for the live list, five seconds at most, and shows the Console's own shorter list only when the feed takes longer.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **Two resource refreshes in ten failed once on a running server, and why is not known** (#343). Since 0.6.0 a failed read with no answer says whether it timed out or could not connect, so the next one can be told apart.
- **The Overmap's picture is laid under its places by a fit that was checked by eye only** (#326). Its units are not distances on Arrakis, so the page shows no distance or sector there.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and reading it has not been tried live since the fix** (#20, #338). Until #338 the service asked without naming the Deep Desert and always got `null`. **If you set the layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line and restart the map service: while it is set it wins, and it goes stale at the next Coriolis cycle. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page open over a Coriolis storm takes the new picture when it reads the map list again, or on reload.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap (remove it again afterwards: a set number goes stale at the next Coriolis cycle).
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running copies, data that names no copy is shown on none of them** (#213, #335). Until the feed's partition switches and `KYNES_FEED_SPLIT=1` are on, such a map (Hagga Basin, the Deep Desert, the Polar Sink) shows no live spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows or live resource state on any copy, and says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per copy. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; a copy whose list cannot be had shows the places without live state. Once a map has run two copies at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a copy was removed for good).
- **The resource lists for each sietch are only partly checked against a real feed** (#320, from #273). A running server with `KYNES_FEED_SPLIT` on has been seen to keep a list per sietch; the fallback words, the timings and two sietches showing visibly different lists have not been checked there. The service keeps at most four sietch lists, each at most 40,000 rows and 8 MiB. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Breach and sandstorm events come from one game log** (#335). The feed reads the Deep Desert's log for one copy (`-worm-log-partition`). Another Deep Desert copy gets none, and its page says that none have come from it. Reading every copy's log is kynes-feed#142.
- **Some things are one and the same on every copy of a map** (#213, #335). Points of interest and static spice places are the Console's rows for the map type. The ore, scrap, cave and camp places players have discovered are not tied to a copy by the game itself, so every copy showing them is right. A signed-in player's own bases and vehicles also show on every copy, though a base belongs to one (#337). The Deep Desert layout and its picture are one value for all Deep Desert copies; the two copies (PvP and PvE) logged the same layout the week this was checked.
- **What the copy lists can still get wrong** (#340). A copy the feed has named stays named until the feed disconnects or sends an untagged snapshot, so a copy it stops reading keeps a quiet page. A tag on a breach or a sandstorm request counts towards two copies only while the Console has not yet said which run. After a restart, until the Console first answers, an untagged feed's data is shown, because nothing says the map has two copies.
- **A quiet copy can read as unavailable** (#340). A copy with no field, ship or roaming worm since the feed connected says its live layers are not available per sietch yet, though the feed reads it: the feed does not say which copies a snapshot covers.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 352 | The Polar Sink shows its Jasmium (#93) |
| 353 | The Overmap, a chart of the game's fixed places (#326) |
| 354 | An old sietch snapshot, the bracket keys and backing off in the read-ahead (#348) |
| 355 | Four low items from reading the places and nodes apart (#351) |
| 356 | The old sietch's trails go when the default sietch changes (#349) |
| 357 | The Deep Desert's picture follows its layout number (#345) |
| 358 | Tagged events count towards two sietches; what cannot be known is written down (#340) |
| 359 | A resource list that got no answer says whether it timed out or could not connect (#343) |
| 360 | A resource list past its grace is read before the answer (#343) |
| 361 | The other sietch of the map on screen is read ahead (#346) |
| 363 | Release 0.6.0: version, changelog, Discord text, known issues (#362) |

## [0.5.1] - 2026-12-28

### Fixed

#### Map

- **A map or sietch switch no longer sits empty while a large map's places download (#346).** Worms, storms, ships and spice fields are drawn as soon as the live feed sends them. The places are read without the ore, scrap and plant nodes (on a large Hagga Basin about 900 places against 24,000 points), and the nodes are added when they arrive. The map says what is still coming, in words under the top bar: "Places are still loading…", then "Resources are still loading…". The resource counts are right from the start. With every resource switched off the nodes are not downloaded until a resource is switched on, something is searched for, a card is opened or a link names a place.

#### Operators

- **Upgrading from 0.5.0.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. `GET /api/map/data` takes two new optional values, `nodes=apart` and `nodes=only`; without them the answer is what it was, so a pinned 0.4.4 or 0.5.0 page gets everything it got. `GET /api/map/config` gains `nodesApart`. A proxy in front of the map must pass the query string on: one that drops `nodes` makes the page download the full answer, twice when resources are on, and a cache that ignores the query would mix the two parts. A 0.5.1 page against an older service takes the full answer and works. Rollback is the previous release: nothing stored changes.

### Known issues

- **A switch with resources on is not complete within a second on a slow phone line** (#346). The live objects and the places come first and the map says that resources are still loading; on a throttled connection the ore, scrap and plant nodes of a large map take several seconds more. Reading the other sietches ahead is not done.
- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The tooltip of the Resources count says "Not every plant is shown". Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and reading it has not been tried live since the fix** (#20, #338). Until #338 the service asked without naming the Deep Desert and always got `null`. **If you set the layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line and restart the map service: while it is set it wins, and it goes stale at the next Coriolis cycle. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap (remove it again afterwards: a set number goes stale at the next Coriolis cycle).
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running copies, data that names no copy is shown on none of them** (#213, #335). Until the feed's partition switches and `KYNES_FEED_SPLIT=1` are on, such a map (Hagga Basin, the Deep Desert, the Polar Sink) shows no live spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows or live resource state on any copy, and says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per copy. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; a copy whose list cannot be had shows the places without live state. Once a map has run two copies at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a copy was removed for good).
- **The resource lists for each sietch have not been run against a real feed that serves `pt`** (#320, from #273). `KYNES_FEED_SPLIT` stays off by default. With it on, the service asks the feed for the list of the sietch looked at (`/feed/v1/resources?map=&pt=`; at most four sietches are kept, each list at most 40,000 rows and 8 MiB); the tests use a fake feed, and no real feed answering with `pt` has been seen. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list as before. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full (at most 8 MiB) every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Breach and sandstorm events come from one game log** (#335). The feed reads the Deep Desert's log for one copy (`-worm-log-partition`). Another Deep Desert copy gets none, and its page says that none have come from it. Reading every copy's log is kynes-feed#142.
- **Some things are one and the same on every copy of a map** (#213, #335). Points of interest and static spice places are the Console's rows for the map type. The ore, scrap, cave and camp places players have discovered are not tied to a copy by the game itself, so every copy showing them is right. A signed-in player's own bases and vehicles also show on every copy, though a base belongs to one (#337). The Deep Desert layout and its picture are one value for all Deep Desert copies; the two copies (PvP and PvE) logged the same layout the week this was checked.
- **What the copy lists can still get wrong** (#340). A copy the feed has named stays named until the feed disconnects or sends an untagged snapshot, so a copy it stops reading keeps a quiet page. A tag on a breach or a sandstorm request is not counted as proof that a map has two copies. After a restart, until the Console first answers, an untagged feed's data is shown, because nothing says the map has two copies.
- **A quiet copy can read as unavailable** (#340). A copy with no field, ship or roaming worm since the feed connected says its live layers are not available per sietch yet, though the feed reads it: the feed does not say which copies a snapshot covers.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 350 | Release 0.5.1: live objects first, places without the nodes, nodes last and only when needed (#346) |

## [0.5.0] - 2026-12-28

### Changed

#### Map

- **One Map list replaces the row of map tabs and the sietch button (#321, #330).** The button reads "Map" with the map shown under it, and the sietch on a map that runs two or more ("Hagga Basin · Sietch Tabr"). The list has one entry per running sietch of each map, a map with one copy under its name alone, flat and A to Z, with a tick on the current entry; "The Deep Desert" is now listed as "Deep Desert". Arrows, Home and End move in it, Escape closes it and returns to the button, and `[` and `]` still step through the maps. A phone's top bar is one row shorter on a server with two sietches.
  **Embedding contract:** `#tabs` holds the map picker (one button and its list) instead of a row of tab buttons, and `#sietch`, `#sietch-btn` and `#sietch-list` are gone: the sietches are entries of the same list. `#tabs` and its id stay, and the page's script builds the picker inside it, so a site that serves its own copy of the page needs no markup change (a `#sietch` left in that copy stays hidden; a copy without `#map-loading` works and shows no "Loading" words). A style that selected the tab buttons by `aria-selected` no longer matches: the current entry carries `aria-current="true"`. A style on `.sietch-btn` or `.sietch-list` no longer matches.
- **With no link, the Hagga Basin opens on the first sietch by name (#330).** `KYNES_DEFAULT_INSTANCE` still wins, and a link that names a sietch still opens it. The Deep Desert and the Polar Sink open as before.
- **Poor ice is named "Poor ice" (#322)**, after the game's resource-spawner group, instead of "Unnamed resource".
- **A dungeon is drawn with the game's dungeon marker (#324)** instead of a plain dot.
- **The "not available per sietch yet" note no longer mentions the feed (#330).**
- **"Plants thinned: N not drawn" is gone from the panel.** The tooltip of the Resources count says "Not every plant is shown".
- **The map opens in "Survey, dark" (#333).** A visitor who has not chosen a style gets Survey, dark, on a light or a dark device (before, a dark device got Thumper and others got Survey light). A saved theme or mode still wins, links that name a theme still work, and Light, Auto and Thumper are still in Map style. A visitor who once picked the Survey theme and never a mode now sees it dark; Light in Map style brings it back.
- **Trails are smooth curves (#327).** The paths behind sandworms, storms and followed objects now bend through every reported position instead of joining them with straight pieces. Nothing is drawn past the newest position. Page files only: nothing to set.
- **Another map's places are read in the background (#328).** A couple of seconds after the first map is up, the page reads the other maps' place lists (about 0.65 MB compressed on a large install; of a map that runs two or more copies, the default copy's), so a first switch to them is instant. Not on a connection that asks to save data, on 2G or 3G, or on a device with little memory.

#### Embedding

- **Embedding contract:** Survey dark is the default look (#333). `body` carries `lk-dark` unless a visitor chose light. A style sheet that sets the Survey variables on `.skin-survey` alone is outranked by Kynes' own dark rules: set them on `.skin-survey.lk-dark` too.

#### Operators

- **Upgrading from 0.4.4.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. Four things look different: (1) one Map list takes the place of the map tabs and the sietch button; (2) on a server with two or more Hagga Basin sietches, a visitor without a link may now land on a different one (the first by name): set `KYNES_DEFAULT_INSTANCE` to keep the one you want; (3) a visitor who never chose a style sees Survey, dark; (4) a map that has not been read yet says it is loading. A browser loads the new page files at its next reload. A site that embeds the map from a pinned 0.4.4 keeps working against a 0.5.0 service and keeps its old look and controls until it bumps its pin to 0.5.0; when it does, read the two embedding contract changes first (#321, #330, #333). Until then, on a server with two or more sietches, if the sietch shown by default changes by name while such a page is open (a rename, an earlier name starting, the names arriving after a restart), it keeps the other sietch's places for up to 15 seconds, and its movement trails can join the two sietches' worms until they age out of the history (60 minutes by default) or another map is opened. Setting `KYNES_DEFAULT_INSTANCE` avoids this while that sietch runs. Rollback is the previous release: nothing stored changes.

### Fixed

#### Map

- **A map switch no longer shows a half-loaded map (#328).** The map says "Loading <map>" until its places and its live objects are in, then shows markers, filter rows and the forecast together; after six seconds it shows what it has. A map seen in the last ten minutes opens at once and is read again behind.
- **The "Live" status on a narrow phone is readable again.** At 320 px it was crushed into a tall oval with its words cut. On the narrowest screens the version chip now leaves the top bar (Help names the version) and the status reads "Live · 14".
- **The "Within 1 km" line counts in words that fit the number (#323):** "1 dungeon", "3 dungeons". "Trading", "houses", "ore", "scrap" and "spice" now name what is counted ("trading places", "House representatives", "ore nodes", "scrap piles", "spice fields").
- **When the sietch shown by default changes while a page is open, nothing of the other one stays (#344).** A rename, a sietch with an earlier name starting, or the names arriving after a restart: the places, resource state, markers, trails and followed paths are read afresh.
- **A quick succession of map switches no longer leaves extra refresh timers running (#344)**, and the status line names only the sietch and map that are still shown.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The tooltip of the Resources count says "Not every plant is shown". Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and reading it has not been tried live since the fix** (#20, #338). Until #338 the service asked without naming the Deep Desert and always got `null`. **If you set the layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line and restart the map service: while it is set it wins, and it goes stale at the next Coriolis cycle. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap (remove it again afterwards: a set number goes stale at the next Coriolis cycle).
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running copies, data that names no copy is shown on none of them** (#213, #335). Until the feed's partition switches and `KYNES_FEED_SPLIT=1` are on, such a map (Hagga Basin, the Deep Desert, the Polar Sink) shows no live spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows or live resource state on any copy, and says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per copy. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; a copy whose list cannot be had shows the places without live state. Once a map has run two copies at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a copy was removed for good).
- **The resource lists for each sietch have not been run against a real feed that serves `pt`** (#320, from #273). `KYNES_FEED_SPLIT` stays off by default. With it on, the service asks the feed for the list of the sietch looked at (`/feed/v1/resources?map=&pt=`; at most four sietches are kept, each list at most 40,000 rows and 8 MiB); the tests use a fake feed, and no real feed answering with `pt` has been seen. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list as before. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full (at most 8 MiB) every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Breach and sandstorm events come from one game log** (#335). The feed reads the Deep Desert's log for one copy (`-worm-log-partition`). Another Deep Desert copy gets none, and its page says that none have come from it. Reading every copy's log is kynes-feed#142.
- **Some things are one and the same on every copy of a map** (#213, #335). Points of interest and static spice places are the Console's rows for the map type. The ore, scrap, cave and camp places players have discovered are not tied to a copy by the game itself, so every copy showing them is right. A signed-in player's own bases and vehicles also show on every copy, though a base belongs to one (#337). The Deep Desert layout and its picture are one value for all Deep Desert copies; the two copies (PvP and PvE) logged the same layout the week this was checked.
- **What the copy lists can still get wrong** (#340). A copy the feed has named stays named until the feed disconnects or sends an untagged snapshot, so a copy it stops reading keeps a quiet page. A tag on a breach or a sandstorm request is not counted as proof that a map has two copies. After a restart, until the Console first answers, an untagged feed's data is shown, because nothing says the map has two copies.
- **A quiet copy can read as unavailable** (#340). A copy with no field, ship or roaming worm since the feed connected says its live layers are not available per sietch yet, though the feed reads it: the feed does not say which copies a snapshot covers.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 325 | One Map list; the Hagga Basin default by name; panel notes; poor ice, dungeon marker, counts; narrow-phone status (#321-#324, #329, #330) |
| 331 | Trails are smooth curves through every reported position (#327) |
| 332 | A map switch waits for the map; other maps are read ahead (#328) |
| 334 | The map opens in Survey, dark when no style has been chosen (#333) |
| 347 | Release 0.5.0: the four changes above together, version, changelog, Discord text (#344) |

## [0.4.4] - 2026-12-28

### Changed

#### Map

- **A map with two or more copies lists only its own (#335, PR 336).** Hagga Basin sietches, Deep Desert copies and Polar Sinks each show their own live data. What the feed does not say the copy of (spice fields, ships, roaming worms, breaches, storm requests, the resource list) is no longer shown on the default sietch: it is shown on none, and the page says it is not available per sietch yet. A map with one copy is unchanged.

#### Operators

- **Upgrading from 0.4.3.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. **If you set the Deep Desert layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line before the restart, so the layout the Console reports applies. Three things change. (1) A map that runs two or more copies loses the feed's live layers on every copy until the feed tags them: switch the feed's own partition switches on first and `KYNES_FEED_SPLIT=1` last (#335). (2) The Deep Desert layout is now read from the Console (#338). (3) The page's own files `panels.js`, `sietch.js` and `store.js` changed (no other page file since 0.4.3): a visitor's browser loads them at its next reload, and a site that embeds the page from a pinned Kynes version needs to bump its pin to 0.4.4 to get the new notes. An older pinned page is sent only each copy's own data too. Rollback is the previous release: nothing stored changes (put a hand-set layout back if you roll back).

### Fixed

#### Map

- **The notes say what is true of the copy shown (#335, PR 336).** With the feed split by sietch (`KYNES_FEED_SPLIT=1`), a copy the feed names no longer says its live layers are unavailable, and a Deep Desert copy whose game log has sent nothing says so instead of showing no breaches or storm warnings without a word.
- **A copy that starts or stops while the page is open (#335, PR 336).** The fixed places and resources are read again at once, not at the next quarter minute.
- **An internal map name such as `PolarCap_1_0` is not shown as a copy's name (#335, PR 336).** The copy is numbered instead.

#### Service

- **The Deep Desert layout is read from the Console (#338, PR 339).** The service asked without naming the Deep Desert, so the Console answered for the Hagga Basin and the layout was always unknown; only a layout set by hand worked, and it went stale at each Coriolis cycle. Not checked against a live Console since the fix. A Console restarted since the Deep Desert server last started may report no layout until that server's next start.
- **Roaming worms are kept copy by copy (#335, PR 336).** A worm the Console's stream carries for one copy no longer hides the feed's roaming worms of another.
- **A view of no particular copy carries nothing of either (#335, PR 336).** Just after a restart, or with the Console unreachable, when the feed's tags show two copies, the default view shows none of their data.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and reading it has not been tried live since the fix** (#20, #338). Until #338 the service asked without naming the Deep Desert and always got `null`. **If you set the layout by hand** (`KYNES_DD_LAYOUT`, or its old name `MENTAT_MAP_DD_LAYOUT`), remove that line and restart the map service: while it is set it wins, and it goes stale at the next Coriolis cycle. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap (remove it again afterwards: a set number goes stale at the next Coriolis cycle).
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running copies, data that names no copy is shown on none of them** (#213, #335). Until the feed's partition switches and `KYNES_FEED_SPLIT=1` are on, such a map (Hagga Basin, the Deep Desert, the Polar Sink) shows no live spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows or live resource state on any copy, and says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per copy. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; a copy whose list cannot be had shows the places without live state. Once a map has run two copies at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a copy was removed for good).
- **The resource lists for each sietch have not been run against a real feed that serves `pt`** (#320, from #273). `KYNES_FEED_SPLIT` stays off by default. With it on, the service asks the feed for the list of the sietch looked at (`/feed/v1/resources?map=&pt=`; at most four sietches are kept, each list at most 40,000 rows and 8 MiB); the tests use a fake feed, and no real feed answering with `pt` has been seen. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list as before. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full (at most 8 MiB) every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Breach and sandstorm events come from one game log** (#335). The feed reads the Deep Desert's log for one copy (`-worm-log-partition`). Another Deep Desert copy gets none, and its page says that none have come from it. Reading every copy's log is kynes-feed#142.
- **Some things are one and the same on every copy of a map** (#213, #335). Points of interest and static spice places are the Console's rows for the map type. The ore, scrap, cave and camp places players have discovered are not tied to a copy by the game itself, so every copy showing them is right. A signed-in player's own bases and vehicles also show on every copy, though a base belongs to one (#337). The Deep Desert layout and its picture are one value for all Deep Desert copies; the two copies (PvP and PvE) logged the same layout the week this was checked.
- **What the copy lists can still get wrong** (#340). A copy the feed has named stays named until the feed disconnects or sends an untagged snapshot, so a copy it stops reading keeps a quiet page. A tag on a breach or a sandstorm request is not counted as proof that a map has two copies. After a restart, until the Console first answers, an untagged feed's data is shown, because nothing says the map has two copies.
- **A quiet copy can read as unavailable** (#340). A copy with no field, ship or roaming worm since the feed connected says its live layers are not available per sietch yet, though the feed reads it: the feed does not say which copies a snapshot covers.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 336 | A map with two or more copies lists only its own; notes, worms and names copy by copy (#335) |
| 339 | The Deep Desert layout is read from the Console (#338) |
| 342 | Release 0.4.4: version, changelog section, Discord text, known issues (#341) |

## [0.4.3] - 2026-12-28

### Added

#### Service

- **`KYNES_FEED_SPLIT` also splits the resource lists: each sietch shows its own ore, scrap and plants (#273, part 2).** With the setting on (it is off by default and changes nothing until you turn it on, after the feed's own switches), the list for the sietch a visitor looks at is asked for as `/feed/v1/resources?map=<key>&pt=<n>`, and the answer must say it is of that sietch, so one sietch's list is never shown on another. At most four sietch lists are kept in all, each bounded to 40,000 rows and 8 MiB (kynes-feed#134). When the feed does not serve it (404, an untagged or other-tagged answer, over the bounds, a timeout) the map's single list answers exactly as with the setting off, `map.resources.sietch_fallback` says so at most once a minute for each sietch, and `/api/map/status` lists each sietch's list state. Service only: no page file changes, so a pinned embed needs no new pin. With the setting off nothing is asked with `pt` and every answer is byte for byte what it was (pinned by the recorded-answers test). The known limit "the feed's resource lists are of the default sietch only" ends with this, for a server whose feed serves `pt`.

### Changed

#### Operators

- **Upgrading from 0.4.2.** One restart of the map service. There is no schema, stored-format or key change and no setting is required; `KYNES_FEED_SPLIT` stays off unless you turn it on. Two things change. (1) The resource lists for each sietch (#273, part 2, with follow-ups #312 and #316): with `KYNES_FEED_SPLIT=1`, the service asks the feed for the ore, scrap and plants of the sietch a visitor looks at, and each sietch shows its own list; where the list cannot be had, the map's single list answers as before. This needs a feed that serves per-sietch lists (`pt`), which is not deployed yet, so with the setting off (the default) nothing changes, and with it on against a feed that does not serve `pt` the service falls back to the single list and asks again once in ten minutes. (2) In the Saved filters area, Enter in the "Name this filter" field saves the filter and Escape closes the field (#314); Escape stops the key there, so while the field has focus it no longer reaches the page's own Escape handlers. (2) changes one of the page's own files (`panels.js`; no other page file changed since 0.4.2): a visitor's browser loads it at its next reload, and a site that embeds the page from a pinned Kynes version needs to bump its pin to 0.4.3 to get it. (1) needs the restart. Rollback is the previous release: nothing stored changes (the sietch lists are kept in memory only, and the saved filters keep their format and key).

### Fixed

#### Map

- **Enter in the "Name this filter" field saves the filter, Escape closes it (#314).** After Save as…, only the Save button saved. Now Enter in the field does what Save does (the name trimmed to 30 letters, an empty name saves nothing; not while a letter is still being composed), and Escape closes the field as Cancel does, without saving, and puts the focus back on Save as…. Escape stops the key there: while the field has focus it no longer reaches the page's own Escape handlers. A page that pins the map's files (an embed) needs the new pin to get it.

#### Service

- **The resource lists for each sietch (`KYNES_FEED_SPLIT`, #273) wait only for a first load and ask the Console once (#312).** With the setting on, a sietch look no longer waits for a new attempt on every look while one of the Console's lists keeps failing and the other is held (the map's own entry already answered at once from what it held), the map's own look and a sietch's share one refresh of the places and fields, and the fallback line says `none` (no copy: not asked for yet, or pushed out and asked for less than 30 seconds ago) or `held` (the feed was found not to serve `pt`). Nothing changes with the setting off.
- **The plain resource list is refreshed after a sietch's places refresh (`KYNES_FEED_SPLIT`, #316).** With the setting on, a look at the map's own entry that joined a refresh of the Console's places and fields started for a sietch did not start the refresh of the plain feed list; with sietch looks arriving back to back the plain list (the fallback of a sietch) could go unrefreshed until its ten minute grace was over. It is now asked for once that refresh is done, when it is due. Nothing changes with the setting off.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and the first check against a live Console found none** (#20). The Console answered `null` (no layout) on 2026-12-28, so `KYNES_DD_LAYOUT` set to the current layout stays the working setting. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch: an operator can opt in with `KYNES_FEED_SPLIT=1` (off by default, #273) once the feed's own partition switches are on. The feed's resource lists are split too (#273, part 2) with `KYNES_FEED_SPLIT` on and a feed that serves `pt`; against a feed that does not, or with the setting off, they stay on the default sietch.
- **The resource lists for each sietch have not been run against a real feed that serves `pt`** (#320, from #273). `KYNES_FEED_SPLIT` stays off by default. With it on, the service asks the feed for the list of the sietch looked at (`/feed/v1/resources?map=&pt=`; at most four sietches are kept, each list at most 40,000 rows and 8 MiB); the tests use a fake feed, and no real feed answering with `pt` has been seen. A feed that does not serve `pt` is harmless: one ask in ten minutes, then the single list as before. The feed answers four resource requests at a time, so a sietch may fall back to the single list for 30 seconds on a 503; with more than four sietches looked at in turn, a list that was pushed out is fetched in full (at most 8 MiB) every 30 seconds.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout is also one value for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 311 | Resource lists for each sietch behind KYNES_FEED_SPLIT, with fallback (#273) |
| 313 | Resource lists per sietch: follow-ups from the read of PR 311 (#312) |
| 315 | Saved filters: Enter in the name field saves, Escape cancels (#314) |
| 317 | Resource lists per sietch: plain list refreshed after a places refresh; test items (#316) |
| 319 | Release 0.4.3: version, changelog section, Discord text, known issues (#318) |

## [0.4.2] - 2026-12-28

### Added

#### Map

- **Large caves are drawn larger (#124).** A cave of the game's large size class (the Cave size rows, from the places file's sizes, #288) is drawn with a larger picture than an ordinary cave at the same zoom (8 px more; a group of large caves is never wider than a Large spice field). Ordinary caves and caves with no size are unchanged, and the switches keep their names; the row's tooltip says "Large caves (the game's size class)". The page speaks of size only: what the class says about the loot is not known. A page file change (`cluster.js`, `render.js`, `filters.js`).
- **Also use on... for a saved filter (#302).** Next to Save as and Delete, the button lists the other maps; Copy saves the picked filter under the same name on each chosen map (a filter of that name there is replaced, the newest twelve are kept) and says where it went. Kept in the browser, nothing is sent.
- **Info buttons on the option rows (#303).** Each row under Map display, and the default-for-this-map row, has an **i** button that opens the row's explanation under it (the tooltip's words; it is also reachable by touch (not tried on a real phone or with a screen reader)). The button never flips the switch and the note stays open while the panel refreshes.

### Changed

#### Operators

- **Upgrading from 0.4.1.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. Four things change. (1) **The Saved filters area was empty in every release since 0.1.0 and now works** (#304): its list, Save as, Delete and default switch were never drawn, so no visitor could save or pick a filter. They are drawn now, and a new **Also use on...** copies a saved filter to the other maps (#302); filters stay in the visitor's browser and nothing is sent. (2) Caves of the game's large size class are drawn larger than other caves (#124), and each option row under Map display has an **i** button that shows its explanation, which is also reachable by touch (not tried on a real phone or with a screen reader) (#303). (3) The service's log line for the feed's snapshot expiry says much more, a snapshot that throws is logged instead of skipped in silence, and a tick that finds itself late skips the expiry once (#306): diagnostics for a feed that was seen to drop its fields and ships every few minutes. The cause is not known yet, and what a visitor sees does not change. (4) The project's Semgrep job also refuses an empty or partial scan (#298); that does not touch a running site. (1) and (2) change the page's own files (`panels.js`, `filters.js`, `cluster.js`, `render.js`, `map.css`): a visitor's browser loads them at its next reload, and a site that embeds the page from a pinned Kynes version needs to bump its pin to 0.4.2 to get them. (3) needs the restart. Rollback is the previous release: nothing stored changes (filters copied with Also use on... stay in the visitor's browser, and the older page does not read them differently).

#### Service

- **The feed snapshot expiry says why, and a late tick skips it once (#306).** `map.feed.snapshot_expired` now also carries the age of the last accepted snapshot and of the last bytes, the count of feed messages that threw and of snapshots refused, and the longest event-loop delay; a message that throws is counted and logged (`map.feed.snapshot_threw`, error name only, at most once a minute) instead of skipped in silence; a tick that finds itself late (over two push intervals) skips the expiry once and logs `map.feed.late_tick`, the next tick decides (the skip is bounded: a service whose every tick is late still expires, one tick later). Diagnostics only: what a visitor sees does not change, except that a stalled loop no longer withdraws the feed's marks in the one tick that follows the stall. No setting, no stored-format change.

### Fixed

#### Map

- **The Saved filters area was empty (#304).** Its list, Save as, Delete and default switch were drawn only after a filter had been picked, which could not happen, so no filter could be saved or picked, in every release since 0.1.0. The area is now drawn when a map opens.

#### Release and checks

- **The Semgrep job no longer passes an empty or partial scan, keeps no checkout token and sends no metrics (#298, after #292).** `--error` exits 0 for a scan that used no rules, scanned no files or could not read some of them. The scan now also writes its JSON result (`--time` lists the rules loaded) and a guard step (`scripts/semgrep-scan-guard.py`) fails the job unless rules were loaded, files were scanned, there is no finding and the only errors are Semgrep's known syntax warnings for the shell inside `.yml` and `.yaml` workflow files. The checkout step sets `persist-credentials: false`, and the scan runs with `--metrics=off`. The test now also refuses a later `if:`, `continue-on-error`, `--exclude`, `--include`, `--dryrun`, `--baseline-commit`, `--no-error`, `|| true` or another rule set. The rule sets are still fetched at run time and unpinned, the same as the organisation's shared scan: an accepted risk, written in the workflow.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **The feed's live fields and ships are withdrawn now and then for a minute or more, and the cause is not known** (#310, diagnostics in #306). A live deployment logged the expiry (`map.feed.snapshot_expired`) 33 times in 12 hours with one disconnect. This release adds to that log line what is needed to tell a feed that sends only heartbeats, a stalled event loop and a frame the service cannot read apart, and a tick that finds itself late skips the expiry once; it does not remove a cause, because none is found yet ("What the service logs about the feed's snapshots" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and the first check against a live Console found none** (#20). The Console answered `null` (no layout) on 2026-12-28, so `KYNES_DD_LAYOUT` set to the current layout stays the working setting. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch: an operator can opt in with `KYNES_FEED_SPLIT=1` (off by default, #273) once the feed's own partition switches are on. The feed's resource lists are not split yet, so they stay on the default sietch either way.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout is also one value for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 301 | Large caves are drawn larger: the game's large size class (#124) |
| 300 | CI: the Semgrep job fails an empty or partial scan, keeps no token, sends no metrics (#298) |
| 305 | Saved filters: drawn on open, Also use on other maps, info buttons on option rows (#302, #303, #304) |
| 307 | Feed expiry: say why, count thrown frames, one late tick skips the expiry (#306) |
| 308 | Release 0.4.2: version, changelog section, Discord text, known issues (#309) |

## [0.4.1] - 2026-12-28

### Changed

#### Operators

- **Upgrading from 0.4.0.** One restart of the map service. There is no schema, stored-format or key change and no setting is required. Three things change, all for the better. (1) If your fixed-places file was made with a size file (`--sizes`), its cave sizes now reach the page: before, the places file's cave rows were dropped as duplicates of the Console's, with their sizes, so no cave showed a size and the "Cave size" switches never appeared; now the size is copied onto the Console's nearest cave of the same kind (#288). Without sizes in the places file nothing changes. (2) One unreadable value in the Console's polled storms (a Console bug could send one) is now skipped alone instead of failing the whole poll (#275). (3) A correction to the 0.4.0 notes, which said fixed shipwrecks are called Wreck sites in the left panel: the row still read Shipwreck, and now says Wreck sites (#297), so what the 0.4.0 notes said is true from this release; the filter list also stops showing a sideways scrollbar and the dark looks draw dark scrollbars (#293). These change the page's own files (`kinds.js`, `map.css`): a visitor's browser loads them at its next reload, and a site that embeds the page from a pinned Kynes version needs to bump its pin to 0.4.1 to get them. The two Semgrep changes (the image, and the job now really scanning, #292) are to the project's own checks and do not touch a running site. The Console may report no Deep Desert layout (the first check against a live Console got none): keep `KYNES_DD_LAYOUT` set to the current layout, as before. Rollback is the previous release: nothing stored changes.

#### Release and checks

- **The Semgrep image is 1.190.0 (#287).** The pinned image goes from 1.189.0 to 1.190.0 (released 2026-12-17, more than the 7 days the release steps ask for), pinned by the digest of its multi-arch index. No workflow logic, rule or setting changes.

### Fixed

#### Release and checks

- **The `semgrep/ci` job now scans, and fails when it cannot (#292).** It ran `semgrep ci`, which needs an app token this repository does not have: the log said so, nothing was scanned and the job passed. It runs `semgrep scan` with the rule sets of the organisation's shared scan (`p/default`, `p/secrets`) and `--error`, so a finding of ERROR or WARNING severity fails it, and a scan that cannot run (a rule set that cannot be loaded) fails by itself. No secret is needed. `--strict` is not used because it also fails on Semgrep's own syntax warnings for the shell inside the workflow files, which are not findings. A test pins the command.

#### Map

- **Fixed shipwrecks are now called Wreck sites in the left panel, as the 0.4.0 notes said (#297, #13).** The 0.4.0 notes said so, but the row of Points of interest still read "Shipwreck" (the place's own title); "Wreck sites" showed only on the second line of a search result and in the overview counts. The row now says Wreck sites; its key, its picture and a saved filter are unchanged, and the place keeps the game's own title, Shipwreck, on its card and in the search.

- **The filter list no longer shows a sideways scrollbar, and the dark looks draw dark scrollbars (#293).** The list is a vertical scroller with `overflow: auto`, and a 1 px rounding overflow grew a horizontal bar along its bottom edge. It now scrolls only up and down. Each look also tells the browser its brightness (`color-scheme`: light for Survey light and Thumper light, dark for Survey dark and Thumper dark), so scrollbars and unstyled controls match the look instead of drawing the browser's light default. Not checked in a browser that draws classic (non-overlay) scrollbars other than the in-app one it was seen in.

- **The cave size of the places file now reaches the page (#288, #124).** The Console serves the caves itself, and the places file's cave rows were dropped as duplicates of them, with their `caveSize`, so no cave showed a size and the "Cave size" switches never appeared. Before a duplicate is dropped, its size is now copied onto the nearest Console cave of the same kind within 90 map units: that one field, never another, never over a size the Console's row has. Nothing changes without sizes in the places file. Not checked on a running page yet.

#### Service

- **One unreadable value in the Console's polled storms no longer fails the whole poll (#275).** The polled objects (storms and the Coriolis storm) are now read under the same guard as the stream's snapshot and the feed's: a source or an entry whose value cannot be read is skipped alone, and the rest of the answer is used. Before, one such value (only a Console bug could send it) counted the poll as failed and, after the allowed misses, dropped every polled storm on every sietch. A storm already held whose entry or source turns unreadable keeps its place for the same three polls a source that is not ready keeps, then goes. One log line a minute at most, `map.polled.object_unreadable` (the number skipped and the error's name; never the entry's text). Nothing to set.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name. A fixed-places file made with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) now takes effect: before a duplicate of a Console cave is dropped, its size is copied onto the Console's nearest cave of the same kind (#288). Until the places file carries sizes no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout`, and the first check against a live Console found none** (#20). The Console answered `null` (no layout) on 2026-12-28, so `KYNES_DD_LAYOUT` set to the current layout stays the working setting. The layout is read once a minute; until the Console answers (or while it says it does not know) and `KYNES_DD_LAYOUT` is unset, the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch: an operator can opt in with `KYNES_FEED_SPLIT=1` (off by default, #273) once the feed's own partition switches are on. The feed's resource lists are not split yet, so they stay on the default sietch either way.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout is also one value for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 289 | Cave size: copy the places file's size onto the Console's cave (#288) |
| 290 | ci: Semgrep image 1.189.0 to 1.190.0, pinned by the index digest (#287) |
| 291 | Polled objects: one unreadable source or entry no longer fails the whole poll (#275) |
| 296 | CI: the semgrep/ci job scans, and fails when it cannot (#292) |
| 299 | Wreck sites row label; the filter list never scrolls sideways; each look sets color-scheme (#297, #293) |
| 295 | Release 0.4.1: version, changelog section, Discord text, known issues (#294) |

## [0.4.0] - 2026-12-28

### Added

#### Operators

- **The Deep Desert layout is read from the Console (#20).** The service reads `coriolisLayout` (a whole number 0 to 11; `null` or anything else is unknown) from the Console's `/api/map/markers` once a minute, with the key it already uses (no new credential; only that field is read, with a size cap and If-None-Match), so nobody has to change `KYNES_DD_LAYOUT` after each Coriolis storm. While the layout is unknown the page shows nothing layout-specific, as before. If a read fails the last layout is kept for 15 minutes and then dropped. A change is logged as `map.dd_layout_changed` (the layout number only). `KYNES_DD_LAYOUT` stays as a manual override: when it is set, the Console is not asked. **Not checked against the live Console** (the field is read as the docs describe it). A page opened before a storm keeps the old picture until it is reloaded. Upgrade: nothing to set; an operator who set `KYNES_DD_LAYOUT` keeps that number until they unset it.

- **`KYNES_FEED_SPLIT`: opt in to the feed's partition tags, stream first (#273, part 1).** With `KYNES_FEED_SPLIT=1` the feed reader opens the feed's stream as `/feed/v1/stream?split=partition`, so the feed tags each object with its sietch and each sietch shows its own worms, storms, fields and ships. Off by default: with it unset the request and the page are exactly what they were. Switch the feed's own partition switches on first and this one last; against a feed that was not switched on it is harmless (the stream is the plain one and its objects stay on the default sietch). The feed's resource lists are not split yet, so the known limit below still holds for them.

- **`KYNES_EXTRA_CSS_FILE`: one extra style sheet for an embedding site (#137).** The path is checked at start because the file is served to everyone: the name must end in `.css`, it must be a regular file of at most 64 KiB (judged before it is read, and read with that bound), and it must not be the same file as any other `KYNES_*_FILE` setting (key, token, certificate), by real path. The setting names a local file (UTF-8 text, at most 64 KiB, read at start). The service serves it at `/extra.css` (under the base path if one is set) and the page loads it right after `map.css`; the content security policy is not loosened (`style-src 'self'`). Unset, the page, its routes and the policy are exactly what they were. A missing, oversized or non-text file stops the service at start. Embedding: a new setting and a new route `/extra.css`.

#### Map

- **The treatment of the map picture can be set from a style sheet (#137).** The steps drawn over each map's picture for the four looks are read from the page's CSS variables `--map-treat-<paint>-<step>-fill` and `-op`, with today's steps defined in `map.css` as the defaults (one block near the top; a test keeps it equal to the code's own table); invalid or unset values change nothing. An embedding site can make the picture neutral dark with its own style sheet. Embedding: new inputs, described in `docs/embedding.md`.

- **The header shows the running version (#106).** A small chip at the end of the bar says `v<version>` (plain text, not a link, because the page can be embedded). The number is the build's own and is also reported as `version` by `/api/map/status` and `/api/map/config`. It shows in all four looks and on a phone. Embedding: a new part `#ver` (see `docs/embedding.md`).

- **The page says when the feed's live fields and ships are paused (#240).** When the feed stays connected but no snapshot has been accepted for 60 seconds (#226), the fields and ships are withdrawn as before, and now the page snapshot carries the additive boolean `feedStale: true` (absent otherwise, and from an older server) and the Live layers group says: "Live fields and ships are paused: waiting for fresh data from the feed." The line goes with the next accepted snapshot. A page from before this change ignores the key.

- **A storm shows which way it is heading (#133).** A small arrow on the storm's marker points the way the game reports the storm is heading (its yaw), on the Deep Desert, the Hagga Basin and the Polar Sink (the blizzard), and on a Coriolis storm. It is a light line with a dark outline so it reads in both themes and on every skin, the same size at every zoom, drawn above the cloud and the marks, and it is not a pointer target: hover and click still pick the storm. A storm whose heading is not reported has no arrow. This takes over the job of the compass card, which was removed in 0.3.x.

- **Cave size switches (#124).** When the places file gives caves a size (`caveSize`: `small`, `medium` or `large`), the Points of interest group lists one "Cave size" switch for each size that exists, as options like Inactive fields: a cave stays in its Caves row and a cave with no size is always shown. The size is the game's exploration marker size class matched to the place by name, not a statement about loot, and the page never says "loot". Nothing changes until a places file carries sizes. For operators: `scripts/places-from-export.js` takes an optional `--sizes FILE` (`{ "sizes": { "<place id>": "small" | "medium" | "large" } }`) and sets `caveSize` on the caves it names; the Deep Desert has no size data. Upgrade: nothing to set.

### Changed

#### Operators

- **Upgrading from 0.3.8 (read before you update).** One restart of the map service. There is no schema, stored-format or key change and no setting is required. Four behaviours change. (1) A same-host proxy or tunnel that names its visitor in `KYNES_CLIENT_IP_HEADER` (with `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`) is now limited per visitor by `KYNES_STATIC_RATE` (600 a minute) instead of being exempt; a health check from the same machine that sends no header stays exempt (#8). If that header holds only the previous hop (`127.0.0.1`), all visitors share one budget: make it carry the visitor's address or raise `KYNES_STATIC_RATE`. (2) The Hagga Basin's storms are drawn about a quarter narrower, and the Polar Sink's storms have their own shapes; the Deep Desert is unchanged (#113, #115). (3) A sign-in that presents a live session is no longer refused when the session store is full (#255); a visitor who presents nothing is still refused. (4) The service makes one more read of the Console, once a minute: `/api/map/markers`, with the key it already uses, for the one field `coriolisLayout` (#20). A Console that does not answer leaves the layout as it was for 15 minutes and then unknown; when `KYNES_DD_LAYOUT` is set it is used and the Console is not asked. New optional settings: `KYNES_FEED_SPLIT` (off by default: with it unset the feed request is what it was; switch the feed's own partition switches on first and this one last) and `KYNES_EXTRA_CSS_FILE` (unset by default; the service stops at start, with a message that names the setting and never the path, when the name does not end in `.css`, the file is not a regular file, is larger than 64 KiB, is the same file as any other `KYNES_*_FILE` setting, cannot be read, or is not valid UTF-8 text). New optional input of `scripts/places-from-export.js`: `--sizes FILE`. The page snapshot gains one additive key, `feedStale` (present only when true), and the answers of `/api/map/status` and `/api/map/config` gain `version`; an older page ignores them. Rollback is the previous release: nothing stored changes, and it ignores the new settings. If you unset `KYNES_DD_LAYOUT` after upgrading, set it again before rolling back: 0.3.8 does not read the layout from the Console.

#### Map

- **Two pairs of kinds that share one picture are told apart by a ring (#24).** The pentashield key and the secret door draw the same game picture, and so do the exploration objective and the Trial of Aql. The secret door and the Trial of Aql now wear a second thin ring inside the first, in both looks. The hover card and the filter row still name each kind. No new picture was needed.

- **In Thumper each kind of place has its own ring (#15).** The radar look draws every mark in one phosphor colour, so a cave, a sietch, a testing station and a wreck could be mistaken for one another at overview zoom. Each now has a ring signature (cave none, sietch two rings, testing station one ring, buried station a dotted ring, wreck site a dashed ring), a shape cue that survives colour blindness; an enemy base keeps its amber ring. Survey is unchanged.

- **The overview is calmer with every kind on (#29).** The ring on a danger glyph is lighter (7 to 5 px), so is the ring round a live spice field (2.4 to 1.8 px), and a folded +N marker wears two thin outlines behind its picture, so it reads as a stack of places rather than one ordinary marker. Not changed: six markers a cell (the cap stays; a decision, not a bug), and the size letters of the issue no longer exist.

- **A fixed shipwreck no longer looks like a fallen ship (#13).** The game has two kinds of ship: wrecks that stay, and ships that fall for a while. The fixed ones are now called **Wreck sites** in the left panel and wear a dashed ring round the shipwreck picture, in both themes; the live row still says **Fallen ship** and keeps its glyph and state ring. Searching for "shipwreck", "wreck" or "ship" still finds them. The remaining-time hint for a fallen ship still waits for data the feed does not send. Scrap wreckage nodes are not part of this and are unchanged.

#### Embedding

- **Embedding contract:** this minor release adds to the list in `docs/embedding.md`; nothing listed is removed, renamed or changed in meaning. Added: the route `GET /extra.css` and the setting `KYNES_EXTRA_CSS_FILE` (#137); the style-sheet inputs `--map-treat-<paint>-<step>-fill` and `-op` for the treatment of the map picture (#137); and the part `#ver`, the version chip in the bar (#106). The snapshot's new key `feedStale` and the new `version` in the config and status answers are additive.

#### Release and checks

- **The image pin test sees every way an image can be named, and the Semgrep job is pinned to a runner image (#252).** The test now reads `image:`, the short and flow forms of `container:`, `uses: docker://` and `docker run`/`pull`/`create` in a script (an image built by the job itself from the Dockerfile is the one exception) and says in a comment what it does not cover; a test of the reader itself keeps it from passing by finding nothing. The Semgrep workflow runs on `ubuntu-24.04` like the other workflows (its job name is unchanged; note that no status check is enforced on `main` yet, so the name is not a required status today). The release steps in `docs/RELEASING.md` ask for a look at the Semgrep image version at each release.

#### Docs

- **A design note for the left navigation (#59, steps 1 and 2).** `docs/design-navigation.md` compares the reference map's navigation with the Atlas panel (six real gaps), reviews the panel as rendered on desktop, tablet and phone in both looks, and proposes an order for 0.5.0. Nothing is built; nothing changes in this release.

### Fixed

#### Map

- **Storm zone sizes are the recorded ones on every map (#113, #115).** The Hagga Basin's storms were drawn about a third too wide: the across factor was taken as 0.81 of the Deep Desert's, and the maintainers' recordings of the game's own storm zones give 0.60 (the along factor, 0.67, was right). They are corrected. The Polar Sink no longer borrows the Hagga Basin's sizes: it has its own recorded shapes (not a scaled copy of the Deep Desert's). The Deep Desert is unchanged. All three maps are now calibrated: the storm card's Size line and the extent note say "calibrated sizes" on each, and the estimate flag is gone. The cloud's drift is still scaled for 50 m/s on every map; a storm's speed, life and the gaps between storms are not shipped.

- **A search term no longer follows you to another map (#9).** Typed on one map, the term hid every mark that did not match; on the next map the chart looked empty and nothing said why. Switching to another map now clears the search box and the term (and the `q` of the page link). A link that opens with a search keeps it, and switching sietch on the same map keeps it too.

#### Sign-in

- **A sign-in that presents a live session is no longer refused because the session store is full (#255).** The full-store check ran before Steam was asked and did not count the presented session, so the allowance for it in the code could never apply. It now does: the presented session's place is the new one's place. A visitor who presents nothing is still refused when the store is full and nobody is pushed out. The accepted limits of the per-visitor Steam budget are now written in `docs/deploy.md`.

#### Service

- **The Deep Desert layout going unknown is logged, and the docs name the remedy (#283).** When the 15 minutes' grace after failed reads to the Console run out, the service logs one `map.dd_layout_expired` line with the layout number it had (a good answer re-arms it); until now only the change of layout and a run of failed reads were logged. `docs/map.md` says that a Console that has just restarted may report no layout until the Deep Desert server next starts, that a `null` answer makes the layout unknown at once (no grace), and that `KYNES_DD_LAYOUT` covers the gap; the repeated clause in the `KYNES_DD_LAYOUT` row is gone.

- **A proxy on the same machine is limited per visitor by the static budget (#8).** A connection from loopback or from the machine's own address stays exempt from `KYNES_STATIC_RATE` only when the request carries no trusted client-address header value. A same-host proxy or tunnel names its visitor in `KYNES_CLIENT_IP_HEADER` (with `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`), so it is now limited under that address; a health check from the same machine sends none and stays exempt. The header can only remove the exemption, never grant one. Operators who run a same-host proxy and relied on the old exemption should check their budget (default 600 a minute per visitor). **Take care with a chain** (a tunnel into a local web server that sets the header from its own peer): the header then holds the previous hop, `127.0.0.1`, and all visitors share ONE budget of 600 a minute (about six page loads a minute each); make the header carry the real visitor's address, or raise `KYNES_STATIC_RATE`. A proxy on another host is unchanged. Only the static budget has this exemption; the API and sign-in limits are untouched.

- **A rejected object no longer takes one of the 8 sietch places (#247).** With more than 8 sietches on one map in one message, the 8 held are picked from the objects that are kept; before, one junk object (a wrong kind, a bad place or state) on a low sietch id took a place and pushed a real sietch out. The stream's pre-pass now reads each entry under the same guard as the feed's: an entry or source whose reading throws is skipped alone (the rest of the snapshot is used) and one `map.stream.object_unreadable` line a minute carries the count and the error's name, never the entry's text. No visible change with 8 sietches or fewer. No setting changes.

- **The age of the feed's last snapshot no longer follows the wall clock (#241).** The 60-second rule that withdraws the feed's marks now measures the age with a monotonic clock, so a step of the server's time (a correction, a machine waking up) can no longer withdraw the marks early or keep them longer. The wall clock still stamps the data. The rule, its 60 seconds and its log line are unchanged; nothing to set.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Cave size shows only when the places file carries sizes** (#124). The size is the game's exploration marker size class matched to the place by name; until the fixed-places file is made again with a size file (`--sizes`, see "Fixed places from the game's files" in `docs/map.md`) no "Cave size" switch shows, and a cave with no size is always shown. The Deep Desert has no size data.
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout comes from the Console's `coriolisLayout` and has not been checked against the live Console** (#20). It is read once a minute; until the Console answers (or while it says it does not know) the layout-specific places and picture are none. A page opened before a Coriolis storm keeps the old picture until it is reloaded.
- **After the Console itself restarts, it may report no Deep Desert layout until that map's server next starts** (#283). An answer of `null` makes the layout unknown at once (the 15 minutes of grace are for failed reads only), so the page shows no layout-specific places meanwhile; setting `KYNES_DD_LAYOUT` to the current layout covers the gap.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch: an operator can opt in with `KYNES_FEED_SPLIT=1` (off by default, #273) once the feed's own partition switches are on. The feed's resource lists are not split yet, so they stay on the default sietch either way.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout is also one value for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **One unreadable source or entry in the Console's polled objects makes the whole poll fail** (#275). The polled storms (and the Coriolis storm) are read without the per-entry guard the stream and the feed have; a value that cannot be converted (a Console bug) counts the poll as failed and, after the allowed misses, drops the polled storms for every sietch. Not reachable by a visitor; low.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids.
- **Storm zone sizes are the game's own recorded values, not our own measurements** (#110). Each map has its own table (the Hagga Basin and the Polar Sink are not scaled copies of the Deep Desert), taken from the maintainers' recordings of the game's own storm zones; none has been cross-checked by Kynes against crossing times in the game's logs (#110 stays open for that). Not shown, because they are not sizes: a storm's speed, life and the gaps between storms. The cloud's drift is scaled for 50 m/s on every map; the Polar Sink's storm moves slower, so its drift looks faster than the storm moves.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 258 | Sign-in: a presented live session counts for nothing against a full session store (#255) |
| 259 | Sietch places: a rejected object takes none, and a stream entry that cannot be read is skipped alone (#247) |
| 260 | Feed snapshot age: measured with a monotonic clock (#241) |
| 261 | Image pins: every form is checked, the Semgrep job runs on a pinned runner image (#252) |
| 262 | Storms: a heading arrow on the marker, from the reported heading (#133) |
| 263 | Search: switching to another map clears the term (#9) |
| 264 | Wreck sites: a fixed shipwreck has its own name and a dashed ring (#13) |
| 265 | Thumper: each point-of-interest group has its own ring signature (#15) |
| 266 | Shared pictures: the secret door and the Trial of Aql wear a second ring (#24) |
| 267 | Overview: lighter danger and spice rings, a stack cue on the folded marker (#29) |
| 268 | Static budget: loopback is exempt only without a trusted client-address header (#8) |
| 269 | Page: say when the feed's live fields and ships are paused (#240) |
| 270 | Header: the running version as a chip (#106) |
| 271 | Optional extra stylesheet for an embedding site: KYNES_EXTRA_CSS_FILE (#137, part 1) |
| 272 | The map picture's treatment is read from CSS variables (#137, part 2) |
| 274 | Feed: opt in to the stream split by sietch with KYNES_FEED_SPLIT, default off (#273, part 1) |
| 276 | Storm zones: one recorded table per map; Hagga across factor corrected, Polar Sink has its own sizes (#113, #115) |
| 277 | Read the live Deep Desert layout from the Console; KYNES_DD_LAYOUT stays as an override (#20) |
| 281 | Cave size from an optional sidecar, and Cave size switches (#124) |
| 282 | Docs: design note for the left navigation (#59 steps 1 and 2) |
| 286 | Layout source: log the expiry of the grace, name the remedy, fix the doubled clause (#283) |
| 285 | Release 0.4.0: version, changelog section, Discord text, known issues (#284) |

## [0.3.8] - 2026-12-28

### Added

#### Map

- **A bloom's card has a "Time left" row when the feed sends the bloom's end (#180, PR 239).** Whole minutes, rounded down ("under 1 min" below a minute); no row for a bloom without an end, a past end or flour. The feed sends no bloom end today, so nothing changes on the map until it does.

#### Operators

- **Each live dynamic can be switched off: `KYNES_DYNAMIC_WORMS`, `KYNES_DYNAMIC_STORMS`, `KYNES_DYNAMIC_SHIPS`, `KYNES_DYNAMIC_FIELDS` (#208, PR 250).** All are `1` by default, so nothing changes unless a setting is set to `0`. A dynamic that is switched off is neither drawn, nor counted, nor listed in Prescience (a storm also loses its next-storm rows); its row in the Live layers panel says "switched off here". `/api/map/config` carries a new `dynamics` list (additive). The setting hides the dynamic on this page; it is a display control, not a privacy control. A value other than `1`/`0`, `true`/`false`, `yes`/`no` or blank (blank means on) stops the service at start. A restart of the map service is enough; the feed is untouched. See "Switching live dynamics off" in `docs/map.md`.

### Changed

#### Operators

- **Upgrading from 0.3.7 (read before you update).** One restart of the map service. There is no schema, stored-format or key change and no setting is required, but two behaviours change. (1) With sign-in on behind a proxy or tunnel and no `KYNES_CLIENT_IP_HEADER`, all visitors now count as one and share five Steam calls a minute (before: all 60), so a few failed returns block every sign-in; the service logs a warning at start, and setting the header (with `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`) gives each visitor their own share. (2) `KYNES_MAX_OBJECTS` (5000, unchanged) was one limit for each message across all maps; it is now a limit for each sietch of each map. The Console's stream names the sietch of each object, so there each sietch has its own 5,000. The feed stream this service opens is the unsplit one, so the feed's objects carry no sietch and count as one group of 5,000 for each map: the feed's limit goes from 5,000 for all maps together to 5,000 for each map, and the split per sietch reaches the feed's objects only once the feed sends sietch tags (see Known issues, #213). Memory can grow to the limit times the sietches (8 at most) of each map. New optional settings: the four `KYNES_DYNAMIC_*` switches (default on). No order of update with the feed is needed for this release: this service reads the feed as it did; the feed's own update order is in the feed's notes. Rollback is the previous release; the limit then goes back to one limit for each message across all maps.

#### Map

- **Hazards and other fixed places look the same on every sietch (#232, PR 235).** The groups on the chart were cut on one grid whose width grew with the number of resource rows, so a sietch with 24,000 resource rows merged its Drumsand, Quicksand and Radiation into fewer markers than a sietch with 1,900, although the hazards are the same fixed places on both. The fixed places (dangers, landmarks, spice fields and the rest that is not a resource) now sit on a grid of their own; the resources keep theirs and get what is left of the 350-marker budget. See "Groups on the chart" in `docs/map.md`.
- **The Polar Sink's storm is a blizzard (#234, PR 243).** The marker (and its filter row and Prescience icon) is snow-white and ice-blue in every look, and the row says "Blizzard" and "The next blizzard on this map". The Deep Desert and the Hagga Basin are unchanged. A link to a sietch of the Polar Sink gets the same words and look as the map itself.

#### Service

- **The object limit is each sietch's own (#233, PR 236).** `KYNES_MAX_OBJECTS` (5000 by default) was one limit for each message across all maps (the stream's and the feed's each), so with two or more sietches or maps their objects shared it and a crowded one could hide another's. Each sietch (each running copy of a map) now has the limit to itself, and the limits are not added into one: a crowded sietch is cut at the limit, another keeps all of its objects. Objects that carry no sietch count as one group. The Console's stream names the sietch of each object, so there each sietch has the limit to itself. The feed stream this service opens is the unsplit one, so the feed's objects carry none: they count as one group of 5,000 for each map (before: 5,000 for all maps together), and the split per sietch reaches them only once the feed sends sietch tags (#213). Memory can now grow to the limit times the sietches (8 at most) of each map: a message that names more than 8 sietches of one map is held for the 8 lowest ids it names, in any order, so a message is bounded by the limit times 9 times the number of maps; the stream and the feed each hold their own 8. Copies of one id count once. A view that knows no sietch yet is sent at most the limit of the feed's objects and the limit of everything else, in arrival order.
- **A feed that sends only refused snapshots no longer keeps its marks for ever (#226, #227, PR 237).** After 60 seconds without an accepted snapshot the feed's fields and ships are withdrawn and logged once as `map.feed.snapshot_expired`; the next accepted snapshot brings them back. The link stays connected, and breaches and roaming worms are not touched. The 60 seconds is fixed (it is not a setting): a healthy feed repeats an unchanged snapshot every 10 seconds in live mode and every 2 seconds in memory mode. `map.feed.object_unreadable` now carries the name of the error that skipped an object (never its message).

#### Sign-in

- **One visitor can no longer spend the whole Steam allowance (#190, PR 249).** The service may make 60 calls a minute to Steam for all visitors together, and one visitor (one address, or one IPv6 /64) could spend all of them with a few addresses' worth of attempts. One visitor may now spend five of the 60 a minute, and one IPv6 /48 (a site routed many /64s) fifteen; the rest of its attempts are refused as `rate-limited`, and other visitors still sign in. A normal sign-in uses one call. Without `KYNES_CLIENT_IP_HEADER`, everyone behind a proxy or tunnel counts as one visitor and shares five calls a minute: the service now logs one warning at start (`map.signin_no_client_ip_header`, no address in it) when sign-in is on and the header is not set, and `docs/deploy.md` says so. Four IPv6 /48s or twelve IPv4 addresses can still use up the 60 calls (#255).
- **A fresh sign-in ends the session the browser presented (#190, PR 249).** The old session is replaced in the same step in which the new one is made, so it does not push out another session of the account, and a refused or failed sign-in leaves it alone. The docs now say that the session store needs one running instance and that sessions are timed by the wall clock.

#### Release and checks

- **The release workflow's candidate gate is stricter (#145, PR 245).** A final release looks its candidate up in the list of every release, so a missing candidate, a failed lookup and a draft candidate each get their own message; the gate runs before the draft release of the final is created, so a stopped run leaves no draft behind; the tag check reads the tag's commit into a variable first, and a failed lookup or an empty verified commit stops the step. No change for a release that passes every check.
- **The release check of the embedding list reads each class where it lives (#150, PR 246).** `docs/embedding.md` marks each listed class as (markup), (script) or (markup, script); a class that the script sets is no longer looked for in the markup, and a class dropped while its rule stays is found. A new test runs the release check on a scratch repository whose page lost an item. No listed name changed.
- **Two GitHub Actions are bumped, still pinned by commit (PR 254).** `actions/setup-node` goes from v7.1.0 to v7.2.0 (CI and the release workflow) and `actions/create-github-app-token` from v3.4.0 to v3.5.0 (the release workflow's notification step). Each stays pinned to its full commit id. No change to what a release does.
- **The two container images are pinned by digest (#194, PR 251).** The runtime base image (`node:22.24.0-slim`, which is what `22-slim` pointed at) and the Semgrep job container (version 1.189.0, which had no tag) are named by tag and sha256 digest, so a moved tag cannot change what is built or scanned. Dependabot's docker ecosystem now proposes new digests for the Dockerfile; the Semgrep job image is bumped by hand. A test fails if a `FROM` or workflow `image:` loses its digest.

#### Docs

- **A design note for the player map (#179, PR 253).** `docs/design-player-map.md` records what the Steam sign-in does today, what is missing, the rules the missing parts must keep, the failure modes and the order of work. Nothing is built or switched on by it.

### Fixed

#### Phones and narrow windows

- **The sietch list on a phone opens above the first-visit card and stays open on a tap (#230, PR 231).** The list lay under the first-visit card and the Map style panel, and a tap on the second sietch landed on the card. The top bar is now above them while the list is open, and the list no longer closes on a focus loss with no new target (what a browser that gives a tapped button no focus reports as a tap starts). Looked at in a narrow window of a desktop browser; not tried on a real phone.
- **The first-visit card no longer covers the zoom card on a small phone (#201, PR 238).** At 320 px wide with 150 percent text the card, lying under a two-line Alerts strip, covered the zoom card until "Got it" or a tap on the map. The column of notes now stops above the zoom card and the card scrolls inside its box when it is squeezed.
- **The side panels keep clear of a phone's notch held wide (#204, PR 242).** The top bar, the Alerts strip, the first-visit card, the Map style panel, the dock and the open sheets keep the left and right safe-area insets, as the status bar and the zoom card already did. A large phone held wide over 900 px (the wide layout) is not covered: see the known issues.

#### Sign-in

- **The sign-in link works inside a frame (#143, PR 244).** With `KYNES_FRAME_SELF=1` the sign-in link navigated the frame itself to Steam, which refuses to be shown in a frame, so a visitor could not sign in there. The link now opens in the top-level window (`target="_top"`) and the visitor comes back to the map at its own address; the embedding page's own state and its `#` view are not kept, and a frame sandboxed without `allow-top-navigation-by-user-activation` blocks the click silently. Outside a frame nothing changes.

### Removed

- **Dead replay code (#156, PR 248).** The page has had no replay bar or position readout since the bottom bar change; the code of them is gone (the replay state and methods of the store, the scrub branches and listener of the page's scripts, the old readout text function, and a class on the zoom-fit button that no rule styled). The recorded history still draws the trails of worms and storms and times a breach. No change on screen; nothing listed in `docs/embedding.md` changed.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **When the feed's marks are withdrawn after 60 seconds without an accepted snapshot, the page cannot tell that from a map that has none** (#240). The service logs `map.feed.snapshot_expired` once; the snapshot carries no reason, so the page shows no sign that the feed is stale. The 60 seconds is fixed, and it is measured with the server's clock, so a step of that clock (a correction, a machine waking up) can withdraw the marks for one tick or keep them a little longer (#241).
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout (`KYNES_DD_LAYOUT`) is also one setting for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **A bloom's card shows no time left until the feed sends the bloom's end** (#180). The row is there in the page; the feed sends no bloom end today, so no card shows it yet.
- **Each sietch has its own object limit, so memory can grow to the limit times the sietches of each map** (#233). The feed's objects carry no sietch (the feed stream is the unsplit one), so for the feed the limit is 5,000 for each map, not for each sietch, until the feed sends sietch tags (#213). A message that names more than 8 sietches of one map is held for the 8 lowest ids. Past 8 sietches a rejected object (wrong kind, bad position) on a low id can still take a slot, and the stream's first pass has no guard for an unreadable entry (#247).
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **A large phone with a notch held wide (over 900 px) uses the wide layout, whose side panels do not keep the side insets** (#204). The top bar, the first-visit card, the sheets and the dock of the phone layout do keep them; the Atlas, the right-hand panel, the Alerts strip and the tab of the Atlas lie at the window's edges there. A 932 by 430 window with a simulated notch was run once and not fixed. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **The Steam allowance per visitor can still be used up by a few addresses** (#255). One visitor (an address or an IPv6 /64) may spend five of the 60 calls a minute and an IPv6 /48 fifteen, so four /48 prefixes or twelve IPv4 addresses can still use all 60 and refuse everyone else's sign-in for that minute; a campus or carrier /48 shares its fifteen. Addresses such as Teredo or hex-mapped IPv4 collapse to one key. Without `KYNES_CLIENT_IP_HEADER` everyone behind a proxy is one visitor (the service warns at start).
- **Switching a live dynamic off hides it on the page; it does not stop the data** (#208). The service still receives the live data (the worms from the Console's stream and the feed, the storms from the Console's poll, the ships and fields from the feed) and sends it to the page, which drops what is switched off on arrival; it is a display control, not a privacy control.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.
- **The image pins are checked for `image:` lines only, and the Semgrep image is bumped by hand** (#252). A short-form `container:`, a flow mapping, `docker://` or a `docker run` in a script would not be seen by the pin test, and nothing reminds anyone to look at the Semgrep image version at each release.

### Pull requests in this release

| PR | What |
| --- | --- |
| 231 | The sietch list opens above the first-visit card and stays open on a tap (#230) |
| 235 | Hazards and other fixed places look the same on every sietch (#232) |
| 236 | The object limit is each sietch's own (#233) |
| 237 | A feed that sends only refused snapshots no longer keeps its marks for ever (#226, #227) |
| 238 | The first-visit card no longer covers the zoom card on a small phone (#201) |
| 239 | A bloom's card says how much time is left when the feed sends its end (#180) |
| 242 | The side panels keep clear of a phone's notch and rounded corners (#204) |
| 243 | Polar Sink: the storm marker, the Prescience row and the wording say blizzard (#234) |
| 244 | The sign-in link leaves a frame: it opens in the top-level window (#143) |
| 245 | Release workflow: the candidate check runs before any release exists, and the lookups cannot be cut short (#145) |
| 246 | Embedding contract check: classes are read in the file where they live, and check() has an end-to-end test (#150) |
| 248 | Remove the replay code that nothing calls any more (#156) |
| 249 | Sign-in: one visitor cannot spend the whole Steam allowance, and a fresh sign-in replaces the presented session (#190) |
| 250 | One switch per live dynamic (worms, storms, ships, fields), all on by default (#208) |
| 251 | Pin the two container images by digest and let Dependabot watch the Dockerfile (#194) |
| 253 | Design note for the player map (Steam sign-in), docs only; refs #179 |
| 254 | ci: bump the github-actions group with 2 updates |
| 257 | Release 0.3.8: version, changelog section, Discord text, known issues (#256) |

## [0.3.7] - 2026-12-26

### Fixed

#### Map

- **A link to a sietch that has just stopped no longer leaves an empty map (#217).** The list of sietches a page reads can be a few minutes old (a cache in front of the map, a tab left open), so a link such as `#map=HaggaBasin-38` can name a sietch that has stopped; the server refuses it and the page stayed on an empty map until it was reloaded. When the data request for a named sietch is refused, the page now reads the list again, says "That sietch is not running now. Showing <the default sietch>." and shows the map's default sietch; the page link then names the map only. A link to a sietch that runs, and choosing a sietch from the button, are unchanged. No request or route changes (the page asks the list once more, `/api/map/config`, which it already asks at start).

#### Service

- **One odd object no longer drops a whole feed snapshot, and a message without a list no longer clears the map (#210).** A `snap` object of a kind that has no state list (`roam` or `storm-spawn`, which the feed sends as their own events) made the service throw, so every field and ship in the same snapshot was lost; it is now skipped on its own. A `snap` message whose `objects` is missing, `null` or not a list was read as "the feed reports nothing" and removed every feed field and ship; it is now refused, logged as `map.feed.snapshot_refused` (at most once a minute, with a running count) and the last real snapshot's objects stay. An explicit empty list still clears them, as the reader's own empty snapshot (sent when its data is stale) relies on. One object whose values are of the wrong type (an object where a text or a number belongs) is read without being coerced and skipped alone. A wrong type in the map name, the id, the size or class, the coordinates, the state, the kind or the partition tag skips that object; a wrong type in the height (`z`), the eruption time, the remaining share or the fall progress keeps the object and leaves that value out (no height, no time, an unknown share, no fall progress). An object whose reading throws is logged as `map.feed.object_unreadable` (at most once a minute). No setting, request or route changes. Release order: a feed reader built before the fix of 2026-12-26 can send `null` in one case (it publishes an empty snapshot as `null` when every object had a bad partition); this version refuses that message instead of clearing, so until the reader is updated the last real marks stay for that case.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **A feed that stays connected but sends only refused snapshots keeps the old marks** (#226). A snapshot message without an object list is refused and the marks of the last real snapshot stay; the bytes still arrive, so the feed counts as connected. Until a real snapshot arrives or the feed disconnects, those marks stay on the map, however long that is. The current feed reader does not send such messages for a long time; a bound on the age of the marks is a later change.
- **A feed reader built before the fix of 2026-12-26 can send a snapshot with a null list in one case, which the map now refuses instead of clearing (release order).** A reader of that kind publishes an empty snapshot as `null` when every object had a bad partition; this version refuses that message and the last real marks stay until the reader is updated. Update the map to this version before, or with, such a reader.
- **The feed's values are read by their type, a little stricter than before** (#210). A snapshot object whose coordinates are null, true, an empty text or a list, or whose map name or size/class (c) is not a text, is now skipped (they used to read as 0 or 1, a word or a joined text), and a field's remaining share (f) that is null, true or empty reads as unknown instead of 0 or 1. The real feed reader never sends these.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout (`KYNES_DD_LAYOUT`) is also one setting for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 224 | A link to a sietch that has stopped shows the default sietch with a notice (#217) |
| 225 | Feed ingest: an odd object costs only itself, a message without a list is refused (#210) |
| 229 | Release 0.3.7: version, changelog section, Discord text, known issues (#228) |

## [0.3.6] - 2026-12-26

### Fixed

#### Map

- **The sietch button no longer crowds the map buttons (#218).** On a map that runs two or more sietches, the button took its width before the maps did, so at about 1,024 px the second map's label was cut ("The De...") and the third was clipped. The three map buttons now keep the width their labels need; a long sietch name is shortened with an ellipsis instead (the full name is in its list), and the strapline under the name is left out on a bar narrower than 75 em (1,200 px at the usual text size), on every map, also one with a single sietch, where it was what pushed the maps out. On a phone the sietch button keeps its own row under the maps and fills it (#222: the first version of this change capped it at 256 px there). No request or route changes.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **One bad object in a feed snapshot can drop the whole snapshot, and a snapshot without an object list clears the feed's marks** (#210). On a service that accepts a roaming worm, a storm spawn or a roam from the feed, one such object in a snapshot stops the service reading that snapshot (only fields and ships have a list of states), so the fields and ships in it are not shown until a snapshot without such an object comes; a snapshot with no object list is read as "nothing on the map" and removes every feed field and ship.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **A link to a sietch that has just stopped can leave an empty map** (#217). A direct link `#map=<Map>-<number>` to a sietch that stopped after the page (or a proxy in front of it) kept the list of sietches opens an empty map, with no fallback, until the page is reloaded. Only maps with two or more sietches and only direct links are affected; choosing a sietch from the picker is not. Found by reading the code, not reproduced.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout (`KYNES_DD_LAYOUT`) is also one setting for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 219 | Top bar: the maps keep their width, the sietch button gives way (#218) |
| 223 | Phone layout: the sietch button fills its row again (#222) |
| 221 | Release 0.3.6: version, changelog section, Discord text, known issues (#220) |

## [0.3.5] - 2026-12-25

### Changed

#### Map

- **One map per running sietch, named by the Console (#213).** A server that runs two Hagga Basin sietches had both drawn on one map (eighteen worms where each sietch has nine). The map now shows one running copy of a map at a time, by the sietch name the Console reports ("Sietch Tabr"), with a sietch button beside the map buttons when a map runs two or more. Older links (`#map=HaggaBasin`) and the pinned portal page open the default copy: `KYNES_DEFAULT_INSTANCE` (new, optional) or the lowest running partition. Counts, Prescience, trails and blooming spice fields are per copy. The feed's objects carry no sietch yet, so on a map with two or more they are shown on the default sietch only, noted "from one sietch, not named yet", and the other sietches say those layers are not available per sietch yet (see `docs/KNOWN-ISSUES.md`); the feed's optional tag `pt` is used when it comes. A map with one copy is asked for by its type key exactly, as before; on a map with two or more copies a map-type link keeps its default copy for up to 10 minutes while it is down (the other copies stay on the picker; the switch is said on the page). `/api/map/config` and the stream snapshot gain `instances`, `instance`, `untaggedHere` and `multi`, `/api/map/data` gains `instance` and `resourcesHere`, and its blooming spice and flour sand rows gain `pt` (all additive; every `/data` entity tag changes once); the service reads the Console's partition list (`maps:read`). A proxy in front of the map that lets through only the map type keys must also let through `<map>-<partition>` before a server runs two copies of a map, or every sietch but the default one is refused by the proxy (see `docs/KNOWN-ISSUES.md`). No schema or stored data changes; one service restart.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **One bad object in a feed snapshot can drop the whole snapshot, and a snapshot without an object list clears the feed's marks** (#210). On a service that accepts a roaming worm, a storm spawn or a roam from the feed, one such object in a snapshot stops the service reading that snapshot (only fields and ships have a list of states), so the fields and ships in it are not shown until a snapshot without such an object comes; a snapshot with no object list is read as "nothing on the map" and removes every feed field and ship.
- **On a map with two or more running sietches, the feed's live objects are shown on the default sietch only** (#213). The feed reads one game server process per map and does not say which sietch it read, so its spice field states, fallen ships, roaming worms, worm breaches, sandstorm windows and live resource state are shown on the map's default sietch, noted "from one sietch, not named yet" (they may be another sietch's), and on no other sietch, where the page says "not available per sietch yet". The Console's worms, storms and blooming spice fields are shown per sietch. Once a map has run two sietches at the same time it stays "two" until the Console's list shows one (a Console without the list: until the service restarts, even when a sietch was removed for good). This ends when the feed tags its objects with their sietch.
- **On a map with two or more sietches, a map-type link keeps its sietch for up to 10 minutes after it stops** (#213). The page shows nothing live meanwhile, rather than another sietch's world under the same link; the other sietches stay on the picker. The switch after 10 minutes, and back, is said once on the page.
- **Every copy of a map shares the same fixed places** (#213). Points of interest and static spice places come from the Console's rows for the map type, so each sietch of a map shows the same ones. The Deep Desert layout (`KYNES_DD_LAYOUT`) is also one setting for all Deep Desert copies.
- **That the Console's stream and its sietch list use the same partition numbers is believed, not checked** (#213). Only the fake Console has run two copies of a map so far. A stream partition that the Console's list does not have is not counted as a sietch and is logged once (`map.instance.not_listed`); if a real Console numbered the two differently, that would show.
- **A proxy in front of the map that lets through only the map type keys refuses every sietch but the default one** (#213). Before a server runs two copies of a map behind such a proxy, it must also let through `<map>-<partition>` (for example `HaggaBasin-37`) on the map routes; until it does, a link to another sietch is answered by the proxy with 404. A map with one copy is not affected, and a link that names the map type alone keeps working.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **On a window about 900 to 1,300 px wide the sietch button crowds the map buttons** (#213). On a map with two or more running sietches, the last map button is cut off at the right of its row and is reached by scrolling the row. A map with one sietch is not affected. The design of the sietch picker is still to come.
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 214 | One map per running sietch, named by the Console: the default sietch, the sietch button, the notes on the feed's objects (#213) |
| 216 | Release 0.3.5: version, changelog section, Discord text, known issues (#215) |

## [0.3.4] - 2026-12-24

### Added

#### Map

- **A fallen ship looks as it does on the reference map, and the Ships row says what the ships are doing (#207).** A live fallen ship now wears the game's own small-shipwreck marker glyph on the look's disc (it wore the Shipwrecks place picture), in the Prescience card too. A falling ship has a ring with a down arrow: the ring fills with the feed's fall progress when the feed sends one and is a turning sweep when it does not (a plain ring under reduced motion); a ship that has come down and not landed yet has a dashed ring; a landed ship is the picture alone. The Fallen ship row reads "2 landed · 1 falling" (and "· 1 waiting" when there are some), "none right now" when there is none, and says the same in its tooltip; the row is listed on every map, also when there is no ship. Prescience lists a waiting ship as "Ship waiting to land".

#### Service

- **The feed's ship state `waiting` and a falling ship's fall progress `p` are accepted (#207).** Both are optional parts of the feed contract that the feed sends only when its own switches for them are on; a feed without them works as before, and a `p` that is not a number strictly between 0 and 1 is dropped without dropping the ship. `waiting` says that no character has come near the ship since its fall (the feed contract notes this); both are accepted on the operator's request to have every live dynamic on for now, and a switch for them is #208. A falling ship's progress sends the map a fresh snapshot at each step of two decimals, which is up to about a hundred more map snapshots per fall. No configuration, schema or stored data changes.

### Fixed

#### Map

- **The Polar Sink's Heat Sources have the game's picture (#207).** They were a plain grey dot; they now wear the heat-source marker the game's own map uses, on the map and in the filter list. A filter group that holds a single kind now wears that kind's picture in place of the group's dot, and the catch-all Other group names its one kind, so the Polar Sink lists "Heat Source" rather than "Other". A test now covers every kind of place the page knows, the fake feeds send, the places converter lets through and the Polar Sink holds: each must have a picture or a listed reason for a plain dot (the old test let every kind of the Other group go without one, which is how the Heat Source was missed). Page only: nothing in the feed or the service changes.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state and nothing more.** The feed sends no landing time, so the page shows a ship as "falling", "waiting" (to land) or "landed", with the fall's progress when the feed sends it, and never says when it will land or leave.
- **One bad object in a feed snapshot can drop the whole snapshot, and a snapshot without an object list clears the feed's marks** (#210). On a service that accepts a roaming worm, a storm spawn or a roam from the feed, one such object in a snapshot stops the service reading that snapshot (only fields and ships have a list of states), so the fields and ships in it are not shown until a snapshot without such an object comes; a snapshot with no object list is read as "nothing on the map" and removes every feed field and ship.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 209 | Live fallen ships: the game's small-shipwreck picture, the fall ring with the feed's progress, the waiting state, the Ships row counts; the Polar Sink Heat Source picture (#207) |
| 212 | Release 0.3.4: version, changelog section, Discord text, known issues (#211) |

## [0.3.3] - 2026-12-24

### Fixed

#### Map

- **On a phone the first-visit card no longer covers the Alerts strip, and a portrait phone at a large text size keeps the full-width strip (#199).** The "First time here?" card lay over the strip at the top of a phone and caught a press on it until "Got it" was pressed; it now sits under the strip, in one column with it (a wide window is unchanged: the strip at the left, the card at the right). The short-window rule, which pulls the strip in to clear the zoom card on a phone held wide, also matched a 320 px portrait phone at 150 percent text and squeezed the strip to a narrow block of four lines; it now applies only to a window held wide. Page only: nothing in the feed or the service changes.
- **On a phone with a notch held wide, the status bar and the zoom card keep clear of the notch (#155).** The page uses the whole screen, but the status bar (with the scale) and the zoom card used no safe-area inset at the sides, so the scale or a zoom button could sit under the notch. Both now keep the insets the phone reports (the status bar's background still runs to the edges), and the Alerts strip held wide stops short of the zoom card where it now is. A screen without a notch reports no inset and looks as before. The layout check runs the phone sizes held wide again with a simulated notch. Page only: nothing in the feed or the service changes.
- **The zoom card and the status bar say the same thing to a screen reader as on screen (#154).** The zoom card is named "Zoom" again (it was "Map view"), and the Fit button's hover text now says "Fit the whole map (0)", as its spoken name and the help do (it said "Show the whole map"). The status bar under the map is no longer a named group, because it holds no control; a screen reader reads its text as it is. A new browser check, `scripts/map-bar-check.py`, drives the bottom bar in a page: the Cursor cell with the pointer on and off the map, on a map with and without a grid, the zoom buttons, and the contrast of the bar's text in each of the four looks. Page only: nothing in the feed or the service changes.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state in words and nothing more.** The feed sends no landing time and no waiting state, so the page shows a ship as "falling" or "landed" and never says when it will land or leave.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 200 | On a phone the first-visit card no longer covers the Alerts strip; the short-window rule is for a window held wide (#199) |
| 202 | On a phone with a notch held wide, the status bar and the zoom card keep clear of the notch (#155) |
| 203 | The zoom card and the status bar say the same thing to a screen reader as on screen; a browser check drives the bottom bar (#154) |
| 206 | Release 0.3.3: version, changelog section, Discord text, known issues (#205) |

## [0.3.2] - 2026-12-24

### Added

#### Map

- **An Alerts strip names the soonest spice field about to erupt (#175).** A small button over the map, "Spice field in H4 erupts in 3 min" (the square on the Deep Desert only) or "Spice field in H4 erupting now", as in the reference map; pressing it takes the map to the field. It is made from the Prescience card's rows, so it shows only while the feed sends a time for a bubbling field and is absent otherwise, never a guess. **The feed sends no such time yet, so on a live server the strip does not show until it does** (the fake Console shows it). Only the field alert: the worm, storm-over-you and giant worm alerts of the reference map are about one player or are not in the feed. Page only: nothing in the feed or the service changes.

### Changed

#### Map

- **The map style control is labelled "Map style" and shows the style in use (#126).** The bar button was a small "Look" in the corner and a visitor could not tell what it did. It now reads "Map style" with the current style under it (for example "Survey, light"), is at least the page's tap size, and opens a sheet with the same title. A phone narrower than 380 px shows the label only. The two choices, the keyboard behaviour, the S key, the saved choice and the page link are unchanged, and so are the ids and class names the embedding page lists. Not done here: a small preview of each style in the sheet (the issue's second point) and a check with first-time visitors; both stay open on #126. Page only: nothing in the feed or the service changes.
- **A bubbling spice field's time is said in the reference map's words, and shows at every zoom (#176).** The mark counted "4:35" and only when zoomed in past 1.4 times the fitted view; the dossier said "about 00:04:35" or "any moment". The mark, the dossier's "Erupts in" and the Prescience card now say "4 min" ("about 4 min" in the dossier), "now" in the last 10 seconds and "soon" when there is no time, and the mark shows it at every zoom. Minutes are rounded up with 5 seconds of slack, so the start of the 302-second phase reads 5 min. The page still shows a time only when the feed sends one. Not taken over: the reference map's "under 5 min", which the feed has no state for. Page only: nothing in the feed or the service changes.

### Fixed

#### Service

- **Sign-in: the session cookie no longer carries the account hash (#184).** The cookie was signed but not encrypted, and it held the hash of the player's Steam id, although the documentation said the hash never reaches the browser. It now holds only an opaque random session id and its signature; the hash, the CSRF token and the expiry stay in the service's memory, bounded (10,000 sessions, five per account) and forgotten on a restart. **Upgrade:** where sign-in is switched on, everyone signed in is signed out once by the update, and from now on by every restart. Where it is off (the default) nothing changes. Sign-out, the CSRF check, `KYNES_SESSIONS_NOT_BEFORE` and the rate limits behave as before. A new end-to-end test runs the whole sign-in over real TLS with a cookie jar that honours Secure, HttpOnly, Path, Max-Age, SameSite and the cookie prefixes.

- **Sign-in: every refused sign-in is logged, with a reason code only (#184).** A full session store, a Steam that did not answer and every other refusal sent the visitor to the same failure page and left no trace for the operator. Each refusal now logs one `map.signin_refused` line with a fixed reason code (`store-full`, `nonce`, `state`, `steam-unreachable`, `not-confirmed`, `rate-limited` and a few more, listed in docs/map.md) and nothing else: never the id, the hash, a cookie, the claimed identity or the address. The visitor still sees no detail. While `KYNES_SESSIONS_NOT_BEFORE` is in the future, a sign-in is now refused at once (`not-before`) instead of making a session that could not be used and held a place in the store.

#### Map

- **A failed poll of your own places clears their marks (#184).** When the service could not fetch a signed-in player's bases and vehicles, the page kept drawing the marks of the last good poll. It now clears them until the next poll succeeds; the player stays signed in. A poll that was still out when the player signed out is now ignored, so its marks no longer come back until a reload.

- **An update no longer leaves a cached page that does not start (#153).** The page, its style sheet and its scripts were kept for five minutes under fixed names, so right after an update a browser (or a proxy) could run the old page with a new script, or the reverse, and the page stopped at load. They now answer `Cache-Control: no-cache` with an `ETag` made from their bytes and no `Last-Modified`: the browser asks again on every load and gets a `304` while a file is unchanged. Pictures keep their cache (no file of the page folder carries `Last-Modified` now); the API stays `no-store`; a `404` or an error is `no-store` with no tag. Copies cached under the old headers are kept for up to five minutes once, after the update to this release. Under a path prefix the page is made at start, so stop the service before the checkout and start it after. A proxy or edge cache in front must not cache the page files for a fixed time (see "How the page files are cached" in `docs/map.md` and "Caching" in `docs/embedding.md`). Every page load now costs one small request per page file, which counts against the static budget (`KYNES_STATIC_RATE`).

- **The status pill keeps its room on a 320 px phone at 150 percent text size (#195).** The "Map style" button added in the style-button change is wider than the old "Look" button, and on the narrowest phones the top bar left the status pill 3 px short of its own text (74 px needed, 71 given). The button's label is now set with tighter letter-spacing at 380 px wide and less, which gives the pill its room back; the button keeps its label, its tap size and its side padding.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the Alerts strip (the soonest field about to erupt) does not show either; the page never says when an erupted field ends.
- **A fallen ship has a state in words and nothing more.** The feed sends no landing time and no waiting state, so the page shows a ship as "falling" or "landed" and never says when it will land or leave.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).
- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone.** Narrow windows are checked in a desktop browser at sizes down to 320 px wide and at 100, 125 and 150 percent text size; touch, a phone's own fonts and a screen reader have not been tried.
- **The layout check is not part of CI.** `scripts/map-layout-check.py` is run by hand before a release; a change that breaks a window size is not caught by the automatic checks.

### Pull requests in this release

| PR | What |
| --- | --- |
| 185 | A bubbling field's time in the reference map's words, at every zoom (#176) |
| 188 | Sign-in: the session cookie no longer carries the hash; a real end-to-end test (#184) |
| 191 | The map style control is labelled Map style and shows the style in use (#126) |
| 192 | Revalidate the page files so an update cannot leave a page that does not start (#153) |
| 187 | An Alerts strip names the soonest spice field about to erupt (#175) |
| 196 | The status pill keeps its room at 320 px wide with 150 percent text (#195) |
| 198 | Release 0.3.2: version, changelog section, Discord text, known issues (#197) |

## [0.3.1] - 2026-12-24

### Added

#### Map

- **A live fallen ship has its own picture, its own filter row and its state in words (#174).** A ship from the feed (`falling` or `landed`, of any class) was a plain dot that could not be switched off alone. It now wears the shipwreck picture, there is a "Fallen ship" row under a new Ships layer in the filters (on to start, with a live count, reached by Show all and Hide all and carried by the page link like the other live rows), and the hover and the screen reader line say "falling" or "landed". The streak and the ring are unchanged. No landing time, no progress ring and no waiting ship: the feed sends none of them. Page only: nothing in the feed or the service changes.

### Fixed

#### Map

- **A live flour sand field is drawn with the flour sand picture (#173).** Every live field wore the spice field picture, so a field of class `flour` looked like spice although its title, its size (26 px) and its filter row (Flour sand, under Resources) were already its own. It now takes the flour sand picture; small, medium and large fields, and any class the page does not know, keep the spice field picture, and the rings, badges and the eruption drawing are unchanged. Page only: nothing in the feed or the service changes.

### Known issues

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).
- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon" and the page shows no countdown or time left for the field; the page never says when an erupted field ends.
- **A fallen ship has a state in words and nothing more.** The feed sends no landing time and no waiting state, so the page shows a ship as "falling" or "landed" and never says when it will land or leave.
- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).

### Pull requests in this release

| PR | What |
| --- | --- |
| 177 | A live flour sand field is drawn with the flour sand picture (#173) |
| 182 | A live fallen ship has its own picture, a Fallen ship filter row and its state in words (#174) |

## [0.3.0] - 2026-12-23

### Added

#### Map

- **Fallen ships in the Prescience card (#169).** A ship that is falling or has landed has a row ("Ship falling", "Ship landed") with its place and no time: the map never says when a ship will land or leave. The sandbox feed no longer sends a waiting ship.
- **Roaming worms (#166).** When the feed reports a roaming worm (the new `roam` event), the map draws it with the worm mark and its trail at the exact point the game reports, with no delay, and the details say "Moving" or "Standing still". Nothing about why a worm acts or where it goes is ever shown. A worm not heard of for a minute leaves the map. Without the event nothing changes.
- **The next sandstorm, in the Prescience card (#72).** When the feed reports a sandstorm spawn request (the new `storm-spawn` event, one request time per map), the card shows a "Sandstorm" row beside the Coriolis storm, counted from the newest request with the gap the game was seen to keep (about 55 to 65 minutes). It reads "about 45 to 55 min" while the window is more than ten minutes wide, then "within 9 min", then "due now": only the first phase says "about", because only the first is an estimate of a window; the others count down to its end. It is never an exact time, and it is not shown while the feed is down or once it is long past. Without the event nothing changes.

#### Service

- **A new feed event, `roam` (#166).** `{"id","map","x","y","at","moving"}` and nothing else (any other key rejects the event). The newest reading of each worm is kept, at most 100; where the Console's own stream already carries worms on a map, the feed's roaming worms for that map are not drawn. To the page a roaming worm is an ordinary worm object: kind `worm`, id `r:<id>`, state `moving` or `still`, `e` the time of the reading. A feed that does not send the event is not affected, and an old feed works with this version. The default of `KYNES_FEED_KINDS` is `field,ship,worm,storm-spawn,roam`; leave `roam` out to refuse it.
- **A new feed event, `storm-spawn` (#72).** `{"map":"DeepDesert","at":<unix seconds>}` and nothing else (any other key rejects the event); the newest request of a map is kept and sent to the page as `stormSpawn` in its snapshot. The default of `KYNES_FEED_KINDS` is `field,ship,worm,storm-spawn,roam`; leave `storm-spawn` out to refuse it. A feed that does not send the event is not affected, and an old feed works with this version.

### Changed

#### Map

- **A bubbling spice field's eruption time is said as "about" a time (#169).** When the feed has measured one, the details say "Erupts in about 4 min" and the field's ring counts toward it; without a measured time the row says "soon". The map never states an exact time it does not have.

#### Service

- **The default public kinds no longer include `npc` and `civilian` (#162).** The default of `KYNES_PUBLIC_KINDS` is now `worm,storm,coriolis`. The map page never draws soldiers, infected or civilians, so the service used to receive, hold and send them to every browser for nothing. An operator who names the kinds in `KYNES_PUBLIC_KINDS` themselves is not affected; one who relied on the default and reads the stream with their own tool no longer gets them (name `npc,civilian` to bring them back). No change to the page.

### Fixed

#### Map

- **The first-visit card no longer lands on top of an open sheet (#164).** On a small phone the "First time here?" card sits at the top of the screen. A visitor who opened the Atlas or Prescience sheet within the 1.8 seconds before the card appeared got it shown over the sheet. The card is now only shown when no sheet and not the help is open (a visitor who has done nothing still gets it once). A new file, `js/hint.js`, holds the rule; no id or class of the page changed.

#### Tests

- **The sign-in cookie test no longer fails now and then (#46).** The test that changes one character of a real cookie chose the new character by looking at the last character of the cookie, but replaced the one before it; about one run in 64 the new character equalled the old one, the cookie stayed unchanged and the check got 200 instead of 401. The new character now comes from the one replaced, and a test of the test pins the cases. No change to the service.

### Removed

#### Map

- **The "Expires in" line of an erupted spice field is gone from the details (#169).** The map never knew when an erupted field ends: the end time the feed once carried for an erupted field is no longer used or shown.
- **The ship state "Waiting for a traveller to come near" is gone from the details (#169).** A ship is shown only while it falls or after it has landed (see Service below for what the service accepts).

#### Service

- **The feed's `ship` state `waiting` and the `e` of a `bloom` or a ship are no longer accepted from the feed (#169).** A snapshot object whose ship state is `waiting` is dropped like any unknown state, and `e` is kept only for a `pre` field. A feed that already sends only `falling` and `landed` for ships and a time only for bubbling fields changes nothing.

### Known issues

- **Each live source shows only on a server whose feed has the matching source switched on.** The sandstorm window needs the feed's log source; roaming worms, spice fields about to erupt and fallen ships need its memory source. Where a source is off, the map shows no row or mark for it and says nothing is missing; the status of the map names the feed kinds it accepts.
- **The next sandstorm is an estimate.** The window counts the game's own gap (55 to 65 minutes) from the last spawn request the feed reported for a map; the page says "about" for the first phase. A map the feed reports no request for shows no row.
- **The Deep Desert layout is still set by hand** (#20). After each Coriolis storm someone sets `KYNES_DD_LAYOUT`; until then the layout-specific places and picture are those of the old layout, or none.
- **A spice field's eruption time is shown only when the feed measured it.** Without one the row says "soon"; the page never says when an erupted field ends, and never says when a ship will land or leave.
- **The other known issues of 0.2.0 stand** (plants as plant spots, thinned resource markers, the Polar Sink's missing nodes, some Trial of Aql caves, storm sizes): see `docs/KNOWN-ISSUES.md`.

### Pull requests in this release

| PR | What |
| --- | --- |
| 161 | The sign-in cookie test no longer fails now and then (#46) |
| 163 | The default public kinds are worm, storm and coriolis (#162) |
| 165 | The first-visit card is not shown over an open sheet (#164) |
| 167 | The next sandstorm, in the Prescience card, from the feed's `storm-spawn` event (#72) |
| 168 | Roaming worms from the feed's `roam` event (#166) |
| 170 | Spice fields and fallen ships: exact states only, ships in the Prescience card (#169) |

## [0.2.0] - 2026-12-22

### Added

- **Plants by area, and lists of any size up to 150,000 rows (#81).** The service accepts the feed reader's full list (the Hagga Basin has about 99,000 nodes), refuses a bigger one whole and says why in `/api/map/status` (`too many rows`, `too large`, `unusable`), keeps the plants in an index of their own that is not built again when only a spent ore changes, and answers `/api/map/plants` with counts per cell (a quadtree that splits as the view gets closer) and the rows of one cell, and `/api/map/data?plants=area` without the plants. The page does not use it yet: this is the service half, and nothing changes for a visitor.
- **Every resource row says live, farmed or possible, and plants are counted as plant spots (#81).** An ore or scrap node is `live`, or `farmed` once harvested and not back yet; a plant row is `possible`: a plant spot, a place where a plant can grow, because the reader cannot see whether one stands there now. The plants answers carry `"state": "possible"`; the Console's own rows carry no state. Documented in docs/map.md ("States").

#### Service

- **The map can be served and embedded under a path prefix (#118).** The new setting `KYNES_BASE_PATH` (for example `/kynes`, empty by default) serves the page, its files, the API, the stream, `/healthz` and the sign-in routes under that prefix, and answers a plain 404 outside it, so the map can sit under a sub-path of a larger site behind a proxy that forwards only that path. The page learns its prefix from `data-base` on `<html>` (the server renders it; no inline script) and its scripts build every address from it. The sign-in return address and the cookies follow the prefix and never widen to the site root; with a prefix over https the cookie names take `__Secure-` instead of `__Host-` (a `__Host-` cookie must have `Path=/`). A setting that is not a plain path stops the service at start. With no prefix nothing changes: `index.html` and `map.css` are served as they are and every address is what it was. See "Running under a path prefix" in `docs/map.md`.
- **The map page can be shown in a frame of the same origin (the same address), off by default (#119).** The new setting `KYNES_FRAME_SELF=1` changes the policy's `frame-ancestors` from `'none'` to `'self'` and also sends `X-Frame-Options: SAMEORIGIN`; nothing else in the headers changes. Only pages of the very same origin can frame the map, never another site, and there is no wildcard or origin list. Any value other than 1 or 0 (yes or no) stops the service at start. See "Showing the map in a frame of the same site" in `docs/map.md`.

#### Documentation

- **An embedding contract (`docs/embedding.md`, #136).** One page lists what a site that runs the map inside a page of its own may depend on: the CSS custom properties, the ids and classes of the main parts of the page, the routes and the settings. A listed item changes only in a minor release, never in a patch release, and a release that changes one says so in a line labelled with the words "Embedding contract" and a colon. `npm test` fails when a listed item is removed or renamed, and the pre-tag check refuses a patch release whose notes carry such a line. Nothing about how the page looks changes.
- **A checklist for an operator who runs their own Kynes (`docs/operator-provides.md`, #146).** It lists what the package ships and what the receiving operator provides (the Console key with only `maps:read` and `realtime:read`, the feed token and pin, the firewall rule, the service user and file modes, the setting names), what the link to the feed is, and what a site that proxies the map has to know (per-address limits, framing, caches). Documentation only; nothing changes in the service.

#### Releases

- **Every release notifies a repository that follows releases (#138).** The release workflow has a new last job, `notify`: after a release run that succeeded (a final or a candidate, never an alpha) it sends one `repository_dispatch` event, type `kynes-release`, with the tag as the only payload, to the one repository named in the environment `release-notify`, using a short-lived token of a GitHub App that holds the one permission that call needs (Contents: Read and write on that one repository). A run started by hand on a branch never notifies. It does nothing until the owner sets the environment up, prints one notice when it is not set up and can never fail a release. See "Telling repositories that follow releases" in `docs/RELEASING.md`.

### Changed

#### Map

- **The bottom of the map follows the reference map (#135).** The zoom buttons (+, -, Fit) are a small card at the lower right (32 px buttons, 44 px on a touch screen) and stay where they are when the right-hand panel opens; the panel stops above them. One slim status bar (28 px) under the map, beside the Atlas, replaces the boxed position readout at the lower left and the time bar: the Cursor (the map square first, then x and y in world units with thousands separators, as the reference map writes them), the Sector (the places the map shows in that square, by kind, most first, at most eight kinds then "+N more"), the zoom percent (the size the picture is drawn at against its own size) and the scale bar; on a window of 760 px or narrower the Cursor and the Sector leave together. The Coriolis countdown is a row of the Prescience card. There is no Region cell until the map has named regions (#58). On a phone the bar stays with the scale; the dock holds only the Atlas and Prescience buttons.
- **Prescience, "What is coming, and when", is the first card of the Atlas, in place of the Chronicle (#127, #149).** The card sits directly above the search and the filters (the slot the reference map gives its own card of that kind), with a heading, a one-line subtitle and a fixed height, so the panel does not jump. It is always there; with nothing to say it reads "Nothing is coming."; rows are listed soonest first, at most eight, then "and N more, later"; a row with a place takes the map there. Rows come only from what the page really knows: the time of the next Coriolis storm (from the Console) and a spice field about to erupt (from the live feed, where that kind is switched on). Ship landings, a field running out, ore coming back and worms have no row, on purpose. On a phone it is a sheet, opened by the dock's Prescience button. The bottom-right overlay of the earlier map is gone.
- **The Deep Desert grid matches the reference map's grid (#130).** The grid is thin lines of one weight under the marks, and each square is named at its top left corner in plain outlined text, with the reference map's own font, outline, colours and sizes (11 px at the smallest, 30 px at the largest; this is the one place the page's 12 px text floor is not used). The ruler strip, the name chips, the marked square (tint, corner brackets and accent chip) and the heavier block lines are gone, and the strip's 22 px is given back to the map. The square under the pointer is named in the Cursor cell of the status bar only. The line colour follows the skin: white on the dark skins, a dark line on the light ones. The reference map's one-line summary of what is in the square under the pointer is not part of this change.

#### For a site that embeds the map, and for operators

- A page that restyles or embeds the map: the zoom group (`.hud`, `.zoomctl`) and the position readout (`.readout`) are gone. The zoom buttons are `#maptools` (class `maptools`), and the status bar is `#strip` (class `strip`) with `#cursor` and `#scale`. The Coriolis countdown `#future` is gone: it is a row of the Prescience card. Settings, routes and links are unchanged.
- **Embedding contract:** removed: the ids `hud`, `readout`, `future`, `scrub`, `scrub-marks`, `scrub-from`, `scrub-now`, `live-btn`, `play-btn`, `scale-bar`, `scale-label`, `chron`, `chron-body`, `chron-empty`, `chron-latest`, `chron-list`, `chron-toggle`, `compass` and `wind` (the arrow of the compass, made by the script), the classes `chev`, `chron`, `chron-body`, `chron-head`, `chron-latest`, `chron-list`, `chron-title`, `collapsed`, `compass`, `dock-time`, `future`, `hud`, `hud-main`, `live` (on the old return-to-now button; the status pill keeps its own), `readout`, `scale`, `scrub`, `scrub-marks`, `scrub-ticks`, `on` (the old return-to-now button's state), `fresh` (a new line of the Chronicle list), `pt` and `north` (the compass letters) and `zoomctl`, the body classes `replaying` and `sheet-chron` (the script now sets sheet-presc in its place), and the key `L`; new: the ids `cursor`, `maptools`, `sector-read`, `strip` and `zoom-read`, the classes `maptools`, `scale-bar`, `scale-label`, `sg`, `sg-cur`, `sk` and `strip`, and the custom properties `--strip-h`, `--tool` and `--tools-h`; changed: `--dock-h` is `0px` on a wide window (there is no dock) and `3.5rem` plus the bottom safe area on a phone, `#dock` is hidden on a wide window, and the zoom controls moved from the lower left to the lower right. Of the new names, `docs/embedding.md` lists the ids `#maptools`, `#strip`, `#cursor`, `#sector-read` and `#zoom-read` and the class `.sg-cur`; these new names are not listed in `docs/embedding.md`: the classes `maptools`, `strip`, `sg`, `sk`, `scale-bar` and `scale-label` and the custom properties `--strip-h`, `--tool` and `--tools-h` (the page says the bottom classes have no listed name yet), so an embedder should not rely on them until a later release lists them. The id `scale` is not new: it was already in 0.1.4. An embedder that styles or positions against any of the removed names must change; this is a change for a minor release, never a patch release.
- Nothing to change or install. A visitor's stored "Chronicle is open" choice is ignored. The map looks different on the Deep Desert (the grid) and in the Chronicle's place (Prescience) and the missing compass; the Sector grid switch works as before, links and settings are unchanged. The page files are cached by a browser (and by a proxy that honours it) for up to five minutes, so right after the update a visitor may need to reload once; a tab that is already open keeps working, only its Chronicle stays empty.
- **Embedding contract:** removed: the route `GET /api/map/chronicle`, the stream event `chron`, `data-sheet="chron"` and `data-close="chron"` (the Chronicle's ids and classes are in the line above); new: the ids `prescience`, `presc-body`, `presc-list`, `presc-empty` and `presc-more`, `data-sheet="presc"` and `data-close="presc"`, the classes `presc`, `presc-head`, `presc-sub`, `presc-body`, `presc-list`, `presc-go`, `pname`, `pplace`, `pleft`, `go` and `grp-note` (the last five are inside the Prescience list and the Resources group), and the body class `sheet-presc` (all listed here, in full). Of these new names the embedding page lists the id prescience and no other; the rest are not yet listed there. An embedder that relies on the Chronicle must change; this is a change for a minor release, never a patch release.
- A new optional setting, `KYNES_BASE_PATH`. Unset (the default), nothing changes. If you set it, point your proxy at the prefix, use `<prefix>/healthz` for health checks of your own (`/healthz` is then a 404; the Docker image's built-in check follows the prefix by itself), and expect every visitor to sign in again once over https, where the cookie names change; over plain http the cookie name stays, so the old cookie is kept until it expires.
- A new optional setting, `KYNES_FRAME_SELF`. Unset (the default), every response header is exactly what it was and the page still cannot be framed by anyone.
- The release notification is off until the owner sets up the environment `release-notify` (`docs/RELEASING.md`); an operator who only runs the map changes nothing.

### Fixed

#### Release process

- **The release workflow no longer publishes a final when the candidate release cannot be read (#139).** The promotion step now stops with an error when the accepted `-rc.N` release does not exist, cannot be looked up, or is still a draft, and publishes nothing. Before, a failed lookup was read as "the candidate has no assets" and the final went out as Latest unchecked. When the candidate exists and has no files the path is the same as before.

#### Map

- **The panels no longer cover each other at a larger text size, a short window or with the appearance panel open (#127).** The layout switched to sheets at 900 px wide whatever the text size, so with the browser text size raised 50 percent the side panels met at about 920 px wide, and on a phone held wide the map controls ran up into the top bar. The switch is now at 900 px or 56.25 em (the same at the default text size, earlier at a larger one), and in a short window the zoom card and the status bar close up their gaps. The appearance panel and a sheet are never open together.
- A fixed-sizes layout check, `scripts/map-layout-check.py` (15 window sizes, three text sizes, seven states), keeps it from coming back. It is not part of `npm test` and needs the Python `playwright` package.
- **Hover, click and touch pick a mark before anything the grid draws (#129).** The grid is no longer a drawn target at all: nothing it draws lies above a mark, and a mark inside a grid square is picked, the nearest one winning. A test places marks inside a square, under a square's name and close together, and checks hover, click and touch at three zooms.
- **The Resources group says in plain words that plants are thinned (#81).** The note used to live only in the tooltip of the group's count, which a phone never shows. It is now a visible line under the group's name ("Plants thinned: 74,306 not drawn"), and the tooltip says the same. The thinning itself is the feed's size cap, not a page defect; the issue is re-scoped to the feed reader.
- **The name of a Prescience row that has a place is shown beside its place and time, not squeezed into a narrow column (#159).** The row of a spice field that is about to erupt is a button that takes the map to the field; its name, its place and its time sit beside each other, on a wide window and on a phone. A long name may take a second line at a large text size. The Coriolis storm row has no place and is a plain line. The fixed-sizes layout check now puts both kinds of row in the card and measures the name.

### Removed

#### Map

- **The timeline (#135).** The LIVE button, the replay button, the replay scrubber and the L key are removed, because the reference map has none. The recorded history still draws the trails and times a breach.
- **The Chronicle (the log of what had happened), dropped for Prescience.** The card, its phone sheet and its dock button, the stream event `chron` and the route `GET /api/map/chronicle` are gone, with the code, the tests and the words. The recorded history, the trails and the breach times on the map stay.
- **The compass (#127).** The ring, N, E, S and W, the arrow and the card are gone. The arrow was the only thing it gave: the way the nearest storm drifts. A storm's heading belongs on the storm; that is #133. The zoom buttons stay, as a small card at the lower right, and the scale bar and the Cursor are in the status bar along the bottom (#135).
- The grid's ruler tabs, the per-square name chips, the marked square, the hover chip and the heavier block lines, and the 22 px strip they reserved. (#130)
- **The bottom-right overlay of the earlier map (#127).** The overlay in the lower right that held the Chronicle is gone; the zoom buttons are a small card at the lower right and Prescience is a card of the Atlas.

#### For a site that embeds the map, and for operators

- **The page ids, classes, body classes and the key named in the "Embedding contract:" lines under Changed.** The old zoom group, the position readout, the timeline, the compass and the Chronicle are removed from the page, with the route, the stream event and the sheet attributes of the Chronicle. The names stay listed in the two labelled lines under Changed (the release check reads a labelled line anywhere in the section); this entry is the same removal seen from the embedder's side.

### Known issues

#### Data

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).

#### Looks and storms

- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).

### Pull requests in this release

| PR | What |
| --- | --- |
| 108 | The Resources group says in plain words that plants are thinned (#81) |
| 116 | Every plant on every map, the service half: big lists, a plants index, plants by area (#81) |
| 131 | The Deep Desert grid matches the reference map; hover picks marks before the grid (#129, #130) |
| 132 | Layout: the compass goes, panels stay clear at every size (#127) |
| 140 | Serve Kynes under a path prefix (#118) |
| 141 | Allow framing by the same origin only (#119) |
| 142 | Release notification to dependent repositories (#138) |
| 144 | Release workflow stops when the candidate release is missing, unreadable or a draft (#139) |
| 147 | Docs: a checklist for an operator who runs their own Kynes (#146) |
| 148 | The embedding contract (#136) |
| 151 | Prescience replaces the Chronicle (#149, #127) |
| 152 | The bottom of the map: a zoom card and one status bar with the Cursor, the Sector and the scale (#135) |
| 158 | Release 0.2.0: version, changelog section, Discord text, known issues (#157) |
| 160 | The name of a Prescience row that has a place is shown beside its place and time, not squeezed into a narrow column (#159) |

## [0.1.4] - 2026-12-14

### Added

#### Releases

- **Release news on Discord (#103).** When a final release is published, the release workflow posts one message to a Discord channel: the text of `docs/discord/X.Y.Z.md` (a short plain-text summary written for Discord) and a link to the release page, which is the formal record and lists every change. The post never reads the changelog. It needs the secret `DISCORD_RELEASE_WEBHOOK_URL` in the GitHub environment `discord-release` (limited to `v*` tags); without it the step does nothing, and a failed post only prints a warning on the run, so a release is never held up by it. A candidate is never announced. `node scripts/discord-announce.js build --tag vX.Y.Z --repo owner/name` prints the message without posting. See `docs/RELEASING.md`.

#### Status

- **The status says where each map's resource list comes from (#112).** `/api/map/status` now has a `resources` entry per map: live, stale, incomplete (the reader marked its list incomplete, so the Console's list is shown), empty (a complete list with no usable row: the Console's list is shown), not ready, route off, failed or none, with the list's age, row count and how many nodes were left out for the size cap. Counts only, never a row. Nothing that is drawn changes.

### Changed

#### Releases

- **Release notes are a formal record, checked before a release (#109).** From 0.1.3 the release page lists only that release's changes: Added, Changed, Fixed and Removed by area, Known issues, and a table of every pull request, with no summary or introduction. The pre-tag check fails when a pull request merged since the previous release is missing from the table, when the notes carry a summary for Discord, when a `###` section other than the six listed is there, or when the release's short Discord text (`docs/discord/X.Y.Z.md`) is missing or too long. `docs/KNOWN-ISSUES.md` is the living list of what is wrong or unfinished.
- **The release check refuses the names of private tools (#120).** The release check now fails when the release notes or the Discord text name one of the private tools the project was checked against, and a repository test keeps the repository's own text clean. The repository's text (changelog lines, docs, comments, test titles, the icons manifest and the older issue and pull request texts) was reworded to say it neutrally ("as in the game"); no history was rewritten. The published 0.1.3 release pages were reworded in the same way after they went out, which is a change to text already published, made only to remove a mention of a private tool.

#### Storms

- **The storm card says only what is true about a storm's size (#113).** The Polar Sink's "size estimated" hover note and its Size line are gone, because the storm itself is the indicator. On the Deep Desert and the Hagga Basin the Size line reads "Calibrated sizes" (the sizes are the calibrated sizes and did not change; the old "Measured from recorded storms" wording and the docs' "our own measurements" were wrong). The card's note and the tip of "Show storm area" now say that the server reports a storm's position and heading, not its size, in place of "the game does not report a storm's size".

### Fixed

- The storm card and the docs no longer claim the storm sizes are our own measurements: they are calibrated sizes (see Storms above and Known issues). (#113)

### Removed

- The Polar Sink's "size estimated" hover note and its Size line on a storm card. (#113)

### Known issues

- Resource markers look sparse on the Hagga Basin and the Deep Desert: the reader's size cap leaves out a large share of the plants (#81). The page says how many.
- The Polar Sink is missing some resource nodes that are in the game (#93). The status now says where each map's list comes from (#112).
- Storm zone sizes are calibrated values (fitted to recorded storm crossings on the Deep Desert; the Hagga Basin's are scaled from them), not our own measurements and not cross-checked (#110). No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- Storms and blizzards were not checked on a live storm together with the two newer looks; a cloud palette made for each new look is not done.
- Some Trial of Aql caves may still be filed as plain Sietches (#70); the Trial of Aql and the exploration objective share one picture (#24).

### Pull requests in this release

| PR | What |
|---|---|
| 105 | Release: post the news to Discord on a final release (#103) |
| 111 | Release notes: the formal record, known issues and a check that every merged PR is listed (#109) |
| 114 | Status: say per map where the resource list comes from and why (#112) |
| 117 | Storm card: calibrated sizes, no size status words, no Polar size line (#113) |
| 121 | Public text must not name the private tools: release check refuses them, the repository says it neutrally (#120) |
| 123 | Release 0.1.4: version, changelog, README version, Discord text, known issues (#122) |

## [0.1.3] - 2026-12-13

### Added

#### Look and feel

- **Look button** in the bar, at every width. It opens an Appearance sheet with a **Mode** (Auto, Light, Dark) and a **Theme** (Survey, a chart; Thumper, a radar). (#39, PR 101)
- **Survey in the dark**: the same chart on a dimmed, warm parchment, cream ink, brass accent. (#39)
- **Thumper in the light**: the radar on a pale relief, deep green ink, a green sweep. (#39)
- **Auto mode follows your device** and changes with it while the page is open. (#39)
- Your choice is kept **in your browser only**; nothing is sent to the server. A saved choice always beats the device. (#39)
- The sheet's options are at least 44 px on a touch screen; Escape or a tap outside closes it; the Look button shows pressed while open. (#39)

#### Deep Desert grid

- **Rulers**: 1 to 9 along the top and I to A down the left (I is the top row, A the bottom, as in the game), at any zoom, in a strip outside the free area. (#50, PR 99)
- **Marked square**: the square under the pointer (on a touch screen, the last tapped) gets corner brackets, a tint and a name chip, and its row and column tabs light up. (#50)
- Zoomed in, the tab of every square in view stays in the strip, centred on the visible part of its square. On a phone the tabs hug the map's edge. (#50)
- A square shows its own name inside it from about 120 px wide. (#50)
- Rulers and the marked square are drawn above every mark, plate and name, belong to the Sector grid switch, and use 12 px bold type in both skins. (#50)

### Changed

- **Marks under a storm are steady at a fifth of their strength**, with a short soft ramp inside the gust front's edge; the cloud lies under them. Same behaviour on Hagga Basin, the Deep Desert and the Polar Sink's blizzards. Two storms take the stronger dimming. (#98, PR 104)
- The map is fitted 22 px smaller on each of two sides to leave room for the ruler strip; the strip goes away with the Sector grid switch and on maps without a grid. (#50)
- On Survey dark and Thumper light the storm cloud is the Survey cloud, in its own sand-coloured dust (a cloud palette made for each look is a follow-up). (#39)
- Nobody's look changes on upgrade: no saved mode keeps Survey light and Thumper dark; the page link still carries the theme (`skin=`), not the mode; the S key still switches the theme. (#39)

### Fixed

- **Marks under a storm no longer flicker or bounce.** Each used to be redrawn every frame at a strength swinging between about a third and four fifths on its own rhythm, switched on and off at the front's edge, so marks flickered and names and count plates came and went. (#98)
- **Long navigation names are read in full in every look**: "Spice field (large)" and the others were cut to an ellipsis in Thumper; a name now wraps to a second line.

### Removed

- The **Survey / Thumper switch** in the bar (replaced by the Look button). (#39)
- The **small chip in every square** of the Deep Desert grid (replaced by the rulers). (#50)

### Known issues

- Resource markers look sparse on the Hagga Basin: the reader's size cap leaves out a large share of plants (#81).
- The Polar Sink is missing some resource nodes that are in the game (#93).
- Storm zone sizes are our own measurements, not cross-checked against an outside source; the Polar Sink's storm size is an estimate.
- Storms and blizzards were not checked on a live storm together with the two new looks; a cloud palette made for each new look is not done.

### Pull requests in this release

| PR | What |
|---|---|
| 104 | Marks under a storm steady at a fifth, soft edge (#98) |
| 99 | Grid square names as rulers with a marked square (#50) |
| 101 | Look button: mode and theme, dark Survey, light Thumper (#39) |
| 107 | Release 0.1.3: version, changelog, README version |

## [0.1.2] - 2026-12-13

### Added

#### Storms

- **A storm is drawn as nested zones**: the gust front, the wall and the body, along its heading. (#85, #55, PR 89)
- Zone sizes measured from recorded storm crossings on the Deep Desert (gust front 7.2 km long by 10 km across, wall 8.3 km wide, body 9.0 km wide). Hagga Basin's are scaled; the Polar Sink's are an estimate. (#55)
- **Storm card Size line**: "Measured from recorded storms", or an estimate where none was measured. (#55)
- **The Polar Sink's storm is a Blizzard** (the game's word): named so on the card, legend, hover, screen-reader line, search and chronicle, drawn snow-white (ice-blue in Thumper). (#85, PR 89)
- **Smooth motion**: a storm carries on at the speed measured from its last two reported positions until the next update; a new update blends in over 2 seconds. Replay frames record the carried position. (#85, PR 88)

#### Navigation and legend

- **Spice field (large), (medium) and (small)** rows, each switching every field of that size (saved idle, saved active, and live bubbling or erupting) on Hagga Basin and the Deep Desert. (#90, PR 95)
- **Inactive fields** box for fields that are not blooming (off to start with, as before). (#90)
- Hovering a size row rings the fields of that size; searching for a field whose size row is off says "(off)" and a click turns it on. (#90)
- **Per-map legend**: each map lists only the resources its data has. (#82, #83, #84, PR 87)
- **Glacial Ice, Salvaged Plastic and Chromium Wreckage** have their own rows on the Polar Sink. (#83)
- Glacial Ice and Chromium Wreckage carry the game's own marker pictures, framed like the other resource badges. (#83)
- Core Fragments and Poor Ice rows appear only if a map's data ever holds them (none does today); Poor Ice shows as "Unnamed resource". (#83)

#### Names

- **The game's own names** for every resource, generated from the game's marker tables by a script (the source file's hash is recorded; `--check` compares a fresh run), not typed by hand. (#86, PR 91)
- One function names every resource on the page: legend rows, hover titles, cards and search results. (#86)
- Search matches the display name and also the internal id (typing `azurite` works), and always shows the display name. (#86)
- A loose pickup is titled, for example, "Copper Ore (loose)". (#86)
- A test over every resource subtype of the three maps fails if an internal id would ever show. (#86)

#### Docs

- README, quick start, `docs/map.md` and `docs/console-integration.md` describe both data sources: the Console, and the optional feed reader on the game host (what each gives, and what works without it). (#92, PR 96)

### Changed

- Marks are dimmed by the **gust front's ellipse** along the storm's heading, not a circle. (#85)
- **Resource names changed to the game's**: `AzuriteOre` is Copper Ore, `BasaltOre` Basalt Stone, `BauxiteOre` Aluminum Ore, `DolomiteOre` Carbon Ore, `MagnetiteOre` Iron Ore, `RhyoliteOre` Granite Stone, `SaguaroSeed` Agave Seeds, `FuelCellWreckage` Fuel Cell, and so on. (#86)
- **Scrap-electronics piles are filed under Salvaged Metal** (one row, one picture); **impure fuel under Fuel Cell**. (#87)
- The marker card no longer prints an internal name as its "Name" line (the Polar Sink's rows carried one). (#86)
- Every ore type has a row of its own, named by the game's marker text. (#83)
- Old links that name the old Spice rows still open and show every size of spice field; `spice-idle` keeps its key. (#90)

### Fixed

- **A storm no longer lurches and stands still** between the game's 7-second updates. (#85)
- **No Primrose row on the Deep Desert** (its data has none). (#84)
- **No Spice group on the Polar Sink.** (#82)
- **Polar resources no longer fall under "Other ore".** (#83)
- **Internal names no longer show** where the game's name belongs (`AzuriteOre`, `SaguaroSeed`, `FuelCellWreckage`). (#86)

### Removed

- The old Spice rows **Active blows**, **Bubbling / erupting** and **Idle spice fields**. (#90)
- The **"Other ore"** catch-all row. (#83)
- The **"Salvaged Mechanisms"** row. (#87)

### Pull requests in this release

| PR | What |
|---|---|
| 88 | Storm motion: carry a storm along its measured speed (#85) |
| 87 | Per-map legend: only what each map has (#82, #83, #84) |
| 91 | Names: generated from the game's marker tables, with the game's own lookup order (#86) |
| 89 | Storm zones: gust front, wall and body at measured sizes; Polar Blizzard (#85, #55) |
| 96 | Docs: README and quick start describe the Console and the feed reader (#92) |
| 95 | Nav: the Spice rows by size, with Inactive fields (#90) |
| 102 | Release 0.1.2: version, changelog, README version |

## [0.1.1] - 2026-12-13

### Added

- **Storms reach the map (#73).** The page polls the Console's objects route for storms and Coriolis storms, so a storm no longer waits on the live stream; a failed, malformed or not-ready answer counts as a miss and the storm is dropped only after three. Its drawn heading comes from the game's yaw (degrees, 0 along +x), checked against a recorded storm.
- **Resources per map, with the game's names (#62, #63, #64).** Each map lists only the resources it has (Jasmium in Hagga Basin only; titanium and stravidium in the Deep Desert only), uses the game's display names, and drops resource markers that lie outside the map. A map with no usable frame drops nothing; drops are counted and shown in the status route.
- **Short page links (#69).** A link that hides most of a map is written as `only=` (the kinds shown). Older links read as before.
- **Trial of Aql caves and Sietch Ta'lab are their own kind (#70).** They no longer hide inside the Sietch group.
- **The storm is the maintainer's own cloud, in both looks.** Storms were small, procedural puffs over a guessed 600 m radius. Now a storm is a circle at its point as big as a storm is (the radius default is 4.24 km, `KYNES_STORM_RADIUS_UU`; Hagga Basin's are drawn smaller), drawn with the maintainer's storm drawing: billowing tan dust, a shaded side, soft wispy edges (Survey), washed amber with static, scan lines and torn rows (Thumper). The cloud lays the game's own storm sheets over its layers (two small WebP files, 479 KB together, in `src/map/web/storm/` with a manifest; see `NOTICE`); if one does not load it draws from its layers alone. The game reports a storm's position only, so the shape is a circle with no heading until the feed carries more.
- **A burst of interference round each lightning strike** (Thumper, with the switch on): a few torn rows and specks, faint and short, clipped to a disc round the strike (no more than 67 px across the radius), rising over 60 ms and changing pattern by cross-fade.
- **Storm lightning, off to start (#51).** A new **Storm lightning** switch under Weather (Map display, remembered per map, carried by the page link as `opt=lightning`) draws, in Thumper, now and then a thin branching strike in the storm: a wandering channel that thins toward its end, forks that leave at an angle and stop part way, a faint violet glow in the dust, a flicker with one re-strike, then a slow fade. It is built to be safe for people sensitive to flashing: never more than 3 flashes in any second on the whole page (in fact 2: one strike clock for the view, not one per storm, #56), at least 400 ms between strikes, every rise and fall in brightness takes at least 60 ms, the lit patch is small (the glow in a disc of at most 48 px radius, and the faint interference burst clipped to a disc of at most 67 px radius, both well under the general-flash area of WCAG 2.3.1), the glow is faint and violet, never red. Off to start, never with the system's reduced-motion setting, never in Survey. Own implementation of well-known techniques (midpoint displacement with damped offsets, additive glow, linear fade); the ideas were read from public tutorials and no code was copied.

### Changed

- **Resource markers no longer depend on the other resource switches (#65).** A resource kind never folds into a "+N" plate, kinds sharing a cell stand on fixed spots, the cell width fits the marker budget, and a search counts visible matches only.
- **Labels switch (#67).** With Labels on, a lone place is named from a modest zoom (landmarks from 1.2, caves and big places from 1.6, others from 2.2).
- **Category hover (#66).** Pointing at a category header highlights every marker of every kind it holds.
- **Spice field size (#68).** The hover card says Large, Medium or Small next to the kind when the size is known.
- **Chronicle (#71).** The newest entry has the whole row under the title, up to three lines; the list has a fixed time column.
- **One lightning clock for the whole view (#56).** The flash limit was kept per storm, so two storms in view could together show more than 3 flashes in a second. There is now one strike clock for the page: each strike picks one of the storms on screen and a point inside it (always on screen when a storm is), so the limits hold however many storms are in view. The storm radius default grows from 600 m to 4.24 km.
- **Worms and storms no longer carry a permanent name.** The "Sandworm" and "Sandstorm" names under every worm and storm are gone (the picture says what it is); the name shows on hover or select. Beside a breach only "Breaching" is written; "Has breached" is no longer drawn on the map (the details panel and the Chronicle still say it).
- **Labels are off to start, and the compass has a degree ring.** The Labels switch (Map display) now starts off on every map, so no place has a name on the chart until you turn it on; a name always shows when you hover or select a mark, worms and storms included. The word Breaching and the sector chips do not depend on that switch. Show counts stays off to start, and with it off no number plate of any kind is drawn. The compass in the corner gets a degree ring (a tick every 10 degrees, with N, E, S and W); a remembered choice on a map still wins over the new start state.
- **The sandstorm is a cloud (#43).** "Show storm area" now draws a drifting dust cloud in Survey (tan, with a shaded side and a soft edge) and amber interference in Thumper (grain, scan lines, a slow flicker, an odd torn row), dense out to the published radius and soft beyond it. Marks are drawn on top. Still under reduced motion. A scope change pulled into 0.1.0 by the maintainer under the freeze rule, as the last addition. The cloud drawing is adapted from the maintainer's own map project and released here under the MIT licence with their permission.
- **Thumper storm: static and lightning (#43).** The amber storm has static that changes every few frames, and rows that drop out for a moment. Survey is unchanged; under reduced motion all of it stays still. (Lightning is a separate switch, below.)
- **Plants, water and scrap marks are framed like the ores.** Brittle bush (plant fibre), saguaro, primrose field (water), salvaged plastic and scrap electronics were bare line drawings on a round disc; they are now diamond badges in the same family as the ore marks. The picture notes in the icon manifest say where each comes from.
- **No size letters on spice fields.** The picture already tells the size (large, medium, small), so the L, M and S beside each field are gone.

### Fixed

- **Compass box no longer jumps (#54).** The readout under the compass is always two lines at a fixed size.
- **Sector names no longer cover worm and storm names (#31).** On a phone showing a whole Deep Desert, the lettered sector plates hid half of "Sandworm". Each square of the Deep Desert grid now carries a small notched chip with its name (H4) in its top left corner, drawn with the grid so every mark and name lies on top of it; there is no edge ruler and no large faint letters any more. On a small screen showing the whole map only the first square of each block of nine wears a chip, the rest appear as you zoom in; a chip slides along its square's edges so a square stays readable at any zoom. The nine 3 by 3 blocks have darker edges. Worm and storm names show on hover or select (a first look at the chips; to be refined).
- **First-time hint (#32).** A slim card on a phone; it goes away on the first drag, tap or scroll on the map.
- **Survey contrast (#33).** The layout note, zero-count rows and the Coriolis countdown meet 4.5:1.
- **Count plates (#34).** A plate that would lie under a bigger one moves to another corner of its mark instead of stacking.
- **Text size (#35).** Type and the top and bottom bars follow the browser's text-size setting.
- **Dark system scheme (#36).** With no saved choice, a dark system scheme starts in Thumper; only a click or the S key is remembered.
- **Touch targets (#37).** Controls are at least 44 by 44 on a touch screen of any size, including a wide tablet.
- **Wording (#38).** The status pill says "63 objects", a missing map picture reads "Map picture not available", and the layout name is a small second line on a phone.

## [0.1.0] - 2026-12-09

Kynes starts as its own project. The live map was the `src/map` part of the Mentat repository; it was moved here with its history so it can be run, and added to other tools such as the Dune Docker Console, on its own.

### Added

- **Releases follow the organization's one release scheme (Requirement 34).** Versions are SemVer; a release is an annotated tag `vX.Y.Z` (candidates `vX.Y.Z-beta.N` and `vX.Y.Z-rc.N`) on a commit on `main`; `package.json` and `package-lock.json` hold the target `X.Y.Z` and never the stage; a final is the same commit as the accepted `-rc.N`. `scripts/release-check.js` is the tag check and the pre-tag check, `.github/workflows/release.yml` creates the GitHub release when a tag is pushed, and [docs/RELEASING.md](docs/RELEASING.md) says how. The install steps in the README and `docs/deploy.md` now check out a release tag instead of the moving `main`.

- **Live resource nodes, when the feed provides them.** With `KYNES_FEED_URL` set, the page asks the feed's new `GET /feed/v1/resources?map=...` route for a map's ore, scrap and plant nodes (only while somebody is looking, at most every 30 seconds, with `If-None-Match`). A complete, non-empty, fresh list **replaces** the Console's ore, scrap and plant markers on that map, so Hagga Basin after a Coriolis storm and the re-rolled Deep Desert and Polar Sink show where the nodes are now, not only what a player found. A spent node is drawn dim, with "Spent, back in about 40 to 50 minutes" in its tooltip and dossier (never a countdown), and the Resources group counts say "N nodes, M spent". If the feed has no list, an incomplete one, or stops answering for 10 minutes, the Console's markers are used as before; with no feed nothing changes. The contract is in `docs/map.md` ("Resource nodes").
- `/api/map/data` is sent gzip-compressed when the visitor accepts it, built and compressed once per change, with `Vary: Accept-Encoding` and a separate `ETag` for each encoding. The per-map row cap is 30,000 (was 20,000).
- The fake Console (`npm run map:fake-console`) also serves a fake resource list; `-- --resources 25000` sets how many nodes per map.

- **A per-address request budget for the page, scripts, pictures and `/healthz`.** `KYNES_STATIC_RATE` (old name `MENTAT_MAP_STATIC_RATE`) sets requests per minute per visitor address: default 600, range 10 to 100000. Over the budget the answer is `429` with `Retry-After: 30`. `/api/map/*` keeps its own budget and is not counted here; the two Steam sign-in routes keep their 20 a minute, but sign-out and unknown `/auth/*` paths are not covered by that one (unknown `/auth/*` paths are counted in this budget). A request path with a `..` segment is refused with `400`. A budget is per visitor only when `KYNES_CLIENT_IP_HEADER` and `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1` are set; otherwise every visitor shares the proxy's address and one budget (600 a minute in total). The setting cannot be turned off: `0`, `off`, an out-of-range number or anything that is not a plain whole number (such as `0600`) stops the service at start; a blank value means the default. Connections from the machine itself (loopback, or the machine's own address, decided from the socket and never from a header) are exempt, so local health checks never trip it.

- **Marker icons and counted groups on the chart (#22, and the Thumper part of #15).** One registry (`src/map/web/js/icons.js`, keyed by kind) gives the marker on the chart, the filter row, the hover card, the Chronicle line and the dossier the same picture. A skin changes only the paint: Survey keeps the badges in colour and draws a plain glyph as ink on a parchment disc; Thumper paints every icon in one phosphor green, amber for the dangerous kinds (enemy bases, hazards, worms, storms) and nothing else. A danger also has a ring (not colour alone), and the Sietch a double ring in Thumper so it differs from the Cave. A kind with no icon (listed on purpose, with the reason, in the registry) is a dot: the colour of its group in Survey, a phosphor outline in Thumper. A picture that fails to load is a dot for the moment and is asked for once more. The 70 pictures are the game's own art, in `src/map/web/icons/`, with `MANIFEST.json` (file, source, game texture where recorded, sha256) and a line in `NOTICE`: Funcom art, not covered by the project licence, removed on request. A test fails if the folder and the manifest disagree. Places of the same kind that lie close together are one marker with a count badge (cells about 44, 64 or 90 px wide by zoom, none at high zoom, plain dots with counts when zoomed far out; a search with 150 matches or fewer is never grouped), and every resource marker has its count, a single node too (1). A cell shows at most four markers (dangers, landmarks and spice are never folded; the rest folds into one +N plate), the view at most about 350 (the cell grows), and a lone place sits exactly where it is. Pointing at a marker says "90 x Copper" and the grid square; on a phone a tap says it in the toast and zooms in. Tab on the map steps through the markers in view with a live-region announcement, Enter zooms or opens, and the view is described when it stops changing. The groups are rebuilt once per zoom step. See `docs/map.md` ("Icons", "Groups on the chart", "Keyboard and screen reader").

- **The complete fixed places, from the operator's own game files (#18).** `KYNES_PLACES_FILE` now carries more than extra rows: the Deep Desert can be one list per layout (`"00"` to `"11"`), the page shows the list of the live layout (`KYNES_DD_LAYOUT`) and none while the layout is unknown, and a file that is not valid is refused whole (`map.places.refused`, the last good copy stays) instead of being half read. New kinds with names, groups and filter rows: Overmap landing, Drumsand zone, Trial of Aql (altar, entrance and door, with "Trial of Aql, step N" in the dossier), Pentashield key, Secret door, an Intel group, and Buried Testing Station (marked approximate in its dossier). A place the Console already serves within 90 units is not doubled, including the outposts the Console types as landmarks and the Trial of Aql's caves (the Console's Sietch rows). `journeyStep`, a whole number from 1 to 99, is the one new field the places sanitiser lets through. The dossier shows a place's name when it has one. The help dialog says where fixed places come from and which Deep Desert layout they are. `scripts/places-from-export.js` makes the file from an export (no dependencies; refuses a malformed export and an output folder inside the repository). No data file and no picture is added to this repository.

### Changed

- The map groups small marks into counted bubbles whenever more than 2,500 of them are on screen (before, a search or a hovered panel row turned grouping off at any count), and no longer rings each mark with a halo when more than 400 are shown. A map with tens of thousands of nodes draws in a few milliseconds a frame instead of several hundred.

- **No numbers on the chart by default; counts on hover (#27).** The size of a group's picture already says how rich it is, so the number plates are gone from the chart: the count is in the hover card ("241 x Copper" and the sector), the tap message, the screen-reader text and the Chronicle, all unchanged. A new display switch, **Show counts** (Map display, off to start, remembered per map and carried by the page link), brings the plates back. The folded +N marker keeps its picture, and the L, M or S of a spice field stays. Sizes are unchanged. See `docs/map.md` ("Groups on the chart").

- The map's marker pictures no longer come from the operator's Console install: `scripts/map-icons.txt` and the `--icons` mode of `scripts/sync-map-assets.sh` are gone (the map pictures are still copied the same way), and `/api/map/config` still lists `icons` but the page ignores it. The old grouping rule (a halo ring, a bubble count) is replaced by the groups above.

- **Group pictures grow with their count, and no group is an anonymous circle (#25).** A group's picture is larger the more places it holds, at every zoom including fully zoomed out (20 px for one place, 22 for two, 30 for sixteen, up to 36 px from about a hundred places); the largest resource picture is never larger than a Large spice field at that zoom (one rule, asserted by a test). Spice fields are not grouped and are drawn by size class, Large 36 px, Medium 28, Small 20 (a live flour sand field 26), with an L, M or S on the corner. The marks are pictures at every zoom (the plain dots with counts of the far-out view are gone), a cell shows up to six markers instead of four, and the folded +N plate wears the picture of the largest kind it holds and names it on hover ("+34 more places of 7 more kinds, largest: Copper (9)"). The biggest picture of a cell is drawn first so a small neighbour is never covered, the ring of a cell keeps its pictures apart and inside the cell, and the count plate moves out with the picture's corner. Spice fields, dangers and landmarks do not count against the marker budget, so hundreds of spice fields never coarsen the resource groups. See `docs/map.md` ("Groups on the chart").

### Changed (action needed if you use a client-address header)

- **A named `KYNES_CLIENT_IP_HEADER` now needs `KYNES_CLIENT_IP_HEADER_OVERWRITTEN=1`.** The service refuses to start with the header named alone. The setting states that every request comes through a proxy or tunnel that overwrites the header and that nothing else can reach the port. Only an IP address is accepted from the header, and a list uses its last entry. The old behaviour (trust the first value as sent) let a visitor forge a fresh per-address allowance.
- `KYNES_REQUIRE_TLS` accepts 1/true/yes and 0/false/no/empty; any other value is now a start error instead of silently meaning off.

### Fixed

- The search box shows its clear (x) button when it is filled from a shared link or a reload. Before, a search carried in the address filled the box but left the button hidden, so the map could look empty with no obvious way to clear the search.
- A malformed address (for example a broken percent-encoding under `/assets`) no longer returns a stack trace and install paths. Every error answers a fixed plain text, and the log gets one short line without the stack, at most one per ten seconds. Both unit files set `NODE_ENV=production`.
- README names the right scope for sign-in (a second key with only `ownedmap:read`).
- The personal-identifier guard matches Windows home paths, names a pattern by number instead of printing it, applies the made-up-key excuse to keys only, and scans commit messages of a pull request.
- The commit-message check also catches emoji-prefixed "generated with", `Assisted-by` and look-alike-hyphen trailers.
- A live-stream viewer whose first snapshot overflowed the buffer stayed in the hub for ever; it is now released.
- A linked picture in the assets folder is served only when it stays inside the folder.
- A blank `KYNES_` value no longer shadows the old `MENTAT_MAP_` name.
- The shared security scan workflow is pinned to a commit.

### Added (the starting point)

- `KYNES_<NAME>` settings for everything the service reads; `.env.example` lists them all.
- A `Dockerfile` (Node 22, unprivileged user, no secrets or pictures inside, health check on `/healthz`), `deploy/docker-compose.example.yml` and `deploy/kynes.service` (a generic systemd unit).
- Documentation: README, quick start, deployment guide, Console integration note.
- Its own logger and `redactSecrets` (copied from Mentat, with tests), so the service has one dependency: Express.
- Tests for the settings aliases and for starting the real service with the old names and with the new names.
- CI, security scans, commit-message check and the personal-identifier and picture-size guards.

### Changed (the starting point)

- The settings prefix is `KYNES_` instead of `MENTAT_MAP_`. **The old names still work** as deprecated aliases: a setting given only under its old name is used and the service logs one `map.deprecated_settings` warning (names only). When both are set the new name wins. Nothing else about the service's behaviour changed.
- `package.json`: name `kynes`, Node 22 or newer, Express as the only dependency, a new lock file.
- The detailed reference (`docs/map.md`) no longer describes one particular deployment; deployment notes are generic.

### Unchanged (the starting point)

- `src/map/` (server and `web/` page), the fake Console and the asset sync script behave as they did in Mentat at the point of the move.
- `systemd/mentat-map.service` keeps its name and paths for the installation that already uses it.

### History (the starting point)

The commits before this version are the Mentat repository's history for the files that moved (the map and its tests, scripts and documents) plus the generic project files. Pull request numbers in those messages refer to the Mentat repository.

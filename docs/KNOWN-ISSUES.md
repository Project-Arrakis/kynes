# Known issues

What is wrong or unfinished in the map today, kept honest at every release. The release notes of each version carry a copy of this list as it stood on the day (its "Known issues" section); this file is the living one. If a problem is not here, it is not known: tell us on the issue tracker.

As of 2026-12-25 (version 0.3.5).

## Data

- **Plants are plant spots, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of plant spots, not of plants. For ore and scrap the map does tell live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes that are in the game** (#93). The status says where each map's list comes from (#112). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest short.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in `docs/map.md`).

## Live data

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

## Looks and storms

- **Storm zone sizes are calibrated values, not our own measurements** (#110). The Deep Desert's are fitted to recorded storm crossings, the Hagga Basin's are scaled from them, and none has been cross-checked by Kynes. No storm size has been recorded for the Polar Sink, which uses the Hagga Basin's factors (an estimate); the page says nothing about it on the map or the card.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).

## Phones and narrow windows

- **On a window about 900 to 1,300 px wide the sietch button crowds the map buttons** (#213). On a map with two or more running sietches, the last map button is cut off at the right of its row and is reached by scrolling the row. A map with one sietch is not affected. The design of the sietch picker is still to come.
- **On a 320 px phone at 150 percent text, the first-visit card hides the zoom card while the Alerts strip shows** (#201). The card now sits under the strip, and under a strip of two lines it covers the zoom card until "Got it" is pressed or the map is dragged or tapped. First visit only: the card goes away on the first drag or tap. The layout check does not compare the card with the zoom card.
- **On a phone with a notch held wide, the top bar, the Alerts strip, the first-visit card and the open sheets still use no side safe-area inset** (#204). The status bar and the zoom card keep clear of the notch; a notch at the left edge can still cover the edge of the others. At 640 by 360 with a notch and 150 percent text, the first-visit card has to be scrolled to show its buttons.

## Sign-in and checks

- **Sign-in is still off on the public map, so no player sees their own places there** (#179). The sign-in code and its tests are in the service, but switching it on for players needs the player-map work first, including a keyed hash of the player's id shared with the Console. Where an operator does switch it on, the update to 0.3.2 signs everyone out once and every restart signs everyone out.
- **The page has not been tried on a real phone or in a browser other than Chromium.** Narrow windows are checked in a headless Chromium at sizes down to 320 px wide and at 100, 125 and 150 percent text size, and phones held wide with a simulated notch; touch, a real notch, a phone's own fonts, Safari, Firefox and a screen reader have not been tried. The names a screen reader would read are checked from Chromium's accessibility tree only.
- **The layout check and the bottom bar check are not part of CI** (#204). `scripts/map-layout-check.py` and `scripts/map-bar-check.py` are run by hand before a release; a change that breaks a window size or the bottom bar is not caught by the automatic checks.

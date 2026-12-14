# Known issues

What is wrong or unfinished in the map today, kept honest at every release. The release notes of each version carry a copy of this list as it stood on the day (its "Known issues" section); this file is the living one. If a problem is not here, it is not known: tell us on the issue tracker.

As of 2026-12-13 (version 0.1.3).

## Data

- **Plants are possible places, and plants standing now are not known** (#81). The feed reader lists every place the game put a plant; whether a plant is on a place now (or was picked and has not grown back) is not in the memory it reads, so the map cannot tell. Plant counts are counts of possible plant places, not of plants. The trainer's map has the same limit for plants; for ore and scrap the map tells live from farmed.
- **Resource markers look sparse on the Hagga Basin and the Deep Desert** (#81). The feed reader's list is capped at 25,000 rows per map and plants go first, so a large share of the plants is not drawn. The page says how many ("Plants thinned: N not drawn" under Resources). Ore and scrap are kept whole when the list is complete.
- **The Polar Sink is missing some resource nodes the trainer's map shows** (#93). Its live list is not in use, so the page shows the Console's own list for that map; Glacial Ice and Plant Fiber are the furthest from the trainer's counts.
- **Some Trial of Aql caves may still be filed as plain Sietches** (#70). The Trial of Aql has its own entry, but the caves and Sietch Ta'lab only move there once the optional fixed-places file is made again from the game export (see "Fixed places from the game's files" in [map.md](map.md)).

## Looks and storms

- **Storm zone sizes are our own measurements**, from recorded storm crossings on the Deep Desert, not cross-checked against an outside source. The Hagga Basin's are scaled from them; the Polar Sink's storm size is an estimate.
- **A storm cloud made for each new look is not done.** On the dark Survey and the light Thumper the storm cloud is the Survey cloud in its own dust colour. Storms and blizzards have not been checked on a live storm together with the two newer looks.
- **The Trial of Aql and the exploration objective share one picture** (#24).

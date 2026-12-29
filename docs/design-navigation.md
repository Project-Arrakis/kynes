# Design: the left navigation (#59, steps 1 and 2)

Status: design note for #59, for the 0.5.0 backlog. **Nothing in this note is built**, and nothing in it is planned for 0.4.0. It covers the first two steps of the issue: what the reference map's navigation can do compared with the Atlas panel today, and a review of the panel as rendered. Step 3 (mocks, then small pieces each with tests) comes after the owner picks from the list in section 5.

"The reference map" is the owner's own live map viewer. Only capability names are used here; none of its code or text is copied.

## 1. What the Atlas panel is for

The Atlas is the left panel (a bottom sheet on a phone). One thing it must let a visitor do: **decide what is drawn on the map, and find a known place**. Everything else in it (the Prescience card, saved filters, display options) supports that.

## 2. Capabilities compared

| Capability of the reference navigation | Kynes today |
|---|---|
| Map picker | Has: one button that names the map and sietch, with one list to change them, and `[` and `]`. |
| Level (floor) picker for stations and dungeons | **Missing** (#278). Stations and dungeons are not pages of the map yet. |
| Find a known place: result list nearest first, "matches only" note, a match whose kind is off listed last and a click turns the kind on | Has. |
| Show all / Hide all | Has (the display options stay as they are). |
| Live layer groups with counts (creatures, weather, ships) | Has, for what is public. Live people, infected, other vehicles and buried treasure are not published and are not wanted here. |
| Kind tree: groups, fold, group switch with a half-on state, row switches, counts | Has: eleven groups, "2 of 5 shown". |
| Spice size rows and an Inactive fields switch | Has. |
| Control points group | **No data**: the places export has no such rows. Left out. |
| Travel destinations, player bases | Not applicable (overmap travel and one player's own state). |
| Fixed resource nodes and pickups switches | Missing; depends on the data the feed gives. Not part of this note. |
| Certainty chips (live, saved, possible) | Not applicable: they come from one player's save and from predictions. |
| Terrain picture switch, highlight on hover | Has. |
| Terrain relief and ground height | **Missing** (#279). |
| Resource density layer | **Missing** (#280). |
| Places beyond the picture | Proposed to drop (#134): no source for it. |
| Saved filters: save, delete, default for a map | Has (12 a map, 30 characters). |
| **"Also use on...": copy one saved filter to other maps** | **Missing.** Small, state and UI only. |
| Filters remembered for each map | Has; and the page link carries the filters (`f=`, `hide=`, `show=`, `opt=`, `only=`), which the reference map does not. |
| Start view with a clean selection per map | A difference, not a gap: Kynes starts with everything on except idle spice. Whether a cleaner start is wanted is the question of #29 (overview clutter). |
| Info buttons on option rows with a one-line explanation | **Missing**: plain tooltips only (`title=`), which a touch screen cannot show. |
| Keyboard use (step through markers, pin, leave) | Has. |
| Hide the panel | Has (the rail tab; the sheet on a phone). |
| Readouts under the map: cursor, sector, scale | Has. A Region readout and ground height are missing (#58, #279). |

The real gaps are a short list: floor picker, "Also use on...", info popovers, relief and height, density, and the Region readout (#58). Everything else of the reference that is public already exists in Kynes, and Kynes has the page link and the Thumper look on top. The issue's "same capabilities" is therefore a list of six, not a rebuild.

## 3. The panel as rendered (headless renders, invented data, no map picture)

Looked at on a 1440 by 900 desktop, an 820 by 1100 tablet and a 390 by 844 phone, in Survey (light) and Thumper (dark). Measured with the browser: sizes and font sizes below are real numbers; what was not measured is listed in section 6.

**What works.** One place for everything (search, filters, display, saved filters); the groups fold and remember; the group switch shows a half-on state and counts say "n of m shown"; every control has a name (no unlabelled control in the panel); focus order follows the page (Show all, Hide all, then each group's fold button and switch); fonts in the panel are 12 px or more; the Atlas hides behind one tab on desktop and one button on a phone.

**Findings, most important first.**

1. **The first screen of the panel is not the filters.** On a desktop the Prescience card and the search box take the top 340 of 824 px, so the filters start below the middle. Inside them the Live layers group is open and Points of interest, the group most visitors open the panel for, is closed (27 places) with Spice open under it. A new visitor sees three live rows and has to scroll to find caves and wrecks. *Fix:* open Points of interest first on a first visit (remembered afterwards, as now), and fold the Prescience card to its title when nothing is imminent; keep the card one line high until it is opened.
2. **On a phone the sheet opens to about a third of the screen.** The default height shows the search box, Show all and Hide all, and one and a half rows. The drag handle exists ("Show more or less of the Atlas") but nothing says so. *Fix:* a taller default (about 60 percent) for the first open, or a visible "Drag for more" cue the first time.
3. **Switch size on touch.** The switch itself measures 30 by 16 px and the fold arrow 24 by 28 px on a desktop. The row around a switch is 298 by 30 px; whether the whole row switches it should be confirmed (it is the larger target to use). *Fix:* make the whole row the switch on touch screens and keep 44 px as the minimum height of a row there.
4. **Thumper wraps the row names.** In the Thumper look the monospaced font is wider, and the count text takes its share of the 340 px panel: "Fallen ship" and "Spice field (large)" break onto two lines while the same rows fit in Survey. *Fix:* let the count move under the name only when the name does not fit, or give Thumper's panel a few pixels more width; do not shorten the names.
5. **Tooltips carry the explanations.** Option rows (Inactive fields, Show storm area, Storm lightning, the new Cave size switches) explain themselves only in a tooltip, which touch screens and screen readers do not get reliably. *Fix:* the info popover from section 2: a small "i" button on an option row that opens a one-line explanation in place, reachable by keyboard, closed with Escape, named for a screen reader ("About Inactive fields").
6. **Counts and the half-on state do not say what they count.** "Points of interest 27" and "Spice 4 of 22 shown" use two ways to say a number. *Fix:* one rule: "n" when everything is shown and "n of m shown" otherwise, as the group rows already do; make the group header follow it.

**Clutter at overview zoom** is the subject of #29 and is not repeated here.

## 4. How the panel should treat the two looks

Survey and Thumper keep their own looks (as the issue says). The capabilities in section 2 are the same in both; only colour, type and the shape of the switch differ. The Thumper fix in finding 4 is a width and wrapping rule, not a redesign.

## 5. Proposed order for 0.5.0 (each its own small change, each with tests)

1. First screen: Points of interest open on a first visit; Prescience card folded when nothing is imminent (finding 1).
2. "Also use on...": copy a saved filter to other maps (state only; the kinds a map does not have are dropped and the screen says how many).
3. Info popovers on option rows (finding 5).
4. Touch rows and the phone sheet's first height (findings 2 and 3).
5. Thumper row wrapping (finding 4) and the one count rule (finding 6).
6. The data-dependent items, each with its own design note first: floor picker (#278), relief and height (#279), density (#280), the Region readout (#58).

Left out for good: a Control points group (no data), anything that shows one player's own state or live non-public positions, certainty chips.

## 6. Not checked

- Contrast ratios and reduced motion were not measured in these renders.
- A real screen reader and a real phone were not used; the phone is a 390 px browser window.
- The renders used a fake Console with invented data and no map picture; real data has more places and longer names.
- Whether the whole row of an option switch is the hit target on touch (finding 3).
- The mocks and the owner's preferences (step 3 of the issue) are not part of this note.

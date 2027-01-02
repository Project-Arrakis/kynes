# Real-browser checks

The `browser` job of CI opens the page in Chromium, served against the fake Console, on every pull request. One file, `fief-renewal.spec.js`, also runs in Firefox
and WebKit, because what it checks is up to the browser. All three come with the job's container.

| File | What it checks |
|---|---|
| `layout.spec.js` | At a fixed list of window sizes, at 100 %, 125 % and 150 % text: no panel covers another, none leaves the window, the top bar fits (ported from `scripts/map-layout-check.py`) |
| `bar.spec.js` | The zoom card and the status bar: names, the Cursor and Sector cells, the zoom buttons, contrast in each look (ported from `scripts/map-bar-check.py`) |
| `words.spec.js` | The words about live worms and sandstorms that are paused after a map restart, and a Prescience line under the pointer: pictured and read in each look |
| `mine.spec.js` | A signed-in player's own and shared bases: the marks beside a sub-fief and resource nodes, the legend, the tooltip and the card, in each look |
| `hovers.spec.js` | Controls under the pointer in the two light looks, whose hover colours were under 4.5:1 (#532). |
| `notes-newer.spec.js` | A page left open across an update: the release notes panel says so, pictured in each look |
| `screens.spec.js` | A screenshot of each look at 390, 1024 and 1440 px, with a fixed clock, reduced motion and a frozen world |
| `fiefs.spec.js` | Members' sub-fiefs from an invented folder (`KYNES_FIEFS_DIR`): hover card, details card, search, switch, an entry that is taken away, and a version 2 list with characters on two maps |
| `fief-register.spec.js` | The client of a sub-fief register, against a stand-in of the service in memory: the sign-in token leaves the address before the map writes its link, on an unmarked page too; it is used only in a frame or on a local address; and every call works under the page's own policy |
| `fief-signed-in.spec.js` | Only signed-in members see the sub-fiefs of a register: a visitor who is signed out, a blocked member, a page that stays open past the session, a service that cannot be reached and another member's token; and a page without a register is as it was |
| `fief-renewal.spec.js` | A new sign-in token for a map that is open, with the site around it, the map and a hostile page on three invented sites: no reload, no history entry, the view and what is typed stay, and the hostile page is refused. In Chromium, Firefox and WebKit |
| `fief-panel.spec.js` | "My sub-fiefs", against the same stand-in (`register.js` puts it beside the page): a claim by mouse, by touch and by keyboard alone on both maps, the place that is sent at screen scales 1 to 3, each refusal with the entries kept, a lost answer, a new picture, removal, and every step in four looks and six window sizes with axe. Its page's server has no map pictures |
| `hazards.spec.js` | Hazard areas from an invented places file: the rows and their counts, the name under the pointer, the switch, the pixels in both themes, and the time a frame takes with 600 areas |
| `start.spec.js` | A config refused at the start: the page says so, asks again and opens by itself, or says what to do after the last try |
| `notes.spec.js` | The release notes panel behind the version chip and Help: keyboard and pointer in each look, the unread dot, text only, a page's own addresses, storage that cannot be used |
| `host.spec.js` | The map in a frame with `KYNES_HOST_LAYERS=1`: a page around it adds layers; what is drawn, refused and never kept, picking and selecting, where a picked point lands, how the view moves, and the time a frame takes with 10,000 points |
| `axe.spec.js` | axe on the DOM panels in each look, on a desktop and a phone (the map canvas is hidden, so contrast is read against the page behind it) |

## Running them

The checks need a browser, so `npm test` does not run them. In the container CI uses (the image named in
`.github/workflows/ci.yml`): `npm ci && cd browser && npm ci && npx playwright test`. Elsewhere, after `npx playwright install chromium firefox webkit`,
every check but the screenshots compares like for like; the screenshots do not, because fonts differ between systems.

The checks have their own `package.json` and lock file in this folder. The map's own package files hold only what the
map needs to run, so an update that keeps `node_modules` is not stopped by a change to these checks.

## When a screenshot fails

Download the `browser-report` artifact of the failed run and look at the pictures side by side
(`browser/playwright-report/index.html`). If the change is intended, copy the new picture over the old one in
`browser/screenshots/` and commit it with the change that caused it. If it is a defect, fix it or file an issue:
do not update the picture to make it pass.

Save the new picture as a 256-colour palette PNG before committing it (`pngquant 256`, or Pillow's
`quantize(colors=256, method=MAXCOVERAGE, dither=NONE)`): the org's picture-size check refuses a full-colour PNG
over 64 KB. Look at the saved file too: Pillow's default method takes the green out of the small markers.

The pictures hold only this page and the fake Console's invented world. Never make one against a real server, and
never with game map pictures installed (`KYNES_ASSETS_DIR`).

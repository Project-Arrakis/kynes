#!/usr/bin/env python3
"""The fixed-sizes layout check for the map page (#127): at a fixed list of window sizes and text sizes, no panel covers another and none leaves the window.
The Prescience is a card inside the Atlas on a wide window (it must lie inside it and always be there, and the filters must keep room) and a sheet on a narrow one.

    python3 scripts/map-layout-check.py [BASE_URL] [--shots DIR] [--map KEY]

BASE_URL defaults to http://127.0.0.1:8080/ . It needs a running map (the fake Console is enough: `npm run map:fake-console`) and, on the machine that runs the check,
the Python `playwright` package with a Chromium. It is NOT part of `npm test` (the test suite stays dependency-free): run it on a development or test host.

The text sizes are real: Chromium is started with a larger default font size, so rem sizes and the page's em breakpoints both follow it, as a visitor's browser setting does.

What is checked, in every state: the Atlas (side panel), the map controls (the zoom card, and on a wide window the status bar under the map), the right-hand panel, the Prescience, the top bar and the dock do not overlap one another; the Look panel does not
overlap the Prescience; the top bar's items (the Map style button, the status pill, Help, the tabs) lie in one row inside the bar, overlap one another and the Alerts strip not, and none is squeezed or wraps; the Alerts strip (shown for the check, with its longest sentence) overlaps none of them, except that an open Look popup, and on a narrow window an open sheet or dossier, lie over it by design; on a portrait window narrower than 900 px the strip spans the window between its gaps (the short-window rule is for a phone held wide, #199); nothing is outside the window. The first-run card is a transient note: it is checked against the Alerts strip and the zoom card (they must not overlap, #201), and in the state hint-shown the strip is pressed while the card is shown and must get the press (#199). A size whose top bar and dock alone fill the window
(a phone held wide at a 200 % text size) is listed as SKIP, never as a pass.
The three phone sizes held wide are run a second time as a phone with a notch (#155): the browser is told the safe-area insets such a phone reports (47 px at each side, 21 px
below), the page must get them through env(), and the zoom card and every status bar cell shown must lie inside them; a browser that cannot simulate them is "not run", counted as a failure.

--map KEY opens that map (default DeepDesert, as before). With the fake Console's `--two-sietches`, `--map HaggaBasin` opens a map with two running
sietches, so the sietch button (#213) is in the bar and is checked as a bar item, and the state sietch-open checks its open list stays inside the window.

Exit code: 0 all pass, 1 an overlap, 3 the check could not run (no playwright): that is "not run", not a pass.
"""
import sys

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("NOT RUN: the Python playwright package is not installed")
    sys.exit(3)

SIZES = [
    ("desktop-2560x1440", 2560, 1440), ("desktop-1920x1080", 1920, 1080), ("desktop-1440x900", 1440, 900), ("desktop-1366x768", 1366, 768),
    ("desktop-1280x720", 1280, 720), ("desktop-1024x768", 1024, 768), ("desktop-1000x600", 1000, 600), ("narrow-920x700", 920, 700),
    ("tablet-768x1024", 768, 1024), ("tablet-1024x768", 1024, 768),
    ("phone-412x915", 412, 915), ("phone-390x844", 390, 844), ("phone-375x667", 375, 667), ("phone-360x640", 360, 640), ("phone-320x568", 320, 568),
    ("phone-landscape-844x390", 844, 390), ("phone-landscape-667x375", 667, 375), ("phone-landscape-640x360", 640, 360),
    # A phone with a notch held wide (#155): the browser is told the safe-area insets such a phone reports (both sides, as it does held either way, and the home bar below).
    ("phone-landscape-844x390-notch", 844, 390, "notch"), ("phone-landscape-667x375-notch", 667, 375, "notch"), ("phone-landscape-640x360-notch", 640, 360, "notch"),
]
SAFE_AREA = {"notch": {"top": 0, "left": 47, "right": 47, "bottom": 21}}
# Read back what the page gets from env(): a simulated inset that does not reach the page is "not run", never a pass.
READ_INSETS = """() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.append(d); const cs = getComputedStyle(d); const out = { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) }; d.remove(); return out; }"""
# What must lie inside the safe area across (#155, #204): the zoom card, each cell of the status bar that is shown, the top bar's items, the Alerts strip, the first-visit card, the Map style panel, the dock's buttons and the parts of an open sheet (a bar's or a sheet's background may run under the notch; what is drawn on it may not).
SAFE_ITEMS = """() => { const out = []; const vis = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1; };
  const t = document.getElementById('maptools'); if (t && vis(t)) { const r = t.getBoundingClientRect(); out.push(['the zoom card', r.left, r.right]); }
  for (const c of document.querySelectorAll('#strip .sg')) if (vis(c)) { const r = c.getBoundingClientRect(); out.push(['the status bar cell "' + c.textContent.trim().slice(0, 24) + '"', r.left, r.right]); }
  // #204: the rest of what lies near a side edge. A background may run under the notch (the bar, a sheet, the dock); what is drawn on it may not.
  const lab = (e) => (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().replace(/\\s+/g, ' ').slice(0, 24);
  const add = (what, sel) => { for (const e of document.querySelectorAll(sel)) if (vis(e)) { const r = e.getBoundingClientRect(); out.push([what + ' "' + lab(e) + '"', r.left, r.right]); } };
  add('the top bar item', '#bar .brand, #tabs button, #status, #look-btn, #help-btn, #sietch-btn, #auth > *');
  add('the Alerts strip', '#alerts .alert'); add('the first-visit card', '#hint'); add('the Map style panel', '.look');
  add('the dock button', '#dock .mobile-nav button');
  for (const p of document.querySelectorAll('.panel')) if (vis(p)) for (const c of p.children) if (vis(c)) { const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); out.push(['the open sheet "' + (p.id || p.className) + '", its part "' + lab(c) + '"', r.left + parseFloat(cs.paddingLeft), r.right - parseFloat(cs.paddingRight)]); } // a part that carries its own padding (the Prescience sheet's head and list) is measured at its content
  return out; }"""
TEXT_PX = [16, 20, 24]  # the browser's default font size: 100 %, 125 %, 150 %
STATES = [("default", []), ("sietch-open", ["sietch"]), ("map-open", ["map"]), ("sietch-long-name", ["longname"]), ("prescience-sheet-open", ["presc"]), ("atlas-shut", ["atlas-shut"]), ("look-open", ["look"]), ("prescience-sheet-open-and-look-open", ["presc", "look"]), ("dossier-open", ["dossier"]), ("atlas-sheet-open", ["atlas"]), ("hint-shown", ["hint"])]
PANELS = {"tools": "#maptools", "strip": "#strip", "rail": ".dossier:not([hidden])", "presc": "#prescience", "atlas": "#atlas", "filters": "#filters", "look": ".look", "bar": "#bar", "dock": "#dock", "alerts": "#alerts",
          "home": "#home", "brand": ".brand", "tabs": "#tabs", "auth": "#auth", "pill": "#status", "lookbtn": "#look-btn", "help": "#help-btn", "hint": "#hint", "sietch": "#sietch", "sietchlist": "#sietch-list", "maplist": "#map-list"}
NO_OVERLAP = [("tools", "presc"), ("tools", "atlas"), ("tools", "bar"), ("tools", "dock"), ("tools", "strip"), ("tools", "rail"), ("strip", "atlas"), ("strip", "dock"), ("presc", "bar"), ("presc", "dock"), ("atlas", "dock"), ("look", "presc"), ("strip", "presc"), ("strip", "rail"), ("strip", "look"), ("alerts", "tools"), ("alerts", "strip"), ("alerts", "atlas"), ("alerts", "presc"), ("alerts", "rail"), ("alerts", "look"), ("alerts", "bar"), ("alerts", "dock"), ("alerts", "lookbtn"), ("alerts", "hint"), ("tools", "hint")]
# The Alerts strip (#175) is hidden unless a field in the feed has a time, so a state would pass or fail by the clock of the fake feed. Every state is measured with the strip showing its longest
# sentence (the field is at most 5 min away, the square two characters), so what is checked is the strip's room, never luck. Only a strip that is hidden is shown; the page's own words are left alone.
SHOW_ALERT = """() => { const box = document.getElementById('alerts'); if (!box) return false;
  if (box.hidden) { box.hidden = false; const ico = document.getElementById('alert-ico'); if (ico && !ico.firstChild) { const c = document.createElement('canvas'); c.className = 'ico'; c.width = 20; c.height = 20; ico.append(c); }
    document.getElementById('alert-text').textContent = 'Spice field in H4 erupts in 5 min'; }
  return true; }"""
# A press on the strip while the first-run card is shown (#199): a real click by Playwright (it refuses when another element would take the press), then the strip
# must have had it. The strip shown for the check has no field behind it, so the press moves nothing.
PRESS_ARM = """() => { const b = document.getElementById('alert-go'); if (!b) return false; window.__pressed = 0; b.addEventListener('click', () => { window.__pressed += 1; }); return true; }"""
PRESS_ALERT = "() => window.__pressed || 0"
# The top bar (#126, the two-line Map style button): its items sit in one row inside the bar, overlap nothing, and none is squeezed below the width its own text needs or wraps.
BAR_ITEMS = ["home", "brand", "tabs", "sietch", "auth", "pill", "lookbtn", "help"]
BAR_FIT = """() => { const out = []; const q = (x) => document.querySelector(x); const bar = q('#bar');
  if (bar && bar.scrollWidth > bar.clientWidth + 1) out.push('the top bar is wider than the window (' + (bar.scrollWidth - bar.clientWidth) + ' px over)');
  for (const [name, x] of [['status pill', '#status'], ['Map style button', '#look-btn']]) { const e = q(x); if (!e || getComputedStyle(e).display === 'none') continue;
    if (e.scrollWidth > e.clientWidth + 1) out.push(name + ' is squeezed: its text needs ' + e.scrollWidth + ' px and it has ' + e.clientWidth); }
  const tabs = q('#tabs'); if (tabs && getComputedStyle(tabs).display !== 'none') { const tr = tabs.getBoundingClientRect();
    if (q('#map-list')?.hidden !== false && tabs.scrollWidth > tabs.clientWidth + 1) out.push('the map button is wider than its box by ' + (tabs.scrollWidth - tabs.clientWidth) + ' px (a label is cut off or out of reach)');
    for (const t of tabs.querySelectorAll('#map-btn')) { const r = t.getBoundingClientRect();
      if (r.left < tr.left - 1 || r.right > tr.right + 1) out.push('the map button is not wholly inside its box');
      if (t.scrollWidth > t.clientWidth + 1) out.push('the map button "' + t.textContent + '" is cut: its text needs ' + t.scrollWidth + ' px and it has ' + t.clientWidth);
      const now = t.querySelector('.map-btn-now'); const lh = parseFloat(getComputedStyle(now).lineHeight) || parseFloat(getComputedStyle(now).fontSize) * 1.2;
      if (now.getBoundingClientRect().height > lh * 2.6) out.push('the map name "' + now.textContent + '" wraps to ' + Math.round(now.getBoundingClientRect().height / lh) + ' lines'); }
    if (!q('#map-btn')) out.push('the map button is not in the bar'); }
  const ml = q('#map-list'); if (ml && !ml.hidden) { const lr = ml.getBoundingClientRect(); // the open list (#321): inside the window, every map whole and pressable
    if (lr.left < -1 || lr.right > innerWidth + 1 || lr.bottom > innerHeight + 1) out.push('the open list of maps is not wholly inside the window');
    for (const o of ml.querySelectorAll('button')) { const r = o.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (o.scrollWidth > o.clientWidth + 1) out.push('the list entry "' + o.textContent + '" is cut');
      if (!hit || !o.contains(hit)) out.push('the list entry "' + o.textContent + '" is under something else');
      if (matchMedia('(max-width: 900px), (max-width: 56.25em)').matches && r.height < 43.5) out.push('the list entry "' + o.textContent + '" is under 44 px tall'); } }
  const sb = q('#sietch-btn'); if (sb && !q('#sietch').hidden) { const now = q('#sietch-now'); if (!now || now.clientWidth < 24) out.push('the sietch button has no room for its name (' + (now ? now.clientWidth : 0) + ' px)'); }
  if (sb && !q('#sietch').hidden && bar && tabs && getComputedStyle(bar).display === 'grid') { const sr = sb.getBoundingClientRect(); const tr2 = tabs.getBoundingClientRect(); // phone layout (#222): the button has a row of its own under the maps and fills it
    if (sr.top >= tr2.bottom - 1) { const bs = getComputedStyle(bar); const room = bar.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight);
      if (sr.width < room - 2) out.push('the sietch button is ' + Math.round(sr.width) + ' px wide and its row is ' + Math.round(room) + ' px: it does not fill its row'); } }
  const b = q('#look-btn'); if (b && getComputedStyle(b).display !== 'none') for (const c of b.querySelectorAll('span')) { const cs = getComputedStyle(c); if (cs.display === 'none') continue;
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; const h = c.getBoundingClientRect().height;
    if (h > lh * 1.6) out.push('the Map style button text "' + c.textContent + '" wraps to ' + Math.round(h / lh) + ' lines'); }
  return out; }"""
# The status pill with a long count, as on a busy server: no word broken or cut, at most two lines (it was crushed to "Liv / 14 / obje" beside the version chip
# on a 320 px phone). The page's own words are put back afterwards.
PILL_FIT = """() => { const out = []; const st = document.getElementById('status'); if (!st || getComputedStyle(st).display === 'none') return out;
  const kept = [...st.childNodes]; const unit = Object.assign(document.createElement('span'), { className: 'unit', textContent: ' objects' }); const words = document.createElement('span'); words.append('Live · 1234', unit); st.replaceChildren(words);
  const nodes = [words.firstChild].concat(getComputedStyle(unit).position === 'absolute' ? [] : [unit.firstChild]); const tops = new Set();
  for (const n of nodes) for (const m of n.data.matchAll(/\\S+/g)) { const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const rs = rg.getClientRects();
    if (rs.length > 1) out.push('the status pill breaks the word "' + m[0] + '"'); for (const r of rs) tops.add(Math.round(r.top)); }
  if (tops.size > 2) out.push('the status pill wraps to ' + tops.size + ' lines');
  if (st.scrollWidth > st.clientWidth + 1) out.push('the status pill is cut: its text needs ' + st.scrollWidth + ' px and it has ' + st.clientWidth);
  st.replaceChildren(...kept); return out; }"""
MIN_FILTERS_PX = 120  # a wide window: the filters keep at least this much height beside the Prescience card

RECTS = """(sel) => { const out = {}; for (const [k, s] of Object.entries(sel)) { const e = document.querySelector(s); if (!e) continue;
  const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
  if (e.hidden || cs.display === 'none' || cs.visibility === 'hidden' || r.width < 2 || r.height < 2) continue;
  out[k] = [r.left, r.top, r.right, r.bottom]; } return out; }"""

# A row of the Prescience card that has a place is <li class="go"><button class="presc-go">four cells</button></li>; a row without a place is a plain
# <li> holding the four cells (the shape panels.js builds). Both rows are put in the list for a moment, measured, and the list is put back as it was.
# The name must keep a column wide enough to read and stay within a few lines (a row of the 0.2.0 candidate drew it one letter per line, issue 159).
PRESC_ROWS = """() => {
  const list = document.getElementById('presc-list'); if (!list) return null;
  const keep = [...list.childNodes], wasHidden = list.hidden;
  const cells = (name, place, left) => `<canvas class="ico" width="20" height="20"></canvas><span class="pname">${name}</span><span class="pplace">${place}</span><span class="pleft">${left}</span>`;
  list.innerHTML = `<li class="go"><button type="button" class="presc-go">${cells('Spice field erupts', 'centre', '12 min')}</button></li><li>${cells('Coriolis storm', '', '3 h 17 min')}</li>`;
  list.hidden = false;
  const out = [...list.querySelectorAll('.pname')].map((e) => { const r = e.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(e).lineHeight) || 16; const box = e.parentElement; return { text: e.textContent, width: r.width, lines: r.height / lh, display: getComputedStyle(box).display, offset: r.left - box.getBoundingClientRect().left }; });
  list.replaceChildren(...keep); list.hidden = wasHidden;
  return out; }"""
PRESC_NAME_MIN_PX = 60
PRESC_NAME_MAX_LINES = 3.2
PRESC_ICON_COLUMN_PX = 20  # the first column of a row is the icon; the name starts to its right


def overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0]); h = min(a[3], b[3]) - max(a[1], b[1])
    return (round(w), round(h)) if w > 1 and h > 1 else None


def open_state(pg, narrow, acts):
    for act in acts:
        if act == "presc":
            if narrow: pg.evaluate("document.querySelector('[data-sheet=presc]')?.click()")
        elif act == "look":
            pg.evaluate("document.getElementById('look-btn')?.click()")
        elif act == "dossier":
            pg.evaluate("const d = document.getElementById('dossier'); d.hidden = false; const f = document.createElement('div'); f.style.height = '2000px'; d.appendChild(f); if (matchMedia('(max-width: 900px), (max-width: 56.25em)').matches) document.body.classList.add('sheet-dossier')")
        elif act == "atlas":
            if narrow: pg.evaluate("document.querySelector('[data-sheet=atlas]')?.click()")
        elif act == "hint":
            pg.evaluate("document.getElementById('hint').hidden = false")
        elif act == "longname":
            # a long sietch name (#218): the button must give up its own text (an ellipsis), never the maps' width
            pg.evaluate("const n = document.getElementById('sietch-now'); if (n && !document.getElementById('sietch').hidden) n.textContent = 'Sietch of the Deep Southern Wind Rock'")
        elif act == "sietch":
            pg.evaluate("const b = document.getElementById('sietch-btn'); if (b && !document.getElementById('sietch').hidden) b.click()")
        elif act == "map":
            pg.evaluate("document.getElementById('map-btn')?.click()")
        elif act == "atlas-shut":
            pg.evaluate("document.getElementById('atlas-tab')?.click()")
    pg.wait_for_timeout(500)


def main():
    args = sys.argv[1:]
    shots = None
    if "--shots" in args:
        i = args.index("--shots"); shots = args[i + 1]; del args[i:i + 2]
    start_map = "DeepDesert"
    if "--map" in args:
        i = args.index("--map"); start_map = args[i + 1]; del args[i:i + 2]
    base = (args[0] if args else "http://127.0.0.1:8080/").rstrip("/") + "/"
    fails = 0; skips = 0; runs = 0
    with sync_playwright() as p:
        for text in TEXT_PX:
            br = p.chromium.launch(args=["--no-sandbox", f"--blink-settings=defaultFontSize={text}"])
            for name, w, h, *safe in SIZES:
                inset = SAFE_AREA[safe[0]] if safe else None
                for state, acts in STATES:
                    pg = br.new_page(viewport={"width": w, "height": h})
                    label = f"text {text}px {name} {state}"
                    if inset:
                        try:
                            pg.context.new_cdp_session(pg).send("Emulation.setSafeAreaInsetsOverride", {"insets": inset})
                        except Exception as e:
                            runs += 1; fails += 1; print(f"NOT RUN {label}: this browser cannot simulate a safe area ({str(e).splitlines()[0]}); counted as a failure, not a pass")
                            pg.close(); continue
                    pg.goto(base + "#map=" + start_map); pg.wait_for_timeout(1500)
                    narrow = pg.evaluate("matchMedia('(max-width: 900px), (max-width: 56.25em)').matches")
                    open_state(pg, narrow, acts)
                    pg.mouse.move(w * 0.6, h * 0.5); pg.wait_for_timeout(150)  # the pointer over the map fills the Cursor and the Sector cells: the bar is measured with its longest text
                    if not pg.evaluate(SHOW_ALERT): print(f"FAIL text {text}px {name} {state}: the Alerts strip is not in the page"); fails += 1
                    rects = pg.evaluate(RECTS, PANELS)
                    runs += 1
                    chrome = (rects["bar"][3] - rects["bar"][1] if "bar" in rects else 0) + (rects["dock"][3] - rects["dock"][1] if "dock" in rects else 0) + (rects["strip"][3] - rects["strip"][1] if "strip" in rects else 0)
                    if chrome > h - 60:
                        skips += 1; print(f"SKIP {label}: the top bar, the status bar and the dock alone fill the window ({round(chrome)} of {h} px)")
                        pg.close(); continue
                    bad = []
                    presc_in_atlas = pg.evaluate("!!document.getElementById('prescience')?.closest('#atlas')")
                    if presc_in_atlas != (not narrow): bad.append("the Prescience is not where this layout puts it (a card in the Atlas on a wide window, a sheet on a narrow one)")
                    if presc_in_atlas and "presc" in rects and "atlas" in rects:
                        c, a_ = rects["presc"], rects["atlas"]
                        if c[0] < a_[0] - 1 or c[2] > a_[2] + 1 or c[1] < a_[1] - 1 or c[3] > a_[3] + 1: bad.append("the Prescience card is not inside the Atlas")
                    if not narrow and state != "atlas-shut":
                        if "presc" not in rects: bad.append("the Prescience card is missing (it is always there on a wide window)")
                        if "filters" in rects and rects["filters"][3] - rects["filters"][1] < MIN_FILTERS_PX: bad.append(f"the filters have only {round(rects['filters'][3] - rects['filters'][1])} px beside the Prescience card")
                    if "presc" in rects:
                        for row in pg.evaluate(PRESC_ROWS) or []:
                            if row["width"] < PRESC_NAME_MIN_PX or row["lines"] > PRESC_NAME_MAX_LINES: bad.append(f"the Prescience row '{row['text']}' has its name {round(row['width'])} px wide and {round(row['lines'], 1)} lines tall")
                            if row["display"] != "grid" or row["offset"] < PRESC_ICON_COLUMN_PX: bad.append(f"the Prescience row '{row['text']}' is not laid out as icon, name, place, time (its box is display {row['display']}, its name starts {round(row['offset'])} px from the left)")
                    over = pg.evaluate("(() => { const e = document.getElementById('strip'); const cs = getComputedStyle(e); if (cs.display === 'none') return null; return [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]; })()")
                    if over and (over[0] > 1 or over[1] > 1): bad.append(f"the status bar's cells do not fit in it (over by {over[0]} px across, {over[1]} px down)")
                    for a, b in NO_OVERLAP:
                        if a in rects and b in rects:
                            o = overlap(rects[a], rects[b])
                            # The Alerts strip lies under an open Look popup and under an open sheet or dossier on a narrow window (they are above it, by design: z-index). It must never lie under, or over, anything else.
                            if o and a == "alerts" and (b == "look" or (narrow and b in ("rail", "presc", "atlas"))): continue
                            if o: bad.append(f"{a} over {b} by {o[0]}x{o[1]}")
                    if "alerts" in rects and narrow and h >= w:
                        a_ = rects["alerts"]; gap = pg.evaluate("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 8")
                        if a_[2] - a_[0] < w - 2 * gap - 2: bad.append(f"the Alerts strip is squeezed on a portrait window ({round(a_[2] - a_[0])} px wide of {round(w - 2 * gap)})")
                    if "hint" in acts:
                        if "hint" not in rects: bad.append("the first-run card is not shown in the state hint-shown")
                        elif pg.evaluate(PRESS_ARM):
                            try:
                                pg.click("#alert-go", timeout=2000)
                            except Exception as e:
                                bad.append("the Alerts strip cannot be pressed while the first-run card is shown: " + (next((l.strip() for l in str(e).splitlines() if "intercepts pointer events" in l), None) or str(e).splitlines()[0]))
                            else:
                                if pg.evaluate(PRESS_ALERT) != 1: bad.append("a press on the Alerts strip did not reach it while the first-run card is shown")
                    if inset:
                        got = pg.evaluate(READ_INSETS)
                        if any(abs(got[k] - inset[k]) > 0.5 for k in inset): bad.append(f"the simulated safe area did not reach the page (env() gave {got}, the check set {inset})")
                        for what, l_, r_ in pg.evaluate(SAFE_ITEMS):
                            if l_ < inset["left"] - 1: bad.append(f"{what} lies under the notch at the left ({round(inset['left'] - l_)} px into the {inset['left']} px inset)")
                            if r_ > w - inset["right"] + 1: bad.append(f"{what} lies under the notch at the right ({round(r_ - (w - inset['right']))} px into the {inset['right']} px inset)")
                    for msg in (pg.evaluate(BAR_FIT) or []) + (pg.evaluate(PILL_FIT) or []): bad.append("bar: " + msg)
                    items = [k for k in BAR_ITEMS if k in rects]
                    if "bar" in rects:
                        for k in items:
                            r_, b_ = rects[k], rects["bar"]
                            if r_[1] < b_[1] - 1 or r_[3] > b_[3] + 1: bad.append(f"bar: {k} leaves the top bar (its row is {round(b_[1])} to {round(b_[3])}, the item {round(r_[1])} to {round(r_[3])})")
                    for i_, a in enumerate(items):
                        for b in items[i_ + 1:]:
                            o = overlap(rects[a], rects[b])
                            if o: bad.append(f"bar: {a} over {b} by {o[0]}x{o[1]}")
                    for k, r in rects.items():
                        if k == "filters": continue
                        if r[0] < -1 or r[1] < -1 or r[2] > w + 1 or r[3] > h + 1: bad.append(f"{k} leaves the window")
                    if bad:
                        fails += 1; print(f"FAIL {label}: " + "; ".join(bad))
                        if shots: pg.screenshot(path=f"{shots}/FAIL-{text}-{name}-{state}.png")
                    elif shots: pg.screenshot(path=f"{shots}/{text}-{name}-{state}.png")
                    pg.close()
            br.close()
    print(f"layout check: {runs} runs, {fails} failed, {skips} skipped")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()

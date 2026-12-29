#!/usr/bin/env python3
"""The bottom bar check for the map page (#154): it drives the page in a real browser and reads what shows, not the source text.

    python3 scripts/map-bar-check.py [BASE_URL]

BASE_URL defaults to http://127.0.0.1:8080/ . It needs a running map (the fake Console is enough: `npm run map:fake-console`) and, on the machine that runs it,
the Python `playwright` package with a Chromium. It is NOT part of `npm test` (the test suite stays dependency-free): run it on a development or test host, as the layout check.

What is checked, on a wide window (1280x800, where the Cursor and the Sector cells show):
- names: the zoom card is a group named "Zoom" holding the buttons "Zoom in", "Zoom out" and "Fit the whole map", each button's hover text is its name and then its key,
  and the status bar is a plain element with its text (no group role, no name of its own);
- the Cursor cell on a map with a grid (the Deep Desert): the pointer on the map gives the grid square, then x and y inside the map's bounds, and the Sector cell names the same square;
  the pointer on the canvas but off the map gives a dash in both; the pointer leaving the canvas gives a dash in both;
- the Cursor cell on a map with no grid (the Hagga Basin): x and y and no square; the Sector cell is a dash;
- the zoom card: Zoom in makes the map larger and Zoom out smaller, as the scale bar shows (and the zoom percent, when the map has its picture), and Fit brings back the fitted view;
- contrast: every piece of text in the status bar against the bar's own background is at least 4.5:1, in each of the four looks (Survey light and dark, Thumper dark and light).

Exit code: 0 all pass, 1 a check failed, 3 the check could not run (no playwright, or no map at BASE_URL): that is "not run", not a pass.
"""
import sys

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("NOT RUN: the Python playwright package is not installed")
    sys.exit(3)

W, H = 1280, 800
LOOKS = [("survey", "light"), ("survey", "dark"), ("thumper", "dark"), ("thumper", "light")]
MIN_CONTRAST = 4.5  # the bar's text is 12 px: normal text under WCAG 1.4.3
ZOOM_NAMES = [("zoom-in", "Zoom in", "+"), ("zoom-out", "Zoom out", "-"), ("zoom-fit", "Fit the whole map", "0")]
DASH = "\u2014"
SEP = " \u00b7 "

CELLS = "() => ({ cursor: document.getElementById('cursor').textContent, sector: document.getElementById('sector-read').textContent })"
# the view as it shows: the scale bar's length in pixels for the distance its label names, the zoom percent (a dash while the map has no picture), and z from the page's own link
VIEW = """() => { const bar = document.querySelector('#scale .scale-bar'), label = document.querySelector('#scale .scale-label')?.textContent || '';
  const m = /^([0-9.]+) (m|km)$/.exec(label.trim()); const metres = m ? Number(m[1]) * (m[2] === 'km' ? 1000 : 1) : 0;
  const pct = /^([0-9]+)%$/.exec(document.getElementById('zoom-read').textContent.trim());
  const z = new URLSearchParams(location.hash.slice(1)).get('z');
  return { pxPerM: metres ? bar.getBoundingClientRect().width / metres : 0, pct: pct ? Number(pct[1]) : null, z: z === null ? null : Number(z), label }; }"""
TOP = "([x, y]) => document.elementFromPoint(x, y)?.id || ''"
# every text node shown in the status bar, its colour, and the bar's background (the bar is opaque: var(--solid))
COLOURS = """() => { const bar = document.getElementById('strip'); const out = { bg: getComputedStyle(bar).backgroundColor, text: [] };
  const walk = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { const e = n.parentElement; const t = n.textContent.trim(); if (!t) continue;
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.closest('[aria-hidden="true"]')) continue;
    let hidden = false, opacity = 1; for (let p = e; p; p = p === bar ? null : p.parentElement) { const ps = getComputedStyle(p); if (ps.display === 'none') hidden = true; opacity *= Number(ps.opacity); } if (hidden) continue;
    out.text.push({ text: t.slice(0, 24), color: cs.color, opacity }); }
  return out; }"""


def rgba(s):
    nums = s[s.index("(") + 1:s.index(")")].replace("/", ",").replace(" ", ",").split(",")
    v = [float(x) for x in nums if x]
    return (v + [1.0])[:4] if len(v) == 3 else v[:4]


def lum(c):
    def ch(x):
        x /= 255
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def contrast(fg, bg, opacity=1.0):
    a = fg[3] * opacity
    mixed = [fg[i] * a + bg[i] * (1 - a) for i in range(3)]
    l1, l2 = sorted([lum(mixed), lum(bg)], reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


def numbers(s):
    """'A1 · -1,268,450, 5,000' or '-1,268,450, 5,000' -> (square or None, x, y), or None when it is not that shape."""
    square = None
    if SEP in s:
        square, s = s.split(SEP, 1)
        if len(square) != 2 or square[0] not in "ABCDEFGHI" or square[1] not in "123456789": return None
    parts = s.split(", ")
    if len(parts) != 2: return None
    try:
        return square, int(parts[0].replace(",", "")), int(parts[1].replace(",", ""))
    except ValueError:
        return None


def main():
    base = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080/").rstrip("/") + "/"
    if not base.startswith(("http://", "https://")):
        print("NOT RUN: BASE_URL must be an http or https address of a running map"); sys.exit(3)
    fails = []
    checks = 0

    def check(ok, msg):
        nonlocal checks
        checks += 1
        if not ok:
            fails.append(msg); print("FAIL " + msg, flush=True)
        return ok

    with sync_playwright() as p:
        br = p.chromium.launch(args=["--no-sandbox"])
        ctx = br.new_context(viewport={"width": W, "height": H})
        ctx.add_init_script("try { localStorage.setItem('arrakisSurvey.hint', '1'); } catch (e) {}")  # the first-visit card stays away: it would lie over the map's right side
        pg = ctx.new_page()
        # the maps the server offers, read through the browser's own request context (no other HTTP client)
        res = ctx.request.get(base + "api/map/config", timeout=10000)
        if not res.ok:
            print(f"NOT RUN: the map's config did not load ({res.status})"); br.close(); sys.exit(3)
        maps = {m["key"]: m for m in res.json()["maps"]}

        # ---- names ----
        pg.goto(base + "#map=DeepDesert"); pg.wait_for_timeout(2000)
        card = pg.get_by_role("group", name="Zoom", exact=True)
        check(card.count() == 1, f"names: one group named 'Zoom' (the zoom card), found {card.count()}")
        if card.count() == 1:
            check(card.evaluate("e => e.id") == "maptools", "names: the group named 'Zoom' is the zoom card")
            for bid, name, key in ZOOM_NAMES:
                b = card.get_by_role("button", name=name, exact=True)
                if check(b.count() == 1, f"names: the zoom card holds one button named '{name}', found {b.count()}"):
                    check(b.evaluate("e => e.id") == bid, f"names: the button named '{name}' is #{bid}")
                    title = b.get_attribute("title") or ""
                    check(title == f"{name} ({key})", f"names: the hover text of '{name}' is its name and its key, '{name} ({key})', not '{title}'")
        strip = pg.locator("#strip")
        check(strip.get_attribute("role") is None and strip.get_attribute("aria-label") is None, "names: the status bar is a plain element (no role, no name of its own): it holds no control")
        check("Cursor" in strip.inner_text() and "Sector" in strip.inner_text(), "names: the status bar's own text names its cells")

        # ---- the Cursor cell on a map with a grid ----
        dd = maps.get("DeepDesert")
        if check(dd is not None and dd.get("grid"), "cursor: the Deep Desert is served and has a grid"):
            b = dd["bounds"] if "bounds" in dd else dd
            pg.mouse.move(W * 0.6, H * 0.5); pg.wait_for_timeout(200)
            check(pg.evaluate(TOP, [W * 0.6, H * 0.5]) == "table", "cursor: the middle of the window is the map's canvas")
            c = pg.evaluate(CELLS); got = numbers(c["cursor"])
            if check(got is not None and got[0], f"cursor: on the map with a grid the Cursor cell is a square, then x and y, not '{c['cursor']}'"):
                sq, x, y = got
                check(b["minX"] <= x <= b["maxX"] and b["minY"] <= y <= b["maxY"], f"cursor: x and y ({x}, {y}) lie inside the map's bounds")
                check(c["sector"].startswith(sq + ":"), f"cursor: the Sector cell names the same square ({sq}), not '{c['sector']}'")
            pg.mouse.move(W * 0.62, H * 0.52); pg.wait_for_timeout(200)
            c2 = pg.evaluate(CELLS)
            check(c2["cursor"] != c["cursor"], "cursor: a move of the pointer changes the Cursor cell")
            # the pointer on the canvas but off the map: zoom out until the map is small, then look for a point of the canvas outside it
            for _ in range(5): pg.click("#zoom-out")
            pg.wait_for_timeout(300)
            off = None
            for fx in (0.97, 0.94, 0.9, 0.85, 0.8):
                for fy in (0.12, 0.2, 0.3, 0.5, 0.7, 0.8):
                    pt = [round(W * fx), round(H * fy)]
                    if pg.evaluate(TOP, pt) != "table": continue
                    pg.mouse.move(*pt); pg.wait_for_timeout(120)
                    if numbers(pg.evaluate(CELLS)["cursor"]) is None: off = pt; break
                if off: break
            if check(off is not None, "cursor: a point of the canvas off the map gives a dash in the Cursor cell (none found)"):
                c = pg.evaluate(CELLS)
                check(c["cursor"] == DASH and c["sector"] == DASH, f"cursor: off the map both cells are a dash, not '{c['cursor']}' and '{c['sector']}'")
            pg.click("#zoom-fit"); pg.wait_for_timeout(200)
            pg.mouse.move(W * 0.6, H * 0.5); pg.wait_for_timeout(200)
            check(numbers(pg.evaluate(CELLS)["cursor"]) is not None, "cursor: back on the map the Cursor cell has x and y again")
            box = pg.locator("#maptools").bounding_box(); pt = [round(box["x"] + box["width"] / 2), round(box["y"] + box["height"] / 2)]
            pg.mouse.move(*pt); pg.wait_for_timeout(200)  # over the zoom card: the pointer has left the canvas
            check(pg.evaluate(TOP, pt) != "table", "cursor: the middle of the zoom card is not the canvas")
            c = pg.evaluate(CELLS)
            check(c["cursor"] == DASH and c["sector"] == DASH, f"cursor: the pointer that leaves the map gives a dash in both cells, not '{c['cursor']}' and '{c['sector']}'")

        # ---- the Cursor cell on a map with no grid ----
        hb = maps.get("HaggaBasin")
        if check(hb is not None and not hb.get("grid"), "cursor: the Hagga Basin is served and has no grid"):
            pg.click("#map-btn"); pg.locator('#map-list [data-map="HaggaBasin"]').first.click(); pg.wait_for_timeout(1500)
            pg.mouse.move(W * 0.6, H * 0.5); pg.wait_for_timeout(200)
            c = pg.evaluate(CELLS); got = numbers(c["cursor"])
            check(got is not None and got[0] is None, f"cursor: on a map with no grid the Cursor cell is x and y with no square, not '{c['cursor']}'")
            check(c["sector"] == DASH, f"cursor: on a map with no grid the Sector cell is a dash, not '{c['sector']}'")

        # ---- the zoom card: what shows (the scale bar, and the zoom percent when the map has its picture) and the view the page keeps in its link ----
        pg.click("#map-btn"); pg.click("#tab-DeepDesert"); pg.wait_for_timeout(1500)
        def reading():
            pg.wait_for_timeout(800)  # the page writes its link half a second after the view stops
            return pg.evaluate(VIEW)
        pg.click("#zoom-fit"); fit = reading()
        if check(fit["z"] is not None and fit["pxPerM"], f"zoom: after Fit the page's link has the view and the scale bar has a length, not {fit}"):
            pg.click("#zoom-in"); a = reading()
            check(a["z"] is not None and a["z"] > fit["z"] * 1.2 and a["pxPerM"] > fit["pxPerM"] * 1.2, f"zoom: Zoom in makes the map larger (z {fit['z']} to {a['z']}, the scale bar {fit['pxPerM']:.6f} to {a['pxPerM']:.6f} px a metre)")
            if fit["pct"] is not None: check(a["pct"] is not None and a["pct"] > fit["pct"], f"zoom: Zoom in makes the zoom percent larger ({fit['pct']}% to {a['pct']}%)")
            pg.click("#zoom-in"); a2 = reading()
            pg.click("#zoom-out"); b_ = reading()
            check(b_["z"] is not None and b_["z"] < a2["z"] / 1.2 and b_["pxPerM"] < a2["pxPerM"] / 1.2, f"zoom: Zoom out makes the map smaller (z {a2['z']} to {b_['z']})")
            if a2["pct"] is not None: check(b_["pct"] is not None and b_["pct"] < a2["pct"], f"zoom: Zoom out makes the zoom percent smaller ({a2['pct']}% to {b_['pct']}%)")
            pg.click("#zoom-fit"); f2 = reading()
            check(f2["z"] == fit["z"] and abs(f2["pxPerM"] - fit["pxPerM"]) < fit["pxPerM"] * 0.01, f"zoom: Fit brings back the fitted view (z {fit['z']} and the scale bar {fit['pxPerM']:.6f} px a metre, not z {f2['z']} and {f2['pxPerM']:.6f})")

        # ---- contrast in each look ----
        pg.mouse.move(W * 0.6, H * 0.5); pg.wait_for_timeout(200)  # the cells hold their pointer text
        for theme, mode in LOOKS:
            pg.evaluate(f"document.getElementById('skin-{theme}').click(); document.querySelector('[data-mode=\"{mode}\"]').click()")
            pg.wait_for_timeout(200)
            m = pg.evaluate(COLOURS); bg = rgba(m["bg"])
            check(bg[3] >= 0.99, f"contrast {theme} {mode}: the status bar's background is opaque ({m['bg']})")
            check(len(m["text"]) >= 4, f"contrast {theme} {mode}: the status bar shows its text ({len(m['text'])} pieces)")
            for t in m["text"]:
                r = contrast(rgba(t["color"]), bg, t["opacity"])
                check(r >= MIN_CONTRAST, f"contrast {theme} {mode}: '{t['text']}' is {r:.2f}:1 on the status bar (at least {MIN_CONTRAST}:1)")
            print(f"contrast {theme} {mode}: lowest {min(contrast(rgba(t['color']), bg, t['opacity']) for t in m['text']):.2f}:1 over {len(m['text'])} pieces of text", flush=True)
        br.close()
    print(f"bar check: {checks} checks, {len(fails)} failed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()

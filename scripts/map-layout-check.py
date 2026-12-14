#!/usr/bin/env python3
"""The fixed-sizes layout check for the map page (#127): at a fixed list of window sizes and text sizes, no panel covers another and none leaves the window.

    python3 scripts/map-layout-check.py [BASE_URL] [--shots DIR]

BASE_URL defaults to http://127.0.0.1:8080/ . It needs a running map (the fake Console is enough: `npm run map:fake-console`) and, on the machine that runs the check,
the Python `playwright` package with a Chromium. It is NOT part of `npm test` (the test suite stays dependency-free): run it on a development or test host.

The text sizes are real: Chromium is started with a larger default font size, so rem sizes and the page's em breakpoints both follow it, as a visitor's browser setting does.

What is checked, in every state: the Atlas (side panel), the compass card (HUD), the Chronicle, the top bar and the dock do not overlap one another; the Look panel does not
overlap the Chronicle; nothing is outside the window. The first-run hint is a transient note and is not checked. A size whose top bar and dock alone fill the window
(a phone held wide at a 200 % text size) is listed as SKIP, never as a pass.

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
    ("phone-390x844", 390, 844), ("phone-360x640", 360, 640),
    ("phone-landscape-844x390", 844, 390), ("phone-landscape-667x375", 667, 375), ("phone-landscape-640x360", 640, 360),
]
TEXT_PX = [16, 20, 24]  # the browser's default font size: 100 %, 125 %, 150 %
STATES = [("default", []), ("chronicle-open", ["chron"]), ("atlas-shut", ["atlas-shut"]), ("look-open", ["look"]), ("chronicle-open-and-look-open", ["chron", "look"])]
PANELS = {"hud": "#hud", "chron": "#chron", "atlas": "#atlas", "look": ".look", "bar": "#bar", "dock": "#dock"}
NO_OVERLAP = [("hud", "chron"), ("hud", "atlas"), ("hud", "bar"), ("hud", "dock"), ("chron", "atlas"), ("chron", "bar"), ("chron", "dock"), ("atlas", "dock"), ("look", "chron")]

RECTS = """(sel) => { const out = {}; for (const [k, s] of Object.entries(sel)) { const e = document.querySelector(s); if (!e) continue;
  const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
  if (e.hidden || cs.display === 'none' || cs.visibility === 'hidden' || r.width < 2 || r.height < 2) continue;
  out[k] = [r.left, r.top, r.right, r.bottom]; } return out; }"""


def overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0]); h = min(a[3], b[3]) - max(a[1], b[1])
    return (round(w), round(h)) if w > 1 and h > 1 else None


def open_state(pg, width, acts):
    for act in acts:
        if act == "chron":
            pg.evaluate("(w) => (w > 900 ? document.getElementById('chron-toggle') : document.querySelector('[data-sheet=chron]'))?.click()", width)
        elif act == "look":
            pg.evaluate("document.getElementById('look-btn')?.click()")
        elif act == "atlas-shut":
            pg.evaluate("document.getElementById('atlas-tab')?.click()")
    pg.wait_for_timeout(500)


def main():
    args = sys.argv[1:]
    shots = None
    if "--shots" in args:
        i = args.index("--shots"); shots = args[i + 1]; del args[i:i + 2]
    base = (args[0] if args else "http://127.0.0.1:8080/").rstrip("/") + "/"
    fails = 0; skips = 0; runs = 0
    with sync_playwright() as p:
        for text in TEXT_PX:
            br = p.chromium.launch(args=["--no-sandbox", f"--blink-settings=defaultFontSize={text}"])
            for name, w, h in SIZES:
                for state, acts in STATES:
                    pg = br.new_page(viewport={"width": w, "height": h})
                    pg.goto(base + "#map=DeepDesert"); pg.wait_for_timeout(1500)
                    open_state(pg, w, acts)
                    rects = pg.evaluate(RECTS, PANELS)
                    label = f"text {text}px {name} {state}"
                    runs += 1
                    chrome = (rects["bar"][3] - rects["bar"][1] if "bar" in rects else 0) + (rects["dock"][3] - rects["dock"][1] if "dock" in rects else 0)
                    if chrome > h - 60:
                        skips += 1; print(f"SKIP {label}: the top bar and the dock alone fill the window ({round(chrome)} of {h} px)")
                        pg.close(); continue
                    bad = []
                    for a, b in NO_OVERLAP:
                        if a in rects and b in rects:
                            o = overlap(rects[a], rects[b])
                            if o: bad.append(f"{a} over {b} by {o[0]}x{o[1]}")
                    for k, r in rects.items():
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

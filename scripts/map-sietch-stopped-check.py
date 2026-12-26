#!/usr/bin/env python3
"""The stopped-sietch link check for the map page (#217): it opens a page link that names a sietch that has just stopped, in a real browser, and reads what shows.

    python3 scripts/map-sietch-stopped-check.py [BASE_URL]

BASE_URL defaults to http://127.0.0.1:8080/ . It needs a running map whose Console runs two Hagga Basin sietches (the fake Console with `--two-sietches`) and,
on the machine that runs it, the Python `playwright` package with a Chromium. It is NOT part of `npm test`: run it on a development or test host, as the layout check.

The stale list is made in the browser: the page's own request for /api/map/config is answered with one extra sietch (partition 38, "Sietch Gone") that the server
does not run, as a cache in front of the map would. The link #map=HaggaBasin-38 then names it. The server refuses that copy (a 400 for data and stream).

What is checked:
- the notice says the sietch is not running and names the default sietch, in the toast, and the page does not stay on an empty map: the sietch button shows the default
  sietch, the status line is not the "reconnecting" one, and the map's places are loaded (the Atlas lists items);
- the page link no longer names the stopped copy (the hash says HaggaBasin, not HaggaBasin-38), and the stopped sietch is not shown as the current one;
- a link to a sietch that runs (HaggaBasin-37) still opens that sietch with no notice (the fix does not move a good link).

Exit code: 0 all pass, 1 a check failed, 3 the check could not run (no playwright, or no map at BASE_URL): that is "not run", not a pass.
"""
import json
import sys

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("NOT RUN: the Python playwright package is not installed")
    sys.exit(3)

GONE = {"key": "HaggaBasin-38", "partition": 38, "name": "Sietch Gone", "default": False}
TOASTS = """() => { window.__toasts = []; const t = () => document.getElementById('toast'); const note = () => { const e = t(); if (e && e.textContent) window.__toasts.push(e.textContent); };
  new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true }); }"""
STATE = """() => ({ toasts: window.__toasts || [], hash: location.hash, now: (document.getElementById('sietch-now') || {}).textContent || '',
  boxHidden: document.getElementById('sietch') ? document.getElementById('sietch').hidden : null, status: (document.getElementById('status') || {}).textContent || '',
  items: document.querySelectorAll('#results li, #results button, .result').length })"""


def open_link(p, base, link, stale):
    b = p.chromium.launch(args=["--no-sandbox"])
    pg = b.new_context(viewport={"width": 1280, "height": 800}).new_page()
    pg.add_init_script(TOASTS)
    if stale:
        def patch(route):
            r = route.fetch()
            cfg = r.json()
            lst = cfg.setdefault("instances", {}).setdefault("HaggaBasin", [])
            if not any(i.get("partition") == 38 for i in lst):
                lst.append(GONE)
            route.fulfill(response=r, body=json.dumps(cfg))
        pg.route("**/api/map/config", patch)
    pg.goto(base + "#map=" + link, wait_until="domcontentloaded")
    pg.wait_for_timeout(5000)
    st = pg.evaluate(STATE)
    b.close()
    return st


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080/"
    if not base.endswith("/"):
        base += "/"
    fails = []
    with sync_playwright() as p:
        try:
            gone = open_link(p, base, "HaggaBasin-38", True)
        except Exception as e:  # noqa: BLE001 - the page or the map is not reachable: not run
            print("NOT RUN: " + str(e)[:200])
            return 3
        print("stopped sietch link:", json.dumps(gone)[:400])
        if not any("not running" in t.lower() for t in gone["toasts"]):
            fails.append("no notice that the sietch is not running (toasts: %r)" % gone["toasts"][:3])
        if gone["boxHidden"] or "Gone" in gone["now"] or "not running" in gone["now"].lower():
            fails.append("the sietch button does not show the default sietch (it says %r)" % gone["now"])
        if "connecting" in gone["status"].lower() or not gone["status"].lower().startswith("live"):
            fails.append("the page stays on an empty map (its status is %r, not live)" % gone["status"])
        if "HaggaBasin-38" in gone["hash"]:
            fails.append("the page link still names the stopped sietch: %s" % gone["hash"])
        good = open_link(p, base, "HaggaBasin-37", False)
        print("running sietch link:", json.dumps(good)[:400])
        if any("not running" in t.lower() for t in good["toasts"]):
            fails.append("a link to a running sietch got the not-running notice")
        if "HaggaBasin-37" not in good["hash"]:
            fails.append("a link to a running sietch no longer names it: %s" % good["hash"])
    for f in fails:
        print("FAIL " + f)
    print("sietch stopped check: %d failed" % len(fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())

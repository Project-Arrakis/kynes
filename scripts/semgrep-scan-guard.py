#!/usr/bin/env python3
"""Fail the Semgrep job unless the scan really ran (#298, after #292).

`semgrep scan --error` exits 0 for a run that used no rules, scanned no files, or could not read or parse some of them (a timeout, a syntax error).
This reads the scan's JSON output (`--json-output`, with `--time` so that the rules that ran are listed) and exits 1 unless:
  * the JSON is an object with the keys it needs (a missing key is a failure, never a pass);
  * at least one rule ran and at least one file was scanned;
  * every error Semgrep reported is the one known, harmless kind: partial parsing of the shell blocks inside the workflow files
    (Semgrep's own syntax warning for `run:` scripts), and only under .github/workflows/. Anything else (a timeout, a file that did not parse, an unknown error) fails.
A finding is not this script's concern: `semgrep scan --error` has already failed the job before this step runs.
"""
import json
import sys

ALLOWED_PARTIAL_PREFIX = ".github/workflows/"


def fail(msg):
    print(f"semgrep-scan-guard: {msg}", file=sys.stderr)
    sys.exit(1)


def error_name(err):
    t = err.get("type") if isinstance(err, dict) else None
    if isinstance(t, list) and t:
        return str(t[0])
    return str(t)


def error_paths(err):
    t = err.get("type")
    if isinstance(t, list) and len(t) > 1 and isinstance(t[1], list):
        return [p.get("path", "") for p in t[1] if isinstance(p, dict)]
    return []


def main(argv):
    if len(argv) != 2:
        fail("usage: semgrep-scan-guard.py <semgrep-json-output>")
    try:
        with open(argv[1], encoding="utf-8") as f:
            doc = json.load(f)
    except (OSError, ValueError) as e:
        fail(f"cannot read the scan's JSON output: {type(e).__name__}")
    if not isinstance(doc, dict):
        fail("the scan's JSON output is not an object")
    try:
        scanned = doc["paths"]["scanned"]
        rules = doc["time"]["rules"]
        errors = doc["errors"]
    except (KeyError, TypeError):
        fail("the scan's JSON output lacks paths.scanned, time.rules or errors (was the scan run with --time?)")
    if not isinstance(scanned, list) or not isinstance(rules, list) or not isinstance(errors, list):
        fail("paths.scanned, time.rules and errors must be lists")
    if len(rules) == 0:
        fail("no rule ran")
    if len(scanned) == 0:
        fail("no file was scanned")
    bad = []
    for err in errors:
        name = error_name(err)
        paths = error_paths(err)
        if name == "PartialParsing" and paths and all(p.startswith(ALLOWED_PARTIAL_PREFIX) for p in paths):
            continue
        bad.append(f"{name} {', '.join(paths[:3])}".strip())
    if bad:
        fail(f"{len(bad)} scan error(s) that are not the known workflow-shell warnings: " + "; ".join(sorted(set(bad))[:8]))
    print(f"semgrep-scan-guard: ok, {len(rules)} rules ran over {len(scanned)} files ({len(errors)} known warnings)")


main(sys.argv)

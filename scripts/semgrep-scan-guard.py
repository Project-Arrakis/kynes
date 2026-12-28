#!/usr/bin/env python3
"""Fail the Semgrep job unless the scan really ran (#298, after #292).

`semgrep scan --error` exits 0 for a run that loaded no rules, scanned no files, or could not read or parse some of them (a timeout, a syntax error).
This reads the scan's JSON output (`--json-output`, with `--time` so that the rules loaded are listed; that is the rules loaded for the run, which can be
more than the rules that matched a file) and exits 1 unless:
  * the JSON is an object with the keys it needs (a missing or malformed key is a failure, never a pass);
  * at least one rule was loaded and at least one file was scanned;
  * there is no finding (a second lock behind `--error`, which already fails the job on one);
  * every error Semgrep reported is the one known, harmless kind: partial parsing of the shell blocks inside the workflow files
    (Semgrep's own syntax warning for `run:` scripts), and only for a .yml or .yaml file under .github/workflows/ (no `..` segment, no backslash).
    Anything else (a timeout, a file that did not parse, an unknown error, a malformed entry) fails.
Every failure prints one `semgrep-scan-guard:` line and exits 1; a malformed input never ends in a traceback.
"""
import json
import sys

ALLOWED_PARTIAL_PREFIX = ".github/workflows/"
ALLOWED_SUFFIXES = (".yml", ".yaml")


def fail(msg):
    print(f"semgrep-scan-guard: {msg}", file=sys.stderr)
    sys.exit(1)


def error_name(err):
    t = err.get("type") if isinstance(err, dict) else None
    if isinstance(t, list) and t:
        return str(t[0])
    return str(t)


def error_paths(err):
    """The paths an error names, or None when the entry is not shaped as Semgrep writes it."""
    if not isinstance(err, dict):
        return None
    t = err.get("type")
    if not (isinstance(t, list) and len(t) > 1 and isinstance(t[1], list)):
        return []
    out = []
    for p in t[1]:
        if not isinstance(p, dict) or not isinstance(p.get("path"), str):
            return None
        out.append(p["path"])
    return out


def workflow_file(path):
    if not path.startswith(ALLOWED_PARTIAL_PREFIX) or not path.endswith(ALLOWED_SUFFIXES):
        return False
    if "\\" in path or ".." in path.split("/"):
        return False
    return len(path) > len(ALLOWED_PARTIAL_PREFIX) + len(".yml")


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
        results = doc["results"]
    except (KeyError, TypeError):
        fail("the scan's JSON output lacks paths.scanned, time.rules, errors or results (was the scan run with --time?)")
    if not all(isinstance(v, list) for v in (scanned, rules, errors, results)):
        fail("paths.scanned, time.rules, errors and results must be lists")
    if len(rules) == 0:
        fail("no rule was loaded")
    if len(scanned) == 0:
        fail("no file was scanned")
    if len(results) != 0:
        fail(f"{len(results)} finding(s) in the results")
    bad = []
    for err in errors:
        name = error_name(err)
        paths = error_paths(err)
        if name == "PartialParsing" and paths and all(workflow_file(p) for p in paths):
            continue
        bad.append(f"{name} {', '.join(paths[:3]) if paths else ''}".strip())
    if bad:
        fail(f"{len(bad)} scan error(s) that are not the known workflow-shell warnings: " + "; ".join(sorted(set(bad))[:8]))
    print(f"semgrep-scan-guard: ok, {len(rules)} rules loaded, {len(scanned)} files scanned, {len(errors)} known warnings")


main(sys.argv)

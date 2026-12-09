#!/usr/bin/env bash
# Blocks personal paths, private addresses and host names from the tracked files of this repository, and from the
# commit messages (and author and committer lines) of a range of commits.
#
# Generic scanners look for things that have the shape of a secret. This guard looks for things that are not secrets
# but identify one person's machines: a home folder path, a private LAN address, a real host name. The built-in list
# below is generic. Real values of your own (host names, public addresses) must never be written in this public file,
# so add them as extra patterns instead:
#   - in CI: the repository secret PERSONAL_IDENTIFIER_DENYLIST (one extended regular expression per line);
#   - locally: the same lines in the file .personal-identifiers.local (ignored by git), or in the environment variable
#     KYNES_GUARD_EXTRA.
# The output names a pattern only by its number ("built-in pattern 2", "extra pattern 1"), never by its text, because
# an extra pattern is itself the private value.
#
#   bash tests/no-personal-identifiers.sh                       the tracked files
#   bash tests/no-personal-identifiers.sh --commits A..B        the tracked files and the commits of the range A..B
set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || echo "$(dirname "$0")/..")"

range=""
case "${1:-}" in
  "") ;;
  --commits)
    [ -n "${2:-}" ] || { echo "usage: $0 [--commits <git-range>]" >&2; exit 2; }
    range=$2
    ;;
  *) echo "usage: $0 [--commits <git-range>]" >&2; exit 2 ;;
esac

PATTERNS=(
  '192\.168\.[0-9]{1,3}\.[0-9]{1,3}'          # 1: a home LAN address
  '[A-Za-z]:[\/]{1,2}Users[\/]{1,2}[A-Za-z]' # 2: a Windows home folder (C:\Users\name, C:/Users/name, JSON-escaped C:\Users\name)
  '/Users/[a-z][A-Za-z0-9._-]+/'                # 3: a macOS home folder
  '/home/[a-z][a-z0-9_-]+/(projects|Documents|Downloads|Desktop)'  # 4: a Linux home folder
  'dak_[0-9a-f]{8}_[A-Za-z0-9_-]{24,}'          # 5: something shaped like a real Console key (the tests use made-up ones)
)
LABELS=("built-in pattern 1" "built-in pattern 2" "built-in pattern 3" "built-in pattern 4" "built-in pattern 5")
KEY_PATTERN_INDEX=4
extra=0
add_extra() { extra=$((extra + 1)); PATTERNS+=("$1"); LABELS+=("extra pattern $extra"); }
if [ -n "${KYNES_GUARD_EXTRA:-}" ]; then
  while IFS= read -r line; do if [ -n "$line" ]; then add_extra "$line"; fi; done <<< "$KYNES_GUARD_EXTRA"
fi
if [ -f .personal-identifiers.local ]; then
  while IFS= read -r line; do if [ -n "$line" ] && [[ "$line" != \#* ]]; then add_extra "$line"; fi; done < .personal-identifiers.local
fi

list_files() {
  if git rev-parse --git-dir >/dev/null 2>&1; then git ls-files -z; else find . -type f -not -path "./node_modules/*" -not -path "./.git/*" -print0 | sed -z "s#^./##"; fi
}

# Does the text on stdin hold something the pattern with this index forbids? Only the key pattern has an excuse, and
# the excuse is narrow: the all-zeros and all-ones prefixes of the made-up keys of the tests and the fake Console.
# A line that also holds any other forbidden value is caught by that other pattern.
text_hits() {
  local index=$1 hits
  # Collect the hits first: "grep -q" at the end of a pipe would end the pipe early and, with pipefail, read as a miss.
  if [ "$index" -eq "$KEY_PATTERN_INDEX" ]; then
    # Judge each key on its own (-o), so a made-up key on a line does not excuse a real-looking one next to it.
    hits=$(grep -Eo -- "${PATTERNS[$index]}" | grep -Ev '^dak_[01]{8}_' || true)
  else
    hits=$(grep -E -- "${PATTERNS[$index]}" || true)
  fi
  [ -n "$hits" ]
}

echo "== Personal identifier guard =="
found=0
# Tracked files only, and not this script (it holds the patterns), the lock file or binary files.
while IFS= read -r -d '' file; do
  case "$file" in
    tests/no-personal-identifiers.sh|package-lock.json) continue ;;
  esac
  [ -f "$file" ] || continue
  grep -Iqs . "$file" || continue
  for index in "${!PATTERNS[@]}"; do
    if text_hits "$index" < "$file"; then
      echo "BLOCKED: $file matches a personal-identifier pattern (${LABELS[$index]})"
      found=1
    fi
  done
done < <(list_files)

if [ -n "$range" ]; then
  while IFS= read -r sha; do
    # The author and committer name and address are scanned with the message: an extra pattern may hold an address.
    message=$(git log -1 --format='%an <%ae>%n%cn <%ce>%n%B' "$sha")
    for index in "${!PATTERNS[@]}"; do
      if text_hits "$index" <<< "$message"; then
        echo "BLOCKED: commit ${sha:0:12} (message or author line) matches a personal-identifier pattern (${LABELS[$index]})"
        found=1
      fi
    done
  done < <(git rev-list --no-merges "$range")
fi

if [ "$found" -ne 0 ]; then
  echo
  echo "Replace the value with a documentation placeholder (an example.org name, a 10.0.0.x address, <path>)."
  if [ -n "$range" ]; then echo "For a commit message: reword the commit (git commit --amend / git rebase)."; fi
  exit 1
fi
echo "No personal identifiers found."

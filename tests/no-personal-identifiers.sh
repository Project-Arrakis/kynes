#!/usr/bin/env bash
# Blocks personal paths, private addresses and host names from the tracked files of this repository.
#
# Generic scanners look for things that have the shape of a secret. This guard looks for things that are not secrets
# but identify one person's machines: a home folder path, a private LAN address, a real host name. The built-in list
# below is generic. Real values of your own (host names, public addresses) must never be written in this public file,
# so add them as extra patterns instead:
#   - in CI: the repository secret PERSONAL_IDENTIFIER_DENYLIST (one extended regular expression per line);
#   - locally: the same lines in the file .personal-identifiers.local (ignored by git), or in the environment variable
#     KYNES_GUARD_EXTRA.
#
#   bash tests/no-personal-identifiers.sh
set -euo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null || echo "$(dirname "$0")/..")"

PATTERNS=(
  '192\.168\.[0-9]{1,3}\.[0-9]{1,3}'          # a home LAN address
  '[A-Za-z]:\Users\[A-Za-z]'                  # a Windows home folder
  '/Users/[a-z][A-Za-z0-9._-]+/'                # a macOS home folder
  '/home/[a-z][a-z0-9_-]+/(projects|Documents|Downloads|Desktop)'
  'dak_[0-9a-f]{8}_[A-Za-z0-9_-]{24,}'          # something shaped like a real Console key (the tests use made-up ones)
)
if [ -n "${KYNES_GUARD_EXTRA:-}" ]; then
  while IFS= read -r line; do [ -n "$line" ] && PATTERNS+=("$line"); done <<< "$KYNES_GUARD_EXTRA"
fi
if [ -f .personal-identifiers.local ]; then
  while IFS= read -r line; do [ -n "$line" ] && [[ "$line" != \#* ]] && PATTERNS+=("$line"); done < .personal-identifiers.local
fi

list_files() {
  if git rev-parse --git-dir >/dev/null 2>&1; then git ls-files -z; else find . -type f -not -path "./node_modules/*" -not -path "./.git/*" -print0 | sed -z "s#^./##"; fi
}

echo "== Personal identifier guard =="
found=0
# Tracked files only, and not this script (it holds the patterns), the lock file or binary files.
while IFS= read -r -d '' file; do
  case "$file" in
    tests/no-personal-identifiers.sh|package-lock.json) continue ;;
  esac
  for pattern in "${PATTERNS[@]}"; do
    # The all-zeros and all-ones prefixes are the made-up keys of the tests and the fake Console.
    if grep -Iqs -E -- "$pattern" "$file"; then
      hits=$(grep -In -E -- "$pattern" "$file" | grep -Ev 'dak_[01]{8}_' || true)
      if [ -n "$hits" ]; then
        echo "BLOCKED: $file matches a personal-identifier pattern ($pattern)"
        found=1
      fi
    fi
  done
done < <(list_files)

if [ "$found" -ne 0 ]; then
  echo
  echo "Replace the value with a documentation placeholder (an example.org name, a 10.0.0.x address, <path>)."
  exit 1
fi
echo "No personal identifiers found."

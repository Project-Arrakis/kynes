#!/usr/bin/env bash
# Rejects commit messages that carry an AI or co-author trailer.
#
#   scripts/check-commit-messages.sh <git-range>      e.g. origin/main..HEAD (what CI runs on a pull request)
#   scripts/check-commit-messages.sh --file <file>    one message file (the commit-msg hook)
#
# Exit 0 when every message is clean, 1 when one is not, 2 on a usage error.
set -euo pipefail

# One extended regular expression, matched case-insensitively against message lines. The "generated with/by" form is
# not anchored to the start of the line, because it usually follows an emoji or a link marker.
BAD='^[[:space:]]*(co-authored-by[[:space:]]*:|assisted-by[[:space:]]*:.*(claude|copilot|chatgpt|gemini|codex|cursor)|signed-off-by[[:space:]]*:.*(claude|copilot|chatgpt|gemini|codex)|.*<noreply@anthropic\.com>)|(^|[^[:alnum:]])generated[[:space:]]+(with|by)[[:space:]].*(claude|copilot|chatgpt|gemini|codex|cursor)'

# Turn the look-alike hyphens (U+2010 to U+2015, U+2212) into a plain one, so a Co-Authored-By written with one of
# them cannot slip through.
normalize() {
  sed -e 's/\xe2\x80[\x90-\x95]/-/g' -e 's/\xe2\x88\x92/-/g'
}

check_text() {
  local label=$1 text
  text=$(printf '%s\n' "$2" | LC_ALL=C normalize)
  if printf '%s\n' "$text" | grep -Eiq -- "$BAD"; then
    echo "REJECTED: $label has a co-author or AI trailer:" >&2
    printf '%s\n' "$text" | grep -Ein -- "$BAD" | sed 's/^/    /' >&2
    return 1
  fi
  return 0
}

if [[ "${1:-}" == "--file" ]]; then
  [[ -n "${2:-}" && -f "$2" ]] || { echo "usage: $0 --file <message-file>" >&2; exit 2; }
  # Lines starting with # are comments in a commit message file.
  check_text "the commit message" "$(grep -v '^#' "$2" || true)" || exit 1
  exit 0
fi

range=${1:-}
[[ -n "$range" ]] || { echo "usage: $0 <git-range> | --file <file>" >&2; exit 2; }

status=0
while IFS= read -r sha; do
  # --no-merges: GitHub's own merge commits are not authored text.
  body=$(git log -1 --format=%B "$sha")
  check_text "commit ${sha:0:12}" "$body" || status=1
done < <(git rev-list --no-merges "$range")

if [[ $status -eq 0 ]]; then
  echo "Commit messages are clean."
else
  echo "Rewrite the commit message(s) without the trailer (git commit --amend / git rebase)." >&2
fi
exit $status

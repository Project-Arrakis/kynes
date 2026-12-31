#!/usr/bin/env bash
# Copies the map pictures from a Dune Docker Console install into the folder the map service serves (KYNES_ASSETS_DIR).
#
# The map pictures are the game's art. They are NOT stored in this repository: each operator copies them from their own
# Console install, so nothing is redistributed from here. (The small marker icons are different: they ship with the page, in
# src/map/web/icons/, and need no copying.)
#
#   scripts/sync-map-assets.sh <console-images-dir> <assets-dir>
#   e.g. scripts/sync-map-assets.sh <dune-docker>/console/web/public/images/maps /var/lib/kynes/assets
set -euo pipefail

src="${1:-}"
dst="${2:-}"
if [[ -z "$src" || -z "$dst" ]]; then
  echo "usage: $0 <console-images-dir> <target-dir>" >&2
  exit 2
fi
if [[ ! -d "$src" ]]; then
  echo "source folder not found: $src" >&2
  exit 1
fi

mkdir -p "$dst"
count=0
shopt -s nullglob

for f in "$src"/*.webp "$src"/*.png; do
  name="$(basename "$f")"
  # Only plain file names the service will serve; nothing else is copied.
  [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]] || continue
  install -m 0644 "$f" "$dst/$name"
  count=$((count + 1))
done
echo "copied $count pictures to $dst"
# The map draws a picture as .webp or .png, and counts no other type (#447): each picture has its rectangle. The Hagga Basin's two are not the same
# picture (.webp from Console v1.4.75, .png before), so with both there the Console's is drawn; the other maps draw the .webp.
for need in hagga-basin deep-desert polar-sink; do
  if [[ ! -f "$dst/$need.webp" && ! -f "$dst/$need.png" ]]; then
    echo "warning: no $need.webp or $need.png picture found; that map will show without art" >&2
  elif [[ -f "$dst/$need.webp" && -f "$dst/$need.png" ]]; then
    if [[ "$need" == hagga-basin ]]; then
      echo "note: $dst has $need.webp and $need.png; the map draws the one your Console ships (the .webp until the Console has answered)" >&2
    else
      echo "note: $dst has $need.webp and $need.png; the $need.webp is drawn" >&2
    fi
  fi
done

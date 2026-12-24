#!/usr/bin/env bash
# #60 Regenerates the PWA icons in static/icons/ from the favicon (src/lib/assets/favicon.svg).
# Needs rsvg-convert (librsvg). Run from the repo root: bash scripts/generate-pwa-icons.sh
set -euo pipefail

src=src/lib/assets/favicon.svg
out=static/icons
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$out"

# The wrench glyph of the favicon, without its rounded background.
glyph=$(grep -o '<g .*</g>' "$src" | sed -E 's/<g transform="[^"]*"/<g/')

# Full-bleed square (no transparent corners) with the glyph scaled into the centre.
# scale 0.72 matches the favicon; 0.56 keeps the glyph inside the maskable safe zone (80 % circle).
square() {
	local scale=$1 offset
	offset=$(awk "BEGIN { print (256 - 256 * $scale) / 2 }")
	printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" fill="#1f1f1f"/><g transform="translate(%s %s) scale(%s)">%s</g></svg>' \
		"$offset" "$offset" "$scale" "$glyph" >"$tmp/square-$scale.svg"
}
square 0.72
square 0.56

for size in 192 512; do
	rsvg-convert -w $size -h $size "$src" -o "$out/icon-$size.png"
	rsvg-convert -w $size -h $size "$tmp/square-0.56.svg" -o "$out/maskable-$size.png"
done
# iOS rounds the corners itself and shows transparency as black, so a full square.
rsvg-convert -w 180 -h 180 "$tmp/square-0.72.svg" -o static/apple-touch-icon.png

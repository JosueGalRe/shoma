#!/usr/bin/env bash
# Requires curl and ImageMagick with WebP support.
set -euo pipefail

cd "$(dirname "$0")/../loom/public"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{ranked,prestige}

convert_border() {
  local path="latest/plugins/rcp-fe-lol-static-assets/global/default/images/$1"
  local output="$tmp/$2.webp" size="$3" dimensions base
  for base in https://api.shoma.lol/cdragon https://raw.communitydragon.org; do
    curl -fsSL --max-time 60 "$base/$path" -o "$tmp/source.png" || continue
    dimensions=$(magick identify -format '%m:%wx%h' "$tmp/source.png") || continue
    # Platinum and Emerald ship at 554x717. Center the proportional resize on the same canvas.
    case "$size:$dimensions" in
      574x744:PNG:2296x2976|574x744:PNG:554x717|512x512:PNG:512x512) ;;
      *) continue ;;
    esac
    magick "$tmp/source.png" -resize "$size" -gravity center -background none -extent "$size" -strip -quality 85 "$output"
    return
  done
  echo "Failed to fetch a valid PNG: $path" >&2
  return 1
}

for tier in iron bronze silver gold platinum emerald diamond master grandmaster challenger; do
  convert_border "ranked-emblem/wings/wings_$tier.png" "ranked/$tier" 574x744
done

for theme in {1..21}; do
  convert_border "uikit/themed-borders/theme-$theme-border.png" "prestige/$theme" 512x512
done

for kind in ranked prestige; do
  mkdir -p "regalia/$kind"
  cp "$tmp/$kind/"*.webp "regalia/$kind/"
done

#!/usr/bin/env bash
# Build the launcher's .ipk. It tries each hub URL and opens the first that answers.
# The URLs are baked in, so give the hub a DHCP reservation, or package again when its
# address changes. Needs ares-package (the webOS CLI).
# Usage: webos/scripts/package.sh http://<hub-ip>:8080 [more URLs…]
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: package.sh <hub url, e.g. http://192.168.1.10:8080> [more…]" >&2; exit 2; }
here="$(cd "$(dirname "$0")/.." && pwd)"
build="$here/build/app"
rm -rf "$build" && mkdir -p "$build"
cp "$here"/launcher/{appinfo.json,index.html,launcher.js} "$build"/
list=""
for hub in "$@"; do list="$list${list:+, }\"${hub%/}\""; done
printf 'window.SHELTER_HUBS = [%s];\n' "$list" > "$build/config.js"
node "$here/../apps/web/scripts/brand-icons.mjs" launcher "$build"
rm -f "$here"/build/*.ipk
ares-package -o "$here/build" "$build" >/dev/null
ls "$here"/build/*.ipk

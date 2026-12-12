#!/usr/bin/env bash
# Screenshot of the running dev server with the Windows Chrome in headless mode (real GPU):
#   tools/screenshot.sh <out.png> ["#body=earth"] [query, e.g. "dist=2e5&pitch=0.3&date=2026-12-12T12:00"]
# Start the dev server first (port 5199):
#   wsl -e bash -lc "source ~/.nvm/nvm.sh && cd /mnt/c/<path>/solar-system && npx vite --host --port 5199 --strictPort"
# In the size of a phone (turned=1: sideways): PAGE=tools/phone.html tools/screenshot.sh …
set -euo pipefail
out="$1"; hash="${2:-}"; query="${3:-}"
chrome="/c/Program Files/Google/Chrome/Application/chrome.exe"
abs="$(cd "$(dirname "$out")" && pwd -W)/$(basename "$out")"
profile="$(cygpath -w "${TMP:-/tmp}")\\solar-chrome"
"$chrome" --headless=new --hide-scrollbars --window-size=1600,900 --virtual-time-budget="${BUDGET:-15000}" \
  --user-data-dir="$profile" --screenshot="$abs" "http://localhost:5199/${PAGE:-}?${query}${hash}" 2>&1 | grep -v 'bytes written' || true
echo "saved $out"

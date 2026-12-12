#!/usr/bin/env bash
# Plays touches (tap, drag, pinch, menus, a tour) on the page in a phone-sized frame, in real time with the Windows Chrome,
# and prints what worked ("flights" as argument: only the camera flights between the planets; "models": the 3D models) and how long a frame takes to compute. Needs the dev server (see tools/screenshot.sh).
set -uo pipefail
chrome="/c/Program Files/Google/Chrome/Application/chrome.exe"
profile="$(cygpath -w "${TMP:-/tmp}")\\solar-chrome-touch"
log="$(mktemp)"
"$chrome" --headless=new --window-size=1600,900 --enable-logging=stderr --v=0 --user-data-dir="$profile" \
  --remote-debugging-port=0 "http://localhost:5199/tools/phone.html?touch=${1:-1}" 2>"$log" &
pid=$!
for _ in $(seq 300); do sleep 1; grep -q '^done' "$log" && break; done
kill "$pid" 2>/dev/null
sed -n '/RESULT/,/^done/p' "$log" | tail -n +2
grep -q '^done' "$log" || { echo 'no result:'; grep CONSOLE "$log" | tail -8; }
grep CONSOLE "$log" | grep -iv 'RESULT\|STEP\|vite\|GL Driver' | head -5
rm -f "$log"

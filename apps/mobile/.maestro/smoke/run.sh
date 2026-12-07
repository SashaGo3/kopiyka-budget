#!/usr/bin/env bash
# Runs the smoke flows on "Kopiyka Shots" and leaves screenshots in screenshots/smoke/<stamp>/.
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
export PATH="$HOME/.maestro/bin:$PATH"
UDID="$(xcrun simctl list devices | awk -F'[()]' '/Kopiyka Shots \(/{print $2; exit}')"
[[ -n "$UDID" ]] || { echo "No \"Kopiyka Shots\" simulator — run scripts/screenshots/run.sh --install first"; exit 1; }
OUT="screenshots/smoke/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
xcrun simctl status_bar "$UDID" override --time 9:41 >/dev/null 2>&1 || true
FAILED=0
for appearance in light dark; do
  xcrun simctl ui "$UDID" appearance "$appearance"
  mkdir -p "$OUT/$appearance"
  (cd "$OUT/$appearance" && maestro --device "$UDID" test "$ROOT/.maestro/smoke/flows" --format junit --output report.xml) || FAILED=1
done
xcrun simctl ui "$UDID" appearance light
echo "Screenshots: $OUT"
exit "$FAILED"

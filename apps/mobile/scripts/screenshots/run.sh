#!/usr/bin/env bash
# App Store screenshots, end to end:  build → install → seed demo data → capture → frame.
#
#   bun run screenshots                    # everything, contact sheets included (a Release build takes ~5 min the first time)
#   bun run screenshots -- --no-build      # everything again from the last build
#   bun run screenshots -- --creative      # only the header and search results art, from the captures there are
#   bun run screenshots -- --no-build      # reuse the last Release build
#   bun run screenshots -- --capture --frame            # only re-shoot and re-frame
#   bun run screenshots -- --frame                      # only re-frame (edit screenshots/shots.json, then this)
#   bun run screenshots -- --capture --phone --theme light --only log,budgets
#   bun run screenshots -- --capture --frame --ipad                # only the 13" iPad set
#   bun run screenshots -- --no-ipad                               # everything except the iPad
#   bun run screenshots -- --no-build --lang uk                    # only the Ukrainian set
#
# Steps can be picked individually: --build --install --seed --capture --frame (default: all).
# --lang <code>|all (default all, i.e. apps/mobile/locales/languages.json; several as en,uk) picks the
# languages: each is seeded with its own demo data and captured in turn, then framed — all languages
# at once. A full capture shoots the iPad alongside the iPhone and watch, and then the creative art's
# phones in their colour themes; with any capture flag passed through it is the one capture.sh run.
# Everything else is passed through to capture.sh (--phone / --ipad / --watch / --theme / --only) or,
# for --frame runs, to frame.mjs. The contact sheets (every slide side by side, for checking — never
# uploaded) are made every time; --no-contact-sheet leaves them out.
#
# Output, per language (en → en-US, uk → uk, the App Store's codes):
# screenshots/appstore/<store lang>/iphone-6.9/*.png, iphone-6.3/*.png, iphone-6.5/*.png, ipad-13/*.png,
# watch/*.png, creative/*.png
# (+ contact-sheet.png); raw captures in screenshots/raw/<lang>/; the listing text to paste is in
# screenshots/metadata/<store lang>/ (written by `bun run i18n`, not by this). Uses its own simulators
# ("Kopiyka Shots" / "Kopiyka Shots Watch" / "Kopiyka Shots iPad"); yours are never touched.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$MOBILE_DIR"

STEPS=(); PASS=(); FRAME_ARGS=(); LANG_SPEC=all; SHEET=--contact-sheet
while [[ $# -gt 0 ]]; do
  case "$1" in
    --build|--install|--seed|--capture|--frame) STEPS+=("${1#--}") ;;
    --no-build) STEPS+=(install seed capture frame) ;;
    --creative) STEPS+=(frame); FRAME_ARGS+=(--creative-only) ;;
    --no-ipad) PASS+=("$1"); FRAME_ARGS+=("$1") ;;   # skip it in both halves, not just one
    --contact-sheet|--contact-sheet=*) SHEET="$1" ;;   # on by default; =all adds the extras
    --no-contact-sheet) SHEET="" ;;
    --out=*|--raw=*) FRAME_ARGS+=("$1") ;;
    --lang) shift; LANG_SPEC="$1" ;;
    --lang=*) LANG_SPEC="${1#--lang=}" ;;
    -h|--help) sed -n 2,24p "$0"; exit 0 ;;
    *) PASS+=("$1") ;;
  esac; shift
done
[[ ${#STEPS[@]} -gt 0 ]] || STEPS=(build install seed capture frame)
has() { local s; for s in "${STEPS[@]}"; do [[ "$s" == "$1" ]] && return 0; done; return 1; }
LANGS=($(lang_codes "$LANG_SPEC"))
[[ ${#LANGS[@]} -gt 0 ]] || die "no languages"

PHONE="$(ensure_sim "$PHONE_NAME" "$PHONE_TYPE" iOS)"
WATCH="$(ensure_sim "$WATCH_NAME" "$WATCH_TYPE" watchOS)"
IPAD="$(ensure_sim "$IPAD_NAME" "$IPAD_TYPE" iOS)"
ensure_pair "$WATCH" "$PHONE"

if has build; then
  [[ -d ios/Kopiyka.xcworkspace ]] || die "apps/mobile/ios is missing — run: bun run prebuild && (cd ios && pod install)"
  log "Building Release for the simulator (iPhone app + watch app + complications)…"
  # No -sdk here: it would force the watch targets onto the iOS SDK. The destination is enough.
  # Signing stays on (ad-hoc for the simulator): CODE_SIGNING_ALLOWED=NO drops the entitlements,
  # and without the App Group entitlement the database lands outside the group container.
  # EXPO_PUBLIC_SCREENSHOTS=1 (src/constants/features.ts): the app opens the `-KPLink` launch
  # argument capture.sh passes, never shows What's New, and never shows the automation's "needs
  # iOS 27" warning should the simulators ever run an older iOS again (SHOTS_KEEP_RUNTIME=1).
  EXPO_PUBLIC_SCREENSHOTS=1 xcodebuild -workspace ios/Kopiyka.xcworkspace -scheme Kopiyka -configuration Release \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath "$DERIVED" build -quiet \
    || die "xcodebuild failed"
fi

if has install; then
  [[ -d "$APP_PATH" ]] || die "No Release build at $APP_PATH — run with --build"
  boot_sim "$PHONE"; boot_sim "$WATCH"; boot_sim "$IPAD"
  log "Installing on \"$PHONE_NAME\", \"$IPAD_NAME\" and \"$WATCH_NAME\""
  xcrun simctl terminate "$PHONE" "$APP_ID" 2>/dev/null || true
  xcrun simctl terminate "$IPAD" "$APP_ID" 2>/dev/null || true
  xcrun simctl install "$PHONE" "$APP_PATH"
  # The same Release build: it is offered on iPad (supportsTablet), so the .app installs as it is.
  xcrun simctl install "$IPAD" "$APP_PATH"
  xcrun simctl install "$WATCH" "$WATCH_APP_PATH"
  # The dev-menu gear is not in a Release build, but the location prompt would be: grant it up front
  # so the "Remember location" setting shows as on and the log sheet never opens under a system alert.
  xcrun simctl privacy "$PHONE" grant location "$APP_ID" >/dev/null 2>&1 || true
  xcrun simctl privacy "$IPAD" grant location "$APP_ID" >/dev/null 2>&1 || true
  xcrun simctl privacy "$WATCH" grant location "$WATCH_APP_ID" >/dev/null 2>&1 || true
  # (The simulators' location is set per language when the demo data is seeded: Lisbon, Kyiv.)
fi

# The classic style's creative art drew its phones in colour themes (`creative.features`), shot here
# one capture.sh run per theme. The story style (shots.json `style`) uses the ordinary light captures
# and has no `features`, so this does nothing for it.
capture_creative() { # <code>
  local id palette theme
  while read -r id palette theme; do
    scripts/screenshots/capture.sh --lang "$1" --no-seed --phone --palette "$palette" --theme "$theme" --only "$id" \
      || die "capture ($1, $id in $palette $theme) failed"
  done < <(node -e '
    for (const f of require(process.argv[1]).creative?.features ?? [])
      if ((f.palette ?? "graphite") !== "graphite") console.log(f.id, f.palette, f.theme ?? "light");
  ' "$SHOTS_DIR/shots.json")
}

# Seed and capture one language at a time: the simulators hold one dataset, in one language.
# demo-data.ts seeds its ids from its own PRNG, so both devices get the same dataset — the same
# category and tag ids the deep links in capture.sh carry.
for code in "${LANGS[@]}"; do
  if has seed || { has capture && [[ ${#LANGS[@]} -gt 1 ]]; }; then
    boot_sim "$PHONE"; boot_sim "$IPAD"
    seed_demo "$code" "$PHONE" "$IPAD"
  fi
  if has capture; then
    if [[ ${#PASS[@]} -eq 0 ]]; then
      # A full run: the iPad is a simulator of its own, so it is shot while the iPhone and the watch
      # are (those two take turns: the watch's data comes from the phone app, which the iPhone shots
      # keep restarting). Then the creative art's captures in their colour themes, on the iPhone.
      ( scripts/screenshots/capture.sh --lang "$code" --no-seed --ipad 2>&1 | sed -u 's/^/[iPad] /'; exit "${PIPESTATUS[0]}" ) &
      ipad_pid=$!
      scripts/screenshots/capture.sh --lang "$code" --no-seed --phone --watch || die "capture ($code, iPhone and watch) failed"
      capture_creative "$code"
      wait "$ipad_pid" || die "capture ($code, iPad) failed"
    else
      scripts/screenshots/capture.sh --lang "$code" --no-seed "${PASS[@]}"
    fi
  fi
done

if has frame; then
  # The captions come from packages/i18n/locales/<lang>/store.json by way of screenshots/i18n/, which
  # only `bun run i18n` writes: compile first, or an edited store.json frames as the old text.
  (cd ../../packages/i18n && bun run i18n >/dev/null) || die "bun run i18n failed — fix the messages it names"
  # One framer per language, side by side: each is a minute or so of CPU-bound work on its own.
  pids=()
  for code in "${LANGS[@]}"; do
    ( node scripts/screenshots/frame.mjs --lang "$code" ${SHEET:+"$SHEET"} "${FRAME_ARGS[@]+"${FRAME_ARGS[@]}"}" 2>&1 | sed -u "s/^/[$code] /"; exit "${PIPESTATUS[0]}" ) &
    pids+=($!)
  done
  for pid in "${pids[@]}"; do wait "$pid" || die "frame.mjs failed"; done
fi

# Finals/<store lang>/: exactly what gets uploaded, nothing else. Since iOS 27 App Store Connect
# requires "iPhone with Dynamic Island (medium display)" and scales every iPhone from two sets:
# iphone/ (6.9", the large display) and iphone-6.3/ (the medium one). Then the 13" iPad set, the
# watch, and creative/ — the product page header and search results art, which deliver cannot
# upload (App Store Connect → the version → Header and Search Results, by hand).
# Rebuilt from scratch each time so a slide dropped from shots.json cannot linger here.
if has frame; then
  for code in "${LANGS[@]}"; do
    store="$(node scripts/screenshots/langs.mjs "$code" | awk '{print $2}')"
    src="screenshots/appstore/$store"; dst="screenshots/Finals/$store"
    [[ -d "$src" ]] || continue
    rm -rf "$dst"; mkdir -p "$dst/iphone" "$dst/iphone-6.3" "$dst/ipad" "$dst/watch" "$dst/creative"
    [[ -d "$src/duo" ]] && mkdir -p "$dst/duo" && cp "$src"/duo/*.png "$dst/duo/" 2>/dev/null || true
    cp "$src"/iphone-6.9/*.png "$dst/iphone/" 2>/dev/null || true
    cp "$src"/iphone-6.3/*.png "$dst/iphone-6.3/" 2>/dev/null || true
    cp "$src"/ipad-13/*.png "$dst/ipad/" 2>/dev/null || true
    cp "$src"/watch/*.png "$dst/watch/" 2>/dev/null || true
    cp "$src"/creative/*.png "$dst/creative/" 2>/dev/null || true
    cp "$src"/creative/*.mp4 "$dst/creative/" 2>/dev/null || true
    log "Finals: $dst ($(ls "$dst/iphone" | wc -l | tr -d ' ') iPhone 6.9\", $(ls "$dst/iphone-6.3" | wc -l | tr -d ' ') iPhone 6.3\", $(ls "$dst/ipad" | wc -l | tr -d ' ') iPad, $(ls "$dst/watch" | wc -l | tr -d ' ') watch, $(ls "$dst/creative" | wc -l | tr -d ' ') creative, $(ls "$dst/duo" 2>/dev/null | wc -l | tr -d ' ') iPhone Duo)"
  done
fi

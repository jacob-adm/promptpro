#!/usr/bin/env bash
# Builds PromptPro.app from a committed revision on this Mac and runs the macOS checks (tests/macos/*.macos.mjs):
# the extension link, and the app window and Dock menu driven through accessibility.
# The Linux gates run in Docker; this one needs macOS, so it runs on the host, in a temporary copy.
# Usage: ci/macos/run.sh [repo] [git-ref]      (defaults: this repo, HEAD)
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "ci/macos/run.sh runs on macOS only" >&2; exit 1; }
# The window and Dock checks use System Events, which needs Accessibility permission for this terminal.
[[ "$(osascript -e 'tell application "System Events" to get UI elements enabled' 2>/dev/null)" == true ]] ||
  { echo "Give this terminal Accessibility permission: System Settings > Privacy & Security > Accessibility" >&2; exit 1; }
repo=${1:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${2:-HEAD}
source "$(dirname "$0")/../lock.sh"
# The checks find the app by its name: with another PromptPro open they would read that one's window, and it could
# save the texts they copy.
if pgrep -xq PromptPro; then echo "Quit PromptPro first: the checks would mix it up with the build under test" >&2; exit 1; fi
lock="$(gate_lock_dir)/promptpro-ci-macos.lock"
gate_lock "$lock" "macOS gate"
work=$(mktemp -d)
trap 'rm -rf "$work"; gate_unlock "$lock"' EXIT
# Files are extracted with the current time (tar -m), not the commit's: cargo rebuilds by file time, so an older
# commit's files could look older than the last build in the shared target and its binary would be reused.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
cd "$work"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$HOME/Library/Caches/promptpro-ci-macos-target}
gate_trim_dir "$CARGO_TARGET_DIR"
step() { echo; echo "=== $*"; }

step npm ci;    npm ci --no-audit --no-fund --loglevel=error >/dev/null
step build app; touch "$work/.build-start"; npx tauri build --debug --bundles app 2>&1 | tail -1
app="$CARGO_TARGET_DIR/debug/bundle/macos/PromptPro.app"
# The whole bundle must be signed (ad hoc), not only its binary: macOS reports a downloaded copy of an app whose
# resources are not sealed as "damaged", with no way to open it.
codesign --verify --deep --strict "$app" || { echo "PromptPro.app is not sealed: a downloaded copy would be reported as damaged" >&2; exit 1; }
# The binary is relinked every run (the frontend is rebuilt), so also check the library holding the backend.
[[ "$CARGO_TARGET_DIR/debug/promptpro" -nt "$work/.build-start" ]] && find "$CARGO_TARGET_DIR/debug" -name "libpromptpro_lib-*.rlib" -newer "$work/.build-start" | grep -q . || { echo "the app was not rebuilt from this revision" >&2; exit 1; }
[[ -x "$app/Contents/MacOS/promptpro-host" ]] || { echo "no promptpro-host in $app" >&2; exit 1; }
[[ -x "$app/Contents/MacOS/promptpro-cli" ]] || { echo "no promptpro-cli in $app" >&2; exit 1; }

step chromium   # the same Playwright build the Linux e2e image uses; it can load an unpacked extension
npx -y playwright@1.49.1 install chromium >/dev/null
dir=$(npx -y playwright@1.49.1 install --dry-run chromium | sed -n 's/^ *Install location: *//p' | head -1)
chromium="$dir/chrome-mac/Chromium.app/Contents/MacOS/Chromium"
[[ -x "$chromium" ]] || { echo "no Chromium at $chromium" >&2; exit 1; }

step ladybird   # a pinned release of the first non-Chromium engine PromptPro is checked with, verified by its SHA-256
ladybird_version=2026.48.0
ladybird_sha256=407188599f475bb468360fe52a2720c5b24ec9b3e358f7c17d41347f504bacb6
ladybird_dir="$HOME/Library/Caches/promptpro-ci-ladybird/$ladybird_version"
ladybird="$ladybird_dir/Ladybird.app"
if [[ ! -x "$ladybird/Contents/MacOS/WebDriver" ]]; then
  mkdir -p "$ladybird_dir"
  curl -sSfL -o "$ladybird_dir/ladybird.dmg" "https://download.ladybird.org/macos/$ladybird_version/ladybird-$ladybird_version-macOS-arm64.dmg"
  echo "$ladybird_sha256  $ladybird_dir/ladybird.dmg" | shasum -a 256 -c - >/dev/null
  mnt=$(mktemp -d)
  hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$ladybird_dir/ladybird.dmg" >/dev/null
  rm -rf "$ladybird"; cp -R "$mnt/Ladybird.app" "$ladybird"
  hdiutil detach "$mnt" >/dev/null
  rm "$ladybird_dir/ladybird.dmg"
fi
codesign --verify --strict "$ladybird" || { echo "Ladybird.app at $ladybird fails its signature check" >&2; exit 1; }

step firefox    # pinned Firefox and geckodriver, verified by Mozilla's published SHA-256 sums
firefox_version=161.0
firefox_sha256=18f398ada9ba9faa5458dc01c2a68fc7df35517283be2e7a421a0867c5f47f83
geckodriver_version=0.37.1
geckodriver_sha256=d02b3f7003f999caf90974a2ef5da0286c05d01cee19112c86846d759fdba4f5
firefox_dir="$HOME/Library/Caches/promptpro-ci-firefox/$firefox_version"
firefox="$firefox_dir/Firefox.app"
geckodriver="$firefox_dir/geckodriver-$geckodriver_version"
if [[ ! -x "$firefox/Contents/MacOS/firefox" ]]; then
  mkdir -p "$firefox_dir"
  curl -sSfL -o "$firefox_dir/firefox.dmg" "https://ftp.mozilla.org/pub/firefox/releases/$firefox_version/mac/en-US/Firefox%20$firefox_version.dmg"
  echo "$firefox_sha256  $firefox_dir/firefox.dmg" | shasum -a 256 -c - >/dev/null
  mnt=$(mktemp -d)
  hdiutil attach -nobrowse -readonly -mountpoint "$mnt" "$firefox_dir/firefox.dmg" >/dev/null
  rm -rf "$firefox"; cp -R "$mnt/Firefox.app" "$firefox"
  hdiutil detach "$mnt" >/dev/null
  rm "$firefox_dir/firefox.dmg"
fi
if [[ ! -x "$geckodriver" ]]; then
  curl -sSfL -o "$firefox_dir/geckodriver.tar.gz" "https://github.com/mozilla/geckodriver/releases/download/v$geckodriver_version/geckodriver-v$geckodriver_version-macos-aarch64.tar.gz"
  echo "$geckodriver_sha256  $firefox_dir/geckodriver.tar.gz" | shasum -a 256 -c - >/dev/null
  tar -xzf "$firefox_dir/geckodriver.tar.gz" -C "$firefox_dir" && mv "$firefox_dir/geckodriver" "$geckodriver"
  rm "$firefox_dir/geckodriver.tar.gz"
fi
codesign --verify --strict "$firefox" || { echo "Firefox.app at $firefox fails its signature check" >&2; exit 1; }

# node --test applies --test-timeout to each test file as a whole, not to each test.
step checks;    PROMPTPRO_APP="$app" E2E_CHROMIUM="$chromium" E2E_LADYBIRD="$ladybird" E2E_FIREFOX="$firefox" E2E_GECKODRIVER="$geckodriver" node --test --test-concurrency=1 --test-timeout=600000 tests/macos/*.macos.mjs
step ALL PASSED

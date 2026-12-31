#!/usr/bin/env bash
# Builds the macOS release files from a committed revision on this Mac: PromptPro.app signed with a Developer ID
# and notarized by Apple, the disk image and zip that carry it, and the extension helper on its own. Each file is
# checked the way macOS checks a download before its SHA-256 sum is printed.
# Needs, in the environment:
#   APPLE_SIGNING_IDENTITY   a "Developer ID Application: ..." certificate in the keychain
#   APPLE_API_KEY            the key ID of an App Store Connect API key, used to notarize
#   APPLE_API_ISSUER         that key's issuer ID
#   APPLE_API_KEY_PATH       its private key file (default ~/.appstoreconnect/private_keys/AuthKey_<key ID>.p8)
# Usage: ci/macos/release.sh <out-dir> [repo] [git-ref]      (defaults: this repo, HEAD)
set -euo pipefail
out=${1:?usage: ci/macos/release.sh <out-dir> [repo] [git-ref]}
repo=${2:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${3:-HEAD}
here=$(cd "$(dirname "$0")" && pwd)
fail() { echo "$*" >&2; exit 1; }

# Refused before anything is built: an ad hoc or development signature is what macOS reports as unverified.
identity=${APPLE_SIGNING_IDENTITY:-}
[[ "$identity" == "Developer ID Application: "*" ("*")" ]] ||
  fail "set APPLE_SIGNING_IDENTITY to a \"Developer ID Application: <name> (<team>)\" certificate (security find-identity -v -p codesigning)"
team=${identity##*(}; team=${team%)}
[[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_ISSUER:-}" ]] ||
  fail "set APPLE_API_KEY and APPLE_API_ISSUER to the key ID and issuer ID of an App Store Connect API key, to notarize"
export APPLE_API_KEY_PATH=${APPLE_API_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_$APPLE_API_KEY.p8}
[[ -f "$APPLE_API_KEY_PATH" ]] || fail "no App Store Connect API key file at $APPLE_API_KEY_PATH"
[[ "$(uname -s)" == Darwin ]] || fail "ci/macos/release.sh runs on macOS only"
security find-identity -v -p codesigning | grep -qF "\"$identity\"" || fail "no certificate \"$identity\" in the keychain"
# The disk image step mounts its image at /Volumes/PromptPro and fails when one is already mounted there.
[[ ! -e /Volumes/PromptPro ]] || fail "a disk image is mounted at /Volumes/PromptPro: eject it first (hdiutil detach /Volumes/PromptPro)"

# Resolved before the build moves into its temporary copy, where a relative repo path no longer leads anywhere.
repo=$(cd "$repo" && pwd)
commit=$(git -C "$repo" rev-parse --short "$ref^{commit}") || fail "no commit $ref in $repo"
mkdir -p "$out" && out=$(cd "$out" && pwd)
source "$here/../lock.sh"
lock="$(gate_lock_dir)/promptpro-release-macos.lock"
gate_lock "$lock" "macOS release build"
work=$(mktemp -d)
trap 'cd /; rm -rf "$work"; gate_unlock "$lock"' EXIT
# Extracted with the current time (tar -m), so cargo rebuilds from this revision; see ci/macos/run.sh.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
cd "$work"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-$HOME/Library/Caches/promptpro-release-macos-target}
gate_trim_dir "$CARGO_TARGET_DIR"
notary=(--key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER")
step() { echo; echo "=== $*"; }
# notarize <file>: submits it to Apple's notary service and fails unless Apple accepts it.
notarize() {
  local result status id
  result=$(xcrun notarytool submit "$1" "${notary[@]}" --wait --output-format json)
  status=$(node -p 'JSON.parse(process.argv[1]).status' "$result")
  id=$(node -p 'JSON.parse(process.argv[1]).id' "$result")
  [[ "$status" == Accepted ]] || fail "Apple did not accept $(basename "$1") ($status). Its log: xcrun notarytool log $id --key-id $APPLE_API_KEY --issuer $APPLE_API_ISSUER --key <key file>"
}
# signed <file>: fails unless it is signed by this team, with the hardened runtime and a secure timestamp.
signed() {
  local info; info=$(codesign -dvv "$1" 2>&1)
  [[ "$info" == *$'\n'"TeamIdentifier=$team"$'\n'* && "$info" == *$'\n'Timestamp=* ]] || fail "$1 is not signed by team $team with a timestamp"
  [[ "$1" == *.dmg || "$info" == *"flags="*"runtime"* ]] || fail "$1 is signed without the hardened runtime"
}
# accepted <file> <spctl option...>: Gatekeeper must accept the file as notarized.
accepted() {
  local file=$1 verdict; shift
  verdict=$(spctl --assess -vv "$@" "$file" 2>&1) || fail "Gatekeeper rejects $file: $verdict"
  [[ "$verdict" == *"source=Notarized Developer ID"* ]] || fail "Gatekeeper does not see $file as notarized: $verdict"
}

step npm ci; npm ci --no-audit --no-fund --loglevel=error >/dev/null
# Tauri signs each binary and the bundle with the identity and the hardened runtime, has Apple notarize the app
# and staples the ticket to it, and only then makes the disk image, so the app inside the image is stapled.
step build, sign and notarize the app
touch "$work/.build-start"
npm run build:macos >"$work/build.log" 2>&1 || { tail -40 "$work/build.log" >&2; fail "the build failed"; }
v=$(node -p 'require("./package.json").version')
bundle="$CARGO_TARGET_DIR/aarch64-apple-darwin/release/bundle"
app="$bundle/macos/PromptPro.app" dmg="$bundle/dmg/PromptPro_${v}_aarch64.dmg"
[[ "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/promptpro" -nt "$work/.build-start" ]] &&
  find "$CARGO_TARGET_DIR/aarch64-apple-darwin/release" -name "libpromptpro_lib-*.rlib" -newer "$work/.build-start" | grep -q . ||
  fail "the app was not rebuilt from this revision"
[[ "$dmg" -nt "$work/.build-start" ]] || fail "no new disk image at $dmg"

step check the app
codesign --verify --deep --strict "$app" || fail "PromptPro.app does not verify"
for code in "$app" "$app"/Contents/MacOS/*; do signed "$code"; done
xcrun stapler validate "$app" >/dev/null || fail "PromptPro.app carries no notarization ticket"
accepted "$app" --type execute

# The disk image is signed and notarized as well, so macOS accepts it when it is opened from the downloads.
step sign, notarize and check the disk image
codesign --force --timestamp --sign "$identity" "$dmg"
signed "$dmg"
notarize "$dmg"
xcrun stapler staple "$dmg" >/dev/null
xcrun stapler validate "$dmg" >/dev/null || fail "the disk image carries no notarization ticket"
accepted "$dmg" --type open --context context:primary-signature

# The helper alone, for the extension without the app. A bare program cannot carry a ticket; macOS looks it up.
step notarize the helper on its own
host="$out/promptpro-host-$v-macos-aarch64"
rm -f "$out"/PromptPro_*_aarch64.dmg "$out"/PromptPro_*_aarch64.app.zip "$out"/promptpro-host-*-macos-aarch64
cp "$app/Contents/MacOS/promptpro-host" "$host"
signed "$host"
ditto -c -k "$host" "$work/host.zip"
notarize "$work/host.zip"

cp "$dmg" "$out/"
# Without extended attributes: unzip turns them into ._ files inside the app, and macOS then calls it damaged.
zip="$out/PromptPro_${v}_aarch64.app.zip"
ditto -c -k --norsrc --noextattr --keepParent "$app" "$zip"
unzip -q "$zip" -d "$work/unzipped"
codesign --verify --deep --strict "$work/unzipped/PromptPro.app" || fail "the app does not verify after unzip"
xcrun stapler validate "$work/unzipped/PromptPro.app" >/dev/null || fail "the unzipped app carries no notarization ticket"
accepted "$work/unzipped/PromptPro.app" --type execute
echo "=== built from $commit, signed by $identity"
(cd "$out" && shasum -a 256 "PromptPro_${v}_aarch64.dmg" "PromptPro_${v}_aarch64.app.zip" "promptpro-host-$v-macos-aarch64")
echo "=== ALL PASSED"

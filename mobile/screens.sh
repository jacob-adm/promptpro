#!/usr/bin/env bash
# Runs the screen tests in the iPhone simulator, on a simulator of its own that is removed afterwards.
# Usage: mobile/screens.sh [folder for the pictures]      Needs Xcode with an iOS simulator installed.
set -euo pipefail
cd "$(dirname "$0")/ios"
pictures=${1:-}
work=$(mktemp -d)
runtime=$(xcrun simctl list runtimes | sed -n 's/^iOS .* - \(com\.apple.*iOS.*\)$/\1/p' | tail -1)
[[ -n "$runtime" ]] || { echo "no iOS simulator: xcodebuild -downloadPlatform iOS" >&2; exit 1; }
sim=$(xcrun simctl create "PromptPro test $$" "iPhone 17 Pro Max" "$runtime")
trap 'xcrun simctl delete "$sim"; rm -rf "$work"' EXIT
xcodebuild -project PromptPro.xcodeproj -scheme PromptPro -destination "id=$sim" -resultBundlePath "$work/result.xcresult" \
  -derivedDataPath "$HOME/Library/Caches/promptpro-mobile-sim" -parallel-testing-enabled NO -test-timeouts-enabled YES -maximum-test-execution-time-allowance 60 \
  test > "$work/log" 2>&1 && ok=0 || ok=$?
grep -E "Test Case.*(passed|failed)|error:" "$work/log" || tail -20 "$work/log"
[[ -z "$pictures" ]] || xcrun xcresulttool export attachments --path "$work/result.xcresult" --output-path "$pictures" >/dev/null
exit "$ok"

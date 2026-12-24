#!/usr/bin/env bash
# Tests the phone app's logic on this Mac: the shared engine's Rust tests, then the app's folder reading,
# search and filling, compiled from the same Swift files. The screens are checked on a phone.
set -euo pipefail
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="${PROMPTPRO_MOBILE_TARGET:-$HOME/Library/Caches/promptpro-mobile-target}"
# Skipped: a desktop test that a used prompt writes its files. On the phone a prompt may write none.
(cd engine && cargo test --locked -- --skip using_the_prompt_still_reads_and_writes_its_files)
(cd engine && cargo build --release --locked)
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
swiftc -swift-version 6 -import-objc-header ios/engine.h ios/PromptPro/Engine.swift ios/PromptPro/Library.swift ios/Tests/main.swift \
  "$CARGO_TARGET_DIR/release/libpromptpro_engine.a" -framework CoreFoundation -o "$out/tests"
"$out/tests"

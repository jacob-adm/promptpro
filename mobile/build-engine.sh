#!/usr/bin/env bash
# Builds the shared engine for the phone. Xcode runs this before it compiles the app.
# Usage: mobile/build-engine.sh [rust target]      (default: the platform Xcode builds for, else a real phone)
set -euo pipefail
[[ "${PLATFORM_NAME:-}" == iphonesimulator ]] && default=aarch64-apple-ios-sim || default=aarch64-apple-ios
target=${1:-$default}
export PATH="$HOME/.cargo/bin:$PATH" IPHONEOS_DEPLOYMENT_TARGET=17.0
export CARGO_TARGET_DIR="${PROMPTPRO_MOBILE_TARGET:-$HOME/Library/Caches/promptpro-mobile-target}"
unset SDKROOT # Xcode's phone SDK would also be used for the build scripts, which run on this Mac
cd "$(dirname "$0")/engine"
cargo build --release --locked --target "$target"
[[ -z "${BUILT_PRODUCTS_DIR:-}" ]] || cp "$CARGO_TARGET_DIR/$target/release/libpromptpro_engine.a" "$BUILT_PRODUCTS_DIR/"

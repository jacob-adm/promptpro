#!/usr/bin/env bash
# Runs the GitHub CI steps (web + bundle ubuntu-22.04) on a committed revision, in Docker.
# Only committed code is tested (git archive), like CI. Cargo caches live in Docker volumes.
# Usage: ci/linux/run.sh [repo] [git-ref]      (defaults: this repo, HEAD)
set -euo pipefail
repo=${1:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${2:-HEAD}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
# One Linux or end-to-end run at a time: both build into the shared promptpro-ci-target volume.
source "$here/../lock.sh"
lock="$(gate_lock_dir)/promptpro-ci-docker.lock"
gate_lock "$lock" "Linux or end-to-end gate"
trap 'rm -rf "$work"; gate_unlock "$lock"' EXIT
# Files are extracted with the current time (tar -m), not the commit's: cargo rebuilds by file time, so an older
# commit's files could look older than the last build in the shared target and its binary would be reused.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
docker build -q -t promptpro-ci-linux "$here" >/dev/null
docker run --rm -v "$work":/src -v promptpro-ci-cargo:/root/.cargo/registry -v promptpro-ci-target:/src/src-tauri/target \
  promptpro-ci-linux bash -euo pipefail -c '
    step() { echo; echo "=== $*"; }
    step npm ci;            npm ci --no-audit --no-fund --loglevel=error >/dev/null
    step lint;              npm run lint
    step tsc;               npx tsc --noEmit
    # Fails on a high or critical advisory in what ships (npm production dependencies) or any RustSec vulnerability.
    step dependency audit;  npm audit --audit-level=high && (cd src-tauri && cargo audit -q)
    step cargo test;        (cd src-tauri && cargo test 2>&1 | grep -E "^test result|FAILED|panicked|^error")
    step host build;        (cd src-tauri && cargo build -q --bin promptpro-host)
    step npm test;          npm test 2>&1 | grep -E "Test Files|Tests |FAIL"
    step tauri build deb;   touch /tmp/build-start; npx tauri build --bundles deb 2>&1 | tail -3
    # The binary is relinked every run (the frontend is rebuilt), so also check the library holding the backend.
    [[ src-tauri/target/release/prompt-pro -nt /tmp/build-start ]] && find src-tauri/target/release -name "libpromptpro_lib-*.rlib" -newer /tmp/build-start | grep -q . || { echo "the app was not rebuilt from this revision" >&2; exit 1; }
    step launcher check
    deb=$(ls src-tauri/target/release/bundle/deb/*.deb | head -1)
    rm -rf deb-root && dpkg-deb -x "$deb" deb-root
    launcher=$(find deb-root -name "*.desktop" | head -1)
    test -n "$launcher"; cat "$launcher"
    grep -q "^Actions=deck;new-prompt;toggle-capture;" "$launcher"
    grep -q "^Exec=.* --deck$" "$launcher"
    test -x deb-root/usr/bin/promptpro-host   # the extension helper ships next to the app
  '
# The package must start where nothing but the package was installed: a clean Ubuntu with no build tools, so a
# library the app needs but the package does not ask for stops the gate here, not on a person's computer.
docker run --rm -v promptpro-ci-target:/target:ro ubuntu:22.04 bash -euo pipefail -c '
    echo; echo "=== clean install start"
    export DEBIAN_FRONTEND=noninteractive
    deb=$(ls -t /target/release/bundle/deb/*.deb | head -1)
    dpkg-deb -f "$deb" Depends
    apt-get update -qq >/dev/null && apt-get install -y -qq xvfb dbus-x11 "$deb" >/dev/null 2>&1
    (xvfb-run -a dbus-run-session prompt-pro >/tmp/app.log 2>&1 &)
    for i in $(seq 60); do [[ -f ~/.local/share/com.promptpro.dev/promptpro.db ]] && break; sleep 1; done
    [[ -f ~/.local/share/com.promptpro.dev/promptpro.db ]] && pgrep -x prompt-pro >/dev/null || { cat /tmp/app.log; echo "the installed app did not start" >&2; exit 1; }
    echo; echo "=== ALL PASSED"
  '

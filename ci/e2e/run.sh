#!/usr/bin/env bash
# Drives the real, built PromptPro through every automated workflow (tests/e2e-app).
# Runs on a committed revision in Docker, like ci/linux/run.sh, with an empty HOME.
# Usage: ci/e2e/run.sh [repo] [git-ref]      (defaults: this repo, HEAD)
# E2E_FILES="tests/e2e-app/a.e2e.mjs ..." runs only those files.
# E2E_SCALE=2 runs the app at twice the pixel density (GDK_SCALE), for sharper screenshots.
# E2E_UPDATE_VISUAL=1 writes new visual baselines to $artifacts/visual instead of comparing (copy them to tests/e2e-app/visual/).
set -euo pipefail
repo=${1:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${2:-HEAD}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
artifacts=${E2E_ARTIFACTS:-$(mktemp -d)}
echo "e2e artifacts (screenshots of failed steps, visual diffs, new baselines): $artifacts"
# One Linux or end-to-end run at a time: both build into the shared promptpro-ci-target volume.
source "$here/../lock.sh"
lock="$(gate_lock_dir)/promptpro-ci-docker.lock"
gate_lock "$lock" "Linux or end-to-end gate"
trap 'rm -rf "$work"; gate_unlock "$lock"' EXIT
# Files are extracted with the current time (tar -m), not the commit's: cargo rebuilds by file time, so an older
# commit's files could look older than the last build in the shared target and its binary would be reused.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
docker build -q -t promptpro-ci-linux "$here/../linux" >/dev/null
docker build -q -t promptpro-ci-e2e "$here" >/dev/null
gate_trim_volume promptpro-ci-target promptpro-ci-e2e
# The Docker VM is shared with other sessions: at most four cargo jobs, dev builds with line tables only (linking
# full debug info took about 1 GB per linker), and a hard limit, so running out kills this gate, not another container.
# Docker gives a container 64 MB of shared memory; two or more Chromiums with developer tools crash with that.
docker run --rm --shm-size=1g --memory=6g --memory-swap=6g -e CARGO_BUILD_JOBS=4 -e CARGO_PROFILE_DEV_DEBUG=line-tables-only -v "$work":/src -v "$artifacts":/artifacts -e E2E_ARTIFACTS=/artifacts -e E2E_FILES="${E2E_FILES:-}" -e E2E_UPDATE_VISUAL="${E2E_UPDATE_VISUAL:-}" -e E2E_SCALE="${E2E_SCALE:-1}" -v promptpro-ci-cargo:/root/.cargo/registry -v promptpro-ci-target:/src/src-tauri/target \
  promptpro-ci-e2e bash -euo pipefail -c '
    step() { echo; echo "=== $*"; }
    step npm ci;          npm ci --no-audit --no-fund --loglevel=error >/dev/null
    step build app;       touch /tmp/build-start; npx tauri build --debug --bundles deb 2>&1 | tail -1
    # The binary is relinked every run (the frontend is rebuilt), so also check the library holding the backend.
    [[ src-tauri/target/debug/prompt-pro -nt /tmp/build-start ]] && find src-tauri/target -name "libpromptpro_lib-*.rlib" -newer /tmp/build-start | grep -q . || { echo "the app was not rebuilt from this revision" >&2; exit 1; }
    # node --test applies --test-timeout to each test file as a whole, and the extension file alone takes about 3 minutes.
    s=$E2E_SCALE; [[ $s == 1 ]] || export GDK_SCALE=$s
    step workflows;       dbus-run-session -- xvfb-run -a -s "-screen 0 $((1280 * s))x$((900 * s))x24" env NODE_OPTIONS=--experimental-websocket node --test --test-concurrency=1 --test-timeout=600000 ${E2E_FILES:-tests/e2e-app/*.e2e.mjs}
    step ALL PASSED
  '

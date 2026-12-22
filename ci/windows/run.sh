#!/usr/bin/env bash
# Compiles a committed revision for Windows (x86_64-pc-windows-msvc) in Docker: the frontend, the app, the
# extension helper and the Rust test binaries. Then runs those test binaries under Wine. Nothing runs on
# Windows itself and the app is never started: this finds what does not build for Windows and what the Rust
# tests catch in the Windows build, not what fails on a Windows desktop. Only committed code is used
# (git archive), as in the other gates.
# Usage: ci/windows/run.sh [repo] [git-ref]      (defaults: this repo, HEAD)
set -euo pipefail
repo=${1:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${2:-HEAD}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
# One Windows run at a time: runs build into the shared promptpro-ci-windows-target volume.
source "$here/../lock.sh"
lock="$(gate_lock_dir)/promptpro-ci-windows.lock"
gate_lock "$lock" "Windows gate"
trap 'rm -rf "$work"; gate_unlock "$lock"' EXIT
# Extracted with the current time (tar -m), so cargo never takes an older commit's files for already built.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
docker build -q -t promptpro-ci-windows "$here" >/dev/null
docker build -q --platform linux/amd64 -t promptpro-ci-wine -f "$here/Dockerfile.wine" "$here" >/dev/null
gate_trim_volume promptpro-ci-windows-target promptpro-ci-windows
# The Docker VM is shared with other sessions and the Linux gate can run at the same time: at most four cargo jobs
# and a hard limit (a build from an empty cache peaked at 4.6 GB), so running out kills this gate, not another container.
docker run --rm --memory=6g --memory-swap=6g -e CARGO_BUILD_JOBS=4 -v "$work":/src -v promptpro-ci-cargo:/root/.cargo/registry \
  -v promptpro-ci-windows-target:/src/src-tauri/target -v promptpro-ci-xwin:/root/.cache/cargo-xwin \
  promptpro-ci-windows bash -euo pipefail -c '
    step() { echo; echo "=== $*"; }
    target=x86_64-pc-windows-msvc
    step npm ci;            npm ci --no-audit --no-fund --loglevel=error >/dev/null
    step frontend build;    npm run build 2>&1 | tail -2
    cd src-tauri
    touch /tmp/build-start
    step app and helper;    cargo xwin build -q --target $target
    # cargo names each test binary it built; the Wine step below runs exactly those.
    step test binaries;     cargo xwin test --no-run --target $target 2>&1 | tee /tmp/tests.log | grep -E "^(warning|error)|Executable" || true
    grep -o "target/[^)]*\.exe" /tmp/tests.log >target/windows-tests.txt
    test "$(wc -l <target/windows-tests.txt)" -ge 3   # the library, the app and the helper
    for exe in promptpro.exe promptpro-host.exe promptpro-cli.exe; do
      file -b target/$target/debug/$exe | tee /dev/stderr | grep -q "PE32+ executable.*x86-64"
      [[ target/$target/debug/$exe -nt /tmp/build-start ]] || { echo "$exe was not rebuilt from this revision" >&2; exit 1; }
    done
  '
# The source is mounted where it was compiled (/src, Wine's Z:\src), so tests find the fixtures they name.
docker run --rm --memory=2g --memory-swap=2g --platform linux/amd64 -v "$work":/src -v promptpro-ci-windows-target:/src/src-tauri/target \
  promptpro-ci-wine bash -euo pipefail -c '
    echo; echo "=== Rust tests under Wine ($(wine --version))"
    wineboot -i >/dev/null 2>&1 || true
    while read -r exe; do
      echo "--- $exe"
      # One test at a time: tests that start the CLI in parallel crash Rosetta under Wine on Apple
      # silicon ("invalid gdt selector index 5"), with no test result at all.
      # It still happens now and then to a program a test starts, and that test then fails. Such a test, with
      # that very message in its own output, is run again, five times at most, and so is a test program that
      # died of it with no result. One failure without the message fails the gate at once.
      crash="rosetta error: invalid gdt selector"
      run() { rc=0; wine "$exe" --test-threads=1 "$@" </dev/null >/tmp/out.log 2>&1 || rc=$?; }
      run
      again=()
      for try in 1 2 3 4 5; do
        [[ $rc -ne 0 ]] && grep -q "$crash" /tmp/out.log || break
        if grep "^test result" /tmp/out.log; then
          failed=$(sed -n "/^failures:/,\$p" /tmp/out.log | grep -oE "^    [A-Za-z0-9_:]+$" | tr -d " " | sort -u || true)
          crashed=$(awk -v crash="$crash" "/^test [^ ]+ \.\.\./ { name = \$2 } index(\$0, crash) { print name }" /tmp/out.log | sort -u)
          real=$(comm -23 <(echo "$failed") <(echo "$crashed"))
          [[ -n $failed && -z $real ]] || { echo "failed without a crash: "$real; break; }
          again=(--exact $failed)
        fi
        echo "retried: the emulator crashed; again:" ${again[*]:-all of them}
        run ${again[@]+"${again[@]}"}
      done
      grep -E "^test result|FAILED|panicked|^error" -A2 /tmp/out.log || { tail -5 /tmp/out.log; echo "no test result from $exe" >&2; exit 1; }
      [[ $rc -eq 0 ]] || { echo "$exe failed (exit $rc)" >&2; exit 1; }
    done <target/windows-tests.txt
    echo; echo "=== ALL PASSED"
  '

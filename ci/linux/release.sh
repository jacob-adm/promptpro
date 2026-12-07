#!/usr/bin/env bash
# Builds the Linux release files (.deb and .AppImage, x86_64) from a committed revision, in Docker, copies them
# to a folder, and starts each one on a clean Ubuntu before it prints their SHA-256 sums.
# The container is linux/amd64 on any host; on a machine that is not x86_64 Docker emulates it.
# Usage: ci/linux/release.sh <out-dir> [repo] [git-ref]      (defaults: this repo, HEAD)
set -euo pipefail
out=${1:?usage: ci/linux/release.sh <out-dir> [repo] [git-ref]}
repo=${2:-$(cd "$(dirname "$0")/../.." && pwd)} ref=${3:-HEAD}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out" && out=$(cd "$out" && pwd)
work=$(mktemp -d)
# One release build at a time: they share the release target volume.
source "$here/../lock.sh"
lock="$(gate_lock_dir)/promptpro-release-linux.lock"
gate_lock "$lock" "Linux release build"
trap 'rm -rf "$work"; gate_unlock "$lock"' EXIT
# Extracted with the current time (tar -m), so cargo rebuilds from this revision; see ci/linux/run.sh.
git -C "$repo" archive "$ref" | tar -xm -C "$work"
docker build -q --platform linux/amd64 -t promptpro-ci-linux-amd64 "$here" >/dev/null
# APPIMAGE_EXTRACT_AND_RUN: the AppImage tools are AppImages themselves, and a container has no FUSE to mount them.
docker run --rm --platform linux/amd64 -e APPIMAGE_EXTRACT_AND_RUN=1 -v "$work":/src -v "$out":/out \
  -v promptpro-ci-cargo-amd64:/root/.cargo/registry -v promptpro-release-target-amd64:/src/src-tauri/target \
  promptpro-ci-linux-amd64 bash -euo pipefail -c '
    echo "=== npm ci";      npm ci --no-audit --no-fund --loglevel=error >/dev/null
    echo "=== tauri build"; touch /tmp/build-start; npx tauri build --bundles deb,appimage 2>&1 | tail -3
    [[ src-tauri/target/release/prompt-pro -nt /tmp/build-start ]] && find src-tauri/target/release -name "libpromptpro_lib-*.rlib" -newer /tmp/build-start | grep -q . || { echo "the app was not rebuilt from this revision" >&2; exit 1; }
    v=$(node -p "require(\"./package.json\").version")
    rm -f /out/prompt-pro_*_amd64.deb /out/prompt-pro_*_amd64.AppImage
    cp "src-tauri/target/release/bundle/deb/prompt-pro_${v}_amd64.deb" "src-tauri/target/release/bundle/appimage/prompt-pro_${v}_amd64.AppImage" /out/
  '
# Each file must start on a clean Ubuntu where nothing else of PromptPro is installed.
check() {
  docker run --rm --platform linux/amd64 -v "$out":/out:ro ubuntu:22.04 bash -euo pipefail -c '
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq >/dev/null
    '"$1"'
    for i in $(seq 90); do [[ -f ~/.local/share/com.promptpro.dev/promptpro.db ]] && pgrep -x prompt-pro >/dev/null && exit 0; sleep 1; done
    cat /tmp/app.log; echo "it did not start" >&2; exit 1'
}
echo "=== the .deb starts"      # installed with apt, which brings what the package depends on
check 'apt-get install -y -qq xvfb dbus-x11 /out/prompt-pro_*_amd64.deb >/dev/null 2>&1
    (xvfb-run -a dbus-run-session prompt-pro >/tmp/app.log 2>&1 &)'
# The AppImage is unpacked from the file itself: a container cannot mount it, and an emulated one cannot execute
# it. An AppImage does not carry the font and graphics libraries of a desktop system, so those are installed.
echo "=== the AppImage contents start"
check 'apt-get install -y -qq --no-install-recommends xvfb xauth dbus-x11 squashfs-tools python3-minimal libfontconfig1 libfreetype6 \
      libgl1 libegl1 libgles2 libharfbuzz0b libfribidi0 libgpg-error0 libx11-6 libx11-xcb1 libxcb1 libgbm1 libdrm2 \
      libasound2 libusb-1.0-0 >/dev/null 2>&1
    image=$(ls /out/prompt-pro_*_amd64.AppImage)
    # The squashfs that holds the app follows the ELF runtime: it starts where the section headers end.
    offset=$(python3 -c "import struct,sys; h=open(sys.argv[1],\"rb\").read(64); print(struct.unpack_from(\"<Q\",h,40)[0]+struct.unpack_from(\"<H\",h,58)[0]*struct.unpack_from(\"<H\",h,60)[0])" "$image")
    unsquashfs -q -o "$offset" -d /app "$image" >/dev/null
    (cd /app && xvfb-run -a dbus-run-session ./AppRun >/tmp/app.log 2>&1 &)'
echo "=== built from $(git -C "$repo" rev-parse --short "$ref")"
(cd "$out" && shasum -a 256 prompt-pro_*_amd64.deb prompt-pro_*_amd64.AppImage)
echo "=== ALL PASSED"

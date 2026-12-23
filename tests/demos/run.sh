#!/usr/bin/env bash
# Runs one script of this folder in the demo image: tests/demos/run.sh <script.mjs> [args]. DEMO_SRC, DEMO_OUT name the built source and the output folder.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
docker run --rm --shm-size=1g --memory=5g -v "$DEMO_SRC":/src -v "$here":/src/tests/demos:ro -v "$DEMO_OUT":/out -e PROMPTPRO_BIN=/out/bin/prompt-pro -e LANG=C.UTF-8 promptpro-demo \
  dbus-run-session -- xvfb-run -a -s '-screen 0 1920x1080x24' bash -c 'hsetroot -solid "#1d2027"; openbox & sleep 1; xsetroot -cursor_name left_ptr 2>/dev/null; exec env NODE_OPTIONS=--experimental-websocket node "/src/tests/demos/$0" "$@"' "$@"

# One gate run at a time where runs share something: the macOS gate drives the one Dock and screen, and the Linux
# and end-to-end gates build into one shared cargo target volume, so a run could test another run's app.
# Sourced by ci/*/run.sh. The lock is a folder (mkdir is atomic) holding the owner's process ID; a lock whose
# owner is no longer running is taken over.

# Where the locks live: ~/Library/Caches on macOS, the XDG cache folder elsewhere.
gate_lock_dir() {
  if [[ -d "$HOME/Library/Caches" ]]; then echo "$HOME/Library/Caches"; else echo "${XDG_CACHE_HOME:-$HOME/.cache}"; fi
}

# gate_lock <lock folder> [what is waited for, e.g. "macOS gate"]
gate_lock() {
  local dir=$1 what=${2:-gate} said= owner
  mkdir -p "$(dirname "$dir")"
  until mkdir "$dir" 2>/dev/null; do
    owner=$(cat "$dir/pid" 2>/dev/null || true)
    if [[ -n "$owner" ]] && ! kill -0 "$owner" 2>/dev/null; then
      # The owner is gone: remove its lock, but only if no other run took it over in the meantime.
      [[ "$(cat "$dir/pid" 2>/dev/null || true)" == "$owner" ]] && rm -rf "$dir"
      continue
    fi
    [[ -n "$said" ]] || { echo "waiting for another $what run${owner:+ (process $owner)} to finish"; said=1; }
    sleep 2
  done
  echo $$ >"$dir/pid"
}

gate_unlock() {
  local dir=$1
  [[ "$(cat "$dir/pid" 2>/dev/null || true)" == "$$" ]] && rm -rf "$dir"
  return 0
}

# A gate's build cache grows with every revision it builds and is never trimmed by cargo. Each gate calls one of
# these while it holds its lock, before it builds: a cache over PROMPTPRO_CI_CACHE_MB (default 20480) is removed
# and that run builds from scratch.
gate_cache_limit_mb() { echo "${PROMPTPRO_CI_CACHE_MB:-20480}"; }

gate_cache_over() { # gate_cache_over <name> <size in KiB>: says so and succeeds when the size is over the limit
  local limit; limit=$(gate_cache_limit_mb)
  (( $2 > limit * 1024 )) || return 1
  echo "build cache $1 is $(($2 / 1024)) MB, over the $limit MB limit: removing it, this run builds from scratch"
}

# gate_trim_dir <folder>
gate_trim_dir() {
  [[ -d "$1" ]] || return 0
  gate_cache_over "$1" "$(du -sk "$1" | cut -f1)" && rm -rf "$1"
  return 0
}

# gate_trim_volume <volume> <image>: the volume is measured inside an image the gate has already built.
gate_trim_volume() {
  docker volume inspect "$1" >/dev/null 2>&1 || return 0
  gate_cache_over "$1" "$(docker run --rm --entrypoint du -v "$1":/v "$2" -sk /v | cut -f1)" && docker volume rm "$1" >/dev/null
  return 0
}

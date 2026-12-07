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

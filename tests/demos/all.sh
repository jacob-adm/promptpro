#!/usr/bin/env bash
# Records the videos in one browser and adds the texts: tests/demos/all.sh [chrome|firefox]
here=$(cd "$(dirname "$0")" && pwd); browser=${1:-chrome}
[[ $browser == firefox ]] && centre=1175 || centre=725   # the middle of the page beside the side panel
one() { "$here/run.sh" scenes.mjs "$1" "$browser" > "$DEMO_OUT/$1-$browser.log" 2>&1 && "$here/run.sh" render.mjs "$1-$browser" "$2" "PromptPro in your DevTools, for testers" "$centre" >> "$DEMO_OUT/$1-$browser.log" 2>&1; echo "$1 $browser: exit $?"; }
one find "Find the fault" & one hand "Report it" & one prove "Prove it is fixed" & wait

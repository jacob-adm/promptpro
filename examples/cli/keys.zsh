# source this in .zshrc
PROMPTPRO_EXAMPLES=${0:A:h}

# Ctrl+G turns what you typed into a shell command. Read it, then press Enter.
promptpro-command() {
  BUFFER=$(promptpro use "turn this into a shell command" <<<"$BUFFER" | $PROMPTPRO_EXAMPLES/agent)
  CURSOR=$#BUFFER
}
zle -N promptpro-command; bindkey '^G' promptpro-command

# Ctrl+O explains the last line with "Error" on the screen and saves the answer, or finds the one you saved. Needs tmux.
promptpro-error() {
  local err id fix
  err=$(tmux capture-pane -p | grep Error | tail -1); [[ $err ]] || return
  id=$(promptpro list --category Errors --json | jq -r --arg e "$err" 'first(.prompts[] | select(.title == $e) | .id)')
  echo
  if [[ $id ]]; then echo "seen before"; promptpro use $id
  else
    fix=$(promptpro use "explain and fix this error" <<<"$err" | $PROMPTPRO_EXAMPLES/agent); print -r -- "$fix"
    [[ $fix ]] && print -rl -- "$err" "" "$fix" | promptpro add --category Errors >/dev/null
  fi
  zle reset-prompt
}
zle -N promptpro-error; bindkey '^O' promptpro-error
